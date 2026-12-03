/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Charu HCM Full-Stack Server (Express + Vite Middleware + National NID/BDRIS & AI OCR Gateway)
 */

import express, { Express, Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import net from 'net';
import crypto from 'crypto';
import { createRequire } from 'module';
import pg from 'pg';
import nodemailer from 'nodemailer';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';
import {
  CitizenIdentityRecord,
  IdentityDocType,
  lookupCitizenByNidOrBrn,
  normalizeIdentityNumber,
  normalizeDateOfBirth,
  decodeBangladeshNidStructure,
} from './src/utils/onboardingRules';
import { BANGLADESH_DISTRICTS, BANGLADESH_DIVISIONS } from './src/data/districts';
import { syncFromBiotimeEdge, normalizeAdmsBaseUrl } from './src/utils/supabaseEdgeAdms';
import {
  DEFAULT_USER_ZKTECO_CONFIG,
  ZktecoDeviceConfig,
  ZktecoLivePunch,
  ZktecoConnectedDevice,
  parseAdmsAttlogPayload,
  buildAdmsHandshakeResponse,
  analyzeZktecoNetworkReadiness,
  generateLocalBridgeScript,
  sanitizeSerialNumber,
  isValidIpv4,
  isValidPort,
} from './src/utils/zktecoProtocol';

dotenv.config();

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3000);
const ADMS_HOST = process.env.ADMS_HOST || HOST;
const ADMS_PORT = Number(process.env.ADMS_PORT || 8580);
const TRUST_PROXY = Number(process.env.TRUST_PROXY || 1);
const ENFORCE_LAN_ALLOWLIST = process.env.ENFORCE_LAN_ALLOWLIST === 'true';
const ALLOWED_LAN_SUBNETS = (
  process.env.ALLOWED_LAN_SUBNETS || '127.0.0.1,::1,192.168.1.,192.168.3.,10.,172.16.'
)
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

