import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://xalokzyyktudlcruiqmi.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_SLP5jQhE39TLGcUDvu2Y2w_Bv0aETOT';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

function sanitizeSn(sn: any): string {
  if (!sn || typeof sn !== 'string') return 'ZK-GATE-01';
  return sn.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'ZK-GATE-01';
}

function toMinutes(hhmm: string): number {
  if (!hhmm) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const sn = sanitizeSn(req.query.SN || req.query.sn);

  // 1. ADMS Handshake
  if (req.method === 'GET') {
    const handshake = [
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

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(200).send(handshake);
  }

  // 2. Attendance Log Push (POST)
  if (req.method === 'POST') {
    const table = String(req.query.table || '').toUpperCase();
    let rawBody = req.body;
    if (typeof rawBody !== 'string') {
      rawBody = typeof rawBody === 'object' ? JSON.stringify(rawBody) : String(rawBody || '');
    }

    if (table === 'ATTLOG' && rawBody.trim()) {
      const lines = rawBody.split(/\r?\n/).map((l: string) => l.trim()).filter(Boolean);
      let parsedCount = 0;

      for (const line of lines) {
        let parts = line.includes('\t') ? line.split('\t') : line.split(',');
        if (parts.length < 2) continue;

        const pin = parts[0].trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
        const rawTime = parts[1].trim();
        const timeMatch = rawTime.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2})?/);
        if (!pin || !timeMatch) continue;

        const dateKey = timeMatch[1];
        const timeHHMM = timeMatch[2];
        const punchTime = rawTime.replace('T', ' ').slice(0, 19);
        const statusCode = Number.isFinite(Number(parts[2])) ? Number(parts[2]) : 0;
        const id = `zk-${sn}-${pin}-${punchTime.replace(/[^0-9]/g, '')}`;

        // Look up employee (including custom shift overrides on dateKey)
        const { data: emps } = await supabase
          .from('employees')
          .select('emp_id, name_en, name_bn, dept_id, section_id, data')
          .or(`emp_id.eq.${pin},device_code.eq.${pin}`)
          .limit(1);

        const emp = emps && emps.length > 0 ? emps[0] : null;
        const resolvedEmpId = emp?.emp_id || pin;
        const resolvedEmpName = emp?.name_en || `Employee #${pin}`;
        const resolvedDeptId = emp?.dept_id || 'casting';
        const resolvedSectionId = emp?.section_id || 'line-1';

        const dayCodeMap = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
        const dObj = new Date(dateKey + 'T00:00:00Z');
        const dayCode = dayCodeMap[dObj.getUTCDay()];
        const sched = emp?.data?.schedule;

        // Shift resolution: Roster -> Custom Override -> Punch Window -> General
        let resolvedShiftId = 'general';
        let resolvedShiftStart = '08:00';
        let resolvedShiftEnd = '17:00';
        let resolvedBreakMin = 60;

        const rosterCode = sched?.dailyRoster?.[dateKey]?.trim()?.toUpperCase();
        if (rosterCode === 'A' || rosterCode === 'SHIFT A') {
          resolvedShiftId = 'shiftA';
          resolvedShiftStart = '06:00';
          resolvedShiftEnd = '14:00';
          resolvedBreakMin = 0;
        } else if (rosterCode === 'B' || rosterCode === 'SHIFT B') {
          resolvedShiftId = 'shiftB';
          resolvedShiftStart = '14:00';
          resolvedShiftEnd = '22:00';
          resolvedBreakMin = 0;
        } else if (rosterCode === 'N' || rosterCode === 'NIGHT') {
          resolvedShiftId = 'night';
          resolvedShiftStart = '22:00';
          resolvedShiftEnd = '06:00';
          resolvedBreakMin = 0;
        } else if (rosterCode === 'G' || rosterCode === 'GEN' || rosterCode === 'GENERAL') {
          resolvedShiftId = 'general';
          resolvedShiftStart = '08:00';
          resolvedShiftEnd = '17:00';
          resolvedBreakMin = 60;
        } else {
          // Check punch time window
          const pMin = toMinutes(timeHHMM);
          if (pMin >= 270 && pMin <= 420) {
            resolvedShiftId = 'shiftA';
            resolvedShiftStart = '06:00';
            resolvedShiftEnd = '14:00';
            resolvedBreakMin = 0;
          } else if (pMin >= 750 && pMin < 1140) {
            resolvedShiftId = 'shiftB';
            resolvedShiftStart = '14:00';
            resolvedShiftEnd = '22:00';
            resolvedBreakMin = 0;
          } else if (pMin >= 1230 || pMin < 240) {
            resolvedShiftId = 'night';
            resolvedShiftStart = '22:00';
            resolvedShiftEnd = '06:00';
            resolvedBreakMin = 0;
          }
        }

        const customOverrideStart: string | undefined =
          sched?.customShiftTimes?.[dateKey]?.start ||
          (dayCode ? sched?.recurringCustomShiftTimes?.byDay?.[dayCode]?.start : undefined) ||
          sched?.recurringCustomShiftTimes?.everyday?.start;
        const customOverrideEnd: string | undefined =
          sched?.customShiftTimes?.[dateKey]?.end ||
          (dayCode ? sched?.recurringCustomShiftTimes?.byDay?.[dayCode]?.end : undefined) ||
          sched?.recurringCustomShiftTimes?.everyday?.end;

        const effectiveShiftStart = customOverrideStart || resolvedShiftStart;
        const effectiveShiftEnd = customOverrideEnd || resolvedShiftEnd;
        const shiftStartMin = toMinutes(effectiveShiftStart) || 480;

        // 1. Insert biometric log
        await supabase.from('biometric_logs').upsert({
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
          source: 'ADMS_CLOUD_PUSH',
        });

        // 2. Upsert daily attendance log
        const { data: existingLogs } = await supabase
          .from('attendance_logs')
          .select('*')
          .eq('emp_id', resolvedEmpId)
          .eq('date_key', dateKey)
          .limit(1);

        const punchMin = toMinutes(timeHHMM);
        const lateMin = punchMin > shiftStartMin + 5 ? punchMin - shiftStartMin : 0;
        const isLate = lateMin > 0;

        if (!existingLogs || existingLogs.length === 0) {
          await supabase.from('attendance_logs').insert({
            id: `att-${resolvedEmpId}-${dateKey}`,
            emp_id: resolvedEmpId,
            emp_name: resolvedEmpName,
            dept_id: resolvedDeptId,
            section_id: resolvedSectionId,
            date_key: dateKey,
            month: dateKey.slice(0, 7),
            year: Number(dateKey.slice(0, 4)) || 2026,
            shift_id: resolvedShiftId,
            shift_start: effectiveShiftStart,
            shift_end: effectiveShiftEnd,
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
          });
        } else {
          const row = existingLogs[0];
          const inAt = row.in_at || (statusCode !== 1 ? timeHHMM : null);
          const outAt = timeHHMM !== inAt ? timeHHMM : row.out_at;
          let workedMinutes = 0;
          let otMinutes = 0;
          if (inAt && outAt) {
            const diff = toMinutes(outAt) - toMinutes(inAt);
            workedMinutes = Math.max(0, diff - resolvedBreakMin);
            otMinutes = Math.max(0, workedMinutes - 480);
          }
          await supabase
            .from('attendance_logs')
            .update({
              shift_id: row.shift_id === 'general' && resolvedShiftId !== 'general' ? resolvedShiftId : row.shift_id,
              shift_start: effectiveShiftStart,
              shift_end: effectiveShiftEnd,
              in_at: inAt,
              out_at: outAt,
              punch_count: (row.punch_count || 1) + 1,
              worked_minutes: workedMinutes,
              ot_minutes: otMinutes,
            })
            .eq('id', row.id);
        }

        parsedCount++;
      }

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(`OK: ${parsedCount}`);
    }

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(200).send('OK');
  }

  return res.status(405).send('Method Not Allowed');
}
