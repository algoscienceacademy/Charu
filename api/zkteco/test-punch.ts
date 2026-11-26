import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://xalokzyyktudlcruiqmi.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_SLP5jQhE39TLGcUDvu2Y2w_Bv0aETOT';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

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

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  try {
    const body = req.body || {};
    const pin = String(body.pin || '1001').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || '1001';
    const verifyCode = Number.isFinite(Number(body.verifyCode)) ? Number(body.verifyCode) : 15;
    const statusCode = Number.isFinite(Number(body.statusCode)) ? Number(body.statusCode) : 0;

    // Current Bangladesh wall-clock (UTC+6)
    const bdNow = new Date(Date.now() + 6 * 60 * 60 * 1000);
    const yyyy = bdNow.getUTCFullYear();
    const mm = String(bdNow.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(bdNow.getUTCDate()).padStart(2, '0');
    const hh = String(bdNow.getUTCHours()).padStart(2, '0');
    const mi = String(bdNow.getUTCMinutes()).padStart(2, '0');
    const ss = String(bdNow.getUTCSeconds()).padStart(2, '0');

    const dateKey = `${yyyy}-${mm}-${dd}`;
    const timeHHMM = `${hh}:${mi}`;
    const punchTime = `${dateKey} ${timeHHMM}:${ss}`;
    const sn = 'ZK-205-ADMS';
    const punchId = `zk-diag-${sn}-${pin}-${punchTime.replace(/[^0-9]/g, '')}`;

    // Lookup employee in Supabase
    const { data: emps } = await supabase
      .from('employees')
      .select('emp_id, name_en, name_bn, dept_id, section_id')
      .or(`emp_id.eq.${pin},device_code.eq.${pin}`)
      .limit(1);

    const emp = emps && emps.length > 0 ? emps[0] : null;
    const resolvedEmpId = emp?.emp_id || pin;
    const resolvedEmpName = emp?.name_en || `Employee #${pin}`;
    const resolvedDeptId = emp?.dept_id || 'casting';
    const resolvedSectionId = emp?.section_id || 'line-1';

    // 1. Insert into biometric_logs
    await supabase.from('biometric_logs').upsert({
      id: punchId,
      emp_id: resolvedEmpId,
      device_code: pin,
      emp_name: resolvedEmpName,
      dept_id: resolvedDeptId,
      punch_time: punchTime,
      date_key: dateKey,
      verify_mode: verifyCode === 15 ? 'Face' : verifyCode === 1 ? 'Fingerprint' : 'Card',
      status_code: statusCode,
      device_sn: sn,
      source: 'ADMS_DIAGNOSTIC_TEST',
    });

    // 2. Upsert daily attendance record
    const { data: existingLogs } = await supabase
      .from('attendance_logs')
      .select('*')
      .eq('emp_id', resolvedEmpId)
      .eq('date_key', dateKey)
      .limit(1);

    const punchMin = toMinutes(timeHHMM);
    const shiftStartMin = 480; // 08:00
    const lateMin = punchMin > shiftStartMin + 10 ? punchMin - shiftStartMin : 0;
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
        year: yyyy,
        shift_id: 'general',
        shift_start: '08:00',
        shift_end: '17:00',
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
        workedMinutes = Math.max(0, diff - 60);
        otMinutes = Math.max(0, workedMinutes - 480);
      }
      await supabase
        .from('attendance_logs')
        .update({
          in_at: inAt,
          out_at: outAt,
          punch_count: (row.punch_count || 1) + 1,
          worked_minutes: workedMinutes,
          ot_minutes: otMinutes,
        })
        .eq('id', row.id);
    }

    return res.status(200).json({
      ok: true,
      punch: {
        id: punchId,
        sn,
        pin,
        punchTime,
        dateKey,
        timeHHMM,
        statusCode,
        statusLabelEn: 'Check-In',
        statusLabelBn: 'চেক-ইন',
        verifyCode,
        verifyLabelEn: verifyCode === 15 ? 'Face' : verifyCode === 1 ? 'Fingerprint' : 'Card',
        verifyLabelBn: verifyCode === 15 ? 'মুখমণ্ডল (Face)' : verifyCode === 1 ? 'আঙুলের ছাপ (Fingerprint)' : 'কার্ড',
        workCode: '0',
        source: 'ADMS_DIAGNOSTIC_TEST',
        receivedAt: new Date().toISOString(),
      },
      message: `Test punch recorded successfully for PIN #${pin}`,
    });
  } catch (err: any) {
    console.error('Test punch error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to process test punch' });
  }
}