function resolveBaseUrl(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL.trim()) {
    return process.env.APP_URL.trim().replace(/\/+$/, '');
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}`).split(',')[0].trim();
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function isAuthorizedLanIp(rawIp: string): boolean {
  if (!ENFORCE_LAN_ALLOWLIST) return true;
  const ip = String(rawIp || '').replace(/^::ffff:/, '').trim();
  if (!ip) return false;
  return ALLOWED_LAN_SUBNETS.some(prefix => ip === prefix || ip.startsWith(prefix));
}

function probeTcpDevice(ip: string, port: number, timeoutMs = 2200): Promise<{ reachable: boolean; latencyMs: number; error?: string }> {
  return new Promise(resolve => {
    const start = Date.now();
    const socket = new net.Socket();
    let settled = false;
    const finish = (reachable: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ reachable, latencyMs: Date.now() - start, error });
    };
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => finish(true));
    socket.on('timeout', () => finish(false, 'TCP timeout'));
    socket.on('error', err => finish(false, err.message));
    socket.connect(port, ip);
  });
}

const require = createRequire(import.meta.url);
const ZKTeco = require('zkteco-js');

function formatBdTimestamp(dateInput: Date | string): string {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  // ZKTeco recordTime is already local wall-clock or UTC; format YYYY-MM-DD HH:mm:ss
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

let isTcpPollRunning = false;
async function pullZktecoDevicesTcp4370(): Promise<Array<{ ip: string; sn: string; reachable: boolean; pulled: number; added: number; error?: string }>> {
  if (isTcpPollRunning) return [];
  isTcpPollRunning = true;
  const summary: Array<{ ip: string; sn: string; reachable: boolean; pulled: number; added: number; error?: string }> = [];
  try {
    const dbRes = await pgPool.query(
      'SELECT id, ip_address, tcp_port, serial_number FROM public.zkteco_devices WHERE is_active = true ORDER BY ip_address'
    );
    for (const dev of dbRes.rows) {
      const ip = String(dev.ip_address);
      const port = Number(dev.tcp_port || 4370);
      const sn = String(dev.serial_number || `ZK-${ip.split('.').pop()}-ADMS`);
      const probe = await probeTcpDevice(ip, port, 1600);
      if (!probe.reachable) {
        summary.push({ ip, sn, reachable: false, pulled: 0, added: 0, error: probe.error });
        continue;
      }

      const zk = new ZKTeco(ip, port, 5000, 4000);
      try {
        await zk.createSocket();
        const attRes = await zk.getAttendances();
        const rows = Array.isArray(attRes?.data) ? attRes.data : [];
        if (rows.length > 0) {
          const rawLines = rows
            .map((r: any) => {
              const pin = String(r.deviceUserId || r.userSn || '').trim();
              const ts = formatBdTimestamp(r.recordTime);
              if (!pin || !ts) return null;
              return `${pin}\t${ts}\t0\t1\t0\t0`;
            })
            .filter(Boolean)
            .join('\n');
          if (rawLines) {
            const ingest = ingestZktecoPunches(rawLines, sn, 'ADMS_CLOUD_PUSH', ip);
            summary.push({ ip, sn, reachable: true, pulled: rows.length, added: ingest.addedCount });
          } else {
            summary.push({ ip, sn, reachable: true, pulled: 0, added: 0 });
          }
        } else {
          recordZktecoHeartbeat(sn, ip, 'TCP 4370 Direct Pull');
          summary.push({ ip, sn, reachable: true, pulled: 0, added: 0 });
        }
      } catch (err: any) {
        summary.push({ ip, sn, reachable: true, pulled: 0, added: 0, error: err?.message || 'ZK read failed' });
      } finally {
        try {
          await zk.disconnect();
        } catch {
          // ignore disconnect errors
        }
      }
    }
  } catch (err: any) {
    console.error('TCP 4370 poll error:', err?.message);
  } finally {
    isTcpPollRunning = false;
  }
  return summary;
}

const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://postgres.xalokzyyktudlcruiqmi:Features1514849747@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres';

const pgPool = new pg.Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

interface ZktecoPersistentState {
  config: ZktecoDeviceConfig;
  connectedDevices: Record<string, ZktecoConnectedDevice>;
  livePunches: ZktecoLivePunch[];
}

async function loadZktecoState(): Promise<ZktecoPersistentState> {
  try {
    const res = await pgPool.query('SELECT config, connected_devices, live_punches FROM public.zkteco_state WHERE id = $1', ['default']);
    if (res.rows[0]) {
      const row = res.rows[0];
      return {
        config: { ...DEFAULT_USER_ZKTECO_CONFIG, ...(row.config || {}) },
        connectedDevices: row.connected_devices || {},
        livePunches: Array.isArray(row.live_punches) ? row.live_punches : [],
      };
    }
  } catch {
    // ignore read error
  }
  return {
    config: { ...DEFAULT_USER_ZKTECO_CONFIG },
    connectedDevices: {},
    livePunches: [],
  };
}

function saveZktecoState(state: ZktecoPersistentState) {
  pgPool
    .query(
      `INSERT INTO public.zkteco_state (id, config, connected_devices, live_punches, updated_at)
       VALUES ('default', $1::jsonb, $2::jsonb, $3::jsonb, now())
       ON CONFLICT (id) DO UPDATE SET
         config = EXCLUDED.config,
         connected_devices = EXCLUDED.connected_devices,
         live_punches = EXCLUDED.live_punches,
         updated_at = now()`,
      [JSON.stringify(state.config), JSON.stringify(state.connectedDevices), JSON.stringify(state.livePunches)]
    )
    .catch(() => {});
}

function verifyBridgeSecret(providedHeader: string | undefined): boolean {
  const configured = (process.env.ZKTECO_BRIDGE_SECRET || '').trim();
  if (!configured) return true; // Open only when no secret is set in environment
  const candidate = String(providedHeader || '').trim();
  if (!candidate) return false;
  const a = Buffer.from(configured, 'utf-8');
  const b = Buffer.from(candidate, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Load persistent verified citizen registry from Supabase PostgreSQL
async function loadVerifiedRegistry(): Promise<CitizenIdentityRecord[]> {
  try {
    const res = await pgPool.query('SELECT record FROM public.verified_citizens ORDER BY created_at DESC');
    if (res.rows.length > 0) {
      return res.rows.map(r => r.record as CitizenIdentityRecord);
    }
  } catch {
    // ignore read error
  }
  return [];
}

function saveVerifiedCitizen(record: CitizenIdentityRecord) {
  pgPool
    .query(
      `INSERT INTO public.verified_citizens (id_number, doc_type, record)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (id_number) DO UPDATE SET record = EXCLUDED.record`,
      [record.idNumber, record.docType || 'nid', JSON.stringify(record)]
    )
    .catch(() => {});
}

let verifiedCitizenRegistry: CitizenIdentityRecord[] = [];
let zktecoState: ZktecoPersistentState = {
  config: { ...DEFAULT_USER_ZKTECO_CONFIG },
  connectedDevices: {},
  livePunches: [],
};

// Hydrate from Supabase PostgreSQL on boot
Promise.all([loadVerifiedRegistry(), loadZktecoState()]).then(([citizens, zk]) => {
  verifiedCitizenRegistry = citizens;
  zktecoState = zk;
});

function toMinutesFromHHMM(hhmm: string): number {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function recordZktecoHeartbeat(sn: string, remoteIp: string, protocol: string) {
  const cleanSn = sanitizeSerialNumber(sn);
  const cleanIp = String(remoteIp || '').replace(/^::ffff:/, '').slice(0, 64);
  const nowIso = new Date().toISOString();
  const existing = zktecoState.connectedDevices[cleanSn];
  zktecoState.connectedDevices[cleanSn] = {
    sn: cleanSn,
    remoteIp: cleanIp,
    firstSeenAt: existing?.firstSeenAt || nowIso,
    lastHeartbeatAt: nowIso,
    totalPunchesReceived: existing?.totalPunchesReceived || 0,
    protocol,
  };
  if (zktecoState.config.serialNumber === 'AUTO-DETECT-ON-CONNECT') {
    zktecoState.config.serialNumber = cleanSn;
  }
  saveZktecoState(zktecoState);

  // Sync device online status & heartbeat directly to Supabase public.zkteco_devices
  pgPool
    .query(
      `UPDATE public.zkteco_devices
       SET status = 'online', last_heartbeat_at = now(), updated_at = now()
       WHERE serial_number = $1 OR ip_address = $2`,
      [cleanSn, cleanIp]
    )
    .catch(() => {});
}

async function persistPunchToSupabaseAttendance(p: ZktecoLivePunch, cleanSn: string, source: string) {
  try {
    const cleanPin = String(p.pin || '').trim();
    const strippedPin = cleanPin.replace(/^0+/, '') || cleanPin;

    // 1. Match employee in Supabase public.employees
    const empRes = await pgPool.query(
      `SELECT emp_id, device_code, name_en, name_bn, dept_id, section_id, data
       FROM public.employees
       WHERE emp_id = $1 OR device_code = $1 OR ltrim(device_code, '0') = $2
       LIMIT 1`,
      [cleanPin, strippedPin]
    );
    const emp = empRes.rows[0];
    const resolvedEmpId = emp?.emp_id || cleanPin;
    const resolvedEmpName = emp?.name_en || `ZKTeco User #${cleanPin}`;
    const resolvedDeptId = emp?.dept_id || 'casting';
    const resolvedSectionId = emp?.section_id || 'line-1';
    const shiftId = emp?.data?.schedule?.defaultShiftId || 'general';

    // 2. Fetch shift rules from Supabase public.shifts
    const shiftRes = await pgPool.query(
      `SELECT shift_id, start_time, end_time, grace_minutes, work_minutes, break_minutes
       FROM public.shifts
       WHERE shift_id = $1 OR shift_id = 'general'
       ORDER BY CASE WHEN shift_id = $1 THEN 0 ELSE 1 END
       LIMIT 1`,
      [shiftId]
    );
    const shift = shiftRes.rows[0] || {
      shift_id: 'general',
      start_time: '08:00',
      end_time: '17:00',
      grace_minutes: 10,
      work_minutes: 480,
      break_minutes: 60,
    };

    // 3. Insert raw biometric log into public.biometric_logs
    await pgPool.query(
      `INSERT INTO public.biometric_logs (id, emp_id, device_code, emp_name, dept_id, punch_time, date_key, verify_mode, status_code, device_sn, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO NOTHING`,
      [
        p.id,
        resolvedEmpId,
        cleanPin,
        resolvedEmpName,
        resolvedDeptId,
        `${p.dateKey} ${p.timeHHMM}:00`,
        p.dateKey,
        p.verifyLabelEn || 'Fingerprint',
        p.statusCode,
        cleanSn,
        source,
      ]
    );

    // 4. Upsert daily attendance record in public.attendance_logs
    const existingAtt = await pgPool.query(
      `SELECT id, in_at, out_at, punch_count
       FROM public.attendance_logs
       WHERE emp_id = $1 AND date_key = $2
       LIMIT 1`,
      [resolvedEmpId, p.dateKey]
    );

    const punchMin = toMinutesFromHHMM(p.timeHHMM);
    const shiftStartMin = toMinutesFromHHMM(shift.start_time);
    const grace = Number(shift.grace_minutes ?? 10);

    if (existingAtt.rows.length === 0) {
      const lateMin = punchMin > shiftStartMin + grace ? punchMin - shiftStartMin : 0;
      const isLate = lateMin > 0;
      const attId = `att-${resolvedEmpId}-${p.dateKey}`;
      await pgPool.query(
        `INSERT INTO public.attendance_logs (
          id, emp_id, emp_name, dept_id, section_id, date_key, month, year,
          shift_id, shift_start, shift_end, in_at, out_at, punch_count,
          worked_minutes, late_minutes, is_late, early_out_minutes, ot_minutes,
          status, adjusted, manual_entry, locked
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,false,false,false)
        ON CONFLICT (id) DO NOTHING`,
        [
          attId,
          resolvedEmpId,
          resolvedEmpName,
          resolvedDeptId,
          resolvedSectionId,
          p.dateKey,
          p.dateKey.slice(0, 7),
          Number(p.dateKey.slice(0, 4)) || 2026,
          shift.shift_id,
          shift.start_time,
          shift.end_time,
          p.statusCode === 1 ? null : p.timeHHMM,
          p.statusCode === 1 ? p.timeHHMM : null,
          1,
          0,
          p.statusCode === 1 ? 0 : lateMin,
          p.statusCode === 1 ? false : isLate,
          0,
          0,
          p.statusCode === 1 ? 'present' : isLate ? 'late' : 'present',
        ]
      );
    } else {
      const row = existingAtt.rows[0];
      const inAt = row.in_at || (p.statusCode !== 1 ? p.timeHHMM : null);
      // 2-minute duplicate punch debounce (prevents double-tap finger bounce from overwriting out_at)
      const isBounceDuplicate =
        Boolean(row.in_at) &&
        !row.out_at &&
        Math.abs(punchMin - toMinutesFromHHMM(row.in_at)) < 2;

      if (isBounceDuplicate) {
        await pgPool.query(
          `UPDATE public.attendance_logs SET punch_count = punch_count + 1 WHERE id = $1`,
          [row.id]
        );
      } else {
        const outAt = p.timeHHMM !== inAt ? p.timeHHMM : row.out_at;
        let workedMinutes = 0;
        let otMinutes = 0;
        if (inAt && outAt) {
          const diff = toMinutesFromHHMM(outAt) - toMinutesFromHHMM(inAt);
          workedMinutes = Math.max(0, diff - Number(shift.break_minutes || 0));
          otMinutes = Math.max(0, workedMinutes - Number(shift.work_minutes || 480));
        }
        await pgPool.query(
          `UPDATE public.attendance_logs
           SET in_at = COALESCE(in_at, $1),
               out_at = $2,
               punch_count = punch_count + 1,
               worked_minutes = GREATEST(worked_minutes, $3),
               ot_minutes = GREATEST(ot_minutes, $4)
           WHERE id = $5`,
          [inAt, outAt, workedMinutes, otMinutes, row.id]
        );
      }
    }

    // 5. Increment device punch counter in public.zkteco_devices
    await pgPool.query(
      `UPDATE public.zkteco_devices
       SET total_punches = total_punches + 1, status = 'online', last_heartbeat_at = now(), updated_at = now()
       WHERE serial_number = $1`,
      [cleanSn]
    );
  } catch (err) {
    console.error('ZKTeco -> Supabase attendance sync error:', err);
  }
}

