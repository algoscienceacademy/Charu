/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pure ZKTeco Biometric ADMS Push Protocol & Network Readiness Logic
 * Configured from the user's real ZKTeco machine hardware photos:
 * - Ethernet IPv4: 192.168.3.205 / Subnet: 255.255.255.0 / Gateway: 192.168.3.1 / DNS: 8.8.8.8
 * - PC Connection: Device ID = 1, TCP COMM Port = 4370, HTTPS = OFF (toggle ON for Cloud ADMS)
 * - Serial Comm: No Using, Baudrate = 115200
 * - Cloud Server Settings: Server Mode = ADMS, Enable Domain Name = OFF, Server Address = 192.168.1.201, Server Port = 8580
 */

export interface ZktecoDeviceConfig {
  deviceName: string;
  deviceId: number;
  serialNumber: string;
  ipAddress: string;
  subnetMask: string;
  gateway: string;
  dns: string;
  tcpPort: number;
  httpsEnabled: boolean;
  serialPort: string;
  baudrate: number;
  serverMode: 'ADMS' | 'TCP';
  enableDomainName: boolean;
  currentCloudServerAddress: string;
  currentCloudServerPort: number;
  timezoneOffsetHours: number;
  headOfficeAdmsEnabled?: boolean;
  headOfficeAdmsUrl?: string;
  headOfficeAdmsLocation?: string;
}

export interface ZktecoLivePunch {
  id: string;
  sn: string;
  pin: string; // User ID / Device Code on ZKTeco machine
  punchTime: string; // YYYY-MM-DD HH:mm:ss
  dateKey: string; // YYYY-MM-DD
  timeHHMM: string; // HH:mm
  statusCode: number;
  statusLabelEn: string;
  statusLabelBn: string;
  verifyCode: number;
  verifyLabelEn: string;
  verifyLabelBn: string;
  workCode: string;
  source: 'ADMS_CLOUD_PUSH' | 'LAN_BRIDGE_PUSH' | 'ADMS_DIAGNOSTIC_TEST';
  receivedAt: string;
}

export interface ZktecoConnectedDevice {
  sn: string;
  remoteIp: string;
  lastHeartbeatAt: string;
  firstSeenAt: string;
  totalPunchesReceived: number;
  protocol: string;
  firmwareInfo?: string;
}

export interface ZktecoNetworkDiagnosis {
  deviceSubnetPrefix: string;
  configuredServerSubnetPrefix: string;
  hasSubnetMismatch: boolean;
  hasInternetDns: boolean;
  supportsAdmsCloudPush: boolean;
  summaryBn: string;
  summaryEn: string;
  recommendedActionBn: string;
  recommendedActionEn: string;
}

export const DEFAULT_USER_ZKTECO_CONFIG: ZktecoDeviceConfig = {
  deviceName: 'Charu Ceramic Factory Main Gate (ZKTeco ADMS)',
  deviceId: 1,
  serialNumber: 'AUTO-DETECT-ON-CONNECT',
  ipAddress: '192.168.3.205',
  subnetMask: '255.255.255.0',
  gateway: '192.168.3.1',
  dns: '8.8.8.8',
  tcpPort: 4370,
  httpsEnabled: true,
  serialPort: 'No Using',
  baudrate: 115200,
  serverMode: 'ADMS',
  enableDomainName: true,
  currentCloudServerAddress: '192.168.1.201',
  currentCloudServerPort: 443,
  timezoneOffsetHours: 6, // Asia/Dhaka (UTC+6)
  headOfficeAdmsEnabled: true,
  headOfficeAdmsUrl: 'http://192.168.1.201:8580',
  headOfficeAdmsLocation: 'Head Office — BioTime ADMS Server',
};

const IPV4_REGEX =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function isValidIpv4(ip: string): boolean {
  return IPV4_REGEX.test((ip || '').trim());
}

