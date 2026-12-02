import { supabase, deleteFileFromStorage } from '../lib/supabase';
import {
  AttendanceAdjustment,
  AttendanceRecord,
  AuditLogItem,
  Department,
  Designation,
  Employee,
  Holiday,
  LeaveBalance,
  LeaveRequest,
  LeaveType,
  Notice,
  NotificationItem,
  OvertimeRecord,
  Role,
  Section,
  Shift,
  UserSession,
} from '../types';
import { RolePermissionMap, DEFAULT_ROLE_PERMISSIONS } from '../data/permissionsData';
import { isDemoAvatarUrl, resolveEmployeeAvatar } from '../utils/avatar';

// ============================================================================
// PROFILES & AUTH USERS
// ============================================================================
export function mapProfileRowToUserSession(row: any): UserSession {
  return {
    uid: row.id,
    empId: row.emp_id,
    nameEn: row.name_en,
    nameBn: row.name_bn || row.name_en,
    email: row.email,
    role: row.role as Role,
    deptIds: Array.isArray(row.dept_ids) ? row.dept_ids : ['casting'],
    deptNameEn: row.dept_name_en || 'Casting & Moulding',
    deptNameBn: row.dept_name_bn || 'কাস্টিং ও মোল্ডিং',
    avatarUrl: resolveEmployeeAvatar(row.avatar_url),
    locale: (row.locale as 'en' | 'bn') || 'bn',
    active: row.active !== false,
    mustChangePassword: Boolean(row.must_change_password),
  };
}

export async function fetchUserProfile(userId: string): Promise<UserSession | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();
  if (error || !data) return null;
  const session = mapProfileRowToUserSession(data);
  if (data.emp_id) {
    const { data: empRow } = await supabase
      .from('employees')
      .select('photo_url')
      .eq('emp_id', data.emp_id)
      .maybeSingle();
    if (empRow?.photo_url && !isDemoAvatarUrl(empRow.photo_url)) {
      session.avatarUrl = empRow.photo_url;
    }
  }
  return session;
}

const PAGE_SIZE = 1000;

async function fetchAllPaginated(table: string, orderCol?: string, ascending = true): Promise<any[]> {
  const allRows: any[] = [];
  let from = 0;
  while (true) {
    let query = supabase.from(table).select('*').range(from, from + PAGE_SIZE - 1);
    if (orderCol) {
      query = query.order(orderCol, { ascending });
    }
    const { data, error } = await query;
    if (error || !data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return allRows;
}

export async function fetchAllProfiles(): Promise<UserSession[]> {
  const data = await fetchAllPaginated('profiles', 'created_at', true);
  return data.map(mapProfileRowToUserSession);
}

export async function updateUserProfileRole(
  userId: string,
  updates: { role?: Role; deptIds?: string[]; deptNameEn?: string; deptNameBn?: string; active?: boolean }
) {
  const payload: Record<string, any> = { updated_at: new Date().toISOString() };
  if (updates.role !== undefined) payload.role = updates.role;
  if (updates.deptIds !== undefined) payload.dept_ids = updates.deptIds;
  if (updates.deptNameEn !== undefined) payload.dept_name_en = updates.deptNameEn;
  if (updates.deptNameBn !== undefined) payload.dept_name_bn = updates.deptNameBn;
  if (updates.active !== undefined) payload.active = updates.active;

  const { error } = await supabase.from('profiles').update(payload).eq('id', userId);
  if (error) throw error;
}

async function safeParseJson(res: Response): Promise<any> {
  const text = await res.text();
  if (!text || !text.trim()) {
    return { ok: false, error: `Empty response from server (HTTP ${res.status}).` };
  }
  try {
    return JSON.parse(text);
  } catch {
    return {
      ok: false,
      error: `Server returned non-JSON (HTTP ${res.status}). Please check the backend API deployment.`,
    };
  }
}

export async function createAuthUserViaServer(payload: {
  email: string;
  deliveryEmail?: string;
  password: string;
  empId: string;
  nameEn: string;
  nameBn: string;
  role: Role;
  deptId: string;
  deptNameEn: string;
  deptNameBn: string;
  avatarUrl?: string;
  sendEmail?: boolean;
  portalUrl?: string;
}): Promise<{
  ok: boolean;
  user?: UserSession;
  emailDispatch?: {
    to: string;
    sent: boolean;
    reason?: string;
    mailtoUrl: string;
    textSummary: string;
  };
  error?: string;
}> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token || '';
  const res = await fetch('/api/admin/create-user', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      ...payload,
      portalUrl: payload.portalUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
    }),
  });
  return safeParseJson(res);
}

