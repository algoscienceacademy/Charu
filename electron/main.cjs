const { app, BrowserWindow, shell, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const net = require('net');
const dotenv = require('dotenv');

let ZKTeco = null;
try {
  ZKTeco = require('zkteco-js');
} catch {
  // Optional fallback if zkteco-js isn't bundled
}

// Load environment variables (.env) for Electron
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

const SUPABASE_URL = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || 'https://xalokzyyktudlcruiqmi.supabase.co').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || 'sb_publishable_SLP5jQhE39TLGcUDvu2Y2w_Bv0aETOT';

function probeTcpDevice(ip, port, timeoutMs = 2200) {
  return new Promise(resolve => {
    const start = Date.now();
    const socket = new net.Socket();
    let settled = false;
    const finish = (reachable, error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ reachable, latencyMs: Date.now() - start, error });
    };
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => finish(true));
    socket.on('timeout', () => finish(false, 'TCP timeout'));
    socket.on('error', err => finish(false, err.message));
    socket.connect(Number(port || 4370), String(ip));
  });
}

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

async function sbRest(restPath, options = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${restPath}`, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
}

function formatLocalTimestamp(dateInput) {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 850,
    minWidth: 1024,
    minHeight: 700,
    title: 'Charu Ceramic Industries Ltd. — Smart HCM ERP',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
    },
    autoHideMenuBar: true,
    show: false,
    backgroundColor: '#0D0D0D',
  });

  // Open external links in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:') || url.startsWith('mailto:')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
  const devUrl = process.env.ELECTRON_START_URL || 'http://localhost:3000';

  if (isDev && process.env.ELECTRON_START_URL) {
    mainWindow.loadURL(devUrl);
  } else {
    // In production or local build, load index.html from dist
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Handle sync environment request from renderer
ipcMain.on('get-env', (event, key) => {
  event.returnValue = process.env[key] || '';
});

// Probe registered ZKTeco machines directly over LAN TCP 4370 from Electron
ipcMain.handle('zkteco:probe', async (_event, devicesList = []) => {
  let targetList = Array.isArray(devicesList) ? devicesList : [];
  if (targetList.length === 0) {
    try {
      const r = await sbRest('zkteco_devices?select=id,device_name,ip_address,tcp_port,serial_number&is_active=eq.true&order=ip_address.asc');
      const rows = await r.json();
      if (Array.isArray(rows)) targetList = rows;
    } catch {}
  }
  const results = [];
  for (const dev of targetList) {
    const ip = dev.ipAddress || dev.ip_address;
    const port = Number(dev.tcpPort || dev.tcp_port || 4370);
    if (!ip) continue;
    const probe = await probeTcpDevice(ip, port, 2200);
    if (probe.reachable && dev.id) {
      sbRest(`zkteco_devices?id=eq.${encodeURIComponent(dev.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'online', last_heartbeat_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
      }).catch(() => {});
    }
    results.push({
      id: dev.id,
      deviceName: dev.deviceName || dev.device_name,
      ipAddress: ip,
      tcpPort: port,
      serialNumber: dev.serialNumber || dev.serial_number,
      ...probe,
    });
  }
  return { ok: true, results };
});