export function isValidPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function sanitizeSerialNumber(raw: unknown): string {
  const str = String(raw || '').trim();
  const cleaned = str.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return cleaned || 'ZK-UNKNOWN';
}

const VERIFY_MODE_MAP: Record<number, { en: string; bn: string }> = {
  0: { en: 'Password', bn: 'পাসওয়ার্ড' },
  1: { en: 'Fingerprint', bn: 'ফিঙ্গারপ্রিন্ট' },
  2: { en: 'RFID Card', bn: 'কার্ড পাঞ্চ' },
  3: { en: 'Password', bn: 'পাসওয়ার্ড' },
  4: { en: 'RFID Card', bn: 'আরএফআইডি কার্ড' },
  15: { en: 'Face Recognition', bn: 'ফেস রিকগনিশন' },
  25: { en: 'Palm Vein', bn: 'পাম ভেইন' },
};

const PUNCH_STATUS_MAP: Record<number, { en: string; bn: string }> = {
  0: { en: 'Check-In', bn: 'প্রবেশ (Check-In)' },
  1: { en: 'Check-Out', bn: 'প্রস্থান (Check-Out)' },
  2: { en: 'Break-Out', bn: 'বিরতি প্রস্থান' },
  3: { en: 'Break-In', bn: 'বিরতি প্রবেশ' },
  4: { en: 'OT-In', bn: 'ওভারটাইম শুরু' },
  5: { en: 'OT-Out', bn: 'ওভারটাইম শেষ' },
};

/**
 * Parses official ZKTeco ADMS HTTP Push `table=ATTLOG` payloads.
 * Typical raw line format sent by ZKTeco devices:
 *   1001\t2026-11-23 08:04:15\t0\t15\t0\t0
 *   PIN \t Timestamp \t Status \t VerifyMode \t WorkCode \t Reserved
 */
export function parseAdmsAttlogPayload(
  rawBody: string,
  deviceSn: string,
  source: ZktecoLivePunch['source'] = 'ADMS_CLOUD_PUSH',
  receivedAtIso: string = new Date().toISOString()
): ZktecoLivePunch[] {
  if (!rawBody || typeof rawBody !== 'string') return [];

  const cleanSn = sanitizeSerialNumber(deviceSn);
  const lines = rawBody
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .slice(0, 2000); // Bound maximum records per batch for safety

  const punches: ZktecoLivePunch[] = [];

  for (const line of lines) {
    // Support tab-separated (standard ADMS), comma-separated (bridge fallback), or space-separated firmware variants
    let parts: string[];
    if (line.includes('\t')) {
      parts = line.split('\t');
    } else if (line.includes(',')) {
      parts = line.split(',');
    } else {
      const wsMatch = line.match(
        /^([A-Za-z0-9_-]+)\s+(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?)(?:\s+(\S+))?(?:\s+(\S+))?(?:\s+(\S+))?/
      );
      if (!wsMatch) continue;
      parts = [wsMatch[1], wsMatch[2], wsMatch[3] || '0', wsMatch[4] || '1', wsMatch[5] || '0'];
    }
    if (parts.length < 2) continue;

    const pin = parts[0].trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
    const rawTime = parts[1].trim();

    // Validate YYYY-MM-DD HH:mm:ss (or YYYY-MM-DDTHH:mm:ss)
    const timeMatch = rawTime.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2})?/);
    if (!pin || !timeMatch) continue;

    const dateKey = timeMatch[1];
    const timeHHMM = timeMatch[2];
    const normalizedPunchTime = rawTime.replace('T', ' ').slice(0, 19);

    const statusCode = Number.isFinite(Number(parts[2])) ? Number(parts[2]) : 0;
    const verifyCode = Number.isFinite(Number(parts[3])) ? Number(parts[3]) : 1;
    const workCode = (parts[4] || '0').trim().slice(0, 16);

    const statusMeta = PUNCH_STATUS_MAP[statusCode] || PUNCH_STATUS_MAP[0];
    const verifyMeta = VERIFY_MODE_MAP[verifyCode] || { en: 'Biometric', bn: 'বায়োমেট্রিক' };

    punches.push({
      id: `zk-${cleanSn}-${pin}-${normalizedPunchTime.replace(/[^0-9]/g, '')}`,
      sn: cleanSn,
      pin,
      punchTime: normalizedPunchTime,
      dateKey,
      timeHHMM,
      statusCode,
      statusLabelEn: statusMeta.en,
      statusLabelBn: statusMeta.bn,
      verifyCode,
      verifyLabelEn: verifyMeta.en,
      verifyLabelBn: verifyMeta.bn,
      workCode,
      source,
      receivedAt: receivedAtIso,
    });
  }

  return punches;
}

