/**
 * Edge-compatible ZKTeco ADMS + Supabase REST helpers for Cloudflare Pages Functions.
 * Works with zero Node.js dependencies (pure Web Fetch API).
 */

export interface EdgeEnv {
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}

export function getSupabaseCreds(env?: EdgeEnv) {
  const url = (env?.SUPABASE_URL || env?.VITE_SUPABASE_URL || 'https://xalokzyyktudlcruiqmi.supabase.co').replace(/\/+$/, '');
  const key = env?.SUPABASE_ANON_KEY || env?.VITE_SUPABASE_ANON_KEY || 'sb_publishable_SLP5jQhE39TLGcUDvu2Y2w_Bv0aETOT';
  return { url, key };
}

export async function sbRest(env: EdgeEnv | undefined, restPath: string, init: RequestInit = {}) {
  const { url, key } = getSupabaseCreds(env);
  return fetch(`${url}/rest/v1/${restPath}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
}

export function sanitizeSn(raw: unknown): string {
  const cleaned = String(raw || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return cleaned || 'ZK-GATE-01';
}

export function toMinutes(hhmm: string): number {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function resolveShiftEdge(sched: any, dateKey: string, timeHHMM: string) {
  let shiftId = 'general';
  let shiftStart = '08:00';
  let shiftEnd = '17:00';
  let breakMin = 60;

  const code = sched?.dailyRoster?.[dateKey]?.trim()?.toUpperCase();
  if (code === 'A' || code === 'SHIFT A') {
    shiftId = 'shiftA';
    shiftStart = '06:00';
    shiftEnd = '14:00';
    breakMin = 0;
  } else if (code === 'B' || code === 'SHIFT B') {
    shiftId = 'shiftB';
    shiftStart = '14:00';
    shiftEnd = '22:00';
    breakMin = 0;
  } else if (code === 'N' || code === 'NIGHT') {
    shiftId = 'night';
    shiftStart = '22:00';
    shiftEnd = '06:00';
    breakMin = 0;
  } else if (code === 'G' || code === 'GEN' || code === 'GENERAL') {
    shiftId = 'general';
    shiftStart = '08:00';
    shiftEnd = '17:00';
    breakMin = 60;
  } else {
    const pMin = toMinutes(timeHHMM);
    if (pMin >= 270 && pMin <= 420) {
      shiftId = 'shiftA';
      shiftStart = '06:00';
      shiftEnd = '14:00';
      breakMin = 0;
    } else if (pMin >= 750 && pMin < 1140) {
      shiftId = 'shiftB';
      shiftStart = '14:00';
      shiftEnd = '22:00';
      breakMin = 0;
    } else if (pMin >= 1230 || pMin < 240) {
      shiftId = 'night';
      shiftStart = '22:00';
      shiftEnd = '06:00';
      breakMin = 0;
    }
  }

  const dayNames = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const dayCode = dayNames[new Date(`${dateKey}T00:00:00Z`).getUTCDay()];
  const customStart =
    sched?.customShiftTimes?.[dateKey]?.start ||
    (dayCode ? sched?.recurringCustomShiftTimes?.byDay?.[dayCode]?.start : undefined) ||
    sched?.recurringCustomShiftTimes?.everyday?.start;
  const customEnd =
    sched?.customShiftTimes?.[dateKey]?.end ||
    (dayCode ? sched?.recurringCustomShiftTimes?.byDay?.[dayCode]?.end : undefined) ||
    sched?.recurringCustomShiftTimes?.everyday?.end;

  return {
    shiftId,
    shiftStart: customStart || shiftStart,
    shiftEnd: customEnd || shiftEnd,
    breakMin,
  };
}

export async function recordDeviceHeartbeatEdge(env: EdgeEnv | undefined, sn: string) {
  await sbRest(env, `zkteco_devices?serial_number=eq.${encodeURIComponent(sn)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      status: 'online',
      last_heartbeat_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
  }).catch(() => {});
}

export async function ingestAdmsAttlogEdge(
  env: EdgeEnv | undefined,
  rawBody: string,
  sn: string,
  source = 'ADMS_CLOUD_PUSH'
): Promise<number> {
  const lines = String(rawBody || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  let parsedCount = 0;
  for (const line of lines) {
    const parts = line.split(/\t|\s{2,}/);
    if (parts.length < 2) continue;

    const pin = String(parts[0]).trim();
    const rawTime = String(parts[1]).trim();
    const timeMatch = rawTime.match(/(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/);
    if (!pin || !timeMatch) continue;

    const dateKey = timeMatch[1];
    const timeHHMM = timeMatch[2];
    const punchTime = rawTime.replace('T', ' ').slice(0, 19);
    const statusCode = Number.isFinite(Number(parts[2])) ? Number(parts[2]) : 0;
    const id = `zk-${sn}-${pin}-${punchTime.replace(/[^0-9]/g, '')}`;

    let emp: any = null;
    try {
      const empRes = await sbRest(
        env,
        `employees?select=emp_id,name_en,dept_id,section_id,data&or=(emp_id.eq.${encodeURIComponent(pin)},device_code.eq.${encodeURIComponent(pin)})&limit=1`
      );
      const empRows = await empRes.json();
      if (Array.isArray(empRows) && empRows.length > 0) emp = empRows[0];
    } catch {}

    const resolvedEmpId = emp?.emp_id || pin;
    const resolvedEmpName = emp?.name_en || `Employee #${pin}`;
    const resolvedDeptId = emp?.dept_id || 'casting';
    const resolvedSectionId = emp?.section_id || 'line-1';
    const shift = resolveShiftEdge(emp?.data?.schedule, dateKey, timeHHMM);
    const shiftStartMin = toMinutes(shift.shiftStart) || 480;

    await sbRest(env, 'biometric_logs', {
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
        source,
      }),
    });

    const existingRes = await sbRest(
      env,
      `attendance_logs?select=*&emp_id=eq.${encodeURIComponent(resolvedEmpId)}&date_key=eq.${dateKey}&limit=1`
    );
    const existing = await existingRes.json();
    const punchMin = toMinutes(timeHHMM);
    const lateMin = punchMin > shiftStartMin + 5 ? punchMin - shiftStartMin : 0;
    const isLate = lateMin > 0;

    if (!Array.isArray(existing) || existing.length === 0) {
      await sbRest(env, 'attendance_logs', {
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
      let workedMinutes = 0;
      let otMinutes = 0;
      if (inAt && outAt) {
        const diff = toMinutes(outAt) - toMinutes(inAt);
        workedMinutes = Math.max(0, diff - shift.breakMin);
        otMinutes = Math.max(0, workedMinutes - 480);
      }
      await sbRest(env, `attendance_logs?id=eq.${encodeURIComponent(row.id)}`, {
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

    parsedCount++;
  }

  await recordDeviceHeartbeatEdge(env, sn);
  return parsedCount;
}