// Pull attendance punches directly from ZKTeco machines over LAN TCP 4370 and save to Supabase
ipcMain.handle('zkteco:sync-tcp', async (_event, devicesList = []) => {
  if (!ZKTeco) {
    return { ok: false, error: 'zkteco-js module not loaded in Electron.' };
  }
  let targetList = Array.isArray(devicesList) ? devicesList : [];
  if (targetList.length === 0) {
    try {
      const r = await sbRest('zkteco_devices?select=id,device_name,ip_address,tcp_port,serial_number&is_active=eq.true&order=ip_address.asc');
      const rows = await r.json();
      if (Array.isArray(rows)) targetList = rows;
    } catch {}
  }

  // Preload employee directory map for fast shift & ID resolution
  const empMap = new Map();
  try {
    const eRes = await sbRest('employees?select=emp_id,device_code,name_en,dept_id,section_id,data');
    const empRows = await eRes.json();
    if (Array.isArray(empRows)) {
      for (const e of empRows) {
        if (e.emp_id) empMap.set(String(e.emp_id).trim(), e);
        if (e.device_code) empMap.set(String(e.device_code).trim(), e);
      }
    }
  } catch {}

  const summary = [];
  for (const dev of targetList) {
    const ip = dev.ipAddress || dev.ip_address;
    const port = Number(dev.tcpPort || dev.tcp_port || 4370);
    const sn = String(dev.serialNumber || dev.serial_number || `ZK-${String(ip).split('.').pop()}-ADMS`);
    if (!ip) continue;

    const probe = await probeTcpDevice(ip, port, 1800);
    if (!probe.reachable) {
      summary.push({ ip, sn, reachable: false, pulled: 0, added: 0, error: probe.error });
      continue;
    }

    const zk = new ZKTeco(ip, port, 5000, 4000);
    try {
      await zk.createSocket();
      const attRes = await zk.getAttendances();
      const rows = Array.isArray(attRes?.data) ? attRes.data : [];

      // Only process recent records (last 14 days) to keep sync fast & lightweight
      const cutoffDate = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
      let added = 0;

      for (const r of rows) {
        const pin = String(r.deviceUserId || r.userSn || '').trim();
        const ts = formatLocalTimestamp(r.recordTime);
        if (!pin || !ts) continue;
        const dateKey = ts.slice(0, 10);
        if (dateKey < cutoffDate) continue;
        const timeHHMM = ts.slice(11, 16);

        const emp = empMap.get(pin) || null;
        const resolvedEmpId = emp?.emp_id || pin;
        const resolvedEmpName = emp?.name_en || `Employee #${pin}`;
        const resolvedDeptId = emp?.dept_id || 'casting';
        const resolvedSectionId = emp?.section_id || 'line-1';
        const shift = resolveShift(emp?.data?.schedule, dateKey, timeHHMM);
        const shiftStartMin = toMinutes(shift.shiftStart) || 480;
        const id = `zk-${sn}-${pin}-${ts.replace(/[^0-9]/g, '')}`;

        await sbRest('biometric_logs', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({
            id,
            emp_id: resolvedEmpId,
            device_code: pin,
            emp_name: resolvedEmpName,
            dept_id: resolvedDeptId,
            punch_time: ts,
            date_key: dateKey,
            verify_mode: 'Biometric',
            status_code: 0,
            device_sn: sn,
            source: 'ELECTRON_TCP_4370',
          }),
        });

        const existingRes = await sbRest(`attendance_logs?select=*&emp_id=eq.${encodeURIComponent(resolvedEmpId)}&date_key=eq.${dateKey}&limit=1`);
        const existing = await existingRes.json();
        const punchMin = toMinutes(timeHHMM);
        const lateMin = punchMin > shiftStartMin + 5 ? punchMin - shiftStartMin : 0;

        if (!Array.isArray(existing) || existing.length === 0) {
          await sbRest('attendance_logs', {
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
              in_at: timeHHMM,
              out_at: null,
              punch_count: 1,
              worked_minutes: 0,
              late_minutes: lateMin,
              is_late: lateMin > 0,
              early_out_minutes: 0,
              ot_minutes: 0,
              status: lateMin > 0 ? 'late' : 'present',
              adjusted: false,
              manual_entry: false,
              locked: false,
            }),
          });
        } else {
          const att = existing[0];
          const inAt = att.in_at && toMinutes(att.in_at) <= punchMin ? att.in_at : timeHHMM;
          const outAt =
            att.out_at && toMinutes(att.out_at) >= punchMin
              ? att.out_at
              : timeHHMM !== inAt
                ? timeHHMM
                : att.out_at;
          let workedMinutes = att.worked_minutes || 0;
          let otMinutes = att.ot_minutes || 0;
          if (inAt && outAt) {
            const diff = toMinutes(outAt) - toMinutes(inAt);
            workedMinutes = Math.max(workedMinutes, Math.max(0, diff - shift.breakMin));
            otMinutes = Math.max(otMinutes, Math.max(0, workedMinutes - 480));
          }
          await sbRest(`attendance_logs?id=eq.${encodeURIComponent(att.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              in_at: inAt,
              out_at: outAt,
              worked_minutes: workedMinutes,
              ot_minutes: otMinutes,
            }),
          });
        }
        added++;
      }

      if (dev.id) {
        await sbRest(`zkteco_devices?id=eq.${encodeURIComponent(dev.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'online',
            last_heartbeat_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
        }).catch(() => {});
      }

      summary.push({ ip, sn, reachable: true, pulled: rows.length, added });
    } catch (err) {
      summary.push({ ip, sn, reachable: true, pulled: 0, added: 0, error: err?.message || 'ZK read failed' });
    } finally {
      try {
        await zk.disconnect();
      } catch {}
    }
  }
  return { ok: true, results: summary };
});