/**
 * Generates the official ZKTeco ADMS `GET /iclock/cdata?SN=...&options=all` handshake response.
 * Instructs the ZKTeco machine to push Attendance Logs in real time (`Realtime=1`) in Bangladesh Time (`TimeZone=6`).
 */
export function buildAdmsHandshakeResponse(
  sn: string,
  attlogStamp: string = '0',
  timezoneOffsetHours: number = 6
): string {
  const cleanSn = sanitizeSerialNumber(sn);
  const safeStamp = String(attlogStamp || '0').replace(/[^0-9]/g, '') || '0';
  const safeTz = Number.isFinite(timezoneOffsetHours) ? timezoneOffsetHours : 6;

  return [
    `GET OPTION FROM: ${cleanSn}`,
    `ATTLOGStamp=${safeStamp}`,
    `OPERLOGStamp=9999`,
    `ATTPHOTOStamp=None`,
    `ErrorDelay=30`,
    `Delay=10`,
    `TransTimes=00:00;14:05`,
    `TransInterval=1`,
    `TransFlag=TransData AttLog\tOpLog`,
    `TimeZone=${safeTz}`,
    `Realtime=1`,
    `Encrypt=None`,
  ].join('\n');
}

/**
 * Analyzes the user's ZKTeco hardware network settings to detect subnet mismatches & cloud readiness.
 */