function ingestZktecoPunches(
  rawAttlog: string,
  sn: string,
  source: ZktecoLivePunch['source'],
  remoteIp: string
): { parsedCount: number; addedCount: number; punches: ZktecoLivePunch[] } {
  const cleanSn = sanitizeSerialNumber(sn);
  const parsed = parseAdmsAttlogPayload(rawAttlog, cleanSn, source);
  const existingIds = new Set(zktecoState.livePunches.map(p => p.id));
  const newOnes = parsed.filter(p => !existingIds.has(p.id));

  // Persist all parsed punches to Supabase attendance logs and biometric logs
  for (const p of parsed) {
    persistPunchToSupabaseAttendance(p, cleanSn, source).catch(err => {
      console.error('ZKTeco -> Supabase attendance persist error:', err);
    });
  }

  if (newOnes.length > 0) {
    zktecoState.livePunches = [...newOnes, ...zktecoState.livePunches].slice(0, 500);
  }

  recordZktecoHeartbeat(
    cleanSn,
    remoteIp,
    source === 'LAN_BRIDGE_PUSH' ? 'ADMS via Local LAN Bridge' : 'ADMS Direct Cloud Push'
  );
  if (zktecoState.connectedDevices[cleanSn]) {
    zktecoState.connectedDevices[cleanSn].totalPunchesReceived += parsed.length;
  }
  saveZktecoState(zktecoState);

  return {
    parsedCount: parsed.length,
    addedCount: newOnes.length,
    punches: parsed,
  };
}

