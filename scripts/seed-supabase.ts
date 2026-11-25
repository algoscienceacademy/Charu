import 'dotenv/config';
import pg from 'pg';
import {
  INITIAL_DEPARTMENTS,
  INITIAL_SECTIONS,
  INITIAL_DESIGNATIONS,
  INITIAL_SHIFTS,
  INITIAL_LEAVE_TYPES,
  INITIAL_HOLIDAYS_2026,
  INITIAL_EMPLOYEES,
  INITIAL_ATTENDANCE_LOGS,
  INITIAL_ADJUSTMENTS,
  INITIAL_LEAVE_REQUESTS,
  INITIAL_LEAVE_BALANCES,
  INITIAL_OVERTIME_RECORDS,
  INITIAL_NOTICES,
  INITIAL_NOTIFICATIONS,
  INITIAL_AUDIT_LOGS,
  MOCK_USERS,
} from '../src/data/mockData';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/data/permissionsData';
import { INITIAL_EMPLOYEE_TYPES, INITIAL_CUSTOM_DEPARTMENTS } from '../src/utils/onboardingRules';
import { generate30DaysBiometricLogs } from '../src/data/biometricLogsData';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://xalokzyyktudlcruiqmi.supabase.co';
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_SLP5jQhE39TLGcUDvu2Y2w_Bv0aETOT';
const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://postgres.xalokzyyktudlcruiqmi:Features1514849747@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres';

async function signUpUser(email: string, password: string, data: Record<string, any>) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ email, password, data }),
  });
  const json = await res.json();
  if (!res.ok) return { user: null, error: json.msg || json.error_description || JSON.stringify(json) };
  return { user: json.user || json, error: null };
}