export function analyzeZktecoNetworkReadiness(
  config: ZktecoDeviceConfig
): ZktecoNetworkDiagnosis {
  const ipParts = config.ipAddress.split('.');
  const srvParts = config.currentCloudServerAddress.split('.');

  const deviceSubnetPrefix = ipParts.length === 4 ? `${ipParts[0]}.${ipParts[1]}.${ipParts[2]}.x` : 'unknown';
  const configuredServerSubnetPrefix =
    isValidIpv4(config.currentCloudServerAddress) && srvParts.length === 4
      ? `${srvParts[0]}.${srvParts[1]}.${srvParts[2]}.x`
      : config.currentCloudServerAddress;

  const isLocalServerIp =
    config.currentCloudServerAddress.startsWith('192.168.') ||
    config.currentCloudServerAddress.startsWith('10.') ||
    config.currentCloudServerAddress.startsWith('172.');

  const hasSubnetMismatch =
    isLocalServerIp &&
    ipParts.length === 4 &&
    srvParts.length === 4 &&
    deviceSubnetPrefix !== configuredServerSubnetPrefix;

  const hasInternetDns = config.dns === '8.8.8.8' || config.dns === '1.1.1.1' || isValidIpv4(config.dns);
  const supportsAdmsCloudPush = config.serverMode === 'ADMS';

  if (hasSubnetMismatch) {
    return {
      deviceSubnetPrefix,
      configuredServerSubnetPrefix,
      hasSubnetMismatch: true,
      hasInternetDns,
      supportsAdmsCloudPush,
      summaryBn: `সাবনেট অমিল শনাক্ত হয়েছে: মেশিনের ইথারনেট IP (${config.ipAddress}) আছে ${deviceSubnetPrefix} নেটওয়ার্কে, কিন্তু Cloud Server Address দেওয়া আছে ${config.currentCloudServerAddress}:${config.currentCloudServerPort} (${configuredServerSubnetPrefix})।`,
      summaryEn: `Subnet mismatch detected: Machine Ethernet IP (${config.ipAddress}) is on ${deviceSubnetPrefix}, while Cloud Server Address points to ${config.currentCloudServerAddress}:${config.currentCloudServerPort} (${configuredServerSubnetPrefix}).`,
      recommendedActionBn:
        'আপনার মেশিনে ADMS এবং ইন্টারনেট DNS (8.8.8.8) চালু আছে। সরাসরি ক্লাউড কানেক্ট করতে মেশিনের Cloud Server Settings-এ "Enable Domain Name = ON", "HTTPS = ON", Server Address = এই অ্যাপের ডোমেইন, এবং Server Port = 443 দিন। অথবা ফ্যাক্টরি পিসিতে আমাদের লোকাল ব্রিজ স্ক্রিপ্ট চালান।',
      recommendedActionEn:
        'Your device already supports ADMS with DNS 8.8.8.8. For direct Cloud sync, turn ON "Enable Domain Name" and "HTTPS" on the device and enter this app domain on port 443—or run our 1-file Local LAN Bridge on any PC in 192.168.3.x.',
    };
  }

  return {
    deviceSubnetPrefix,
    configuredServerSubnetPrefix,
    hasSubnetMismatch: false,
    hasInternetDns,
    supportsAdmsCloudPush,
    summaryBn: `মেশিনটি ADMS ক্লাউড পুশ মোডে প্রস্তুত (${config.ipAddress}, Gateway ${config.gateway}, DNS ${config.dns})।`,
    summaryEn: `Device is ready for ADMS Cloud Push (${config.ipAddress}, Gateway ${config.gateway}, DNS ${config.dns}).`,
    recommendedActionBn:
      'মেশিনে ডোমেইন ও পোর্ট সেট করার ৩০ সেকেন্ডের মধ্যে হার্টবিট অটো-কানেক্ট হয়ে যাবে।',
    recommendedActionEn:
      'Once configured on the machine, the first heartbeat will auto-register within 30 seconds.',
  };
}

/**
 * Generates a standalone zero-dependency Node.js Local LAN Bridge (`zkteco-charu-bridge.mjs`)
 * for factory Windows PCs.
 * - Directly syncs punches to Supabase (`biometric_logs` & `attendance_logs`) with Shift A/B/Night/General & 5-min grace!
 * - Simultaneously mirrors/forwards ADMS traffic to the factory's internal ZKTeco server (e.g., http://192.168.1.201:80)
 *   so built-in ZKTeco employee/fingerprint synchronization across all 3 machines continues uninterrupted!
 */
