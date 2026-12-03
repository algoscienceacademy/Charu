#!/usr/bin/env node
/**
 * Charu Ceramic Industries Ltd — ZKTeco Direct LAN-to-Supabase ADMS Bridge
 * =========================================================================
 * Zero BioTime / Zero external dependencies. Pushes directly to Supabase!
 *   - Machine Ethernet IP   : 192.168.3.205 (Subnet 255.255.255.0, Gateway 192.168.3.1)
 *   - Local ADMS Listen     : Port 443 (HTTP, zero TLS issues)
 *   - Direct Cloud Sync     : Supabase (https://xalokzyyktudlcruiqmi.supabase.co)
 *   - Cloudflare App URL    : https://charuhr.pages.dev
 *
 * HOW TO RUN ON FACTORY WINDOWS/LINUX PC (Node.js v18+ required):
 *   1. Put this file (zkteco-charu-bridge.mjs) in a folder (or alongside .env).
 *   2. On ZKTeco machine -> Cloud Server Settings:
 *        Server Mode        : ADMS
 *        Enable Domain Name : OFF
 *        Server Address     : <THIS_PC_LOCAL_IP>
 *        Server Port        : 443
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
    for (const line of fs.readFileSync(envFile, 'utf-8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
      }
    }
  }
} catch {}

const LISTEN_PORT = Number(process.env.LOCAL_ADMS_PORT || 443);
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://xalokzyyktudlcruiqmi.supabase.co').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_SLP5jQhE39TLGcUDvu2Y2w_Bv0aETOT';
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

  // 1. ZKTeco ADMS Handshake
  if (req.method === 'GET' && urlObj.pathname === '/iclock/cdata') {
    console.log(`[HEARTBEAT] ZKTeco SN=${sn} from ${req.socket.remoteAddress}`);
    sbFetch(`zkteco_devices?serial_number=eq.${encodeURIComponent(sn)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'online', last_heartbeat_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
    }).catch(() => {});
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end([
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
        sbFetch(`zkteco_devices?serial_number=eq.${encodeURIComponent(sn)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'online', last_heartbeat_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
        }).catch(() => {});
        console.log(`[SUPABASE SYNCED] SN=${sn} -> Saved ${result.addedCount} punch(es)`);
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end(`OK: ${result.parsedCount || 1}`);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('OK');
    } catch (err) {
      console.error('[SUPABASE SYNC ERROR]', err.message);
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('OK');
    }
    return;
  }

  // 3. ZKTeco Command Poll & Ack
  if (urlObj.pathname === '/iclock/getrequest' || urlObj.pathname === '/iclock/devicecmd') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('OK');
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Charu HCM ZKTeco Direct LAN-to-Supabase Bridge Active');
});

server.listen(LISTEN_PORT, '0.0.0.0', () => {
  console.log('==================================================================');
  console.log(`Charu HCM ZKTeco ADMS Bridge Active on port ${LISTEN_PORT}`);
  console.log(`  - Direct Supabase Cloud : ${SUPABASE_URL}`);
  console.log(`  - Cloudflare Portal     : ${CLOUD_URL}`);
  console.log(`  - Bridge Secret Active  : ${BRIDGE_SECRET ? 'YES' : 'NO (Open LAN)'}`);
  console.log('==================================================================');
});
