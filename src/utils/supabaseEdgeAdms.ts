/**
 * Edge-compatible ZKTeco ADMS + Supabase REST helpers for Cloudflare Pages Functions.
 * Works with zero Node.js dependencies (pure Web Fetch API).
 */

export interface EdgeEnv {
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  HEAD_OFFICE_ADMS_URL?: string;
}

export interface HeadOfficeAdmsConfig {
  enabled: boolean;
  url: string;
  location: string;
}

export function normalizeAdmsBaseUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.replace(/\/iclock\/(cdata|getrequest|devicecmd)$/i, '');
}

export async function fetchHeadOfficeAdmsConfigEdge(
  env: EdgeEnv | undefined
): Promise<HeadOfficeAdmsConfig> {
  const envUrl = normalizeAdmsBaseUrl(env?.HEAD_OFFICE_ADMS_URL || '');
  try {
    const res = await sbRest(env, 'zkteco_state?select=config&id=eq.default&limit=1');
    if (res.ok) {
      const rows = (await res.json().catch(() => [])) as any[];
      const cfg = rows?.[0]?.config || {};
      const url = normalizeAdmsBaseUrl(cfg.headOfficeAdmsUrl || envUrl);
      const enabled = cfg.headOfficeAdmsEnabled !== false && Boolean(url);
      const location = String(cfg.headOfficeAdmsLocation || 'Head Office ADMS Server').trim();
      return { enabled, url, location };
    }
  } catch {}
  return {
    enabled: Boolean(envUrl),
    url: envUrl,
    location: 'Head Office ADMS Server',
  };
}

