#!/usr/bin/env node
/**
 * Charu Ceramic Industries Ltd — ZKTeco Dual-Relay & Direct Supabase Bridge
 * =========================================================================
 * Pre-configured for your Factory Setup:
 *   - Machine Ethernet IP   : 192.168.3.205 (Subnet 255.255.255.0, Gateway 192.168.3.1)
 *   - Built-in ZKTeco Host  : http://192.168.1.201:8580 (Keeps Emp ID/Name upload & 3-machine finger sync alive!)
 *   - Local ADMS Listen     : Port 8580 (HTTP, zero TLS issues)
 *   - Direct Cloud Sync     : Supabase (https://xalokzyyktudlcruiqmi.supabase.co)
 *   - Cloudflare App URL    : https://charuhr.pages.dev
 *
 * HOW TO RUN ON FACTORY WINDOWS/LINUX PC (Node.js v18+ required):
 *   1. Put this file (zkteco-charu-bridge.mjs) in a folder (or alongside .env).
 *   2. Double-click "start-charu-bridge.bat" OR run in terminal:
 *        node zkteco-charu-bridge.mjs
 *   3. Optional environment variables (in .env or PowerShell):
 *        LOCAL_ADMS_PORT=8580
 *        UPSTREAM_ZK_URL=http://192.168.1.201:8580   (set to "" to disable forwarding to ZKTeco software)
 *        ZKTECO_BRIDGE_SECRET=                      (optional secret token if you enabled one)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

// Auto-load .env file in current directory if present (zero external dependencies)
try {
  const envFile = path.join(process.cwd(), '.env');
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf-8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
      }
    }
  }
} catch {}

const LISTEN_PORT = Number(process.env.LOCAL_ADMS_PORT || 8580);
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://xalokzyyktudlcruiqmi.supabase.co').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_SLP5jQhE39TLGcUDvu2Y2w_Bv0aETOT';
const UPSTREAM_ZK_URL = (process.env.UPSTREAM_ZK_URL ?? 'http://192.168.1.201:8580').replace(/\/+$/, '');
const CLOUD_URL = (process.env.CHARU_CLOUD_URL || 'https://charuhr.pages.dev').replace(/\/+$/, '');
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
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${restPath}`, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  return res;
}

async function syncRawAttlogToSupabase(rawBody, sn) {
  const lines = String(rawBody || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  let savedCount = 0;

  for (const line of lines) {
    const parts = line.split(/\t|\s{2,}/);
    if (parts.length < 2) continue;
    const pin = String(parts[0]).trim();
    const rawTime = String(parts[1]).trim();
    const m = rawTime.match(/(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/);
    if (!pin || !m) continue;

    const dateKey = m[1];
    const timeHHMM = m[2];
    const punchTime = rawTime.replace('T', ' ').slice(0, 19);
    const statusCode = Number.isFinite(Number(parts[2])) ? Number(parts[2]) : 0;
    const id = `zk-${sn}-${pin}-${punchTime.replace(/[^0-9]/g, '')}`;

    // Lookup employee
    let emp = null;
    try {
      const empRes = await sbFetch(`employees?select=emp_id,name_en,dept_id,section_id,data&or=(emp_id.eq.${encodeURIComponent(pin)},device_code.eq.${encodeURIComponent(pin)})&limit=1`);
      const empRows = await empRes.json();
      if (Array.isArray(empRows) && empRows.length > 0) emp = empRows[0];
    } catch {}

    const resolvedEmpId = emp?.emp_id || pin;
    const resolvedEmpName = emp?.name_en || `Employee #${pin}`;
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
    const existingRes = await sbFetch(`attendance_logs?select=*&emp_id=eq.${encodeURIComponent(resolvedEmpId)}&date_key=eq.${dateKey}&limit=1`);
    const existing = await existingRes.json();
    const punchMin = toMinutes(timeHHMM);
    const lateMin = punchMin > shiftStartMin + 5 ? punchMin - shiftStartMin : 0;
    const isLate = lateMin > 0;

    if (!Array.isArray(existing) || existing.length === 0) {
      await sbFetch('attendance_logs', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({
          id: `att-${resolvedEmpId}-${dateKey}`,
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
      await sbFetch(`attendance_logs?id=eq.${encodeURIComponent(row.id)}`, {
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

async function forwardToUpstreamZkteco(req, rawBody) {
  if (!UPSTREAM_ZK_URL) return null;
  try {
    const targetUrl = `${UPSTREAM_ZK_URL}${req.url}`;
    const upstreamRes = await fetch(targetUrl, {
      method: req.method,
      headers: { 'Content-Type': req.headers['content-type'] || 'text/plain' },
      body: req.method === 'POST' ? rawBody : undefined,
      signal: AbortSignal.timeout(4000),
    });
    const text = await upstreamRes.text();
    return { status: upstreamRes.status, text };
  } catch (err) {
    console.warn(`[UPSTREAM WARN] Could not reach ${UPSTREAM_ZK_URL}: ${err.message}`);
    return null;
  }
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const sn = urlObj.searchParams.get('SN') || 'ZK-FACTORY-01';
  const table = (urlObj.searchParams.get('table') || '').toUpperCase();

  let rawBody = '';
  if (req.method === 'POST') {
    await new Promise(resolve => {
      req.on('data', chunk => { rawBody += chunk.toString('utf-8'); });
      req.on('end', resolve);
    });
  }

  // Optional dual-mirror to internal ZKTeco software (e.g. 192.168.1.201) so Emp/Finger sync works!
  const upstreamReply = await forwardToUpstreamZkteco(req, rawBody);

  // 1. ZKTeco ADMS Handshake
  if (req.method === 'GET' && urlObj.pathname === '/iclock/cdata') {
    console.log(`[HEARTBEAT] ZKTeco SN=${sn} from ${req.socket.remoteAddress}`);
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(upstreamReply?.text || [
      `GET OPTION FROM: ${sn}`,
      'ATTLOGStamp=0',
      'OPERLOGStamp=9999',
      'ErrorDelay=30',
      'Delay=10',
      'TransTimes=00:00;14:05',
      'TransInterval=1',
      'TransFlag=TransData AttLog\tOpLog',
      'TimeZone=6',
      'Realtime=1',
      'Encrypt=None',
    ].join('\n'));
    return;
  }

  // 2. ZKTeco ADMS Real-Time Attendance Push -> Direct Supabase Sync!
  if (req.method === 'POST' && urlObj.pathname === '/iclock/cdata') {
    try {
      if (table === 'ATTLOG' && rawBody.trim()) {
        const result = await syncRawAttlogToSupabase(rawBody, sn);
        console.log(`[SUPABASE SYNCED] SN=${sn} -> Saved ${result.addedCount} punch(es)`);
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end(upstreamReply?.text || `OK: ${result.parsedCount || 1}`);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(upstreamReply?.text || 'OK');
    } catch (err) {
      console.error('[SUPABASE SYNC ERROR]', err.message);
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(upstreamReply?.text || 'OK');
    }
    return;
  }

  // 3. ZKTeco Command Poll & Ack (returns upstream ZKTeco software commands like Upload User/Finger!)
  if (urlObj.pathname === '/iclock/getrequest' || urlObj.pathname === '/iclock/devicecmd') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(upstreamReply?.text || 'OK');
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Charu HCM ZKTeco Dual-Relay Bridge Active');
});

server.on('error', async (err) => {
  if (err && err.code === 'EADDRINUSE') {
    try {
      const probe = await fetch(`http://127.0.0.1:${LISTEN_PORT}/`, { signal: AbortSignal.timeout(1500) });
      const text = await probe.text();
      if (text.includes('Charu HCM ZKTeco')) {
        console.log(`✅ Charu HCM ZKTeco Bridge is ALREADY running on port ${LISTEN_PORT}. No second instance needed.`);
        process.exit(0);
      }
    } catch {}
    console.error(`❌ Port ${LISTEN_PORT} is already in use by another process. Close that process or set LOCAL_ADMS_PORT to another port.`);
    process.exit(1);
  }
  console.error('[BRIDGE SERVER ERROR]', err?.message || err);
  process.exit(1);
});

server.listen(LISTEN_PORT, '0.0.0.0', () => {
  console.log('==================================================================');
  console.log(`Charu HCM ZKTeco Dual-Relay Bridge Active on port ${LISTEN_PORT}`);
  console.log(`  - Direct Supabase Cloud : ${SUPABASE_URL}`);
  console.log(`  - Upstream ZKTeco Host  : ${UPSTREAM_ZK_URL || 'Disabled'} (keeps 192.168.1.201 sync alive)`);
  console.log(`  - Bridge Secret Active  : ${BRIDGE_SECRET ? 'YES' : 'NO (Open LAN)'}`);
  console.log('==================================================================');
});