async function main() {
  const pool = new pg.Client({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await pool.connect();
  console.log('Connected to Supabase PostgreSQL');

  // 1. Seed Auth Users (Admin, HOD, Employee)
  const seedAccounts = [
    {
      email: 'admin@charu.com',
      password: 'Charu@2026',
      user: MOCK_USERS.hrManager,
    },
    {
      email: 'hod@charu.com',
      password: 'Charu@2026',
      user: MOCK_USERS.hod,
    },
    {
      email: 'employee@charu.com',
      password: 'Charu@2026',
      user: MOCK_USERS.employee,
    },
  ];

  for (const acc of seedAccounts) {
    const existing = await pool.query('SELECT id FROM auth.users WHERE email = $1', [acc.email]);
    let userId = existing.rows[0]?.id;

    if (!userId) {
      // Create confirmed auth user directly via pgcrypto so we don't hit Supabase email rate limits
      const res = await pool.query(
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
        [
          acc.email,
          acc.password,
          JSON.stringify({
            emp_id: acc.user.empId,
            role: acc.user.role,
            name_en: acc.user.nameEn,
            name_bn: acc.user.nameBn,
            dept_id: acc.user.deptIds[0] || 'casting',
            dept_name_en: acc.user.deptNameEn,
            dept_name_bn: acc.user.deptNameBn,
            avatar_url: acc.user.avatarUrl,
          }),
        ]
      );
      userId = res.rows[0]?.id;
      console.log('Created auth user directly:', acc.email, userId);
    }

    if (userId) {
      await pool.query(
        'UPDATE auth.users SET email_confirmed_at = COALESCE(email_confirmed_at, now()) WHERE id = $1',
        [userId]
      );
      await pool.query(
        `INSERT INTO public.profiles (id, emp_id, email, name_en, name_bn, role, dept_ids, dept_name_en, dept_name_bn, avatar_url, locale, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true)
         ON CONFLICT (id) DO UPDATE SET
           role = EXCLUDED.role,
           emp_id = EXCLUDED.emp_id,
           name_en = EXCLUDED.name_en,
           name_bn = EXCLUDED.name_bn,
           dept_ids = EXCLUDED.dept_ids,
           dept_name_en = EXCLUDED.dept_name_en,
           dept_name_bn = EXCLUDED.dept_name_bn,
           avatar_url = EXCLUDED.avatar_url`,
        [
          userId,
          acc.user.empId,
          acc.email,
          acc.user.nameEn,
          acc.user.nameBn,
          acc.user.role,
          acc.user.deptIds,
          acc.user.deptNameEn,
          acc.user.deptNameBn,
          acc.user.avatarUrl,
          acc.user.locale || 'bn',
        ]
      );
    }
  }

  // 2. Seed Departments
  for (const d of INITIAL_DEPARTMENTS) {
    const custom = INITIAL_CUSTOM_DEPARTMENTS.find(c => c.id === d.deptId);
    await pool.query(
      `INSERT INTO public.departments (dept_id, name_en, name_bn, head_emp_id, short_code, description_bn, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (dept_id) DO UPDATE SET name_en = EXCLUDED.name_en, name_bn = EXCLUDED.name_bn`,
      [d.deptId, d.nameEn, d.nameBn, d.headEmpId, (custom as any)?.shortCode || d.deptId.toUpperCase(), (custom as any)?.descriptionBn || '', d.isActive]
    );
  }

  // 3. Seed Sections
  for (const s of INITIAL_SECTIONS) {
    await pool.query(
      `INSERT INTO public.sections (section_id, dept_id, name_en, name_bn, supervisor_emp_id, is_active)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (section_id) DO NOTHING`,
      [s.sectionId, s.deptId, s.nameEn, s.nameBn, s.supervisorEmpId, s.isActive]
    );
  }

  // 4. Seed Designations
  for (const des of INITIAL_DESIGNATIONS) {
    await pool.query(
      `INSERT INTO public.designations (id, name_en, name_bn, level)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO NOTHING`,
      [des.id, des.nameEn, des.nameBn, des.level]
    );
  }

  // 5. Seed Employee Types
  for (const et of INITIAL_EMPLOYEE_TYPES) {
    await pool.query(
      `INSERT INTO public.employee_types (id, name_en, name_bn, category, description_bn, is_active)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO NOTHING`,
      [et.id, et.nameEn, et.nameBn, (et as any).category || 'staff', (et as any).descriptionBn || '', true]
    );
  }

  // 6. Seed Shifts
  for (const sh of INITIAL_SHIFTS) {
    await pool.query(
      `INSERT INTO public.shifts (shift_id, name, name_bn, start_time, end_time, crosses_midnight, break_minutes, work_minutes, grace_minutes, late_after_minutes, early_out_before_minutes, color, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (shift_id) DO NOTHING`,
      [sh.shiftId, sh.name, sh.nameBn, sh.start, sh.end, sh.crossesMidnight, sh.breakMinutes, sh.workMinutes, sh.graceMinutes, sh.lateAfterMinutes, sh.earlyOutBeforeMinutes, sh.color, sh.isActive]
    );
  }

  // 7. Seed Leave Types
  for (const lt of INITIAL_LEAVE_TYPES) {
    await pool.query(
      `INSERT INTO public.leave_types (code, name_en, name_bn, annual_quota, carry_forward, max_carry_days, paid, encashable, allow_half_day, color, description_en, description_bn)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (code) DO NOTHING`,
      [lt.code, lt.nameEn, lt.nameBn, lt.annualQuota, lt.carryForward, lt.maxCarryDays, lt.paid, lt.encashable, lt.allowHalfDay, lt.color, lt.descriptionEn || '', lt.descriptionBn || '']
    );
  }

  // 8. Seed Holidays
  for (const h of INITIAL_HOLIDAYS_2026) {
    await pool.query(
      `INSERT INTO public.holidays (id, date, name_en, name_bn, type, applies_to, year)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [h.id, h.date, h.nameEn, h.nameBn, h.type, h.appliesTo, h.year]
    );
  }

  // 9. Seed Employees
  for (const emp of INITIAL_EMPLOYEES) {
    await pool.query(
      `INSERT INTO public.employees (emp_id, device_code, name_en, name_bn, photo_url, gender, dob, phone, work_email, home_district_id, dept_id, section_id, designation_id, status, access_tag, is_active, data)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       ON CONFLICT (emp_id) DO NOTHING`,
      [
        emp.empId,
        emp.deviceCode,
        emp.nameEn,
        emp.nameBn,
        emp.photoUrl,
        emp.gender,
        emp.dob,
        emp.phone,
        emp.workEmail,
        emp.homeDistrictId,
        emp.employment.deptId,
        emp.employment.sectionId,
        emp.employment.designationId,
        emp.status,
        emp.accessTag || 'employee',
        emp.isActive,
        JSON.stringify(emp),
      ]
    );
  }

  // 10. Seed Attendance Logs
  for (const log of INITIAL_ATTENDANCE_LOGS) {
    await pool.query(
      `INSERT INTO public.attendance_logs (id, emp_id, emp_name, dept_id, section_id, date_key, month, year, shift_id, shift_start, shift_end, in_at, out_at, punch_count, worked_minutes, late_minutes, is_late, early_out_minutes, ot_minutes, status, leave_request_id, leave_type_id, adjusted, adjustment_id, manual_entry, locked)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)
       ON CONFLICT (id) DO NOTHING`,
      [
        log.id, log.empId, log.empName, log.deptId, log.sectionId, log.dateKey, log.month, log.year,
        log.shiftId, log.shiftStart, log.shiftEnd, log.inAt, log.outAt, log.punchCount,
        log.workedMinutes, log.lateMinutes, log.isLate, log.earlyOutMinutes, log.otMinutes,
        log.status, log.leaveRequestId || null, log.leaveTypeId || null, log.adjusted, log.adjustmentId || null,
        log.manualEntry, log.locked,
      ]
    );
  }

  // 11. Seed Adjustments
  for (const adj of INITIAL_ADJUSTMENTS) {
    await pool.query(
      `INSERT INTO public.attendance_adjustments (id, emp_id, emp_name, dept_id, date_key, type, requested_in, requested_out, reason, attachment_url, status, approver_emp_id, approver_role, decided_by, decided_at, decision_note, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (id) DO NOTHING`,
      [adj.id, adj.empId, adj.empName, adj.deptId, adj.dateKey, adj.type, adj.requestedIn || null, adj.requestedOut || null, adj.reason, adj.attachmentUrl || null, adj.status, adj.approverEmpId, adj.approverRole, adj.decidedBy || null, adj.decidedAt || null, adj.decisionNote || null, adj.createdAt]
    );
  }

  // 12. Seed Leave Requests
  for (const lr of INITIAL_LEAVE_REQUESTS) {
    await pool.query(
      `INSERT INTO public.leave_requests (id, emp_id, emp_name, dept_id, photo_url, leave_type_id, leave_type_code, from_date, to_date, half_day, total_days, reason, attachment_url, status, chain, current_level, pending_approver_emp_ids, applied_by, applied_at, final_decision_at, attendance_filled)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       ON CONFLICT (id) DO NOTHING`,
      [lr.id, lr.empId, lr.empName, lr.deptId, lr.photoUrl, lr.leaveTypeId, lr.leaveTypeCode, lr.fromDate, lr.toDate, lr.halfDay, lr.totalDays, lr.reason, lr.attachmentUrl || null, lr.status, JSON.stringify(lr.chain), lr.currentLevel, JSON.stringify(lr.pendingApproverEmpIds), lr.appliedBy, lr.appliedAt, lr.finalDecisionAt || null, lr.attendanceFilled]
    );
  }

  // 13. Seed Leave Balances
  for (const [empId, bal] of Object.entries(INITIAL_LEAVE_BALANCES)) {
    await pool.query(
      `INSERT INTO public.leave_balances (emp_id, year, balances)
       VALUES ($1, $2, $3)
       ON CONFLICT (emp_id, year) DO NOTHING`,
      [empId, bal.year, JSON.stringify(bal.balances)]
    );
  }

  // 14. Seed Overtime
  for (const ot of INITIAL_OVERTIME_RECORDS) {
    await pool.query(
      `INSERT INTO public.overtime_records (id, emp_id, emp_name, dept_id, date_key, shift_id, system_minutes, requested_minutes, approved_minutes, day_type, multiplier, reason, status, approver_emp_id, decided_by, decided_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       ON CONFLICT (id) DO NOTHING`,
      [ot.id, ot.empId, ot.empName, ot.deptId, ot.dateKey, ot.shiftId, ot.systemMinutes, ot.requestedMinutes, ot.approvedMinutes, ot.dayType, ot.multiplier, ot.reason, ot.status, ot.approverEmpId, ot.decidedBy || null, ot.decidedAt || null]
    );
  }

  // 15. Seed Notices
  for (const n of INITIAL_NOTICES) {
    await pool.query(
      `INSERT INTO public.notices (id, title_en, title_bn, body_en, body_bn, audience, pinned, publish_at, expire_at, author, attachment_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO NOTHING`,
      [n.id, n.titleEn, n.titleBn, n.bodyEn, n.bodyBn, JSON.stringify(n.audience), n.pinned, n.publishAt, n.expireAt, n.author, n.attachmentUrl || null]
    );
  }

  // 16. Seed Notifications
  for (const nt of INITIAL_NOTIFICATIONS) {
    await pool.query(
      `INSERT INTO public.notifications (id, to_emp_id, type, title_en, title_bn, body_en, body_bn, ref_collection, ref_id, is_read, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO NOTHING`,
      [nt.id, nt.toEmpId, nt.type, nt.titleEn, nt.titleBn, nt.bodyEn, nt.bodyBn, nt.refCollection || null, nt.refId || null, nt.isRead, nt.createdAt]
    );
  }

  // 17. Seed Audit Logs
  for (const a of INITIAL_AUDIT_LOGS) {
    await pool.query(
      `INSERT INTO public.audit_logs (id, actor_emp_id, actor_name, actor_role, action, target_collection, target_id, details, timestamp)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (id) DO NOTHING`,
      [a.id, a.actorEmpId, a.actorName, a.actorRole, a.action, a.targetCollection, a.targetId, a.details, a.timestamp]
    );
  }

  // 18. Seed Role Permissions
  for (const [role, perms] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
    await pool.query(
      `INSERT INTO public.role_permissions (role, permissions)
       VALUES ($1, $2)
       ON CONFLICT (role) DO NOTHING`,
      [role, JSON.stringify(perms)]
    );
  }

  // 19. Seed Biometric Logs (latest 150 logs)
  const rawBiometrics = generate30DaysBiometricLogs(INITIAL_EMPLOYEES).slice(0, 150);
  for (const b of rawBiometrics) {
    await pool.query(
      `INSERT INTO public.biometric_logs (id, emp_id, device_code, emp_name, dept_id, punch_time, date_key, verify_mode, status_code, device_sn, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO NOTHING`,
      [b.id, b.empId, b.deviceUserId || b.empId, b.empNameEn, b.deptId, b.punchTime, b.dateKey, b.verifyMode, b.punchState === 'check_out' ? 1 : 0, b.deviceId, 'BIOMETRIC_DEVICE']
    );
  }

  console.log('ALL SEED DATA INSERTED INTO SUPABASE SUCCESSFULLY!');
  await pool.end();
}

main().catch(err => {
  console.error('Seed failed:', err);
  process.exit(1);
});