export async function forwardToHeadOfficeAdmsEdge(
  env: EdgeEnv | undefined,
  params: {
    method: string;
    pathWithQuery: string;
    rawBody?: string;
    contentType?: string | null;
    userAgent?: string | null;
    incomingHeaders?: Headers | Record<string, string | string[] | undefined>;
  }
): Promise<{ forwarded: boolean; status?: number; text?: string; targetUrl?: string; error?: string }> {
  const hopHeader =
    params.incomingHeaders instanceof Headers
      ? params.incomingHeaders.get('x-charu-cloud-hub')
      : params.incomingHeaders?.['x-charu-cloud-hub'];
  if (hopHeader === '1') {
    return { forwarded: false, error: 'Loop prevented (x-charu-cloud-hub)' };
  }

  const cfg = await fetchHeadOfficeAdmsConfigEdge(env);
  if (!cfg.enabled || !cfg.url || !/^https?:\/\//i.test(cfg.url)) {
    return { forwarded: false };
  }

  const cleanPath = params.pathWithQuery.startsWith('/') ? params.pathWithQuery : `/${params.pathWithQuery}`;
  const targetUrl = `${cfg.url}${cleanPath}`;
  const headers: Record<string, string> = {
    'Content-Type': params.contentType || 'text/plain; charset=utf-8',
    'x-charu-cloud-hub': '1',
  };
  if (params.userAgent) headers['User-Agent'] = params.userAgent;

  try {
    const hasBody = params.method !== 'GET' && params.method !== 'HEAD';
    const res = await fetch(targetUrl, {
      method: params.method,
      headers,
      body: hasBody ? (params.rawBody ?? '') : undefined,
      signal: AbortSignal.timeout(4500),
    });
    const text = await res.text().catch(() => '');
    return { forwarded: true, status: res.status, text, targetUrl };
  } catch (err: any) {
    return {
      forwarded: false,
      targetUrl,
      error: err?.message || 'Head Office ADMS endpoint unreachable',
    };
  }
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

export function buildStandardAdmsHandshake(sn: string): string {
  return [
    `GET OPTION FROM: ${sn}`,
    'ATTLOGStamp=0',
    'OPERLOGStamp=9999',
    'ATTPHOTOStamp=None',
    'ErrorDelay=30',
    'Delay=10',
    'TransTimes=00:00;14:05',
    'TransInterval=1',
    'TransFlag=TransData AttLog\tOpLog',
    'TimeZone=6',
    'Realtime=1',
    'Encrypt=None',
  ].join('\n');
}

export async function handleAdmsCdataEdge(
  env: EdgeEnv | undefined,
  params: {
    method: string;
    sn: string;
    table?: string;
    pathWithQuery: string;
    rawBody?: string;
    contentType?: string | null;
    userAgent?: string | null;
    incomingHeaders?: Headers | Record<string, string | string[] | undefined>;
  }
): Promise<string> {
  const sn = sanitizeSn(params.sn);
  const table = String(params.table || '').toUpperCase();
  const rawBody = String(params.rawBody || '');

  if (params.method === 'GET') {
    const [, headOfficeReply] = await Promise.all([
      recordDeviceHeartbeatEdge(env, sn),
      forwardToHeadOfficeAdmsEdge(env, {
        method: 'GET',
        pathWithQuery: params.pathWithQuery,
        contentType: params.contentType,
        userAgent: params.userAgent,
        incomingHeaders: params.incomingHeaders,
      }),
    ]);
    if (headOfficeReply.forwarded && headOfficeReply.status === 200 && headOfficeReply.text) {
      return headOfficeReply.text;
    }
    return buildStandardAdmsHandshake(sn);
  }

  // POST: simultaneously persist to Supabase AND forward exact payload to Head Office ADMS
  const [ingestResult, headOfficeReply] = await Promise.allSettled([
    table === 'ATTLOG' && rawBody.trim()
      ? ingestAdmsAttlogEdge(env, rawBody, sn, 'ADMS_CLOUD_PUSH')
      : recordDeviceHeartbeatEdge(env, sn).then(() => 0),
    forwardToHeadOfficeAdmsEdge(env, {
      method: 'POST',
      pathWithQuery: params.pathWithQuery,
      rawBody,
      contentType: params.contentType,
      userAgent: params.userAgent,
      incomingHeaders: params.incomingHeaders,
    }),
  ]);

  if (
    headOfficeReply.status === 'fulfilled' &&
    headOfficeReply.value.forwarded &&
    headOfficeReply.value.status === 200 &&
    headOfficeReply.value.text
  ) {
    return headOfficeReply.value.text;
  }

  if (table === 'ATTLOG' && rawBody.trim()) {
    const parsedCount = ingestResult.status === 'fulfilled' ? ingestResult.value : 0;
    return `OK: ${parsedCount}`;
  }
  return 'OK';
}

export async function handleAdmsCommandEdge(
  env: EdgeEnv | undefined,
  params: {
    method: string;
    sn: string;
    pathWithQuery: string;
    rawBody?: string;
    contentType?: string | null;
    userAgent?: string | null;
    incomingHeaders?: Headers | Record<string, string | string[] | undefined>;
  }
): Promise<string> {
  const sn = sanitizeSn(params.sn);
  const [, headOfficeReply] = await Promise.all([
    recordDeviceHeartbeatEdge(env, sn),
    forwardToHeadOfficeAdmsEdge(env, {
      method: params.method,
      pathWithQuery: params.pathWithQuery,
      rawBody: params.rawBody,
      contentType: params.contentType,
      userAgent: params.userAgent,
      incomingHeaders: params.incomingHeaders,
    }),
  ]);
  if (headOfficeReply.forwarded && headOfficeReply.status === 200 && headOfficeReply.text) {
    return headOfficeReply.text;
  }
  return 'OK';
}

export interface BiotimeSyncRequest {
  serverUrl?: string;
  username: string;
  password: string;
  hoursBack?: number;
}

export interface BiotimeSyncResult {
  ok: boolean;
  message: string;
  syncedCount: number;
  terminalCount: number;
  terminals?: Array<{ sn: string; alias?: string; ip?: string }>;
  error?: string;
}

function formatDhakaDateTime(date: Date): string {
  const dhaka = new Date(date.getTime() + 6 * 60 * 60 * 1000);
  return dhaka.toISOString().slice(0, 19).replace('T', ' ');
}

async function authenticateBiotime(
  baseUrl: string,
  username: string,
  password: string
): Promise<{ authHeader?: string; error?: string }> {
  const attempts: Array<{ path: string; prefix: string }> = [
    { path: '/jwt-api-token-auth/', prefix: 'JWT' },
    { path: '/api-token-auth/', prefix: 'Token' },
  ];
  let lastError = 'Authentication failed';

  for (const attempt of attempts) {
    try {
      const res = await fetch(`${baseUrl}${attempt.path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
        signal: AbortSignal.timeout(7000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.token) {
        return { authHeader: `${attempt.prefix} ${data.token}` };
      }
      lastError = data?.non_field_errors?.[0] || data?.detail || `HTTP ${res.status}`;
    } catch (err: any) {
      lastError = err?.message || 'Cannot reach BioTime server';
    }
  }
  return { error: lastError };
}

/**
 * Logs into ZKTeco BioTime (e.g. http://192.168.1.201:8580) using username & password,
 * fetches recent attendance transactions, and ingests them into Supabase via `ingestAdmsAttlogEdge`.
 */
export async function syncFromBiotimeEdge(
  env: EdgeEnv | undefined,
  req: BiotimeSyncRequest
): Promise<BiotimeSyncResult> {
  const baseUrl = String(req.serverUrl || 'http://192.168.1.201:8580').trim().replace(/\/+$/, '');
  const username = String(req.username || '').trim();
  const password = String(req.password || '');
  const hoursBack = Math.max(1, Math.min(720, Number(req.hoursBack || 24)));

  if (!username || !password) {
    return {
      ok: false,
      message: 'BioTime username and password are required.',
      syncedCount: 0,
      terminalCount: 0,
      error: 'Missing credentials',
    };
  }

  const auth = await authenticateBiotime(baseUrl, username, password);
  if (!auth.authHeader) {
    return {
      ok: false,
      message: `BioTime login failed (${baseUrl}): ${auth.error}`,
      syncedCount: 0,
      terminalCount: 0,
      error: auth.error,
    };
  }

  const now = new Date();
  const start = new Date(now.getTime() - hoursBack * 60 * 60 * 1000);
  const startTime = formatDhakaDateTime(start);
  const endTime = formatDhakaDateTime(new Date(now.getTime() + 60 * 60 * 1000));

  const txUrl = `${baseUrl}/iclock/api/transactions/?start_time=${encodeURIComponent(startTime)}&end_time=${encodeURIComponent(endTime)}&page_size=200`;
  const txRes = await fetch(txUrl, {
    headers: { Authorization: auth.authHeader },
    signal: AbortSignal.timeout(10000),
  });

  if (!txRes.ok) {
    const errText = await txRes.text().catch(() => '');
    return {
      ok: false,
      message: `BioTime transactions API failed (HTTP ${txRes.status})`,
      syncedCount: 0,
      terminalCount: 0,
      error: errText.slice(0, 200) || `HTTP ${txRes.status}`,
    };
  }

  const txJson: any = await txRes.json().catch(() => ({}));
  const rows: any[] = Array.isArray(txJson?.data) ? txJson.data : Array.isArray(txJson?.results) ? txJson.results : [];

  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    const pin = String(row.emp_code || row.emp || '').trim();
    const punchTime = String(row.punch_time || '').trim();
    const status = Number.isFinite(Number(row.punch_state)) ? Number(row.punch_state) : 0;
    const sn = sanitizeSn(row.terminal_sn || 'BIOTIME-201');
    if (!pin || !punchTime) continue;
    const list = grouped.get(sn) || [];
    list.push(`${pin}\t${punchTime}\t${status}`);
    grouped.set(sn, list);
  }

  let syncedCount = 0;
  for (const [sn, lines] of grouped.entries()) {
    syncedCount += await ingestAdmsAttlogEdge(env, lines.join('\n'), sn, 'BIOTIME_API_SYNC');
  }

  const terminals: Array<{ sn: string; alias?: string; ip?: string }> = [];
  try {
    const termRes = await fetch(`${baseUrl}/iclock/api/terminals/?page_size=50`, {
      headers: { Authorization: auth.authHeader },
      signal: AbortSignal.timeout(6000),
    });
    if (termRes.ok) {
      const termJson: any = await termRes.json().catch(() => ({}));
      const tRows: any[] = Array.isArray(termJson?.data) ? termJson.data : Array.isArray(termJson?.results) ? termJson.results : [];
      for (const t of tRows) {
        const sn = sanitizeSn(t.sn || t.terminal_sn);
        terminals.push({ sn, alias: t.alias || undefined, ip: t.ip_address || undefined });
        await recordDeviceHeartbeatEdge(env, sn);
      }
    }
  } catch {}

  return {
    ok: true,
    message: `Synced ${syncedCount} punch(es) from BioTime (${baseUrl}).`,
    syncedCount,
    terminalCount: terminals.length || grouped.size,
    terminals,
  };
}