export function generateLocalBridgeScript(
  cloudAppBaseUrl: string,
  config: ZktecoDeviceConfig,
  supabaseConfig?: { url?: string; anonKey?: string }
): string {
  const safeBaseUrl = (cloudAppBaseUrl || 'https://charuhr.pages.dev')
    .replace(/\/+$/, '');
  const sbUrl = (supabaseConfig?.url || 'https://xalokzyyktudlcruiqmi.supabase.co').replace(/\/+$/, '');
  const sbAnon = supabaseConfig?.anonKey || 'sb_publishable_SLP5jQhE39TLGcUDvu2Y2w_Bv0aETOT';
  const listenPort = config.currentCloudServerPort || 8580;

  return `#!/usr/bin/env node
/**
 * Charu Ceramic Industries Ltd — ZKTeco Direct LAN-to-Supabase ADMS Bridge
 * =========================================================================
 * Zero BioTime / Zero external dependencies. Pushes directly to Supabase!
 *   - Machine Ethernet IP   : ${config.ipAddress} (Subnet ${config.subnetMask}, Gateway ${config.gateway})
 *   - Local ADMS Listen     : Port ${listenPort} (HTTP, zero TLS issues)
 *   - Direct Cloud Sync     : Supabase (${sbUrl})
 *   - Cloudflare App URL    : ${safeBaseUrl}
 *
 * HOW TO RUN ON FACTORY WINDOWS/LINUX PC (Node.js v18+ required):
 *   1. Put this file (zkteco-charu-bridge.mjs) in a folder (or alongside .env).
 *   2. On ZKTeco machine -> Cloud Server Settings:
 *        Server Mode        : ADMS
 *        Enable Domain Name : OFF
 *        Server Address     : <THIS_PC_LOCAL_IP>
 *        Server Port        : ${listenPort}
 *   3. Double-click "start-charu-bridge.bat" OR run in terminal:
 *        node zkteco-charu-bridge.mjs
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

// Auto-load .env file in current directory if present (zero external dependencies)
try {
  const envFile = path.join(process.cwd(), '.env');
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf-8').split(/\\r?\\n/)) {
      const m = line.match(/^\\s*([A-Za-z_][A-Za-z0-9_]*)\\s*=\\s*(.*)\\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
      }
    }
  }
} catch {}

const LISTEN_PORT = Number(process.env.LOCAL_ADMS_PORT || ${listenPort});
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '${sbUrl}').replace(/\\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '${sbAnon}';
const UPSTREAM_ZK_URL = (process.env.UPSTREAM_ZK_URL ?? 'http://192.168.3.53:8580').replace(/\\/+$/, '');
const VERCEL_ADMS_URL = (process.env.VERCEL_ADMS_URL || process.env.CHARU_CLOUD_URL || '${safeBaseUrl}').replace(/\\/+$/, '');
const BRIDGE_SECRET = process.env.ZKTECO_BRIDGE_SECRET || '';

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function resolveShift(sched, dateKey, timeHHMM) {
  let shiftId = 'general', shiftStart = '08:00', shiftEnd = '17:00', breakMin = 60;
  const code = sched?.dailyRoster?.[dateKey]?.trim()?.toUpperCase();
  if (code === 'A' || code === 'SHIFT A') { shiftId = 'shiftA'; shiftStart = '06:00'; shiftEnd = '14:00'; breakMin = 0; }
  else if (code === 'B' || code === 'SHIFT B') { shiftId = 'shiftB'; shiftStart = '14:00'; shiftEnd = '22:00'; breakMin = 0; }
  else if (code === 'N' || code === 'NIGHT') { shiftId = 'night'; shiftStart = '22:00'; shiftEnd = '06:00'; breakMin = 0; }
  else if (code === 'G' || code === 'GEN' || code === 'GENERAL') { shiftId = 'general'; shiftStart = '08:00'; shiftEnd = '17:00'; breakMin = 60; }
  else {
    const pMin = toMinutes(timeHHMM);
    if (pMin >= 270 && pMin <= 420) { shiftId = 'shiftA'; shiftStart = '06:00'; shiftEnd = '14:00'; breakMin = 0; }
    else if (pMin >= 750 && pMin < 1140) { shiftId = 'shiftB'; shiftStart = '14:00'; shiftEnd = '22:00'; breakMin = 0; }
    else if (pMin >= 1230 || pMin < 240) { shiftId = 'night'; shiftStart = '22:00'; shiftEnd = '06:00'; breakMin = 0; }
  }
  const dayNames = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const dayCode = dayNames[new Date(dateKey + 'T00:00:00Z').getUTCDay()];
  const customStart = sched?.customShiftTimes?.[dateKey]?.start || sched?.recurringCustomShiftTimes?.byDay?.[dayCode]?.start || sched?.recurringCustomShiftTimes?.everyday?.start;
  const customEnd = sched?.customShiftTimes?.[dateKey]?.end || sched?.recurringCustomShiftTimes?.byDay?.[dayCode]?.end || sched?.recurringCustomShiftTimes?.everyday?.end;
  return { shiftId, shiftStart: customStart || shiftStart, shiftEnd: customEnd || shiftEnd, breakMin };
}

async function sbFetch(restPath, options = {}) {
  const res = await fetch(\`\${SUPABASE_URL}/rest/v1/\${restPath}\`, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: \`Bearer \${SUPABASE_KEY}\`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  return res;
}

async function syncRawAttlogToSupabase(rawBody, sn) {
  const lines = String(rawBody || '').split(/\\r?\\n/).map(l => l.trim()).filter(Boolean);
  let savedCount = 0;

  for (const line of lines) {
    const parts = line.split(/\\t|\\s{2,}/);
    if (parts.length < 2) continue;
    const pin = String(parts[0]).trim();
    const rawTime = String(parts[1]).trim();
    const m = rawTime.match(/(\\d{4}-\\d{2}-\\d{2})[T\\s](\\d{2}:\\d{2})/);
    if (!pin || !m) continue;

    const dateKey = m[1];
    const timeHHMM = m[2];
    const punchTime = rawTime.replace('T', ' ').slice(0, 19);
    const statusCode = Number.isFinite(Number(parts[2])) ? Number(parts[2]) : 0;
    const id = \`zk-\${sn}-\${pin}-\${punchTime.replace(/[^0-9]/g, '')}\`;

    // Lookup employee
    let emp = null;
    try {
      const empRes = await sbFetch(\`employees?select=emp_id,name_en,dept_id,section_id,data&or=(emp_id.eq.\${encodeURIComponent(pin)},device_code.eq.\${encodeURIComponent(pin)})&limit=1\`);
      const empRows = await empRes.json();
      if (Array.isArray(empRows) && empRows.length > 0) emp = empRows[0];
    } catch {}

    const resolvedEmpId = emp?.emp_id || pin;
    const resolvedEmpName = emp?.name_en || \`Employee #\${pin}\`;
    const resolvedDeptId = emp?.dept_id || 'casting';
    const resolvedSectionId = emp?.section_id || 'line-1';
    const shift = resolveShift(emp?.data?.schedule, dateKey, timeHHMM);
    const shiftStartMin = toMinutes(shift.shiftStart) || 480;

    // 1. Insert biometric_logs
    await sbFetch('biometric_logs', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({
        id,
        emp_id: resolvedEmpId,
        device_code: pin,
        emp_name: resolvedEmpName,
        dept_id: resolvedDeptId,
        punch_time: punchTime,
        date_key: dateKey,
        verify_mode: 'Biometric',
        status_code: statusCode,
        device_sn: sn,
        source: 'LAN_BRIDGE_PUSH',
      }),
    });

    // 2. Upsert attendance_logs
    const existingRes = await sbFetch(\`attendance_logs?select=*&emp_id=eq.\${encodeURIComponent(resolvedEmpId)}&date_key=eq.\${dateKey}&limit=1\`);
    const existing = await existingRes.json();
    const punchMin = toMinutes(timeHHMM);
    const lateMin = punchMin > shiftStartMin + 5 ? punchMin - shiftStartMin : 0;
    const isLate = lateMin > 0;

    if (!Array.isArray(existing) || existing.length === 0) {
      await sbFetch('attendance_logs', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({
          id: \`att-\${resolvedEmpId}-\${dateKey}\`,
          emp_id: resolvedEmpId,
          emp_name: resolvedEmpName,
          dept_id: resolvedDeptId,
          section_id: resolvedSectionId,
          date_key: dateKey,
          month: dateKey.slice(0, 7),
          year: Number(dateKey.slice(0, 4)) || 2026,
          shift_id: shift.shiftId,
          shift_start: shift.shiftStart,
          shift_end: shift.shiftEnd,
          in_at: statusCode === 1 ? null : timeHHMM,
          out_at: statusCode === 1 ? timeHHMM : null,
          punch_count: 1,
          worked_minutes: 0,
          late_minutes: statusCode === 1 ? 0 : lateMin,
          is_late: statusCode === 1 ? false : isLate,
          early_out_minutes: 0,
          ot_minutes: 0,
          status: statusCode === 1 ? 'present' : isLate ? 'late' : 'present',
          adjusted: false,
          manual_entry: false,
          locked: false,
        }),
      });
    } else {
      const row = existing[0];
      const inAt = row.in_at || (statusCode !== 1 ? timeHHMM : null);
      const outAt = timeHHMM !== inAt ? timeHHMM : row.out_at;
      let workedMinutes = 0, otMinutes = 0;
      if (inAt && outAt) {
        const diff = toMinutes(outAt) - toMinutes(inAt);
        workedMinutes = Math.max(0, diff - shift.breakMin);
        otMinutes = Math.max(0, workedMinutes - 480);
      }
      await sbFetch(\`attendance_logs?id=eq.\${encodeURIComponent(row.id)}\`, {
        method: 'PATCH',
        body: JSON.stringify({
          shift_id: row.shift_id === 'general' && shift.shiftId !== 'general' ? shift.shiftId : row.shift_id,
          shift_start: shift.shiftStart,
          shift_end: shift.shiftEnd,
          in_at: inAt,
          out_at: outAt,
          punch_count: (row.punch_count || 1) + 1,
          worked_minutes: workedMinutes,
          ot_minutes: otMinutes,
        }),
      });
    }
    savedCount++;
  }
  return { parsedCount: lines.length, addedCount: savedCount };
}

async function forwardAdmsRequest(label, baseUrl, req, rawBody, timeoutMs = 5000) {
  if (!baseUrl) return null;
  if (label === 'BIOTIME' && req.headers['x-charu-bridge-hop'] === '1') return null;
  try {
    const targetUrl = \`\${baseUrl}\${req.url}\`;
    const headers = {
      'Content-Type': req.headers['content-type'] || 'text/plain',
      'x-charu-bridge-hop': '1',
    };
    if (req.headers['user-agent']) headers['User-Agent'] = String(req.headers['user-agent']);
    if (BRIDGE_SECRET) headers['x-zkteco-secret'] = BRIDGE_SECRET;

    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const upstreamRes = await fetch(targetUrl, {
      method: req.method,
      headers,
      body: hasBody ? rawBody : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await upstreamRes.text();
    return { ok: upstreamRes.ok, status: upstreamRes.status, text };
  } catch (err) {
    console.warn(\`[\${label} WARN] Could not reach \${baseUrl}: \${err.message}\`);
    return null;
  }
}

function buildFallbackHandshake(sn) {
  return [
    \`GET OPTION FROM: \${sn}\`,
    'ATTLOGStamp=0',
    'OPERLOGStamp=9999',
    'ErrorDelay=30',
    'Delay=10',
    'TransTimes=00:00;14:05',
    'TransInterval=1',
    'TransFlag=TransData AttLog\\tOpLog',
    'TimeZone=6',
    'Realtime=1',
    'Encrypt=None',
  ].join('\\n');
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', \`http://\${req.headers.host || 'localhost'}\`);
  const sn = urlObj.searchParams.get('SN') || urlObj.searchParams.get('sn') || 'ZK-FACTORY-01';
  const table = (urlObj.searchParams.get('table') || '').toUpperCase();

  let rawBody = '';
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    await new Promise(resolve => {
      req.on('data', chunk => { rawBody += chunk.toString('utf-8'); });
      req.on('end', resolve);
    });
  }

  if (req.method === 'GET' && urlObj.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Charu HCM ZKTeco Dual-Relay Bridge Active');
    return;
  }

  const [biotimeReply, vercelReply] = await Promise.all([
    forwardAdmsRequest('BIOTIME', UPSTREAM_ZK_URL, req, rawBody, 4500),
    forwardAdmsRequest('VERCEL_ADMS', VERCEL_ADMS_URL, req, rawBody, 6500),
  ]);

  // 1. ZKTeco ADMS Handshake
  if (req.method === 'GET' && urlObj.pathname === '/iclock/cdata') {
    console.log(\`[HANDSHAKE] SN=\${sn} from \${req.socket.remoteAddress} | BioTime=\${biotimeReply?.status ?? 'ERR'} | Cloud=\${vercelReply?.status ?? 'ERR'}\`);
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end((biotimeReply?.ok && biotimeReply.text) ? biotimeReply.text : buildFallbackHandshake(sn));
    return;
  }

  // 2. ZKTeco ADMS Real-Time Attendance Push
  if (req.method === 'POST' && urlObj.pathname === '/iclock/cdata') {
    if (table === 'ATTLOG' && rawBody.trim()) {
      if (vercelReply?.ok) {
        console.log(\`[DUAL-SYNCED] SN=\${sn} -> BioTime=\${biotimeReply?.status ?? 'ERR'} | Cloud=\${vercelReply.status}\`);
      } else {
        try {
          const result = await syncRawAttlogToSupabase(rawBody, sn);
          console.log(\`[SUPABASE FALLBACK SYNCED] SN=\${sn} -> Saved \${result.addedCount} punch(es)\`);
        } catch (err) {
          console.error('[SUPABASE FALLBACK ERROR]', err.message);
        }
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end((biotimeReply?.ok && biotimeReply.text) ? biotimeReply.text : (vercelReply?.text || 'OK: 1'));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end((biotimeReply?.ok && biotimeReply.text) ? biotimeReply.text : 'OK');
    return;
  }

  // 3. ZKTeco Command Poll & Ack
  if (urlObj.pathname.startsWith('/iclock/')) {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end((biotimeReply?.ok && biotimeReply.text) ? biotimeReply.text : 'OK');
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Charu HCM ZKTeco Dual-Relay Bridge Active');
});

server.on('error', async (err) => {
  if (err && err.code === 'EADDRINUSE') {
    try {
      const probe = await fetch(\`http://127.0.0.1:\${LISTEN_PORT}/\`, { signal: AbortSignal.timeout(1500) });
      const text = await probe.text();
      if (text.includes('Charu HCM ZKTeco')) {
        console.log(\`✅ Charu HCM ZKTeco Bridge is ALREADY running on port \${LISTEN_PORT}. No second instance needed.\`);
        process.exit(0);
      }
    } catch {}
    console.error(\`❌ Port \${LISTEN_PORT} is already in use by another process. Close that process or set LOCAL_ADMS_PORT to another port.\`);
    process.exit(1);
  }
  console.error('[BRIDGE SERVER ERROR]', err?.message || err);
  process.exit(1);
});

server.listen(LISTEN_PORT, '0.0.0.0', () => {
  console.log('==================================================================');
  console.log(\`Charu HCM ZKTeco Dual-Relay Bridge Active on 0.0.0.0:\${LISTEN_PORT}\`);
  console.log(\`  - Destination 1 (BioTime)  : \${UPSTREAM_ZK_URL || 'Disabled'}\`);
  console.log(\`  - Destination 2 (Cloud)    : \${VERCEL_ADMS_URL || 'Disabled'}\`);
  console.log(\`  - Direct Supabase Fallback : \${SUPABASE_URL}\`);
  console.log(\`  - Bridge Secret Active     : \${BRIDGE_SECRET ? 'YES' : 'NO (Open LAN)'}\`);
  console.log('==================================================================');
});
`;
}

export function generateWindowsBridgeBatScript(): string {
  return `@echo off
title Charu HCM - ZKTeco Factory Bridge (Supabase + 192.168.1.201)
echo ============================================================
echo   Charu Ceramic Industries Ltd. - ZKTeco LAN Bridge Starter
echo ============================================================
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is not installed on this PC!
  echo Please download and install Node.js LTS from https://nodejs.org
  pause
  exit /b 1
)
echo Starting ZKTeco Bridge on Port 8580...
node "%~dp0zkteco-charu-bridge.mjs"
pause
`;
}