// Pull attendance transactions directly from ZKTeco BioTime Server (192.168.1.201:8580) into Supabase
ipcMain.handle('zkteco:biotime-sync', async (_event, opts = {}) => {
  const baseUrl = String(opts.biotimeUrl || process.env.BIOTIME_URL || 'http://192.168.1.201:8580').replace(/\/+$/, '');
  const username = String(opts.username || process.env.BIOTIME_USER || '').trim();
  const password = String(opts.password || process.env.BIOTIME_PASSWORD || '').trim();
  const daysBack = Number(opts.daysBack || 3);

  if (!username || !password) {
    return { ok: false, error: 'BioTime username and password are required.' };
  }

  try {
    // 1. Authenticate with BioTime (JWT first, fallback to Token)
    let authHeader = '';
    const jwtRes = await fetch(`${baseUrl}/jwt-api-token-auth/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
      signal: AbortSignal.timeout(6000),
    });
    if (jwtRes.ok) {
      const jwtData = await jwtRes.json();
      if (jwtData?.token) authHeader = `JWT ${jwtData.token}`;
    }
    if (!authHeader) {
      const tokRes = await fetch(`${baseUrl}/api-token-auth/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
        signal: AbortSignal.timeout(6000),
      });
      if (tokRes.ok) {
        const tokData = await tokRes.json();
        if (tokData?.token) authHeader = `Token ${tokData.token}`;
      }
    }
    if (!authHeader) {
      return { ok: false, error: 'BioTime authentication failed. Check BioTime username/password.' };
    }

    const btHeaders = { Authorization: authHeader, 'Content-Type': 'application/json' };

    // 2. Sync terminals status from BioTime (/iclock/api/terminals/)
    try {
      const termRes = await fetch(`${baseUrl}/iclock/api/terminals/?page_size=50`, { headers: btHeaders, signal: AbortSignal.timeout(6000) });
      if (termRes.ok) {
        const termJson = await termRes.json();
        const terms = Array.isArray(termJson?.data) ? termJson.data : [];
        for (const t of terms) {
          const sn = String(t.sn || '').trim();
          if (!sn) continue;
          await sbRest(`zkteco_devices?serial_number=eq.${encodeURIComponent(sn)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: t.state === 1 || t.is_online ? 'online' : 'standby',
              last_heartbeat_at: t.last_activity || new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }),
          }).catch(() => {});
        }
      }
    } catch {}

    // 3. Preload employee directory map from Supabase
    const empMap = new Map();
    try {
      const eRes = await sbRest('employees?select=emp_id,device_code,name_en,dept_id,section_id,data');
      const empRows = await eRes.json();
      if (Array.isArray(empRows)) {
        for (const e of empRows) {
          if (e.emp_id) empMap.set(String(e.emp_id).trim(), e);
          if (e.device_code) empMap.set(String(e.device_code).trim(), e);
        }
      }
    } catch {}

    // 4. Fetch recent transactions from BioTime (/iclock/api/transactions/)
    const startDate = new Date(Date.now() - daysBack * 86400000).toISOString().slice(0, 10) + ' 00:00:00';
    let nextUrl = `${baseUrl}/iclock/api/transactions/?start_time=${encodeURIComponent(startDate)}&page_size=500`;
    let totalPulled = 0;
    let totalSynced = 0;
    let pageCount = 0;

    while (nextUrl && pageCount < 10) {
      pageCount++;
      const txRes = await fetch(nextUrl, { headers: btHeaders, signal: AbortSignal.timeout(10000) });
      if (!txRes.ok) break;
      const txJson = await txRes.json();
      const rows = Array.isArray(txJson?.data) ? txJson.data : [];
      totalPulled += rows.length;

      for (const r of rows) {
        const pin = String(r.emp_code || '').trim();
        const rawTime = String(r.punch_time || '').trim();
        const m = rawTime.match(/(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/);
        if (!pin || !m) continue;

        const dateKey = m[1];
        const timeHHMM = m[2];
        const ts = rawTime.replace('T', ' ').slice(0, 19);
        const sn = String(r.terminal_sn || 'ZK-BIOTIME').trim();
        const statusCode = Number(r.punch_state) === 1 ? 1 : 0;
        const verifyMode = String(r.verify_type_display || r.verify_type || 'Biometric');

        const emp = empMap.get(pin) || null;
        const resolvedEmpId = emp?.emp_id || pin;
        const resolvedEmpName = emp?.name_en || [r.first_name, r.last_name].filter(Boolean).join(' ') || `Employee #${pin}`;
        const resolvedDeptId = emp?.dept_id || 'casting';
        const resolvedSectionId = emp?.section_id || 'line-1';
        const shift = resolveShift(emp?.data?.schedule, dateKey, timeHHMM);
        const shiftStartMin = toMinutes(shift.shiftStart) || 480;
        const id = `zk-${sn}-${pin}-${ts.replace(/[^0-9]/g, '')}`;

        await sbRest('biometric_logs', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({
            id,
            emp_id: resolvedEmpId,
            device_code: pin,
            emp_name: resolvedEmpName,
            dept_id: resolvedDeptId,
            punch_time: ts,
            date_key: dateKey,
            verify_mode: verifyMode,
            status_code: statusCode,
            device_sn: sn,
            source: 'ADMS_CLOUD_PUSH',
          }),
        });

        const existingRes = await sbRest(`attendance_logs?select=*&emp_id=eq.${encodeURIComponent(resolvedEmpId)}&date_key=eq.${dateKey}&limit=1`);
        const existing = await existingRes.json();
        const punchMin = toMinutes(timeHHMM);
        const lateMin = punchMin > shiftStartMin + 5 ? punchMin - shiftStartMin : 0;

        if (!Array.isArray(existing) || existing.length === 0) {
          await sbRest('attendance_logs', {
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
              is_late: statusCode === 1 ? false : lateMin > 0,
              early_out_minutes: 0,
              ot_minutes: 0,
              status: statusCode === 1 ? 'present' : lateMin > 0 ? 'late' : 'present',
              adjusted: false,
              manual_entry: false,
              locked: false,
            }),
          });
        } else {
          const att = existing[0];
          const inAt = att.in_at && toMinutes(att.in_at) <= punchMin ? att.in_at : (statusCode !== 1 ? timeHHMM : att.in_at);
          const outAt =
            att.out_at && toMinutes(att.out_at) >= punchMin
              ? att.out_at
              : timeHHMM !== inAt
                ? timeHHMM
                : att.out_at;
          let workedMinutes = att.worked_minutes || 0;
          let otMinutes = att.ot_minutes || 0;
          if (inAt && outAt) {
            const diff = toMinutes(outAt) - toMinutes(inAt);
            workedMinutes = Math.max(workedMinutes, Math.max(0, diff - shift.breakMin));
            otMinutes = Math.max(otMinutes, Math.max(0, workedMinutes - 480));
          }
          await sbRest(`attendance_logs?id=eq.${encodeURIComponent(att.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              in_at: inAt,
              out_at: outAt,
              worked_minutes: workedMinutes,
              ot_minutes: otMinutes,
            }),
          });
        }
        totalSynced++;
      }

      nextUrl = txJson?.next || null;
    }

    return { ok: true, pulled: totalPulled, synced: totalSynced };
  } catch (err) {
    return { ok: false, error: err?.message || 'BioTime sync failed' };
  }
});

// Single instance lock
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