export async function updateAuthUserViaServer(payload: {
  uid: string;
  email: string;
  deliveryEmail?: string;
  password?: string;
  empId: string;
  nameEn: string;
  nameBn: string;
  role: Role;
  deptId: string;
  deptNameEn: string;
  deptNameBn: string;
  active?: boolean;
  sendEmail?: boolean;
}) {
  const res = await fetch('/api/admin/update-user', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      portalUrl: typeof window !== 'undefined' ? window.location.origin : '',
    }),
  });
  return safeParseJson(res);
}

export async function deleteAuthUserViaServer(userId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('admin_delete_user', { target_uid: userId });
    if (!error && data && typeof data === 'object') {
      return data as { ok: boolean; error?: string };
    }
  } catch {
    // fallback to server endpoint
  }
  const res = await fetch(`/api/admin/delete-user/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    return { ok: false, error: `Server returned non-JSON (HTTP ${res.status}). Backend API route unavailable.` };
  }
  return res.json();
}

export async function sendNotificationEmail(payload: {
  toEmail: string;
  subject: string;
  bodyEn: string;
  bodyBn?: string;
}) {
  try {
    const res = await fetch('/api/admin/send-notification-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch {
    return { ok: false, sent: false };
  }
}

// ============================================================================
// MASTER ORG DATA
// ============================================================================
export async function fetchMasterOrgData(): Promise<{
  departments: Department[];
  sections: Section[];
  designations: Designation[];
  employeeTypes: Array<{ id: string; nameEn: string; nameBn: string; category?: string; descriptionBn?: string }>;
  shifts: Shift[];
  leaveTypes: LeaveType[];
  holidays: Holiday[];
}> {
  const [deptsRes, secsRes, desRes, etRes, shiftsRes, ltRes, holRes] = await Promise.all([
    supabase.from('departments').select('*').order('dept_id'),
    supabase.from('sections').select('*').order('section_id'),
    supabase.from('designations').select('*').order('level'),
    supabase.from('employee_types').select('*').order('id'),
    supabase.from('shifts').select('*').order('shift_id'),
    supabase.from('leave_types').select('*').order('code'),
    supabase.from('holidays').select('*').order('date'),
  ]);

  return {
    departments: (deptsRes.data || []).map((d: any) => ({
      deptId: d.dept_id,
      nameEn: d.name_en,
      nameBn: d.name_bn,
      headEmpId: d.head_emp_id,
      isActive: d.is_active,
    })),
    sections: (secsRes.data || []).map((s: any) => ({
      sectionId: s.section_id,
      deptId: s.dept_id,
      nameEn: s.name_en,
      nameBn: s.name_bn,
      supervisorEmpId: s.supervisor_emp_id,
      isActive: s.is_active,
    })),
    designations: (desRes.data || []).map((d: any) => ({
      id: d.id,
      nameEn: d.name_en,
      nameBn: d.name_bn,
      level: d.level,
    })),
    employeeTypes: (etRes.data || []).map((et: any) => ({
      id: et.id,
      nameEn: et.name_en,
      nameBn: et.name_bn,
      category: et.category,
      descriptionBn: et.description_bn,
    })),
    shifts: (shiftsRes.data || []).map((s: any) => ({
      shiftId: s.shift_id,
      name: s.name,
      nameBn: s.name_bn,
      start: s.start_time,
      end: s.end_time,
      crossesMidnight: s.crosses_midnight,
      breakMinutes: s.break_minutes,
      workMinutes: s.work_minutes,
      graceMinutes: s.grace_minutes,
      lateAfterMinutes: s.late_after_minutes,
      earlyOutBeforeMinutes: s.early_out_before_minutes,
      color: s.color,
      isActive: s.is_active,
    })),
    leaveTypes: (ltRes.data || []).map((l: any) => ({
      code: l.code,
      nameEn: l.name_en,
      nameBn: l.name_bn,
      annualQuota: l.annual_quota,
      carryForward: l.carry_forward,
      maxCarryDays: l.max_carry_days,
      paid: l.paid,
      encashable: l.encashable,
      allowHalfDay: l.allow_half_day,
      color: l.color,
      descriptionEn: l.description_en,
      descriptionBn: l.description_bn,
    })),
    holidays: (holRes.data || []).map((h: any) => ({
      id: h.id,
      date: h.date,
      nameEn: h.name_en,
      nameBn: h.name_bn,
      type: h.type,
      appliesTo: h.applies_to || ['all'],
      year: h.year,
    })),
  };
}

// ============================================================================
// EMPLOYEES
// ============================================================================
export async function fetchEmployees(): Promise<Employee[]> {
  const data = await fetchAllPaginated('employees', 'emp_id', true);
  if (!data || data.length === 0) return [];
  return data.map((row: any) => {
    const rawData = row.data || {};
    const districtId = row.home_district_id || rawData.homeDistrictId || 'habiganj';
    const deptId = row.dept_id || rawData.employment?.deptId || 'casting';
    const sectionId = row.section_id || rawData.employment?.sectionId || 'casting';
    const designationId = row.designation_id || rawData.employment?.designationId || 'desig-6';

    const safeAddress = rawData.address || {
      permanent: {
        divisionId: 'sylhet',
        districtId,
        upazila: 'Madhabpur',
        details: 'Madhabpur, Habiganj',
      },
      present: {
        divisionId: 'sylhet',
        districtId,
        upazila: 'Madhabpur',
        details: 'Madhabpur, Habiganj',
      },
    };

    const safeEmployment = {
      joinDate: row.created_at ? row.created_at.slice(0, 10) : '2024-01-01',
      confirmationDate: null,
      type: 'permanent',
      deptId,
      deptName: rawData.employment?.deptName || 'Casting & Moulding',
      sectionId,
      sectionName: rawData.employment?.sectionName || 'Casting Line',
      designationId,
      designationName: rawData.employment?.designationName || 'Worker',
      gradeId: 'G-6',
      locationId: 'factory-habiganj',
      managerEmpId: '1012',
      hodEmpId: '1003',
      ...(rawData.employment || {}),
    };

    return {
      ...rawData,
      empId: row.emp_id,
      deviceCode: row.device_code || row.emp_id,
      nameEn: row.name_en,
      nameBn: row.name_bn || row.name_en,
      photoUrl: resolveEmployeeAvatar(row.photo_url),
      gender: row.gender || 'male',
      dob: row.dob || '1995-01-01',
      phone: row.phone || '',
      workEmail: row.work_email || `emp${row.emp_id}@charuceramic.com`,
      homeDistrictId: districtId,
      status: row.status || 'active',
      accessTag: row.access_tag || 'employee',
      isActive: row.is_active !== false,
      address: safeAddress,
      employment: safeEmployment,
    } as Employee;
  });
}

export async function upsertEmployee(emp: Employee) {
  const { error } = await supabase.from('employees').upsert({
    emp_id: emp.empId,
    device_code: emp.deviceCode,
    name_en: emp.nameEn,
    name_bn: emp.nameBn,
    photo_url: emp.photoUrl,
    gender: emp.gender,
    dob: emp.dob,
    phone: emp.phone,
    work_email: emp.workEmail,
    home_district_id: emp.homeDistrictId,
    dept_id: emp.employment.deptId,
    section_id: emp.employment.sectionId,
    designation_id: emp.employment.designationId,
    status: emp.status,
    access_tag: emp.accessTag || 'employee',
    is_active: emp.isActive,
    data: emp,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
  if (emp.photoUrl && !isDemoAvatarUrl(emp.photoUrl)) {
    await supabase
      .from('profiles')
      .update({ avatar_url: emp.photoUrl, updated_at: new Date().toISOString() })
      .eq('emp_id', emp.empId)
      .then(() => {}, () => {});
  }
}

// ============================================================================
// ATTENDANCE LOGS
// ============================================================================
function mapAttendanceRow(r: any): AttendanceRecord {
  return {
    id: r.id,
    empId: r.emp_id,
    empName: r.emp_name,
    deptId: r.dept_id,
    sectionId: r.section_id,
    dateKey: r.date_key,
    month: r.month,
    year: r.year,
    shiftId: r.shift_id,
    shiftStart: r.shift_start,
    shiftEnd: r.shift_end,
    inAt: r.in_at,
    outAt: r.out_at,
    punchCount: r.punch_count,
    workedMinutes: r.worked_minutes,
    lateMinutes: r.late_minutes,
    isLate: r.is_late,
    earlyOutMinutes: r.early_out_minutes,
    otMinutes: r.ot_minutes,
    status: r.status,
    leaveRequestId: r.leave_request_id,
    leaveTypeId: r.leave_type_id,
    adjusted: r.adjusted,
    adjustmentId: r.adjustment_id,
    manualEntry: r.manual_entry,
    locked: r.locked,
    isTyDuty: Boolean(r.is_ty_duty || r.leave_type_id === 'TY'),
  };
}

function toAttendanceDbRow(a: AttendanceRecord) {
  return {
    id: a.id,
    emp_id: a.empId,
    emp_name: a.empName,
    dept_id: a.deptId,
    section_id: a.sectionId,
    date_key: a.dateKey,
    month: a.month,
    year: a.year,
    shift_id: a.shiftId,
    shift_start: a.shiftStart,
    shift_end: a.shiftEnd,
    in_at: a.inAt,
    out_at: a.outAt,
    punch_count: a.punchCount,
    worked_minutes: a.workedMinutes,
    late_minutes: a.lateMinutes,
    is_late: a.isLate,
    early_out_minutes: a.earlyOutMinutes,
    ot_minutes: a.otMinutes,
    status: a.status,
    leave_request_id: a.leaveRequestId || null,
    leave_type_id: a.leaveTypeId || null,
    adjusted: a.adjusted,
    adjustment_id: a.adjustmentId || null,
    manual_entry: a.manualEntry,
    locked: a.locked,
    is_ty_duty: Boolean(a.isTyDuty || a.leaveTypeId === 'TY'),
  };
}

export async function upsertEmployeesBatch(emps: Employee[]) {
  const uniqueMap = new Map<string, Employee>();
  for (const emp of emps) {
    const id = String(emp.empId || '').trim();
    if (id && !uniqueMap.has(id)) {
      uniqueMap.set(id, { ...emp, empId: id });
    }
  }
  const uniqueList = Array.from(uniqueMap.values());
  if (uniqueList.length === 0) return;
  const now = new Date().toISOString();
  const CHUNK_SIZE = 200;

  for (let i = 0; i < uniqueList.length; i += CHUNK_SIZE) {
    const chunk = uniqueList.slice(i, i + CHUNK_SIZE).map(emp => ({
      emp_id: emp.empId,
      device_code: emp.deviceCode,
      name_en: emp.nameEn,
      name_bn: emp.nameBn,
      photo_url: emp.photoUrl,
      gender: emp.gender,
      dob: emp.dob,
      phone: emp.phone,
      work_email: emp.workEmail,
      home_district_id: emp.homeDistrictId,
      dept_id: emp.employment.deptId,
      section_id: emp.employment.sectionId,
      designation_id: emp.employment.designationId,
      status: emp.status,
      access_tag: emp.accessTag || 'employee',
      is_active: emp.isActive,
      data: emp,
      updated_at: now,
    }));
    const { error } = await supabase.from('employees').upsert(chunk, { onConflict: 'emp_id' });
    if (error) throw error;
  }
}

export async function fetchAttendanceLogs(): Promise<AttendanceRecord[]> {
  const data = await fetchAllPaginated('attendance_logs', 'date_key', false);
  return data.map(mapAttendanceRow);
}

export async function upsertAttendanceLogs(records: AttendanceRecord[]) {
  if (records.length === 0) return;
  const { error } = await supabase
    .from('attendance_logs')
    .upsert(records.map(toAttendanceDbRow));
  if (error) throw error;
}

export async function updateAttendanceLogByEmpDate(
  empId: string,
  dateKey: string,
  patch: Partial<AttendanceRecord>
) {
  const dbPatch: Record<string, any> = {};
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.isLate !== undefined) dbPatch.is_late = patch.isLate;
  if (patch.lateMinutes !== undefined) dbPatch.late_minutes = patch.lateMinutes;
  if (patch.adjusted !== undefined) dbPatch.adjusted = patch.adjusted;
  if (patch.adjustmentId !== undefined) dbPatch.adjustment_id = patch.adjustmentId;
  if (patch.inAt !== undefined) dbPatch.in_at = patch.inAt;
  if (patch.outAt !== undefined) dbPatch.out_at = patch.outAt;

  const { error } = await supabase
    .from('attendance_logs')
    .update(dbPatch)
    .eq('emp_id', empId)
    .eq('date_key', dateKey);
  if (error) throw error;
}

// ============================================================================
// ADJUSTMENTS
// ============================================================================
export async function fetchAdjustments(): Promise<AttendanceAdjustment[]> {
  const { data, error } = await supabase
    .from('attendance_adjustments')
    .select('*')
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return data.map((a: any) => ({
    id: a.id,
    empId: a.emp_id,
    empName: a.emp_name,
    deptId: a.dept_id,
    dateKey: a.date_key,
    fromDate: a.from_date || a.date_key,
    toDate: a.to_date || a.date_key,
    type: a.type,
    requestedIn: a.requested_in,
    requestedOut: a.requested_out,
    reason: a.reason,
    attachmentUrl: a.attachment_url,
    status: a.status,
    approverEmpId: a.approver_emp_id,
    approverRole: a.approver_role,
    decidedBy: a.decided_by,
    decidedAt: a.decided_at,
    decisionNote: a.decision_note,
    createdAt: a.created_at,
  }));
}

export async function insertAdjustment(adj: AttendanceAdjustment) {
  const { error } = await supabase.from('attendance_adjustments').upsert({
    id: adj.id,
    emp_id: adj.empId,
    emp_name: adj.empName,
    dept_id: adj.deptId,
    date_key: adj.dateKey,
    from_date: adj.fromDate || adj.dateKey,
    to_date: adj.toDate || adj.dateKey,
    type: adj.type,
    requested_in: adj.requestedIn || null,
    requested_out: adj.requestedOut || null,
    reason: adj.reason,
    attachment_url: adj.attachmentUrl || null,
    status: adj.status,
    approver_emp_id: adj.approverEmpId,
    approver_role: adj.approverRole,
    decided_by: adj.decidedBy || null,
    decided_at: adj.decidedAt || null,
    decision_note: adj.decisionNote || null,
    created_at: adj.createdAt,
  });
  if (error) throw error;
}

export async function upsertCustomShiftOverride(params: {
  empId: string;
  dateKey: string;
  shiftStart: string;
  shiftEnd?: string;
  note?: string;
  updatedBy?: string;
}) {
  const id = `cso-${params.empId}-${params.dateKey}`;
  const { error } = await supabase.from('custom_shift_overrides').upsert(
    {
      id,
      emp_id: params.empId,
      date_key: params.dateKey,
      shift_start: params.shiftStart,
      shift_end: params.shiftEnd || '17:00',
      note: params.note || null,
      updated_by: params.updatedBy || null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'emp_id,date_key' }
  );
  if (error) throw error;
}

export async function updateAdjustmentDecision(
  adjId: string,
  decision: 'approved' | 'rejected',
  decidedBy: string,
  note: string
) {
  const { error } = await supabase
    .from('attendance_adjustments')
    .update({
      status: decision,
      decided_by: decidedBy,
      decided_at: new Date().toISOString(),
      decision_note: note,
    })
    .eq('id', adjId);
  if (error) throw error;
}

// ============================================================================
// LEAVE REQUESTS & BALANCES
// ============================================================================
export async function fetchLeaveRequests(): Promise<LeaveRequest[]> {
  const { data, error } = await supabase
    .from('leave_requests')
    .select('*')
    .order('applied_at', { ascending: false });
  if (error || !data) return [];
  return data.map((r: any) => ({
    id: r.id,
    empId: r.emp_id,
    empName: r.emp_name,
    deptId: r.dept_id,
    photoUrl: r.photo_url,
    leaveTypeId: r.leave_type_id,
    leaveTypeCode: r.leave_type_code,
    fromDate: r.from_date,
    toDate: r.to_date,
    halfDay: r.half_day,
    totalDays: Number(r.total_days),
    reason: r.reason,
    attachmentUrl: r.attachment_url,
    status: r.status,
    chain: r.chain || [],
    currentLevel: r.current_level,
    pendingApproverEmpIds: r.pending_approver_emp_ids || [],
    appliedBy: r.applied_by,
    appliedAt: r.applied_at,
    finalDecisionAt: r.final_decision_at,
    attendanceFilled: r.attendance_filled,
  }));
}

export async function upsertLeaveRequest(lr: LeaveRequest) {
  const { error } = await supabase.from('leave_requests').upsert({
    id: lr.id,
    emp_id: lr.empId,
    emp_name: lr.empName,
    dept_id: lr.deptId,
    photo_url: lr.photoUrl,
    leave_type_id: lr.leaveTypeId,
    leave_type_code: lr.leaveTypeCode,
    from_date: lr.fromDate,
    to_date: lr.toDate,
    half_day: lr.halfDay,
    total_days: lr.totalDays,
    reason: lr.reason,
    attachment_url: lr.attachmentUrl || null,
    status: lr.status,
    chain: lr.chain,
    current_level: lr.currentLevel,
    pending_approver_emp_ids: lr.pendingApproverEmpIds,
    applied_by: lr.appliedBy,
    applied_at: lr.appliedAt,
    final_decision_at: lr.finalDecisionAt || null,
    attendance_filled: lr.attendanceFilled,
  });
  if (error) throw error;
}

export async function fetchLeaveBalances(): Promise<Record<string, LeaveBalance>> {
  const data = await fetchAllPaginated('leave_balances');
  if (!data || data.length === 0) return {};
  const map: Record<string, LeaveBalance> = {};
  for (const row of data as any[]) {
    map[row.emp_id] = {
      empId: row.emp_id,
      year: row.year,
      balances: row.balances || {},
    };
  }
  return map;
}

export async function upsertLeaveBalance(bal: LeaveBalance) {
  const { error } = await supabase.from('leave_balances').upsert({
    emp_id: bal.empId,
    year: bal.year,
    balances: bal.balances,
  });
  if (error) throw error;
}

export async function upsertLeaveBalancesBatch(balances: LeaveBalance[]) {
  const uniqueMap = new Map<string, LeaveBalance>();
  for (const b of balances) {
    const id = String(b.empId || '').trim();
    if (id && !uniqueMap.has(id)) {
      uniqueMap.set(id, { ...b, empId: id });
    }
  }
  const uniqueList = Array.from(uniqueMap.values());
  if (uniqueList.length === 0) return;
  const CHUNK_SIZE = 200;
  for (let i = 0; i < uniqueList.length; i += CHUNK_SIZE) {
    const chunk = uniqueList.slice(i, i + CHUNK_SIZE).map(bal => ({
      emp_id: bal.empId,
      year: bal.year,
      balances: bal.balances,
    }));
    const { error } = await supabase.from('leave_balances').upsert(chunk);
    if (error) throw error;
  }
}

// ============================================================================
// OVERTIME
// ============================================================================
export async function fetchOvertimeRecords(): Promise<OvertimeRecord[]> {
  const { data, error } = await supabase
    .from('overtime_records')
    .select('*')
    .order('date_key', { ascending: false });
  if (error || !data) return [];
  return data.map((r: any) => ({
    id: r.id,
    empId: r.emp_id,
    empName: r.emp_name,
    deptId: r.dept_id,
    dateKey: r.date_key,
    shiftId: r.shift_id,
    systemMinutes: r.system_minutes,
    requestedMinutes: r.requested_minutes,
    approvedMinutes: r.approved_minutes,
    dayType: r.day_type,
    multiplier: Number(r.multiplier),
    reason: r.reason,
    status: r.status,
    approverEmpId: r.approver_emp_id,
    decidedBy: r.decided_by,
    decidedAt: r.decided_at,
  }));
}

export async function updateOvertimeDecision(
  otId: string,
  approvedMinutes: number,
  decision: 'approved' | 'rejected',
  decidedBy: string
) {
  const { error } = await supabase
    .from('overtime_records')
    .update({
      status: decision,
      approved_minutes: decision === 'approved' ? approvedMinutes : 0,
      decided_by: decidedBy,
      decided_at: new Date().toISOString(),
    })
    .eq('id', otId);
  if (error) throw error;
}

// ============================================================================
// NOTICES, NOTIFICATIONS, AUDIT LOGS, ROLE PERMISSIONS
// ============================================================================
export async function fetchNotices(): Promise<Notice[]> {
  const { data, error } = await supabase
    .from('notices')
    .select('*')
    .order('publish_at', { ascending: false });
  if (error || !data) return [];
  return data.map((n: any) => ({
    id: n.id,
    titleEn: n.title_en,
    titleBn: n.title_bn,
    bodyEn: n.body_en,
    bodyBn: n.body_bn,
    audience: n.audience,
    pinned: n.pinned,
    publishAt: n.publish_at,
    expireAt: n.expire_at,
    author: n.author,
    attachmentUrl: n.attachment_url,
  }));
}

export async function upsertNotice(n: Notice) {
  const { error } = await supabase.from('notices').upsert({
    id: n.id,
    title_en: n.titleEn,
    title_bn: n.titleBn,
    body_en: n.bodyEn,
    body_bn: n.bodyBn,
    audience: n.audience,
    pinned: n.pinned,
    publish_at: n.publishAt,
    expire_at: n.expireAt,
    author: n.author,
    attachment_url: n.attachmentUrl || null,
  });
  if (error) throw error;
}

export async function fetchNotifications(): Promise<NotificationItem[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return data.map((n: any) => ({
    id: n.id,
    toEmpId: n.to_emp_id,
    type: n.type,
    titleEn: n.title_en,
    titleBn: n.title_bn,
    bodyEn: n.body_en,
    bodyBn: n.body_bn,
    refCollection: n.ref_collection,
    refId: n.ref_id,
    isRead: n.is_read,
    createdAt: n.created_at,
  }));
}

export async function insertNotification(nt: NotificationItem) {
  const { error } = await supabase.from('notifications').upsert({
    id: nt.id,
    to_emp_id: nt.toEmpId,
    type: nt.type,
    title_en: nt.titleEn,
    title_bn: nt.titleBn,
    body_en: nt.bodyEn,
    body_bn: nt.bodyBn,
    ref_collection: nt.refCollection || null,
    ref_id: nt.refId || null,
    is_read: nt.isRead,
    created_at: nt.createdAt,
  });
  if (error) throw error;
}

export async function markNotificationRead(id: string) {
  await supabase.from('notifications').update({ is_read: true }).eq('id', id);
}

export async function fetchAuditLogs(): Promise<AuditLogItem[]> {
  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .order('timestamp', { ascending: false })
    .limit(200);
  if (error || !data) return [];
  return data.map((a: any) => ({
    id: a.id,
    actorEmpId: a.actor_emp_id,
    actorName: a.actor_name,
    actorRole: a.actor_role,
    action: a.action,
    targetCollection: a.target_collection,
    targetId: a.target_id,
    details: a.details,
    timestamp: a.timestamp,
  }));
}

export async function insertAuditLog(a: AuditLogItem) {
  const { error } = await supabase.from('audit_logs').upsert({
    id: a.id,
    actor_emp_id: a.actorEmpId,
    actor_name: a.actorName,
    actor_role: a.actorRole,
    action: a.action,
    target_collection: a.targetCollection,
    target_id: a.targetId,
    details: a.details,
    timestamp: a.timestamp,
  });
  if (error) throw error;
}

export async function fetchRolePermissions(): Promise<RolePermissionMap> {
  const { data, error } = await supabase.from('role_permissions').select('*');
  if (error || !data || data.length === 0) return DEFAULT_ROLE_PERMISSIONS;
  const map: RolePermissionMap = { ...DEFAULT_ROLE_PERMISSIONS };
  for (const row of data as any[]) {
    if (row.role in map) {
      map[row.role as Role] = row.permissions;
    }
  }
  return map;
}

export async function saveAllRolePermissions(matrix: RolePermissionMap) {
  const rows = Object.entries(matrix).map(([role, permissions]) => ({
    role,
    permissions,
    updated_at: new Date().toISOString(),
  }));
  const { error } = await supabase.from('role_permissions').upsert(rows);
  if (error) throw error;
}

// ============================================================================
// BIOMETRIC LOGS
// ============================================================================
export async function fetchBiometricLogs() {
  const { data, error } = await supabase
    .from('biometric_logs')
    .select('*')
    .order('punch_time', { ascending: false })
    .limit(500);
  if (error || !data) return [];
  return data;
}

export async function insertBiometricLog(log: {
  id: string;
  emp_id: string;
  device_code: string;
  emp_name: string;
  dept_id: string;
  punch_time: string;
  date_key: string;
  verify_mode: string;
  status_code: number;
  device_sn: string;
  source: string;
}) {
  const { error } = await supabase.from('biometric_logs').upsert(log);
  if (error) throw error;
}

export async function deleteEmployeeById(empId: string) {
  const { data: existing } = await supabase
    .from('employees')
    .select('photo_url')
    .eq('emp_id', empId)
    .maybeSingle();

  if (existing?.photo_url) {
    await deleteFileFromStorage(existing.photo_url).catch(() => {});
  }

  const { error } = await supabase.from('employees').delete().eq('emp_id', empId);
  if (error) throw error;

  // Also remove any linked profile row for this employee ID
  const { data: prof } = await supabase
    .from('profiles')
    .select('id, avatar_url')
    .eq('emp_id', empId)
    .maybeSingle();

  if (prof?.avatar_url) {
    await deleteFileFromStorage(prof.avatar_url).catch(() => {});
  }
  if (prof?.id) {
    await supabase.from('profiles').delete().eq('id', prof.id);
  }
}

// ============================================================================
// ZKTECO MULTI-TERMINAL DEVICES (SUPABASE BACKEND)
// ============================================================================
export interface ZktecoDeviceRow {
  id: string;
  deviceName: string;
  deviceId: number;
  serialNumber: string;
  ipAddress: string;
  subnetMask: string;
  gateway: string;
  dns: string;
  tcpPort: number;
  httpsEnabled: boolean;
  serverMode: string;
  cloudServerAddress: string;
  cloudServerPort: number;
  protocol: string;
  status: string;
  lastHeartbeatAt: string | null;
  totalPunches: number;
  isActive: boolean;
}

export async function fetchZktecoDevices(): Promise<ZktecoDeviceRow[]> {
  const { data, error } = await supabase
    .from('zkteco_devices')
    .select('*')
    .order('ip_address', { ascending: true });
  if (error || !data) return [];
  return data.map((d: any) => ({
    id: d.id,
    deviceName: d.device_name,
    deviceId: d.device_id,
    serialNumber: d.serial_number,
    ipAddress: d.ip_address,
    subnetMask: d.subnet_mask,
    gateway: d.gateway,
    dns: d.dns,
    tcpPort: d.tcp_port,
    httpsEnabled: d.https_enabled,
    serverMode: d.server_mode,
    cloudServerAddress: d.cloud_server_address,
    cloudServerPort: d.cloud_server_port,
    protocol: d.protocol,
    status: d.status,
    lastHeartbeatAt: d.last_heartbeat_at,
    totalPunches: d.total_punches || 0,
    isActive: d.is_active !== false,
  }));
}

export async function upsertZktecoDevice(dev: ZktecoDeviceRow) {
  const { error } = await supabase.from('zkteco_devices').upsert({
    id: dev.id,
    device_name: dev.deviceName,
    device_id: dev.deviceId,
    serial_number: dev.serialNumber,
    ip_address: dev.ipAddress,
    subnet_mask: dev.subnetMask,
    gateway: dev.gateway,
    dns: dev.dns,
    tcp_port: dev.tcpPort,
    https_enabled: dev.httpsEnabled,
    server_mode: dev.serverMode,
    cloud_server_address: dev.cloudServerAddress,
    cloud_server_port: dev.cloudServerPort,
    protocol: dev.protocol,
    status: dev.status,
    is_active: dev.isActive,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function deleteZktecoDevice(id: string) {
  const { error } = await supabase.from('zkteco_devices').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchZktecoStateConfig(): Promise<Record<string, any> | null> {
  const { data, error } = await supabase
    .from('zkteco_state')
    .select('config')
    .eq('id', 'default')
    .maybeSingle();
  if (error || !data?.config) return null;
  return data.config as Record<string, any>;
}

export async function saveZktecoStateConfig(config: Record<string, any>) {
  const { error } = await supabase.from('zkteco_state').upsert({
    id: 'default',
    config,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}