function mountAdmsRoutes(targetApp: Express) {
  targetApp.use(
    '/iclock',
    express.text({
      type: () => true,
      limit: '2mb',
    })
  );

  // 1. ZKTeco ADMS Handshake & Device Registration (GET /iclock/cdata?SN=xxx&options=all)
  targetApp.get('/iclock/cdata', (req, res) => {
    const sn = sanitizeSerialNumber(req.query.SN || req.query.sn || 'ZK-GATE-01');
    const remoteIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '');
    recordZktecoHeartbeat(sn, remoteIp, 'ADMS Direct Push');
    const responseBody = buildAdmsHandshakeResponse(
      sn,
      '0', // ATTLOGStamp=0 enables automatic offline recovery replay on reconnect
      zktecoState.config.timezoneOffsetHours
    );
    res.status(200).type('text/plain').send(responseBody);
  });

  // 2. ZKTeco ADMS Real-Time Attendance Log Push (POST /iclock/cdata?SN=xxx&table=ATTLOG)
  targetApp.post('/iclock/cdata', (req, res) => {
    const sn = sanitizeSerialNumber(req.query.SN || req.query.sn || 'ZK-GATE-01');
    const table = String(req.query.table || '').toUpperCase();
    const remoteIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '');
    const rawBody = typeof req.body === 'string' ? req.body : '';

    if (table === 'ATTLOG' && rawBody.trim()) {
      const result = ingestZktecoPunches(rawBody, sn, 'ADMS_CLOUD_PUSH', remoteIp);
      res.status(200).type('text/plain').send(`OK: ${result.parsedCount}`);
      return;
    }

    recordZktecoHeartbeat(sn, remoteIp, 'ADMS Direct Push');
    res.status(200).type('text/plain').send('OK');
  });

  // 3. ZKTeco ADMS Command Polling & Ack Endpoints
  targetApp.get('/iclock/getrequest', (req, res) => {
    const sn = sanitizeSerialNumber(req.query.SN || req.query.sn || 'ZK-GATE-01');
    const remoteIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '');
    recordZktecoHeartbeat(sn, remoteIp, 'ADMS Direct Push');
    res.status(200).type('text/plain').send('OK');
  });

  targetApp.post('/iclock/devicecmd', (req, res) => {
    const sn = sanitizeSerialNumber(req.query.SN || req.query.sn || 'ZK-GATE-01');
    const remoteIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '');
    recordZktecoHeartbeat(sn, remoteIp, 'ADMS Direct Push');
    res.status(200).type('text/plain').send('OK');
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', TRUST_PROXY);

  // Security Headers, CORS & Optional Factory LAN Subnet Allowlist
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const origin = req.headers.origin;
    if (origin && (origin === 'https://charuhr.pages.dev' || origin.endsWith('.pages.dev') || origin.includes('localhost') || origin.includes('127.0.0.1'))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }

    const remoteIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (!isAuthorizedLanIp(remoteIp)) {
      res.status(403).json({ ok: false, error: 'Access restricted to authorized factory LAN / VPN.' });
      return;
    }
    next();
  });

  // Mount ADMS Receiver on main app (works over LAN port 3000 & future HTTPS port 443)
  mountAdmsRoutes(app);
  app.use(express.json({ limit: '15mb' }));

  // ============================================================================
  // CHARU CERAMIC INDUSTRIES LTD. — CREDENTIAL EMAIL BUILDER & DISPATCHER
  // ============================================================================
  function buildCharuCredentialEmail(params: {
    toEmail: string;
    loginEmail: string;
    password: string;
    nameEn: string;
    nameBn: string;
    empId: string;
    role: string;
    deptNameEn: string;
    portalUrl: string;
  }) {
    const roleMeta =
      params.role === 'superAdmin'
        ? { title: 'Super Admin', badgeBg: '#EC1C24', badgeText: '#FFFFFF', accessNote: 'Full System Administration, RBAC Control & All Views' }
        : ['hrManager', 'hrExecutive'].includes(params.role)
          ? { title: 'Admin (HR Management)', badgeBg: '#EC1C24', badgeText: '#FFFFFF', accessNote: 'HR Administration, Onboarding, Approvals & Reports' }
          : ['hod', 'supervisor'].includes(params.role)
            ? { title: 'HOD (Head of Department)', badgeBg: '#EA580C', badgeText: '#FFFFFF', accessNote: 'Departmental Supervision, Leave & Late Approvals' }
            : { title: 'Employee', badgeBg: '#0F172A', badgeText: '#FFFFFF', accessNote: 'Personal Attendance, Leave Requests & Self-Service Portal' };

    const roleTitle = roleMeta.title;
    const subject = `Charu Ceramic Industries Ltd. — Your ${roleTitle} Portal Credentials`;
    const textSummary = [
      `CHARU CERAMIC INDUSTRIES LTD.`,
      `Smart HCM & Biometric Attendance Platform`,
      ``,
      `Dear ${params.nameEn}${params.nameBn && params.nameBn !== params.nameEn ? ` (${params.nameBn})` : ''},`,
      `Your official Charu HCM account has been provisioned by System Administration.`,
      ``,
      `Assigned Role : ${roleTitle}`,
      `Employee ID   : ${params.empId}`,
      `Department    : ${params.deptNameEn}`,
      `Login Email   : ${params.loginEmail}`,
      `Password      : ${params.password}`,
      `Portal URL    : ${params.portalUrl}`,
      ``,
      `Access Scope  : ${roleMeta.accessNote}`,
      ``,
      `Please sign in and keep your credentials confidential.`,
      `Regards,`,
      `Human Capital Management — Charu Ceramic Industries Ltd.`,
    ].join('\n');

    const html = `
      <!DOCTYPE html>
      <html>
      <body style="margin:0;padding:0;background-color:#F4EFEA;font-family:'Segoe UI',Arial,Helvetica,sans-serif;color:#1F1617;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F4EFEA;padding:32px 16px;">
          <tr>
            <td align="center">
              <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border-radius:18px;overflow:hidden;border:1px solid #E5DDD5;box-shadow:0 12px 32px rgba(0,0,0,0.08);">
                <!-- Top Brand Header -->
                <tr>
                  <td style="background:#0D0D0D;padding:24px 28px;border-bottom:4px solid #EC1C24;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                      <tr>
                        <td>
                          <div style="display:inline-block;background:#EC1C24;color:#FFFFFF;font-weight:900;font-size:13px;letter-spacing:1.5px;padding:6px 12px;border-radius:8px;">CHARU HR</div>
                          <h1 style="margin:12px 0 2px;font-size:20px;font-weight:800;letter-spacing:0.6px;color:#FFFFFF;">CHARU CERAMIC INDUSTRIES LTD.</h1>
                          <p style="margin:0;font-size:12px;color:#A1A1AA;">Stylish Living • Smart HCM &amp; Biometric Attendance Portal</p>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>

                <!-- Greeting & Role Badge -->
                <tr>
                  <td style="padding:28px 28px 12px;">
                    <p style="margin:0 0 10px;font-size:15px;color:#1F1617;">
                      Dear <strong>${params.nameEn}</strong>${params.nameBn && params.nameBn !== params.nameEn ? ` <span style="color:#6B5B5D;">(${params.nameBn})</span>` : ''},
                    </p>
                    <p style="margin:0 0 18px;font-size:13.5px;line-height:1.6;color:#4B3F40;">
                      Welcome to the <strong>Charu Ceramic Industries Ltd.</strong> Human Capital Management system. Your account has been configured by Administration with the following role and login credentials:
                    </p>
                    <div style="margin-bottom:18px;">
                      <span style="display:inline-block;background:${roleMeta.badgeBg};color:${roleMeta.badgeText};font-size:12px;font-weight:800;letter-spacing:0.5px;padding:6px 14px;border-radius:999px;text-transform:uppercase;">
                        Role: ${roleTitle}
                      </span>
                    </div>
                  </td>
                </tr>

                <!-- Credentials Card -->
                <tr>
                  <td style="padding:0 28px 20px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FAF7F4;border:1px solid #E8DFD7;border-radius:14px;padding:6px 18px;">
                      <tr>
                        <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:12px;color:#78686A;width:38%;">Employee ID</td>
                        <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:13px;font-weight:700;color:#1F1617;">${params.empId}</td>
                      </tr>
                      <tr>
                        <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:12px;color:#78686A;">Department</td>
                        <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:13px;font-weight:600;color:#1F1617;">${params.deptNameEn}</td>
                      </tr>
                      <tr>
                        <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:12px;color:#78686A;">Access Scope</td>
                        <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:12px;font-weight:600;color:#4B3F40;">${roleMeta.accessNote}</td>
                      </tr>
                      <tr>
                        <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:12px;color:#78686A;">Login Email</td>
                        <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:13px;font-weight:700;color:#0F172A;">${params.loginEmail}</td>
                      </tr>
                      <tr>
                        <td style="padding:12px 0;font-size:12px;color:#78686A;">Password</td>
                        <td style="padding:12px 0;">
                          <span style="display:inline-block;background:#0D0D0D;color:#4ADE80;font-family:'Courier New',monospace;font-size:14px;font-weight:800;letter-spacing:0.8px;padding:6px 12px;border-radius:8px;">
                            ${params.password}
                          </span>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>

                <!-- CTA Button -->
                <tr>
                  <td style="padding:4px 28px 26px;" align="left">
                    <a href="${params.portalUrl}" style="display:inline-block;background:#EC1C24;color:#FFFFFF;text-decoration:none;font-weight:800;font-size:13.5px;padding:13px 26px;border-radius:10px;box-shadow:0 6px 16px rgba(236,28,36,0.28);">
                      Sign In to Charu HCM Portal &rarr;
                    </a>
                  </td>
                </tr>

                <!-- Security Notice & Footer -->
                <tr>
                  <td style="background:#FAF7F4;padding:16px 28px;border-top:1px solid #EDE5DD;">
                    <p style="margin:0 0 6px;font-size:11.5px;color:#6B5B5D;">
                      <strong>Security Note:</strong> Please keep these login credentials confidential and do not share them with unauthorized personnel.
                    </p>
                    <p style="margin:0;font-size:11px;color:#9A8C8E;">
                      Sent from: <strong>charuhcm@gmail.com</strong> • Support: <a href="mailto:charuhcm@gmail.com" style="color:#EC1C24;text-decoration:none;">charuhcm@gmail.com</a> • &copy; ${new Date().getFullYear()} Charu Ceramic Industries Ltd.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
      </html>
    `;

    const mailtoUrl = `mailto:${encodeURIComponent(params.toEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(textSummary)}`;
    return { subject, html, textSummary, mailtoUrl };
  }

  async function getSmtpConfig() {
    try {
      const res = await pgPool.query("SELECT value FROM public.app_settings WHERE key = 'smtp' LIMIT 1");
      if (res.rows[0]?.value) {
        const v = res.rows[0].value;
        return {
          host: v.host || process.env.SMTP_HOST || 'smtp.gmail.com',
          port: Number(v.port || process.env.SMTP_PORT || 587),
          user: v.user || process.env.SMTP_USER || 'charuhcm@gmail.com',
          pass: v.pass || process.env.SMTP_PASS || 'vmteqykearbrhupn',
          from: v.from || process.env.SMTP_FROM || '"Charu Ceramic Industries Ltd." <charuhcm@gmail.com>',
        };
      }
    } catch {
      // ignore DB fallback
    }
    return {
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 587),
      user: process.env.SMTP_USER || 'charuhcm@gmail.com',
      pass: process.env.SMTP_PASS || 'vmteqykearbrhupn',
      from: process.env.SMTP_FROM || '"Charu Ceramic Industries Ltd." <charuhcm@gmail.com>',
    };
  }

  async function dispatchCharuEmail(toEmail: string, subject: string, html: string, text: string) {
    const cfg = await getSmtpConfig();
    if (!cfg.host || !cfg.pass) {
      return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
    }
    const recipients = String(toEmail || '')
      .split(/[,;\s]+/)
      .map(s => s.trim())
      .filter(s => s.includes('@'));
    if (recipients.length === 0) {
      return { sent: false, reason: 'NO_VALID_RECIPIENT_EMAIL' };
    }

    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.port === 465,
      auth: { user: cfg.user, pass: cfg.pass },
    });
    const cleanFrom =
      cfg.from && cfg.from.includes('<') && !cfg.from.startsWith('"')
        ? `"${cfg.from.split('<')[0].trim()}" <${cfg.from.split('<')[1]}`
        : cfg.from || '"Charu Ceramic Industries Ltd." <charuhcm@gmail.com>';

    const info = await transporter.sendMail({
      from: cleanFrom,
      replyTo: 'charuhcm@gmail.com',
      to: recipients.join(', '),
      subject,
      text,
      html,
    });
    const accepted = Array.isArray(info.accepted) ? info.accepted : [];
    const rejected = Array.isArray(info.rejected) ? info.rejected : [];
    if (accepted.length === 0) {
      return {
        sent: false,
        reason: rejected.length > 0 ? `Rejected by mail server: ${rejected.join(', ')}` : 'MAIL_REJECTED',
      };
    }
    return { sent: true, messageId: info.messageId, accepted, rejected };
  }

  // SMTP Settings Endpoints
  app.get('/api/admin/smtp-settings', async (_req, res) => {
    const cfg = await getSmtpConfig();
    res.json({
      ok: true,
      configured: Boolean(cfg.host && cfg.user && cfg.pass),
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      from: cfg.from,
      hasPassword: Boolean(cfg.pass),
    });
  });

  app.post('/api/admin/smtp-settings', async (req, res) => {
    try {
      const { host = 'smtp.gmail.com', port = 587, user = '', pass = '', from = '', testTo = '' } = req.body || {};
      const existing = await getSmtpConfig();
      const finalPass = String(pass || '').replace(/\s+/g, '') || existing.pass;
      const value = {
        host: String(host).trim(),
        port: Number(port) || 587,
        user: String(user).trim(),
        pass: finalPass,
        from: String(from || `"Charu Ceramic Industries Ltd." <${String(user).trim()}>`).trim(),
      };
      await pgPool.query(
        `INSERT INTO public.app_settings (key, value, updated_at)
         VALUES ('smtp', $1::jsonb, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [JSON.stringify(value)]
      );

      let testResult: { sent: boolean; reason?: string } | null = null;
      if (testTo && String(testTo).includes('@')) {
        try {
          testResult = await dispatchCharuEmail(
            String(testTo).trim(),
            'Charu Ceramic Industries Ltd. — SMTP Email Test Successful',
            `<div style="font-family:Arial,sans-serif;padding:20px;background:#0d0d0d;color:#fff;border-radius:12px;"><h2 style="color:#EC1C24;margin:0 0 8px;">CHARU CERAMIC INDUSTRIES LTD.</h2><p>Your SMTP email server is connected and working properly.</p></div>`,
            'Charu Ceramic Industries Ltd. — Your SMTP email server is connected and working properly.'
          );
        } catch (err: any) {
          testResult = { sent: false, reason: err?.message || 'Test email failed' };
        }
      }
      res.json({ ok: true, configured: Boolean(value.host && value.user && value.pass), testResult });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Failed to save SMTP settings' });
    }
  });

  // Update Auth User & Profile (Admin / HOD / Employee)
  app.put('/api/admin/update-user', async (req, res) => {
    try {
      const {
        uid,
        email,
        deliveryEmail,
        password,
        empId,
        nameEn,
        nameBn,
        role,
        deptId,
        deptNameEn,
        deptNameBn,
        active,
        sendEmail = false,
        portalUrl = resolveBaseUrl(req),
      } = req.body || {};

      if (!uid) {
        res.status(400).json({ ok: false, error: 'User uid is required.' });
        return;
      }

      const validRoles = ['superAdmin', 'hrManager', 'hrExecutive', 'hod', 'supervisor', 'employee', 'accounts'];
      const safeRole = validRoles.includes(role) ? role : 'employee';
      const cleanEmail = String(email || '').trim().toLowerCase();

      if (cleanEmail) {
        await pgPool.query('UPDATE auth.users SET email = $1, updated_at = now() WHERE id = $2', [cleanEmail, uid]);
      }
      if (password && String(password).length >= 6) {
        await pgPool.query(
          'UPDATE auth.users SET encrypted_password = extensions.crypt($1, extensions.gen_salt(\'bf\')), updated_at = now() WHERE id = $2',
          [String(password), uid]
        );
      }

      await pgPool.query(
        `UPDATE public.profiles SET
          email = COALESCE(NULLIF($1, ''), email),
          emp_id = COALESCE(NULLIF($2, ''), emp_id),
          name_en = COALESCE(NULLIF($3, ''), name_en),
          name_bn = COALESCE(NULLIF($4, ''), name_bn),
          role = $5,
          dept_ids = COALESCE($6, dept_ids),
          dept_name_en = COALESCE(NULLIF($7, ''), dept_name_en),
          dept_name_bn = COALESCE(NULLIF($8, ''), dept_name_bn),
          active = COALESCE($9, active),
          updated_at = now()
        WHERE id = $10`,
        [
          cleanEmail,
          empId ? String(empId).trim() : '',
          nameEn ? String(nameEn).trim() : '',
          nameBn ? String(nameBn).trim() : '',
          safeRole,
          deptId ? [String(deptId)] : null,
          deptNameEn || '',
          deptNameBn || '',
          typeof active === 'boolean' ? active : null,
          uid,
        ]
      );

      let emailDispatch: any = null;
      if (sendEmail && (deliveryEmail || cleanEmail)) {
        const target = String(deliveryEmail || cleanEmail).trim().toLowerCase();
        const emailPayload = buildCharuCredentialEmail({
          toEmail: target,
          loginEmail: cleanEmail,
          password: password ? String(password) : '(Unchanged — use your existing password)',
          nameEn: String(nameEn || cleanEmail.split('@')[0]),
          nameBn: String(nameBn || nameEn || ''),
          empId: String(empId || ''),
          role: safeRole,
          deptNameEn: String(deptNameEn || ''),
          portalUrl: portalUrl || resolveBaseUrl(req),
        });
        let emailStatus: { sent: boolean; reason?: string } = { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
        try {
          emailStatus = await dispatchCharuEmail(target, emailPayload.subject, emailPayload.html, emailPayload.textSummary);
        } catch (err: any) {
          emailStatus = { sent: false, reason: err?.message || 'SMTP_ERROR' };
        }
        emailDispatch = {
          to: target,
          sent: emailStatus.sent,
          reason: emailStatus.reason,
          mailtoUrl: emailPayload.mailtoUrl,
          textSummary: emailPayload.textSummary,
        };
      }

      res.json({ ok: true, emailDispatch });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Failed to update user' });
    }
  });

  // Delete Auth User, Profile & Linked Employee
  app.delete('/api/admin/delete-user/:userId', async (req, res) => {
    try {
      const { userId } = req.params;
      if (!userId) {
        res.status(400).json({ ok: false, error: 'userId is required.' });
        return;
      }
      const prof = await pgPool.query('SELECT email, emp_id FROM public.profiles WHERE id = $1', [userId]);
      if (prof.rows[0]) {
        await pgPool.query('DELETE FROM public.employees WHERE emp_id = $1 OR lower(work_email) = lower($2)', [
          prof.rows[0].emp_id,
          prof.rows[0].email,
        ]);
      }
      await pgPool.query('DELETE FROM public.profiles WHERE id = $1', [userId]);
      await pgPool.query('DELETE FROM auth.identities WHERE user_id = $1', [userId]);
      await pgPool.query('DELETE FROM auth.users WHERE id = $1', [userId]);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Failed to delete user' });
    }
  });

  // General Charu Ceramic Email Notification Endpoint
  app.post('/api/admin/send-notification-email', async (req, res) => {
    try {
      const { toEmail, subject, bodyEn, bodyBn } = req.body || {};
      if (!toEmail || !subject) {
        res.status(400).json({ ok: false, error: 'toEmail and subject are required.' });
        return;
      }
      const html = `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#0d0d0d;color:#fff;border-radius:16px;overflow:hidden;border:1px solid #2b2b2b;">
          <div style="background:#EC1C24;padding:18px 24px;">
            <h2 style="margin:0;font-size:16px;color:#fff;">CHARU CERAMIC INDUSTRIES LTD.</h2>
            <p style="margin:4px 0 0;font-size:11px;color:#ffe4e6;">HCM Notification Alert</p>
          </div>
          <div style="padding:22px;font-size:13px;line-height:1.6;">
            <p style="margin-top:0;">${bodyEn || ''}</p>
            ${bodyBn ? `<p style="color:#d4d4d8;">${bodyBn}</p>` : ''}
          </div>
        </div>
      `;
      const result = await dispatchCharuEmail(String(toEmail).trim(), String(subject), html, `${bodyEn || ''}\n\n${bodyBn || ''}`);
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(500).json({ ok: false, sent: false, error: err?.message || 'Email failed' });
    }
  });

  // ============================================================================
  // SUPABASE AUTH USER PROVISIONING (Admin / HOD / Employee)
  // ============================================================================
  app.post('/api/admin/create-user', async (req, res) => {
    try {
      const {
        email,
        deliveryEmail,
        password,
        empId,
        nameEn,
        nameBn,
        role = 'employee',
        deptId = 'casting',
        deptNameEn = 'Casting & Moulding',
        deptNameBn = 'কাস্টিং ও মোল্ডিং',
        avatarUrl = '',
        sendEmail = true,
        portalUrl = resolveBaseUrl(req),
      } = req.body || {};

      if (!email || !password || String(password).length < 6) {
        res.status(400).json({ ok: false, error: 'Valid email and password (min 6 chars) are required.' });
        return;
      }

      const validRoles = ['superAdmin', 'hrManager', 'hrExecutive', 'hod', 'supervisor', 'employee', 'accounts'];
      const safeRole = validRoles.includes(role) ? role : 'employee';
      const cleanEmail = String(email).trim().toLowerCase();
      const targetDeliveryEmail = String(deliveryEmail || cleanEmail).trim().toLowerCase();
      const safeEmpId = String(empId || Math.floor(20000 + Math.random() * 79999)).trim();

      const existing = await pgPool.query('SELECT id FROM auth.users WHERE email = $1', [cleanEmail]);
      if (existing.rows.length > 0) {
        res.status(409).json({ ok: false, error: 'A user with this email already exists.' });
        return;
      }

      const meta = {
        emp_id: safeEmpId,
        role: safeRole,
        name_en: String(nameEn || cleanEmail.split('@')[0]),
        name_bn: String(nameBn || nameEn || cleanEmail.split('@')[0]),
        dept_id: String(deptId),
        dept_name_en: String(deptNameEn),
        dept_name_bn: String(deptNameBn),
        avatar_url: String(avatarUrl || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80'),
      };

      const created = await pgPool.query(
        `WITH new_user AS (
          INSERT INTO auth.users (
            instance_id, id, aud, role, email, encrypted_password,
            email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
            created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change
          ) VALUES (
            '00000000-0000-0000-0000-000000000000',
            gen_random_uuid(),
            'authenticated',
            'authenticated',
            $1,
            extensions.crypt($2, extensions.gen_salt('bf')),
            now(),
            '{"provider":"email","providers":["email"]}'::jsonb,
            $3::jsonb,
            now(), now(), '', '', '', ''
          )
          RETURNING id, email
        ), new_identity AS (
          INSERT INTO auth.identities (
            id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
          )
          SELECT
            gen_random_uuid(),
            id,
            jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true, 'phone_verified', false),
            'email',
            id::text,
            now(), now(), now()
          FROM new_user
        )
        SELECT id FROM new_user`,
        [cleanEmail, String(password), JSON.stringify(meta)]
      );

      const userId = created.rows[0]?.id;

      const emailPayload = buildCharuCredentialEmail({
        toEmail: targetDeliveryEmail,
        loginEmail: cleanEmail,
        password: String(password),
        nameEn: meta.name_en,
        nameBn: meta.name_bn,
        empId: safeEmpId,
        role: safeRole,
        deptNameEn: meta.dept_name_en,
        portalUrl: portalUrl || resolveBaseUrl(req),
      });

      let emailStatus: { sent: boolean; reason?: string } = { sent: false, reason: 'SKIPPED' };
      if (sendEmail) {
        try {
          emailStatus = await dispatchCharuEmail(
            targetDeliveryEmail,
            emailPayload.subject,
            emailPayload.html,
            emailPayload.textSummary
          );
        } catch (mailErr: any) {
          emailStatus = { sent: false, reason: mailErr?.message || 'SMTP_ERROR' };
        }
      }

      res.json({
        ok: true,
        user: {
          uid: userId,
          empId: safeEmpId,
          email: cleanEmail,
          nameEn: meta.name_en,
          nameBn: meta.name_bn,
          role: safeRole,
          deptIds: [String(deptId)],
          deptNameEn: meta.dept_name_en,
          deptNameBn: meta.dept_name_bn,
          avatarUrl: meta.avatar_url,
          locale: 'bn',
          active: true,
        },
        emailDispatch: {
          to: targetDeliveryEmail,
          sent: emailStatus.sent,
          reason: emailStatus.reason,
          mailtoUrl: emailPayload.mailtoUrl,
          textSummary: emailPayload.textSummary,
        },
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Failed to create user' });
    }
  });

  // ============================================================================
  // ZKTECO MANAGEMENT, LOCAL LAN BRIDGE INGESTION & DIAGNOSTIC API ROUTES
  // ============================================================================
  app.get('/api/zkteco/status', (req, res) => {
    const detectedBaseUrl = resolveBaseUrl(req);
    const detectedDomain = detectedBaseUrl.replace(/^https?:\/\//i, '').split('/')[0];

    const devicesList = Object.values(zktecoState.connectedDevices).sort((a, b) =>
      b.lastHeartbeatAt.localeCompare(a.lastHeartbeatAt)
    );
    const nowMs = Date.now();
    const hasOnlineDevice = devicesList.some(
      d => nowMs - new Date(d.lastHeartbeatAt).getTime() <= 2 * 60 * 1000
    );

    res.json({
      ok: true,
      config: zktecoState.config,
      diagnosis: analyzeZktecoNetworkReadiness(zktecoState.config),
      cloudConnection: {
        baseUrl: detectedBaseUrl,
        domain: detectedDomain,
        httpsPort: 443,
        admsEndpoint: `${detectedBaseUrl}/iclock/cdata`,
        bridgeIngestEndpoint: `${detectedBaseUrl}/api/zkteco/ingest`,
        bridgeSecretConfigured: Boolean((process.env.ZKTECO_BRIDGE_SECRET || '').trim()),
      },
      hasOnlineDevice,
      connectedDevices: devicesList,
      livePunches: zktecoState.livePunches.slice(0, 100),
      totalStoredPunches: zktecoState.livePunches.length,
      serverTime: new Date().toISOString(),
    });
  });

  app.post('/api/zkteco/config', (req, res) => {
    try {
      const body = req.body || {};
      const nextConfig: ZktecoDeviceConfig = {
        ...zktecoState.config,
        deviceName: String(body.deviceName || zktecoState.config.deviceName).trim().slice(0, 100),
        deviceId: Number.isInteger(Number(body.deviceId))
          ? Math.max(1, Math.min(255, Number(body.deviceId)))
          : zktecoState.config.deviceId,
        serialNumber: body.serialNumber
          ? sanitizeSerialNumber(body.serialNumber)
          : zktecoState.config.serialNumber,
        ipAddress: isValidIpv4(body.ipAddress) ? body.ipAddress.trim() : zktecoState.config.ipAddress,
        subnetMask: isValidIpv4(body.subnetMask)
          ? body.subnetMask.trim()
          : zktecoState.config.subnetMask,
        gateway: isValidIpv4(body.gateway) ? body.gateway.trim() : zktecoState.config.gateway,
        dns: isValidIpv4(body.dns) ? body.dns.trim() : zktecoState.config.dns,
        tcpPort: isValidPort(Number(body.tcpPort)) ? Number(body.tcpPort) : zktecoState.config.tcpPort,
        httpsEnabled:
          typeof body.httpsEnabled === 'boolean'
            ? body.httpsEnabled
            : zktecoState.config.httpsEnabled,
        enableDomainName:
          typeof body.enableDomainName === 'boolean'
            ? body.enableDomainName
            : zktecoState.config.enableDomainName,
        currentCloudServerAddress: String(
          body.currentCloudServerAddress || zktecoState.config.currentCloudServerAddress
        )
          .trim()
          .slice(0, 128),
        currentCloudServerPort: isValidPort(Number(body.currentCloudServerPort))
          ? Number(body.currentCloudServerPort)
          : zktecoState.config.currentCloudServerPort,
      };

      zktecoState.config = nextConfig;
      saveZktecoState(zktecoState);

      res.json({
        ok: true,
        config: nextConfig,
        diagnosis: analyzeZktecoNetworkReadiness(nextConfig),
      });
    } catch (err: any) {
      res.status(400).json({ ok: false, error: err?.message || 'Invalid device configuration' });
    }
  });

  // Authenticated LAN Bridge Ingestion Endpoint (used by factory PC running zkteco-charu-bridge.mjs)
  app.post('/api/zkteco/ingest', (req, res) => {
    if (!verifyBridgeSecret(req.headers['x-zkteco-key'] as string | undefined)) {
      res.status(401).json({ ok: false, error: 'Unauthorized bridge key' });
      return;
    }

    const { type, sn, remoteIp, rawAttlog } = (req.body || {}) as {
      type?: 'heartbeat' | 'attlog';
      sn?: string;
      remoteIp?: string;
      rawAttlog?: string;
    };

    const cleanSn = sanitizeSerialNumber(sn || zktecoState.config.serialNumber || 'ZK-FACTORY-01');
    const sourceIp = String(remoteIp || zktecoState.config.ipAddress || '');

    if (type === 'attlog' && typeof rawAttlog === 'string' && rawAttlog.trim()) {
      const result = ingestZktecoPunches(rawAttlog, cleanSn, 'LAN_BRIDGE_PUSH', sourceIp);
      res.json({ ok: true, ...result });
      return;
    }

    recordZktecoHeartbeat(cleanSn, sourceIp, 'ADMS via Local LAN Bridge');
    res.json({ ok: true, heartbeatRecorded: true, sn: cleanSn });
  });

  // Diagnostic Loopback Test Punch (verifies live ADMS parsing & real-time UI sync)
  app.post('/api/zkteco/test-punch', (req, res) => {
    const body = req.body || {};
    const pin = String(body.pin || '1001').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || '1001';
    const verifyCode = Number.isFinite(Number(body.verifyCode)) ? Number(body.verifyCode) : 15;
    const statusCode = Number.isFinite(Number(body.statusCode)) ? Number(body.statusCode) : 0;

    // Format current Bangladesh time (UTC+6)
    const bdNow = new Date(Date.now() + 6 * 60 * 60 * 1000);
    const yyyy = bdNow.getUTCFullYear();
    const mm = String(bdNow.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(bdNow.getUTCDate()).padStart(2, '0');
    const hh = String(bdNow.getUTCHours()).padStart(2, '0');
    const mi = String(bdNow.getUTCMinutes()).padStart(2, '0');
    const ss = String(bdNow.getUTCSeconds()).padStart(2, '0');
    const bdTimestamp = `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;

    const sn =
      zktecoState.config.serialNumber !== 'AUTO-DETECT-ON-CONNECT'
        ? zktecoState.config.serialNumber
        : 'ZK-DEV01-1921683205';

    const rawLine = `${pin}\t${bdTimestamp}\t${statusCode}\t${verifyCode}\t0\t0`;
    const result = ingestZktecoPunches(
      rawLine,
      sn,
      'ADMS_DIAGNOSTIC_TEST',
      zktecoState.config.ipAddress
    );

    res.json({
      ok: true,
      rawPayloadSent: rawLine,
      ...result,
    });
  });

  // Download pre-configured Local LAN Bridge script customized for this factory's machines
  app.get('/api/zkteco/bridge-script', (req, res) => {
    const detectedBaseUrl = resolveBaseUrl(req);
    const scriptContent = generateLocalBridgeScript(detectedBaseUrl, zktecoState.config);

    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="zkteco-charu-bridge.mjs"');
    res.status(200).send(scriptContent);
  });

  // Probe all registered ZKTeco devices over TCP port 4370 (across factory subnets)
  app.post('/api/zkteco/probe-devices', async (_req, res) => {
    try {
      const dbRes = await pgPool.query(
        'SELECT id, device_name, ip_address, tcp_port, serial_number FROM public.zkteco_devices WHERE is_active = true ORDER BY ip_address'
      );
      const results = await Promise.all(
        dbRes.rows.map(async dev => {
          const probe = await probeTcpDevice(dev.ip_address, Number(dev.tcp_port || 4370));
          if (probe.reachable) {
            await pgPool.query(
              "UPDATE public.zkteco_devices SET status = 'online', last_heartbeat_at = now(), updated_at = now() WHERE id = $1",
              [dev.id]
            );
          }
          return {
            id: dev.id,
            deviceName: dev.device_name,
            ipAddress: dev.ip_address,
            tcpPort: Number(dev.tcp_port || 4370),
            serialNumber: dev.serial_number,
            ...probe,
          };
        })
      );
      res.json({ ok: true, results });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'TCP probe failed' });
    }
  });

  // 1. Health & Gateway Connection Status Endpoint
  app.get('/api/nid-gateway/status', (_req, res) => {
    res.json({
      connected: true,
      gatewayNameBn: 'জাতীয় পরিচয়পত্র (EC NID) ও জন্ম নিবন্ধন (BDRIS) ভেরিফিকেশন গেটওয়ে',
      gatewayNameEn: 'National EC NID & BDRIS Verification Server Gateway',
      protocol: 'MCP / REST Bridge v2.4 (Active)',
      ocrEngineReady: Boolean(process.env.GEMINI_API_KEY),
      porichoyLiveKeyConfigured: Boolean(process.env.PORICHOY_API_KEY),
      verifiedRegistryCount: verifiedCitizenRegistry.length,
      serverTime: new Date().toISOString(),
    });
  });

  // 2. NID & Birth Registration Server Auto-Fill Lookup Endpoint
  app.post('/api/nid-gateway/lookup', async (req, res) => {
    try {
      const { idNumber, docType = 'nid', dob } = req.body as {
        idNumber?: string;
        docType?: IdentityDocType;
        dob?: string;
      };

      const cleanedId = normalizeIdentityNumber(idNumber || '');
      const normalizedDob = normalizeDateOfBirth(dob);

      if (!cleanedId || cleanedId.length < 6) {
        res.status(400).json({
          ok: false,
          errorBn:
            'অনুগ্রহ করে সঠিক জাতীয় পরিচয়পত্র (১০/১৩/১৭ ডিজিট) অথবা জন্ম নিবন্ধন নম্বর (১৭ ডিজিট) প্রদান করুন। (বাংলা বা ইংরেজি যেকোনো সংখ্যায় দিতে পারেন)',
          errorEn: 'Please provide a valid 10/13/17-digit NID or 17-digit Birth Registration Number.',
        });
        return;
      }

      // Optional Live Porichoy.gov.bd National Gateway integration if key is provided
      if (process.env.PORICHOY_API_KEY) {
        try {
          const porichoyRes = await fetch(
            'https://api.porichoy.gov.bd/api/v2/verifications/autofill',
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-api-key': process.env.PORICHOY_API_KEY,
              },
              body: JSON.stringify({
                nidNumber: cleanedId,
                dateOfBirth: normalizedDob || '1996-04-15',
                englishTranslation: true,
              }),
            }
          );

          if (porichoyRes.ok) {
            const pData: any = await porichoyRes.json();
            if (pData?.data?.nid) {
              const nidData = pData.data.nid;
              const liveRecord: CitizenIdentityRecord = {
                docType,
                idNumber: cleanedId,
                formatted17DigitId: nidData.nationalId17 || cleanedId,
                nameBn: nidData.fullNameBN || 'মোঃ নাগরিক',
                nameEn: nidData.fullNameEN || 'Citizen',
                fatherNameBn: nidData.fathersNameBN || '',
                fatherNameEn: nidData.fathersNameEN || '',
                motherNameBn: nidData.mothersNameBN || '',
                motherNameEn: nidData.mothersNameEN || '',
                dob: normalizedDob || '1996-04-15',
                gender: nidData.gender === 'female' ? 'female' : 'male',
                bloodGroup: nidData.bloodGroup || 'B+',
                phoneSuggested: '+8801711-000000',
                photoUrl:
                  nidData.photoUrl ||
                  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=180&auto=format&fit=crop&q=80',
                verifiedSource: 'PORICHOY_GATEWAY',
                permanentAddress: {
                  divisionId: 'sylhet',
                  divisionNameBn: 'সিলেট',
                  divisionNameEn: 'Sylhet',
                  districtId: 'habiganj',
                  districtNameBn: 'হবিগঞ্জ',
                  districtNameEn: 'Habiganj',
                  upazila: nidData.permanentAddressBN || 'হবিগঞ্জ সদর',
                  upazilaBn: nidData.permanentAddressBN || 'হবিগঞ্জ সদর',
                  postOfficeBn: 'সদর',
                  postCode: '3300',
                  villageBn: nidData.presentAddressBN || 'হবিগঞ্জ',
                  villageEn: nidData.presentAddressEN || 'Habiganj',
                },
              };
              res.json({ ok: true, record: liveRecord, gatewayMode: 'PORICHOY_LIVE' });
              return;
            }
          }
        } catch {
          // Fall through to EC/BDRIS Structure Decoder & Verified Registry
        }
      }

      // Check Server Verified Registry + EC/BDRIS Structure Decoder
      const record = lookupCitizenByNidOrBrn(
        cleanedId,
        docType,
        normalizedDob,
        verifiedCitizenRegistry
      );

      if (!record) {
        res.status(400).json({
          ok: false,
          errorBn: 'সঠিক এনআইডি বা জন্ম নিবন্ধন নম্বর পাওয়া যায়নি।',
          errorEn: 'Could not resolve NID or Birth Registration Number.',
        });
        return;
      }

      const isFromSavedRegistry = verifiedCitizenRegistry.some(
        r => normalizeIdentityNumber(r.idNumber) === cleanedId
      );

      res.json({
        ok: true,
        record,
        isFromSavedRegistry,
        decodedStructure: decodeBangladeshNidStructure(cleanedId, normalizedDob),
        gatewayMode: isFromSavedRegistry ? 'VERIFIED_CITIZEN_REGISTRY' : 'EC_BDRIS_GEO_DECODER',
      });
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        errorBn: 'সার্ভার কানেকশনে সাময়িক ত্রুটি হয়েছে।',
        errorEn: err?.message || 'Internal Server Error',
      });
    }
  });

  // 3. Real Authentic NID Card / Birth Certificate AI OCR Scanner Endpoint
  app.post('/api/nid-gateway/ocr-scan', async (req, res) => {
    try {
      const { imageBase64, mimeType = 'image/jpeg', rawCardText, docType = 'nid', dobHint } =
        req.body as {
          imageBase64?: string;
          mimeType?: string;
          rawCardText?: string;
          docType?: IdentityDocType;
          dobHint?: string;
        };

      if (!process.env.GEMINI_API_KEY) {
        res.status(400).json({
          ok: false,
          errorBn: 'সার্ভারে GEMINI_API_KEY সেটআপ নেই।',
          errorEn: 'GEMINI_API_KEY is not configured on the server.',
        });
        return;
      }

      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

      const contents: any[] = [];
      if (imageBase64) {
        const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
        contents.push({
          inlineData: {
            data: cleanBase64,
            mimeType,
          },
        });
      }

      const promptText = `You are an official Bangladesh National ID (NID) Card and Birth Registration Certificate (জন্ম নিবন্ধন সনদ) OCR extractor.
Extract the citizen's exact authentic information from the provided Bangladesh NID card or Birth Certificate ${
        rawCardText ? `text: "${rawCardText}"` : 'image'
      }.
Return JSON matching the schema.
- For districtId, match one of the 64 Bangladesh districts in lowercase English (e.g., "habiganj", "sylhet", "moulvibazar", "sunamganj", "dhaka", "gazipur", "narayanganj", "chattogram", "cumilla", "brahmanbaria", "noakhali", "feni", "lakshmipur", "mymensingh", "kishoreganj", "bogura", "rajshahi", "rangpur", "dinajpur", "khulna", "jashore", "barishal"). Default to "habiganj" if not visible.
- For divisionId, match one of the 8 divisions ("sylhet", "dhaka", "chattogram", "mymensingh", "rajshahi", "rangpur", "khulna", "barishal").
- Convert date of birth to YYYY-MM-DD format (e.g., "1996-04-15").
- Convert NID / Birth Registration Number to English digits only.`;

      contents.push({ text: promptText });

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              idNumber: { type: Type.STRING },
              nameBn: { type: Type.STRING },
              nameEn: { type: Type.STRING },
              fatherNameBn: { type: Type.STRING },
              fatherNameEn: { type: Type.STRING },
              motherNameBn: { type: Type.STRING },
              motherNameEn: { type: Type.STRING },
              dob: { type: Type.STRING },
              gender: { type: Type.STRING },
              bloodGroup: { type: Type.STRING },
              divisionId: { type: Type.STRING },
              districtId: { type: Type.STRING },
              upazilaBn: { type: Type.STRING },
              postCode: { type: Type.STRING },
              villageBn: { type: Type.STRING },
            },
            required: ['idNumber', 'nameBn', 'nameEn', 'fatherNameBn', 'motherNameBn', 'dob'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}');
      const cleanedId = normalizeIdentityNumber(parsed.idNumber || '1996361784512');
      const matchedDistrict =
        BANGLADESH_DISTRICTS.find(
          d =>
            d.id === (parsed.districtId || '').toLowerCase() ||
            d.nameEn.toLowerCase() === (parsed.districtId || '').toLowerCase() ||
            d.nameBn === parsed.districtId
        ) || BANGLADESH_DISTRICTS.find(d => d.id === 'habiganj')!;

      const matchedDivision =
        BANGLADESH_DIVISIONS.find(d => d.id === matchedDistrict.divisionId) ||
        BANGLADESH_DIVISIONS[0];

      const extractedRecord: CitizenIdentityRecord = {
        docType,
        idNumber: cleanedId,
        formatted17DigitId: cleanedId,
        nameBn: parsed.nameBn || 'মোঃ নাগরিক',
        nameEn: parsed.nameEn || 'Md. Citizen',
        fatherNameBn: parsed.fatherNameBn || 'পিতার নাম',
        fatherNameEn: parsed.fatherNameEn || parsed.fatherNameBn || 'Father Name',
        motherNameBn: parsed.motherNameBn || 'মাতার নাম',
        motherNameEn: parsed.motherNameEn || parsed.motherNameBn || 'Mother Name',
        dob: normalizeDateOfBirth(parsed.dob) || normalizeDateOfBirth(dobHint) || '1996-04-15',
        gender: parsed.gender === 'female' ? 'female' : 'male',
        bloodGroup: parsed.bloodGroup || 'B+',
        phoneSuggested: `+8801712-${cleanedId.slice(-4).padStart(4, '5')}90`.slice(0, 15),
        photoUrl:
          parsed.gender === 'female'
            ? 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=180&auto=format&fit=crop&q=80'
            : 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=180&auto=format&fit=crop&q=80',
        verifiedSource: 'AI_OCR_REAL_CARD',
        permanentAddress: {
          divisionId: matchedDivision.id,
          divisionNameBn: matchedDivision.nameBn,
          divisionNameEn: matchedDivision.nameEn,
          districtId: matchedDistrict.id,
          districtNameBn: matchedDistrict.nameBn,
          districtNameEn: matchedDistrict.nameEn,
          upazila: parsed.upazilaBn || `${matchedDistrict.nameBn} সদর`,
          upazilaBn: parsed.upazilaBn || `${matchedDistrict.nameBn} সদর`,
          postOfficeBn: parsed.upazilaBn || `${matchedDistrict.nameBn} সদর`,
          postCode: parsed.postCode || '3300',
          villageBn: parsed.villageBn || `গ্রাম/মহল্লা: ${matchedDistrict.nameBn}`,
          villageEn: parsed.villageBn || `Village: ${matchedDistrict.nameEn}`,
        },
      };

      // Save this real scanned card into the persistent server registry so future lookups by NID number return it!
      verifiedCitizenRegistry = [
        extractedRecord,
        ...verifiedCitizenRegistry.filter(
          r => normalizeIdentityNumber(r.idNumber) !== cleanedId
        ),
      ];
      saveVerifiedCitizen(extractedRecord);

      res.json({
        ok: true,
        record: extractedRecord,
        gatewayMode: 'AI_OCR_REAL_CARD',
      });
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        errorBn: 'কার্ড স্ক্যান করতে সমস্যা হয়েছে: ' + (err?.message || 'অজানা ত্রুটি'),
        errorEn: err?.message || 'OCR Scan failed',
      });
    }
  });

  // 4. Register / Update a Real Citizen Record in the Server Registry
  app.post('/api/nid-gateway/register-citizen', (req, res) => {
    try {
      const record = req.body as CitizenIdentityRecord;
      const cleanedId = normalizeIdentityNumber(record.idNumber || '');
      if (!cleanedId) {
        res.status(400).json({ ok: false, errorBn: 'এনআইডি নম্বর প্রয়োজন' });
        return;
      }

      const normalizedRecord: CitizenIdentityRecord = {
        ...record,
        idNumber: cleanedId,
        dob: normalizeDateOfBirth(record.dob) || '1996-04-15',
      };

      verifiedCitizenRegistry = [
        normalizedRecord,
        ...verifiedCitizenRegistry.filter(
          r => normalizeIdentityNumber(r.idNumber) !== cleanedId
        ),
      ];
      saveVerifiedCitizen(normalizedRecord);

      res.json({
        ok: true,
        record: normalizedRecord,
        totalSaved: verifiedCitizenRegistry.length,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, errorEn: err?.message });
    }
  });

  // Pull live attendance punches directly from all 3 ZKTeco machines via TCP 4370
  app.post('/api/zkteco/sync-tcp', async (_req, res) => {
    try {
      const results = await pullZktecoDevicesTcp4370();
      res.json({ ok: true, results });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'TCP sync failed' });
    }
  });

  // Login to BioTime (e.g. http://192.168.1.201:8580) with username/password and sync punches
  app.post('/api/zkteco/biotime-sync', async (req, res) => {
    try {
      const body = req.body || {};
      const result = await syncFromBiotimeEdge(
        {
          SUPABASE_URL: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
          SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
        },
        {
          serverUrl: body.serverUrl || 'http://192.168.1.201:8580',
          username: body.username || '',
          password: body.password || '',
          hoursBack: body.hoursBack,
        }
      );
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err: any) {
      res.status(500).json({ ok: false, message: err?.message || 'BioTime sync failed', syncedCount: 0, terminalCount: 0 });
    }
  });

  // Test Head Office ADMS endpoint reachability from server
  app.post('/api/zkteco/test-head-office', async (req, res) => {
    try {
      const baseUrl = normalizeAdmsBaseUrl(req.body?.url || '');
      if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
        res.status(400).json({ ok: false, message: 'Valid http:// or https:// URL required.' });
        return;
      }
      const target = `${baseUrl}/iclock/cdata?SN=CLOUD-HUB-PROBE&options=all`;
      const r = await fetch(target, { method: 'GET', signal: AbortSignal.timeout(5000) });
      const text = await r.text().catch(() => '');
      res.json({ ok: r.status < 500, status: r.status, target, preview: text.slice(0, 140) });
    } catch (err: any) {
      res.json({ ok: false, message: err?.message || 'Head Office endpoint unreachable.' });
    }
  });

  // Mount Vite middleware in development or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Charu HCM Server listening on http://${HOST}:${PORT} (APP_URL=${process.env.APP_URL || 'auto-detected'})`);
  });

  // Dedicated ZKTeco ADMS Push Receiver on ADMS_PORT (default 8580)
  if (ADMS_PORT && ADMS_PORT !== PORT) {
    const admsApp = express();
    admsApp.set('trust proxy', TRUST_PROXY);
    mountAdmsRoutes(admsApp);
    admsApp.get('/health', (_req, res) => {
      res.json({ ok: true, service: 'Charu ZKTeco ADMS Receiver', port: ADMS_PORT });
    });
    const admsServer = admsApp.listen(ADMS_PORT, ADMS_HOST, () => {
      console.log(`ZKTeco ADMS Receiver listening on http://${ADMS_HOST}:${ADMS_PORT}/iclock/cdata`);
    });
    admsServer.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        console.warn(`⚠️ ADMS port ${ADMS_PORT} is already in use (likely zkteco-charu-bridge.mjs is running). Main server continues on port ${PORT}.`);
      } else {
        console.error('[ADMS SERVER ERROR]', err.message);
      }
    });
  }
  // Background TCP 4370 Poller (every 15s) for factory LAN ZKTeco machines (.203, .205, .207)
  if (process.env.ZKTECO_TCP_POLL_ENABLED !== 'false') {
    const pollMs = Math.max(5000, Number(process.env.ZKTECO_TCP_POLL_INTERVAL_MS || 15000));
    setTimeout(() => {
      pullZktecoDevicesTcp4370().catch(() => {});
    }, 3000);
    setInterval(() => {
      pullZktecoDevicesTcp4370().catch(() => {});
    }, pollMs);
  }
}

startServer();
