/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Charu HCM — Attendance View (My Log & Team Grid / Employee Summary)
 * Conforms to PRD §5.6, App-Flow F2/F4/F5, and UI-Spec §6.6
 */

import React, { useState, useMemo } from 'react';
import { DEFAULT_AVATAR_URL, handleAvatarError, resolveEmployeeAvatar } from '../utils/avatar';
import {
  Clock,
  Calendar,
  AlertCircle,
  CheckCircle,
  FileEdit,
  Filter,
  Download,
  Search,
  User,
  PlusCircle,
  ChevronLeft,
  ChevronRight,
  Info,
  Fingerprint,
  FileSpreadsheet,
} from 'lucide-react';
import { AttendanceAdjustment, AttendanceRecord, Employee, Holiday, LeaveRequest, Locale, Role, Shift } from '../types';
import { getEffectiveCustomShiftTime, resolveEmployeeShiftForDate } from '../utils/rules';
import { formatLocalizedNumber, formatLocalizedDate, toBanglaDigits } from '../data/translations';
import { CHARU_FACTORY_SECTIONS, isEntityInAllowedSections } from '../data/charuSectionsData';
import { BiometricLogs } from './BiometricLogs';
import { LiveAttendanceMonitor } from './LiveAttendanceMonitor';
import { ExcelAttendanceDatabase } from './ExcelAttendanceDatabase';

interface AttendanceViewProps {
  currentEmpId: string;
  currentRole: Role;
  locale: Locale;
  attendanceLogs: AttendanceRecord[];
  employees: Employee[];
  shifts: Shift[];
  leaveRequests?: LeaveRequest[];
  holidays?: Holiday[];
  adjustments?: AttendanceAdjustment[];
  onRequestAdjustment: (record: AttendanceRecord) => void;
  onDecideAdjustment?: (adjId: string, decision: 'approved' | 'rejected', note: string) => void;
  onManualAttendanceSave: (record: Partial<AttendanceRecord>) => void;
  canManualEntry?: boolean;
  canViewTeam?: boolean;
  canViewBiometricLogs?: boolean;
  canViewLiveAttendance?: boolean;
  canViewAllSectionsLive?: boolean;
  currentUserDeptIds?: string[];
  currentUserDeptName?: string;
}

export const AttendanceView: React.FC<AttendanceViewProps> = ({
  currentEmpId,
  currentRole,
  locale,
  attendanceLogs,
  employees,
  shifts,
  leaveRequests = [],
  holidays = [],
  adjustments = [],
  onRequestAdjustment,
  onDecideAdjustment,
  onManualAttendanceSave,
  canManualEntry,
  canViewTeam,
  canViewBiometricLogs,
  canViewLiveAttendance,
  canViewAllSectionsLive,
  currentUserDeptIds = [],
  currentUserDeptName = '',
}) => {
  const isHR = ['superAdmin', 'hrManager', 'hrExecutive'].includes(currentRole);
  const isManager = isHR || ['hod', 'supervisor'].includes(currentRole);
  const showManualEntry = canManualEntry !== undefined ? canManualEntry : isHR;
  const showTeamGrid = canViewTeam !== undefined ? canViewTeam : isManager;
  const showBiometricLogs = canViewBiometricLogs !== undefined ? canViewBiometricLogs : isManager;
  const showLiveMonitor = canViewLiveAttendance !== undefined ? canViewLiveAttendance : isManager;

  const getBdToday = () => new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const bdToday = getBdToday();

  const getDateDaysAgo = (days: number) => {
    const d = new Date(Date.now() + 6 * 60 * 60 * 1000 - days * 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  };

  const [subTab, setSubTab] = useState<'myLog' | 'teamGrid' | 'excelDb' | 'liveMonitor' | 'manualEntry' | 'biometricLogs' | 'adjustments'>(
    isManager ? 'teamGrid' : 'myLog'
  );
  const [selectedMonth, setSelectedMonth] = useState<string>(bdToday.slice(0, 7)); // YYYY-MM
  const [myFromDate, setMyFromDate] = useState<string>(`${bdToday.slice(0, 7)}-01`);
  const [myToDate, setMyToDate] = useState<string>(bdToday);
  const [adjFromDate, setAdjFromDate] = useState<string>(`${bdToday.slice(0, 7)}-01`);
  const [adjToDate, setAdjToDate] = useState<string>(bdToday);
  const [adjStatusFilter, setAdjStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [selectedDept, setSelectedDept] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [gridMetricFilter, setGridMetricFilter] = useState<'all' | 'present' | 'late' | 'absent' | 'leaveOff'>('all');
  const [selectedDayDetail, setSelectedDayDetail] = useState<AttendanceRecord | null>(null);

  // Date Range state for Team Summary Grid (from date - to date)
  const [fromDate, setFromDate] = useState<string>(() => getDateDaysAgo(6));
  const [toDate, setToDate] = useState<string>(bdToday);

  // Manual entry form state
  const [manualEmpId, setManualEmpId] = useState<string>(employees[0]?.empId || currentEmpId || '');
  const [manualDate, setManualDate] = useState<string>(bdToday);
  const [manualIn, setManualIn] = useState<string>('08:00');
  const [manualOut, setManualOut] = useState<string>('17:00');
  const [manualReason, setManualReason] = useState<string>('');

  const shiftMonth = (delta: number) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setSelectedMonth(d.toISOString().slice(0, 7));
  };

  const formatMonthLabel = (ym: string) => {
    const [y, m] = ym.split('-').map(Number);
    const bnMonths = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
    const enMonths = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const idx = Math.max(0, Math.min(11, (m || 1) - 1));
    return locale === 'bn' ? `${bnMonths[idx]} ${toBanglaDigits(y)}` : `${enMonths[idx]} ${y}`;
  };

  const toMin = (hhmm?: string | null): number | null => {
    if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return null;
    const [h, m] = hhmm.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  // Aggregate multiple biometric punches per (empId, dateKey) into one unified daily record
  const unifiedLogs = useMemo(() => {
    const empByKey = new Map<string, Employee>();
    for (const e of employees) {
      empByKey.set(e.empId, e);
      if (e.deviceCode) empByKey.set(e.deviceCode, e);
    }

    const grouped = new Map<string, AttendanceRecord[]>();
    for (const log of attendanceLogs) {
      const key = `${log.empId}__${log.dateKey}`;
      const list = grouped.get(key) || [];
      list.push(log);
      grouped.set(key, list);
    }

    const result: AttendanceRecord[] = [];
    for (const list of grouped.values()) {
      const base = list[0];
      const emp = empByKey.get(base.empId);

      // Determine shift dynamically from Roster (A, B, N, G), custom overrides, or punch arrival time
      const firstPunch = base.inAt || (list.find(l => l.inAt)?.inAt) || null;
      const resolvedShift = resolveEmployeeShiftForDate(
        emp?.schedule,
        base.dateKey,
        firstPunch,
        (base.shiftId as any) || 'general'
      );

      const effectiveShiftStart = resolvedShift.shiftStart;
      const effectiveShiftEnd = resolvedShift.shiftEnd;
      const shiftStartM = toMin(effectiveShiftStart) ?? 480;
      const shiftEndM = toMin(effectiveShiftEnd) ?? 1020;
      const graceMinutes = resolvedShift.graceMinutes;

      if (list.length === 1) {
        const inM = toMin(base.inAt);
        const outM = toMin(base.outAt);
        // Late is strictly counted if punch is after shiftStart + 5 min grace
        const lateMin =
          !base.adjusted && inM !== null && inM > shiftStartM + graceMinutes
            ? inM - shiftStartM
            : 0;
        const rawWorked =
          base.workedMinutes > 0
            ? base.workedMinutes
            : inM !== null && outM !== null && outM > inM
            ? outM - inM - (outM - inM > 300 ? resolvedShift.breakMinutes : 0)
            : 0;
        const otMin =
          base.otMinutes > 0
            ? base.otMinutes
            : outM !== null && outM > shiftEndM
            ? outM - shiftEndM
            : 0;
        result.push({
          ...base,
          shiftId: resolvedShift.shiftId,
          shiftStart: effectiveShiftStart,
          shiftEnd: effectiveShiftEnd,
          lateMinutes: lateMin,
          isLate: base.adjusted ? false : lateMin > 0,
          isTyDuty: Boolean(base.isTyDuty || base.leaveTypeId === 'TY'),
          workedMinutes: Math.max(0, rawWorked),
          otMinutes: Math.max(0, otMin),
        });
        continue;
      }

      // Merge all punches on the same date
      const times: Array<{ str: string; min: number }> = [];
      let maxWorked = 0;
      let maxOt = 0;
      let anyAdjusted = false;
      let anyTyDuty = false;
      let leaveTypeId: string | null | undefined = base.leaveTypeId;
      let status = base.status;

      for (const r of list) {
        const inM = toMin(r.inAt);
        if (r.inAt && inM !== null) times.push({ str: r.inAt, min: inM });
        const outM = toMin(r.outAt);
        if (r.outAt && outM !== null) times.push({ str: r.outAt, min: outM });
        if (r.workedMinutes > maxWorked) maxWorked = r.workedMinutes;
        if (r.otMinutes > maxOt) maxOt = r.otMinutes;
        if (r.adjusted) anyAdjusted = true;
        if (r.isTyDuty || r.leaveTypeId === 'TY') anyTyDuty = true;
        if (r.leaveTypeId) leaveTypeId = r.leaveTypeId;
        if (r.status === 'present' || r.inAt) status = 'present';
      }

      times.sort((a, b) => a.min - b.min);
      const earliest = times[0] || null;
      const latest = times.length > 1 && times[times.length - 1].min > earliest.min ? times[times.length - 1] : null;

      // Re-resolve shift with earliest punch if available
      const accurateShift = resolveEmployeeShiftForDate(
        emp?.schedule,
        base.dateKey,
        earliest?.str || base.inAt,
        (base.shiftId as any) || 'general'
      );
      const accShiftStartM = toMin(accurateShift.shiftStart) ?? 480;
      const accShiftEndM = toMin(accurateShift.shiftEnd) ?? 1020;

      const lateMin = !anyAdjusted && earliest && earliest.min > accShiftStartM + accurateShift.graceMinutes ? earliest.min - accShiftStartM : 0;
      const computedWorked =
        earliest && latest ? latest.min - earliest.min - (latest.min - earliest.min > 300 ? accurateShift.breakMinutes : 0) : 0;
      const workedMinutes = Math.max(maxWorked, computedWorked, 0);
      const otMinutes = Math.max(maxOt, latest && latest.min > accShiftEndM ? latest.min - accShiftEndM : 0, 0);

      result.push({
        ...base,
        shiftId: accurateShift.shiftId,
        shiftStart: accurateShift.shiftStart,
        shiftEnd: accurateShift.shiftEnd,
        inAt: earliest ? earliest.str : base.inAt,
        outAt: latest ? latest.str : base.outAt,
        punchCount: Math.max(base.punchCount || 0, times.length),
        workedMinutes,
        lateMinutes: lateMin,
        isLate: anyAdjusted ? false : lateMin > 0,
        otMinutes,
        status,
        leaveTypeId,
        isTyDuty: anyTyDuty,
        adjusted: anyAdjusted,
      });
    }
    return result;
  }, [attendanceLogs, employees]);

  // Strictly filter logs for ONLY the logged-in user (currentEmpId / their deviceCode)
  const currentEmpProfile = useMemo(
    () => employees.find(e => e.empId === currentEmpId),
    [employees, currentEmpId]
  );

  const myAllLogs = useMemo(() => {
    return unifiedLogs
      .filter(
        l =>
          l.empId === currentEmpId ||
          (currentEmpProfile?.deviceCode && l.empId === currentEmpProfile.deviceCode)
      )
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [unifiedLogs, currentEmpId, currentEmpProfile]);

  const myLogs = useMemo(() => {
    return myAllLogs.filter(l => {
      if (myFromDate && l.dateKey < myFromDate) return false;
      if (myToDate && l.dateKey > myToDate) return false;
      return true;
    });
  }, [myAllLogs, myFromDate, myToDate]);

  // Today log strictly for the logged-in user
  const todayRecord = myAllLogs.find(l => l.dateKey === bdToday) || null;

  // Include all employees from Supabase, plus any employee who made a biometric punch
  const allDisplayEmployees = useMemo(() => {
    const list = [...employees];
    const empIds = new Set(list.map(e => e.empId));

    for (const log of attendanceLogs) {
      if (log.empId && !empIds.has(log.empId)) {
        empIds.add(log.empId);
        list.push({
          empId: log.empId,
          deviceCode: log.empId,
          nameEn: log.empName || `Employee #${log.empId}`,
          nameBn: log.empName || `কর্মী #${log.empId}`,
          photoUrl: DEFAULT_AVATAR_URL,
          gender: 'male',
          dob: '1995-01-01',
          phone: '',
          workEmail: '',
          address: {
            permanent: { divisionId: 'dhaka', districtId: 'gazipur', upazila: 'sreepur', details: 'Charu Ceramic Factory' },
            present: { divisionId: 'dhaka', districtId: 'gazipur', upazila: 'sreepur', details: 'Charu Ceramic Factory' },
          },
          homeDistrictId: 'gazipur',
          employment: {
            joinDate: '2026-01-01',
            type: 'worker',
            deptId: log.deptId || 'casting',
            deptName: log.deptId || 'Casting',
            sectionId: log.sectionId || 'common',
            sectionName: log.sectionId || 'Common',
            designationId: 'staff',
            designationName: 'Staff',
            gradeId: 'L6',
            locationId: 'factory',
            managerEmpId: '',
            hodEmpId: '',
          },
          schedule: {
            defaultShiftId: 'general',
            weeklyOff: { mode: 'weekday', weekday: 5 },
          },
          status: 'active',
          isActive: true,
          accessTag: 'employee',
        } as unknown as Employee);
      }
    }
    return list;
  }, [employees, attendanceLogs]);

  const isRestrictedToOwnSection = currentRole !== 'superAdmin' && canViewAllSectionsLive === false;

  const allowedDeptTokens = useMemo(() => {
    const tokens = new Set<string>();
    (currentUserDeptIds || []).forEach(id => {
      if (id && id !== 'all') tokens.add(id.trim().toLowerCase());
    });
    if (currentUserDeptName && currentUserDeptName.toLowerCase() !== 'all') {
      tokens.add(currentUserDeptName.trim().toLowerCase());
    }
    const selfEmp = employees.find(e => e.empId === currentEmpId);
    if (selfEmp) {
      if (selfEmp.employment?.sectionId) tokens.add(selfEmp.employment.sectionId.trim().toLowerCase());
      if (selfEmp.employment?.sectionName) tokens.add(selfEmp.employment.sectionName.trim().toLowerCase());
      // Only include deptName if no specific section is present
      if (!selfEmp.employment?.sectionId && !selfEmp.employment?.sectionName) {
        if (selfEmp.employment?.deptId) tokens.add(selfEmp.employment.deptId.trim().toLowerCase());
        if (selfEmp.employment?.deptName) tokens.add(selfEmp.employment.deptName.trim().toLowerCase());
      }
    }
    return Array.from(tokens).filter(Boolean);
  }, [currentUserDeptIds, currentUserDeptName, employees, currentEmpId]);

  const filteredEmployees = useMemo(() => {
    return allDisplayEmployees.filter(emp => {
      if (isRestrictedToOwnSection) {
        if (allowedDeptTokens.length === 0) {
          if (emp.empId !== currentEmpId && emp.deviceCode !== currentEmpId) return false;
        } else {
          const matchesOwn = isEntityInAllowedSections(
            {
              deptId: emp.employment?.deptId,
              sectionId: emp.employment?.sectionId,
              deptName: emp.employment?.deptName,
              sectionName: emp.employment?.sectionName,
            },
            allowedDeptTokens
          );
          if (!matchesOwn && emp.empId !== currentEmpId && emp.deviceCode !== currentEmpId) {
            return false;
          }
        }
      } else if (selectedDept !== 'all') {
        const dId = (emp.employment?.deptId || '').toLowerCase();
        const sId = (emp.employment?.sectionId || '').toLowerCase();
        const dName = (emp.employment?.deptName || '').toLowerCase();
        const sName = (emp.employment?.sectionName || '').toLowerCase();
        const target = selectedDept.toLowerCase();
        const match =
          dId === target ||
          sId === target ||
          dName === target ||
          sName === target ||
          dName.includes(target) ||
          sName.includes(target);
        if (!match) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchSearch =
          emp.nameEn?.toLowerCase().includes(q) ||
          emp.nameBn?.includes(q) ||
          emp.empId?.toLowerCase().includes(q) ||
          emp.deviceCode?.toLowerCase().includes(q) ||
          emp.employment?.designationName?.toLowerCase().includes(q);
        if (!matchSearch) return false;
      }
      return true;
    });
  }, [allDisplayEmployees, isRestrictedToOwnSection, allowedDeptTokens, currentEmpId, selectedDept, searchQuery]);

  // Dynamic date window for selected From Date -> To Date
  const gridDates = useMemo(() => {
    if (!fromDate || !toDate) return [];
    const start = new Date(fromDate + 'T00:00:00Z');
    const end = new Date(toDate + 'T00:00:00Z');
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return [];

    const actualStart = start <= end ? start : end;
    const actualEnd = start <= end ? end : start;

    const dayNamesEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dayNamesBn = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];
    const list: Array<{ date: string; label: string; day: string; isToday: boolean; isFriday: boolean }> = [];

    const curr = new Date(actualStart);
    let count = 0;
    while (curr <= actualEnd && count < 60) {
      const dateStr = curr.toISOString().slice(0, 10);
      const dow = curr.getUTCDay();
      const dayNum = String(curr.getUTCDate());
      list.push({
        date: dateStr,
        label: dayNum,
        day: locale === 'bn' ? dayNamesBn[dow] : dayNamesEn[dow],
        isToday: dateStr === bdToday,
        isFriday: dow === 5,
      });
      curr.setUTCDate(curr.getUTCDate() + 1);
      count++;
    }
    return list;
  }, [fromDate, toDate, locale, bdToday]);

  // Real Attendance Metrics & Interactive Drilldown calculated across filtered employees & selected date range
  const { gridMetrics, drilldownRows, matchingEmpIdsForMetric } = useMemo(() => {
    let presentCount = 0;
    let lateCount = 0;
    let absentCount = 0;
    let leaveAndOffCount = 0;
    const rows: Array<{
      emp: Employee;
      dateKey: string;
      category: 'present' | 'late' | 'absent' | 'leaveOff';
      record?: AttendanceRecord;
      isFriday: boolean;
    }> = [];
    const empIdSet = new Set<string>();

    for (const emp of filteredEmployees) {
      for (const d of gridDates) {
        const record = unifiedLogs.find(
          l => (l.empId === emp.empId || (emp.deviceCode && l.empId === emp.deviceCode)) && l.dateKey === d.date
        );
        let category: 'present' | 'late' | 'absent' | 'leaveOff' | null = null;

        if (record) {
          if (record.status === 'present' || record.inAt) {
            if (record.isLate && !record.adjusted) {
              lateCount++;
              category = 'late';
            } else {
              presentCount++;
              category = 'present';
            }
          } else if (record.status === 'leave' || record.status === 'weeklyOff') {
            leaveAndOffCount++;
            category = 'leaveOff';
          } else if (record.status === 'absent') {
            absentCount++;
            category = 'absent';
          }
        } else {
          if (d.isFriday) {
            leaveAndOffCount++;
            category = 'leaveOff';
          } else if (d.date < bdToday) {
            absentCount++;
            category = 'absent';
          }
        }

        if (category && gridMetricFilter !== 'all' && category === gridMetricFilter) {
          empIdSet.add(emp.empId);
          rows.push({ emp, dateKey: d.date, category, record, isFriday: d.isFriday });
        }
      }
    }
    return {
      gridMetrics: { presentCount, lateCount, absentCount, leaveAndOffCount },
      drilldownRows: rows,
      matchingEmpIdsForMetric: empIdSet,
    };
  }, [filteredEmployees, gridDates, unifiedLogs, bdToday, gridMetricFilter]);

  const gridDisplayEmployees = useMemo(() => {
    if (gridMetricFilter === 'all') return filteredEmployees;
    return filteredEmployees.filter(e => matchingEmpIdsForMetric.has(e.empId));
  }, [filteredEmployees, gridMetricFilter, matchingEmpIdsForMetric]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualReason) {
      alert(locale === 'bn' ? 'দয়া করে কারণ উল্লেখ করুন' : 'Please provide reason');
      return;
    }
    const emp = employees.find(e => e.empId === manualEmpId);
    onManualAttendanceSave({
      empId: manualEmpId,
      empName: emp ? emp.nameEn : 'Employee',
      deptId: emp ? emp.employment.deptId : 'casting',
      dateKey: manualDate,
      inAt: manualIn,
      outAt: manualOut,
      workedMinutes: 480,
      lateMinutes: 0,
      isLate: false,
      status: 'present',
      manualEntry: true,
      adjusted: true,
    });
    alert(locale === 'bn' ? 'ম্যানুয়াল উপস্থিতি সংরক্ষিত হয়েছে' : 'Manual attendance logged');
    setManualReason('');
    setSubTab('myLog');
  };

  return (
    <div className="space-y-6">
      {/* Sub Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDE4DC] pb-4">
        <div className="inline-flex p-1 bg-white border border-[#EDE4DC] rounded-2xl shadow-sm text-xs font-bold">
          <button
            onClick={() => setSubTab('myLog')}
            className={`px-4 py-2 rounded-xl transition ${
              subTab === 'myLog'
                ? 'bg-[#EC1C24] text-white shadow-sm'
                : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
            }`}
          >
            {locale === 'bn' ? 'আমার হাজিরা লগ' : 'My Attendance Log'}
          </button>

          {showTeamGrid && (
            <button
              onClick={() => setSubTab('teamGrid')}
              className={`px-4 py-2 rounded-xl transition ${
                subTab === 'teamGrid'
                  ? 'bg-[#EC1C24] text-white shadow-sm'
                  : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
              }`}
            >
              {locale === 'bn' ? 'টিম সামারি গ্রিড' : 'Employee Summary Grid'}
            </button>
          )}

          {showTeamGrid && (
            <button
              onClick={() => setSubTab('excelDb')}
              className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 ${
                subTab === 'excelDb'
                  ? 'bg-[#15803D] text-white shadow-sm'
                  : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{locale === 'bn' ? 'এক্সেল হাজিরা ডেটাবেস' : 'Excel Database'}</span>
            </button>
          )}

          {showLiveMonitor && (
            <button
              onClick={() => setSubTab('liveMonitor')}
              className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 ${
                subTab === 'liveMonitor'
                  ? 'bg-[#EC1C24] text-white shadow-sm'
                  : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping shrink-0" />
              <span>{locale === 'bn' ? 'লাইভ হাজিরা মনিটর' : 'Live Monitor'}</span>
            </button>
          )}

          {showManualEntry && (
            <button
              onClick={() => setSubTab('manualEntry')}
              className={`px-4 py-2 rounded-xl transition ${
                subTab === 'manualEntry'
                  ? 'bg-[#EC1C24] text-white shadow-sm'
                  : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
              }`}
            >
              {locale === 'bn' ? '+ ম্যানুয়াল এন্ট্রি' : '+ Manual Entry'}
            </button>
          )}

          {showBiometricLogs && (
            <button
              onClick={() => setSubTab('biometricLogs')}
              className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 ${
                subTab === 'biometricLogs'
                  ? 'bg-[#EC1C24] text-white shadow-sm'
                  : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
              }`}
            >
              <Fingerprint className="w-3.5 h-3.5" />
              <span>{locale === 'bn' ? 'ডিভাইস লগ (৩০ দিন)' : 'Biometric Logs (30D)'}</span>
              <span className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-extrabold ${subTab === 'biometricLogs' ? 'bg-white/20 text-white' : 'bg-red-100 text-[#EC1C24]'}`}>
                RAW
              </span>
            </button>
          )}

          <button
            onClick={() => setSubTab('adjustments')}
            className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 ${
              subTab === 'adjustments'
                ? 'bg-[#EC1C24] text-white shadow-sm'
                : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
            }`}
          >
            <FileEdit className="w-3.5 h-3.5" />
            <span>{locale === 'bn' ? 'সংশোধন (Adjustment)' : 'Adjustments'}</span>
            {adjustments.filter(a => a.status === 'pending').length > 0 && (
              <span className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-extrabold ${subTab === 'adjustments' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-700'}`}>
                {adjustments.filter(a => a.status === 'pending').length}
              </span>
            )}
          </button>
        </div>

        {/* Month Navigator (kept for reference on non-date-range tabs) */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-[#EDE4DC] text-xs font-semibold text-[#2A1A1B]">
            <button type="button" onClick={() => shiftMonth(-1)} className="p-1 hover:bg-gray-100 rounded-lg">
              <ChevronLeft className="w-4 h-4 text-[#8C7B7C]" />
            </button>
            <span>{formatMonthLabel(selectedMonth)}</span>
            <button type="button" onClick={() => shiftMonth(1)} className="p-1 hover:bg-gray-100 rounded-lg">
              <ChevronRight className="w-4 h-4 text-[#8C7B7C]" />
            </button>
          </div>
        </div>
      </div>

      {/* SUBTAB 1: MY LOG (STRICTLY LOGGED-IN USER ONLY) */}
      {subTab === 'myLog' && (
        <div className="space-y-6">
          {/* Today Check-in Hero Status Card (Always Visible for Logged-in User) */}
          <div className="bg-gradient-to-r from-[#000000] via-[#141414] to-[#2A0A0C] text-white p-6 rounded-3xl border border-[#2B2B2B] shadow-xl relative overflow-hidden">
            <div className="absolute right-0 top-0 w-64 h-64 bg-[#EC1C24]/10 rounded-full blur-3xl pointer-events-none" />

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="text-xs uppercase font-bold text-white/50 tracking-wider">
                  {locale === 'bn'
                    ? `আজকের উপস্থিতি কার্ড · আইডি #${currentEmpId}`
                    : `TODAY CHECK-IN STATUS · ID #${currentEmpId}`}
                </div>
                <h3 className="text-2xl font-bold mt-1">
                  {formatLocalizedDate(bdToday, locale)}
                </h3>
                <div className="text-xs text-white/70 mt-1">
                  {locale === 'bn'
                    ? 'শিফট: জেনারেল (০৮:০০ - ১৭:০০) · ৫ মিনিট গ্রেস'
                    : 'Shift: General (08:00 - 17:00) · 5 min grace period'}
                </div>
              </div>

              {/* Status Indicator & Action */}
              <div className="flex flex-wrap items-center gap-3">
                {todayRecord ? (
                  todayRecord.isLate && !todayRecord.adjusted ? (
                    <div className="flex items-center gap-2 bg-[#FDE8E9] text-[#EC1C24] px-4 py-2 rounded-2xl font-bold text-xs border border-[#EC1C24]/30 animate-pulse">
                      <AlertCircle className="w-4 h-4" />
                      <span>
                        {locale === 'bn'
                          ? `আজকের আগমন দেরিতে (${toBanglaDigits(todayRecord.lateMinutes)} মিনিট)`
                          : `Late Check-In (${todayRecord.lateMinutes} min)`}
                      </span>
                    </div>
                  ) : todayRecord.status === 'present' || todayRecord.inAt ? (
                    <div className="flex items-center gap-2 bg-[#E7F6EC] text-[#15803D] px-4 py-2 rounded-2xl font-bold text-xs border border-[#15803D]/30">
                      <CheckCircle className="w-4 h-4" />
                      <span>{locale === 'bn' ? 'সময়মত উপস্থিত' : 'Present & On-Time'}</span>
                    </div>
                  ) : null
                ) : (
                  <div className="flex items-center gap-2 bg-white/10 text-white/80 px-4 py-2 rounded-2xl font-bold text-xs border border-white/15">
                    <Clock className="w-4 h-4 text-amber-400" />
                    <span>{locale === 'bn' ? 'আজকের পাঞ্চ এখনো পাওয়া যায়নি' : 'No Punch Recorded Today'}</span>
                  </div>
                )}

                {((todayRecord && todayRecord.isLate && !todayRecord.adjusted) || !todayRecord || todayRecord.status === 'absent') && (
                  <button
                    onClick={() =>
                      onRequestAdjustment(
                        todayRecord || {
                          id: `abs-${currentEmpId}-${bdToday}`,
                          empId: currentEmpId,
                          empName: currentEmpProfile ? (locale === 'bn' ? currentEmpProfile.nameBn : currentEmpProfile.nameEn) : `Emp #${currentEmpId}`,
                          deptId: currentEmpProfile?.employment.deptId || 'common',
                          sectionId: currentEmpProfile?.employment.sectionId || 'common',
                          dateKey: bdToday,
                          month: bdToday.slice(0, 7),
                          year: Number(bdToday.slice(0, 4)),
                          shiftId: currentEmpProfile?.schedule?.defaultShiftId || 'general',
                          shiftStart: '08:00',
                          shiftEnd: '17:00',
                          inAt: null,
                          outAt: null,
                          punchCount: 0,
                          workedMinutes: 0,
                          lateMinutes: 0,
                          isLate: false,
                          earlyOutMinutes: 0,
                          otMinutes: 0,
                          status: 'absent',
                          adjusted: false,
                          manualEntry: false,
                          locked: false,
                        }
                      )
                    }
                    className="px-4 py-2 bg-[#EC1C24] hover:bg-[#C4141B] text-white text-xs font-bold rounded-2xl transition shadow-lg shadow-[#EC1C24]/30 flex items-center gap-1.5"
                  >
                    <FileEdit className="w-3.5 h-3.5" />
                    <span>
                      {todayRecord && todayRecord.isLate
                        ? (locale === 'bn' ? 'দেরি প্রত্যাহারের আবেদন' : 'Request Adjustment')
                        : (locale === 'bn' ? 'সংশোধন / TY ডিউটি আবেদন' : 'Request Adjustment / TY')}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Punch Stats: IN, OUT, LATE, Worked Hours, OT */}
            <div className="mt-6 pt-5 border-t border-white/10 grid grid-cols-2 md:grid-cols-5 gap-4 text-xs">
              <div className="bg-white/5 p-3 rounded-2xl border border-white/5">
                <div className="text-white/50">{locale === 'bn' ? 'প্রথম ইন পাঞ্চ (IN)' : 'First IN Punch'}</div>
                <div className="text-lg font-bold text-emerald-400 mt-1 font-mono">
                  {todayRecord?.inAt || '--:--'}
                </div>
              </div>
              <div className="bg-white/5 p-3 rounded-2xl border border-white/5">
                <div className="text-white/50">{locale === 'bn' ? 'শেষ আউট পাঞ্চ (OUT)' : 'Last OUT Punch'}</div>
                <div className="text-lg font-bold text-white mt-1 font-mono">
                  {todayRecord?.outAt || (todayRecord?.inAt ? (locale === 'bn' ? 'চলমান' : 'Active') : '--:--')}
                </div>
              </div>
              <div className="bg-white/5 p-3 rounded-2xl border border-white/5">
                <div className="text-white/50">{locale === 'bn' ? 'দেরি (Late)' : 'Late'}</div>
                <div
                  className={`text-lg font-bold mt-1 ${
                    todayRecord?.isLate && !todayRecord?.adjusted ? 'text-[#EC1C24]' : 'text-emerald-400'
                  }`}
                >
                  {todayRecord?.isLate && !todayRecord?.adjusted
                    ? locale === 'bn'
                      ? `${toBanglaDigits(todayRecord.lateMinutes)} মিনিট`
                      : `${todayRecord.lateMinutes} min`
                    : locale === 'bn'
                    ? '০ মিনিট'
                    : '0 min'}
                </div>
              </div>
              <div className="bg-white/5 p-3 rounded-2xl border border-white/5">
                <div className="text-white/50">{locale === 'bn' ? 'মোট কাজের সময়' : 'Worked Hours'}</div>
                <div className="text-lg font-bold text-white mt-1">
                  {todayRecord ? `${Math.floor(todayRecord.workedMinutes / 60)}h ${todayRecord.workedMinutes % 60}m` : '0h 0m'}
                </div>
              </div>
              <div className="bg-white/5 p-3 rounded-2xl border border-white/5">
                <div className="text-white/50">{locale === 'bn' ? 'ওভারটাইম' : 'Overtime'}</div>
                <div className="text-lg font-bold text-[#FF6B57] mt-1">
                  {todayRecord?.otMinutes || 0} {locale === 'bn' ? 'মিনিট' : 'min'}
                </div>
              </div>
            </div>
          </div>

          {/* Historical Log Table with Date Range Filter */}
          <div className="bg-white rounded-2xl border border-[#EDE4DC] shadow-sm overflow-hidden">
            <div className="p-4 border-b border-[#EDE4DC] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-[#2A1A1B]">
                  {locale === 'bn'
                    ? `আমার দৈনিক হাজিরা ইতিহাস (আইডি #${currentEmpId})`
                    : `My Daily Punch History (ID #${currentEmpId})`}
                </h4>
                <span className="text-xs text-[#8C7B7C]">
                  {locale === 'bn'
                    ? `মোট ${toBanglaDigits(myLogs.length)} দিনের রেকর্ড পাওয়া গেছে`
                    : `${myLogs.length} records found in selected range`}
                </span>
              </div>

              {/* Date Range Filter for My Log */}
              <div className="flex flex-wrap items-center gap-2 bg-[#FAF6F2] p-1.5 rounded-2xl border border-[#EDE4DC]">
                <div className="flex items-center gap-1.5 text-xs text-[#78686A] font-bold pl-2">
                  <Calendar className="w-3.5 h-3.5 text-[#EC1C24]" />
                  <span>{locale === 'bn' ? 'তারিখ:' : 'Date:'}</span>
                </div>
                <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-xl border border-[#EDE4DC]">
                  <span className="text-[10px] font-bold text-[#8C7B7C]">{locale === 'bn' ? 'শুরু' : 'From'}</span>
                  <input
                    type="date"
                    value={myFromDate}
                    max={myToDate || bdToday}
                    onChange={e => setMyFromDate(e.target.value)}
                    className="text-xs font-semibold text-[#2A1A1B] bg-transparent focus:outline-none cursor-pointer"
                  />
                </div>
                <span className="text-xs text-[#8C7B7C] font-bold">—</span>
                <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-xl border border-[#EDE4DC]">
                  <span className="text-[10px] font-bold text-[#8C7B7C]">{locale === 'bn' ? 'শেষ' : 'To'}</span>
                  <input
                    type="date"
                    value={myToDate}
                    min={myFromDate}
                    max={bdToday}
                    onChange={e => setMyToDate(e.target.value)}
                    className="text-xs font-semibold text-[#2A1A1B] bg-transparent focus:outline-none cursor-pointer"
                  />
                </div>

                <div className="flex items-center gap-1 border-l border-[#EDE4DC] pl-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMyFromDate(bdToday);
                      setMyToDate(bdToday);
                    }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold transition ${
                      myFromDate === bdToday && myToDate === bdToday
                        ? 'bg-[#EC1C24] text-white'
                        : 'bg-white hover:bg-[#F2ECE6] text-[#78686A]'
                    }`}
                  >
                    {locale === 'bn' ? 'আজ' : 'Today'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMyFromDate(getDateDaysAgo(6));
                      setMyToDate(bdToday);
                    }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold transition ${
                      myFromDate === getDateDaysAgo(6) && myToDate === bdToday
                        ? 'bg-[#EC1C24] text-white'
                        : 'bg-white hover:bg-[#F2ECE6] text-[#78686A]'
                    }`}
                  >
                    {locale === 'bn' ? '৭ দিন' : '7D'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMyFromDate(`${bdToday.slice(0, 7)}-01`);
                      setMyToDate(bdToday);
                    }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold transition ${
                      myFromDate === `${bdToday.slice(0, 7)}-01` && myToDate === bdToday
                        ? 'bg-[#EC1C24] text-white'
                        : 'bg-white hover:bg-[#F2ECE6] text-[#78686A]'
                    }`}
                  >
                    {locale === 'bn' ? 'চলতি মাস' : 'Month'}
                  </button>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FBF6F2] text-[#8C7B7C] uppercase font-bold border-b border-[#EDE4DC]">
                  <tr>
                    <th className="p-3.5">{locale === 'bn' ? 'তারিখ' : 'Date'}</th>
                    <th className="p-3.5">{locale === 'bn' ? 'শিফট' : 'Shift'}</th>
                    <th className="p-3.5">{locale === 'bn' ? 'ইন পাঞ্চ' : 'IN Punch'}</th>
                    <th className="p-3.5">{locale === 'bn' ? 'আউট পাঞ্চ' : 'OUT Punch'}</th>
                    <th className="p-3.5">{locale === 'bn' ? 'দেরি' : 'Late'}</th>
                    <th className="p-3.5">{locale === 'bn' ? 'ওভারটাইম' : 'OT'}</th>
                    <th className="p-3.5">{locale === 'bn' ? 'স্ট্যাটাস' : 'Status'}</th>
                    <th className="p-3.5 text-right">{locale === 'bn' ? 'পদক্ষেপ' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE4DC]">
                  {myLogs.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center py-8 text-[#8C7B7C]">
                        {locale === 'bn' ? 'কোনো হাজিরা রেকর্ড পাওয়া যায়নি' : 'No attendance records found'}
                      </td>
                    </tr>
                  ) : (
                    myLogs.map(rec => {
                      const isLate = rec.isLate && !rec.adjusted;
                      return (
                        <tr key={rec.id} className="hover:bg-[#FBF6F2]/60 transition">
                          <td className="p-3.5 font-bold text-[#2A1A1B]">
                            <div>{formatLocalizedDate(rec.dateKey, locale)}</div>
                          </td>
                          <td className="p-3.5 text-[#8C7B7C] uppercase">{rec.shiftId}</td>
                          <td className="p-3.5 font-semibold text-[#2A1A1B]">{rec.inAt || '-'}</td>
                          <td className="p-3.5 font-semibold text-[#2A1A1B]">{rec.outAt || '-'}</td>
                          <td className="p-3.5">
                            {isLate ? (
                              <span className="text-[#EC1C24] font-bold">
                                {toBanglaDigits(rec.lateMinutes)} min
                              </span>
                            ) : rec.adjusted ? (
                              <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded">
                                {locale === 'bn' ? 'সংশোধিত' : 'Adjusted'}
                              </span>
                            ) : (
                              <span className="text-gray-400">0</span>
                            )}
                          </td>
                          <td className="p-3.5 font-bold text-[#EC1C24]">
                            {rec.otMinutes > 0 ? `${rec.otMinutes}m` : '-'}
                          </td>
                          <td className="p-3.5">
                            <span
                              className={`px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 ${
                                rec.status === 'present'
                                  ? 'bg-[#E7F6EC] text-[#15803D]'
                                  : isLate
                                  ? 'bg-[#FDE8E9] text-[#EC1C24]'
                                  : rec.status === 'leave'
                                  ? 'bg-[#EDE9FE] text-[#6D28D9]'
                                  : 'bg-[#FEE2E2] text-[#B91C1C]'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  rec.status === 'present'
                                    ? 'bg-[#15803D]'
                                    : isLate
                                    ? 'bg-[#EC1C24]'
                                    : 'bg-[#B91C1C]'
                                }`}
                              />
                              {rec.isTyDuty || rec.leaveTypeId === 'TY'
                                ? 'TY Duty'
                                : rec.status === 'present'
                                ? locale === 'bn'
                                  ? 'উপস্থিত'
                                  : 'Present'
                                : isLate
                                ? locale === 'bn'
                                  ? 'দেরি'
                                  : 'Late'
                                : rec.status}
                            </span>
                          </td>
                        <td className="p-3.5 text-right">
                          {isLate || rec.status === 'absent' ? (
                            <button
                              onClick={() => onRequestAdjustment(rec)}
                              className="px-2.5 py-1 rounded-lg text-xs font-bold bg-[#FDE8E9] text-[#EC1C24] hover:bg-[#EC1C24] hover:text-white transition"
                            >
                              {locale === 'bn' ? 'সংশোধন (Adjustment)' : 'Adjustment'}
                            </button>
                          ) : (
                            <button
                              onClick={() => setSelectedDayDetail(rec)}
                              className="text-xs font-semibold text-[#8C7B7C] hover:text-[#2A1A1B]"
                            >
                              {locale === 'bn' ? 'বিস্তারিত' : 'Detail'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: TEAM SUMMARY GRID (EMPLOYEE × DATE MATRIX) */}
      {subTab === 'teamGrid' && (
        <div className="bg-white rounded-2xl border border-[#EDE4DC] shadow-sm overflow-hidden p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 flex-wrap">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-[#2A1A1B]">
                  {locale === 'bn' ? 'কর্মীদের উপস্থিতি সামারি গ্রিড' : 'Employee Attendance Summary Grid'}
                </h3>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  {locale === 'bn' ? 'লাইভ বায়োমেট্রিক' : 'Live Biometric'}
                </span>
              </div>
              <p className="text-xs text-[#8C7B7C] mt-0.5">
                {locale === 'bn'
                  ? 'সকল কর্মীর দিনভিত্তিক পাঞ্চ টাইম ও উপস্থিতি স্ট্যাটাস (সুপাবেজ বায়োমেট্রিক ডেটা)'
                  : 'Daily punch times, late flags, and attendance status matrix (Supabase Biometric)'}
              </p>
            </div>

            {/* Date Range Picker (From Date -> To Date) & Quick Presets */}
            <div className="flex flex-wrap items-center gap-2 bg-[#FAF6F2] p-1.5 rounded-2xl border border-[#EDE4DC]">
              <div className="flex items-center gap-1.5 text-xs text-[#78686A] font-bold pl-2">
                <Calendar className="w-3.5 h-3.5 text-[#EC1C24]" />
                <span>{locale === 'bn' ? 'তারিখ রেঞ্জ:' : 'Date Range:'}</span>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-xl border border-[#EDE4DC] shadow-2xs">
                  <span className="text-[10px] uppercase font-bold text-[#8C7B7C]">{locale === 'bn' ? 'শুরু' : 'From'}</span>
                  <input
                    type="date"
                    value={fromDate}
                    max={toDate || bdToday}
                    onChange={e => setFromDate(e.target.value)}
                    className="text-xs font-semibold text-[#2A1A1B] focus:outline-none bg-transparent cursor-pointer"
                    title={locale === 'bn' ? 'শুরুর তারিখ (From Date)' : 'From Date'}
                  />
                </div>
                <span className="text-xs text-[#8C7B7C] font-bold">—</span>
                <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-xl border border-[#EDE4DC] shadow-2xs">
                  <span className="text-[10px] uppercase font-bold text-[#8C7B7C]">{locale === 'bn' ? 'শেষ' : 'To'}</span>
                  <input
                    type="date"
                    value={toDate}
                    min={fromDate}
                    max={bdToday}
                    onChange={e => setToDate(e.target.value)}
                    className="text-xs font-semibold text-[#2A1A1B] focus:outline-none bg-transparent cursor-pointer"
                    title={locale === 'bn' ? 'শেষ তারিখ (To Date)' : 'To Date'}
                  />
                </div>
              </div>

              {/* Quick Preset Buttons */}
              <div className="flex items-center gap-1 border-l border-[#EDE4DC] pl-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setFromDate(bdToday);
                    setToDate(bdToday);
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition ${
                    fromDate === bdToday && toDate === bdToday
                      ? 'bg-[#EC1C24] text-white shadow-xs'
                      : 'bg-white hover:bg-[#F2ECE6] text-[#78686A]'
                  }`}
                  title={locale === 'bn' ? 'আজকের উপস্থিতি' : 'Today'}
                >
                  {locale === 'bn' ? 'আজ' : 'Today'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFromDate(getDateDaysAgo(6));
                    setToDate(bdToday);
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition ${
                    fromDate === getDateDaysAgo(6) && toDate === bdToday
                      ? 'bg-[#EC1C24] text-white shadow-xs'
                      : 'bg-white hover:bg-[#F2ECE6] text-[#78686A]'
                  }`}
                  title={locale === 'bn' ? 'বিগত ৭ দিন' : 'Past 7 Days'}
                >
                  {locale === 'bn' ? '৭ দিন' : '7 Days'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFromDate(getDateDaysAgo(14));
                    setToDate(bdToday);
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition ${
                    fromDate === getDateDaysAgo(14) && toDate === bdToday
                      ? 'bg-[#EC1C24] text-white shadow-xs'
                      : 'bg-white hover:bg-[#F2ECE6] text-[#78686A]'
                  }`}
                  title={locale === 'bn' ? 'বিগত ১৫ দিন' : 'Past 15 Days'}
                >
                  {locale === 'bn' ? '১৫ দিন' : '15 Days'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFromDate(`${bdToday.slice(0, 7)}-01`);
                    setToDate(bdToday);
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition ${
                    fromDate === `${bdToday.slice(0, 7)}-01` && toDate === bdToday
                      ? 'bg-[#EC1C24] text-white shadow-xs'
                      : 'bg-white hover:bg-[#F2ECE6] text-[#78686A]'
                  }`}
                  title={locale === 'bn' ? 'চলতি মাস (১ম দিন থেকে আজ)' : 'Current Month'}
                >
                  {locale === 'bn' ? 'চলতি মাস' : 'This Month'}
                </button>
              </div>
            </div>

            {/* Filters: Search & All 17 Charu Departments */}
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8C7B7C] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={locale === 'bn' ? 'কর্মী খুঁজুন...' : 'Search staff...'}
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="pl-8 pr-3 py-1.5 bg-[#FBF6F2] border border-[#EDE4DC] rounded-xl text-xs text-[#2A1A1B] focus:outline-none focus:ring-1 focus:ring-[#EC1C24] w-36 sm:w-44"
                />
              </div>

              {/* Department Dropdown (Locked to own section when restricted) */}
              {isRestrictedToOwnSection ? (
                <div className="px-3 py-1.5 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <span>🔒 {currentUserDeptName || (locale === 'bn' ? 'নিজ সেকশন' : 'Own Section')}</span>
                  <span className="text-[9px] bg-amber-500/20 px-1.5 py-0.5 rounded text-amber-800 font-extrabold">
                    {locale === 'bn' ? 'শুধু নিজ সেকশন' : 'Own Only'}
                  </span>
                </div>
              ) : (
                <select
                  value={selectedDept}
                  onChange={e => setSelectedDept(e.target.value)}
                  className="px-3 py-1.5 bg-[#FBF6F2] border border-[#EDE4DC] rounded-xl text-xs font-semibold text-[#2A1A1B] focus:outline-none focus:ring-1 focus:ring-[#EC1C24] max-w-[220px]"
                >
                  <option value="all">
                    {locale === 'bn' ? `সকল বিভাগ (${CHARU_FACTORY_SECTIONS.length}টি সেকশন)` : `All Departments (${CHARU_FACTORY_SECTIONS.length} Sections)`}
                  </option>
                  <optgroup label={locale === 'bn' ? `কারখানা ও এইচও সেকশনসমূহ (${CHARU_FACTORY_SECTIONS.length}টি)` : `HO & Factory Core Sections (${CHARU_FACTORY_SECTIONS.length})`}>
                    {CHARU_FACTORY_SECTIONS.map(sec => (
                      <option key={sec.id} value={sec.id}>
                        {sec.code}: {locale === 'bn' ? sec.nameBn : sec.nameEn}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={locale === 'bn' ? 'প্রশাসনিক বিভাগ' : 'Administration & Operations'}>
                    <option value="hr">{locale === 'bn' ? 'এইচআর ও প্রশাসন' : 'HR & Administration'}</option>
                    <option value="engineering">{locale === 'bn' ? 'ইঞ্জিনিয়ারিং ও রক্ষণাবেক্ষণ' : 'Engineering'}</option>
                    <option value="production">{locale === 'bn' ? 'উৎপাদন সমন্বয়' : 'Production Operations'}</option>
                    <option value="accounts">{locale === 'bn' ? 'হিসাব ও অর্থায়ন' : 'Accounts & Finance'}</option>
                    <option value="general">{locale === 'bn' ? 'সাধারণ কারখানা সার্ভিস' : 'General Factory Service'}</option>
                  </optgroup>
                </select>
              )}
            </div>
          </div>

          {/* Interactive Quick Metrics Bar for Selected Date Range */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => setGridMetricFilter('all')}
              className={`p-2.5 rounded-xl border flex items-center justify-between transition cursor-pointer ${
                gridMetricFilter === 'all'
                  ? 'bg-[#2A1A1B] text-white border-[#2A1A1B] shadow-sm'
                  : 'bg-[#FAF6F2] text-[#8C7B7C] border-[#EDE4DC] hover:bg-[#F2ECE6]'
              }`}
            >
              <span className="font-semibold">{locale === 'bn' ? 'মোট কর্মী' : 'Filtered Staff'}:</span>
              <span className="font-extrabold text-sm">{formatLocalizedNumber(filteredEmployees.length, locale)}</span>
            </button>
            <button
              type="button"
              onClick={() => setGridMetricFilter(prev => (prev === 'present' ? 'all' : 'present'))}
              className={`p-2.5 rounded-xl border flex items-center justify-between transition cursor-pointer ${
                gridMetricFilter === 'present'
                  ? 'bg-[#15803D] text-white border-[#15803D] shadow-sm ring-2 ring-[#15803D]/30'
                  : 'bg-[#E7F6EC]/60 text-[#15803D] border-[#15803D]/20 hover:bg-[#E7F6EC]'
              }`}
            >
              <span className="font-semibold">{locale === 'bn' ? 'বায়োমেট্রিক উপস্থিতি' : 'Present Punches'}:</span>
              <span className="font-extrabold text-sm">{formatLocalizedNumber(gridMetrics.presentCount, locale)}</span>
            </button>
            <button
              type="button"
              onClick={() => setGridMetricFilter(prev => (prev === 'late' ? 'all' : 'late'))}
              className={`p-2.5 rounded-xl border flex items-center justify-between transition cursor-pointer ${
                gridMetricFilter === 'late'
                  ? 'bg-[#EC1C24] text-white border-[#EC1C24] shadow-sm ring-2 ring-[#EC1C24]/30'
                  : 'bg-[#FDE8E9]/60 text-[#EC1C24] border-[#EC1C24]/20 hover:bg-[#FDE8E9]'
              }`}
            >
              <span className="font-semibold">{locale === 'bn' ? 'দেরি আগমন' : 'Late Check-ins'}:</span>
              <span className="font-extrabold text-sm">{formatLocalizedNumber(gridMetrics.lateCount, locale)}</span>
            </button>
            <button
              type="button"
              onClick={() => setGridMetricFilter(prev => (prev === 'absent' ? 'all' : 'absent'))}
              className={`p-2.5 rounded-xl border flex items-center justify-between transition cursor-pointer ${
                gridMetricFilter === 'absent'
                  ? 'bg-red-700 text-white border-red-700 shadow-sm ring-2 ring-red-400'
                  : 'bg-[#FEF2F2] text-red-700 border-red-200 hover:bg-red-100'
              }`}
            >
              <span className="font-semibold">{locale === 'bn' ? 'অনুপস্থিত' : 'Absences'}:</span>
              <span className="font-extrabold text-sm">{formatLocalizedNumber(gridMetrics.absentCount, locale)}</span>
            </button>
            <button
              type="button"
              onClick={() => setGridMetricFilter(prev => (prev === 'leaveOff' ? 'all' : 'leaveOff'))}
              className={`p-2.5 rounded-xl border flex items-center justify-between transition cursor-pointer ${
                gridMetricFilter === 'leaveOff'
                  ? 'bg-purple-700 text-white border-purple-700 shadow-sm ring-2 ring-purple-400'
                  : 'bg-[#F5F3FF] text-purple-700 border-purple-200 hover:bg-purple-100'
              }`}
            >
              <span className="font-semibold">{locale === 'bn' ? 'ছুটি / অফ-ডে' : 'Leave / Off'}:</span>
              <span className="font-extrabold text-sm">{formatLocalizedNumber(gridMetrics.leaveAndOffCount, locale)}</span>
            </button>
          </div>

          {/* Interactive Drilldown Table (Same IN / OUT / Late Table Format as My Attendance Log) */}
          {gridMetricFilter !== 'all' && (
            <div className="bg-[#FAF6F2] rounded-2xl border border-[#EDE4DC] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#EDE4DC] flex items-center justify-between bg-white">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold text-[#2A1A1B]">
                    {gridMetricFilter === 'late'
                      ? locale === 'bn'
                        ? `দেরিতে আগমন তালিকা (${toBanglaDigits(drilldownRows.length)} জন)`
                        : `Late Check-ins (${drilldownRows.length})`
                      : gridMetricFilter === 'present'
                      ? locale === 'bn'
                        ? `উপস্থিত কর্মীর তালিকা (${toBanglaDigits(drilldownRows.length)})`
                        : `Present Records (${drilldownRows.length})`
                      : gridMetricFilter === 'absent'
                      ? locale === 'bn'
                        ? `অনুপস্থিত কর্মীর তালিকা (${toBanglaDigits(drilldownRows.length)})`
                        : `Absent Records (${drilldownRows.length})`
                      : locale === 'bn'
                      ? `ছুটি / ডে-অফ তালিকা (${toBanglaDigits(drilldownRows.length)})`
                      : `Leave / Day Off (${drilldownRows.length})`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setGridMetricFilter('all')}
                  className="px-2.5 py-1 rounded-lg bg-[#F2ECE6] hover:bg-[#EDE4DC] text-[#2A1A1B] text-[11px] font-bold cursor-pointer"
                >
                  {locale === 'bn' ? '✕ ফিল্টার সরান' : '✕ Clear Filter'}
                </button>
              </div>
              <div className="overflow-x-auto max-h-72 overflow-y-auto bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FBF6F2] text-[#8C7B7C] uppercase font-bold border-b border-[#EDE4DC] sticky top-0">
                    <tr>
                      <th className="p-3">{locale === 'bn' ? 'কর্মী' : 'Employee'}</th>
                      <th className="p-3">{locale === 'bn' ? 'বিভাগ / সেকশন' : 'Section'}</th>
                      <th className="p-3">{locale === 'bn' ? 'তারিখ' : 'Date'}</th>
                      <th className="p-3">{locale === 'bn' ? 'ইন পাঞ্চ' : 'IN Punch'}</th>
                      <th className="p-3">{locale === 'bn' ? 'আউট পাঞ্চ' : 'OUT Punch'}</th>
                      <th className="p-3">{locale === 'bn' ? 'দেরি' : 'Late'}</th>
                      <th className="p-3">{locale === 'bn' ? 'ওভারটাইম' : 'OT'}</th>
                      <th className="p-3">{locale === 'bn' ? 'স্ট্যাটাস' : 'Status'}</th>
                      <th className="p-3 text-right">{locale === 'bn' ? 'পদক্ষেপ' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDE4DC]">
                    {drilldownRows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="p-6 text-center text-[#8C7B7C]">
                          {locale === 'bn' ? 'কোনো রেকর্ড পাওয়া যায়নি' : 'No matching records'}
                        </td>
                      </tr>
                    ) : (
                      drilldownRows.map((item, idx) => (
                        <tr key={`${item.emp.empId}-${item.dateKey}-${idx}`} className="hover:bg-[#FBF6F2]/60">
                          <td className="p-3 font-bold text-[#2A1A1B]">
                            #{item.emp.empId} — {locale === 'bn' ? (item.emp.nameBn || item.emp.nameEn) : item.emp.nameEn}
                          </td>
                          <td className="p-3 text-[#78686A]">
                            {item.emp.employment?.sectionName || item.emp.employment?.deptName || '-'}
                          </td>
                          <td className="p-3 font-semibold text-[#2A1A1B]">
                            {formatLocalizedDate(item.dateKey, locale)}
                          </td>
                          <td className="p-3 font-mono font-bold text-[#15803D]">{item.record?.inAt || '-'}</td>
                          <td className="p-3 font-mono font-bold text-[#2A1A1B]">{item.record?.outAt || '-'}</td>
                          <td className="p-3">
                            {item.record?.isLate && !item.record?.adjusted ? (
                              <span className="text-[#EC1C24] font-bold">
                                {toBanglaDigits(item.record.lateMinutes)} {locale === 'bn' ? 'মি.' : 'm'}
                              </span>
                            ) : (
                              <span className="text-gray-400">0</span>
                            )}
                          </td>
                          <td className="p-3 font-bold text-[#EC1C24]">
                            {item.record && item.record.otMinutes > 0 ? `${item.record.otMinutes}m` : '-'}
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                item.category === 'present'
                                  ? 'bg-[#E7F6EC] text-[#15803D]'
                                  : item.category === 'late'
                                  ? 'bg-[#FDE8E9] text-[#EC1C24]'
                                  : item.category === 'absent'
                                  ? 'bg-[#FEE2E2] text-[#B91C1C]'
                                  : 'bg-[#EDE9FE] text-[#6D28D9]'
                              }`}
                            >
                              {item.category === 'present'
                                ? locale === 'bn' ? 'উপস্থিত' : 'Present'
                                : item.category === 'late'
                                ? locale === 'bn' ? 'দেরি' : 'Late'
                                : item.category === 'absent'
                                ? locale === 'bn' ? 'অনুপস্থিত' : 'Absent'
                                : item.isFriday
                                ? locale === 'bn' ? 'সাপ্তাহিক ছুটি' : 'Weekly Off'
                                : locale === 'bn' ? 'ছুটি' : 'Leave'}
                            </span>
                          </td>
                          <td className="p-3 text-right">
                            {item.record ? (
                              <button
                                type="button"
                                onClick={() => setSelectedDayDetail(item.record!)}
                                className="text-xs font-bold text-[#EC1C24] hover:underline cursor-pointer"
                              >
                                {locale === 'bn' ? 'বিস্তারিত' : 'Detail'}
                              </button>
                            ) : (
                              '-'
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Frozen Column Table */}
          <div className="overflow-x-auto border border-[#EDE4DC] rounded-xl">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#FBF6F2] text-[#8C7B7C] uppercase font-bold">
                <tr>
                  <th className="p-3 sticky left-0 bg-[#FBF6F2] z-10 border-r border-[#EDE4DC] w-48">
                    {locale === 'bn' ? 'কর্মী' : 'Employee'}
                  </th>
                  {gridDates.map(d => (
                    <th
                      key={d.date}
                      className={`p-3 text-center min-w-[125px] ${
                        d.isToday ? 'bg-[#FDE8E9]/60 text-[#EC1C24]' : d.isFriday ? 'bg-gray-100/60 text-gray-500' : ''
                      }`}
                    >
                      <div className="text-[10px] font-bold">{d.day}</div>
                      <div
                        className={`inline-flex items-center justify-center w-6 h-6 rounded-full font-black text-xs ${
                          d.isToday ? 'bg-[#EC1C24] text-white shadow-sm' : ''
                        }`}
                      >
                        {formatLocalizedNumber(d.label, locale)}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDE4DC]">
                {gridDisplayEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={gridDates.length + 1} className="p-8 text-center text-xs text-[#8C7B7C]">
                      {locale === 'bn'
                        ? 'নির্বাচিত ফিল্টারে কোনো কর্মী পাওয়া যায়নি'
                        : 'No employees found matching the filters'}
                    </td>
                  </tr>
                ) : (
                  gridDisplayEmployees.map(emp => (
                    <tr key={emp.empId} className="hover:bg-[#FBF6F2]/50 transition-colors">
                      {/* Frozen Employee info */}
                      <td className="p-3 sticky left-0 bg-white z-10 border-r border-[#EDE4DC] font-semibold">
                        <div className="flex items-center gap-2">
                          <img
                            src={resolveEmployeeAvatar(emp.photoUrl)}
                            onError={handleAvatarError}
                            alt={emp.nameEn}
                            className="w-7 h-7 rounded-full object-cover border border-[#EDE4DC]"
                          />
                          <div>
                            <div className="font-bold text-[#2A1A1B] text-xs">
                              {locale === 'bn' ? (emp.nameBn || emp.nameEn) : emp.nameEn}
                            </div>
                            <div className="text-[10px] text-[#8C7B7C]">
                              #{emp.empId} · {emp.employment?.sectionName || emp.employment?.deptName || 'Charu'}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Date Cells - REAL BIOMETRIC DATA (UNIFIED IN / OUT / LATE TABLE) */}
                      {gridDates.map(d => {
                        const record = unifiedLogs.find(
                          l =>
                            (l.empId === emp.empId || (emp.deviceCode && l.empId === emp.deviceCode)) &&
                            l.dateKey === d.date
                        );

                        return (
                          <td
                            key={d.date}
                            onClick={() => {
                              if (record) {
                                setSelectedDayDetail(record);
                              } else if (d.date < bdToday && !d.isFriday) {
                                setSelectedDayDetail({
                                  id: `abs-${emp.empId}-${d.date}`,
                                  empId: emp.empId,
                                  empName: locale === 'bn' ? emp.nameBn : emp.nameEn,
                                  deptId: emp.employment.deptId,
                                  sectionId: emp.employment.sectionId,
                                  dateKey: d.date,
                                  month: d.date.slice(0, 7),
                                  year: Number(d.date.slice(0, 4)),
                                  shiftId: emp.schedule?.defaultShiftId || 'general',
                                  shiftStart: '08:00',
                                  shiftEnd: '17:00',
                                  inAt: null,
                                  outAt: null,
                                  punchCount: 0,
                                  workedMinutes: 0,
                                  lateMinutes: 0,
                                  isLate: false,
                                  earlyOutMinutes: 0,
                                  otMinutes: 0,
                                  status: 'absent',
                                  adjusted: false,
                                  manualEntry: false,
                                  locked: false,
                                });
                              }
                            }}
                            className={`p-2.5 text-center text-[11px] border-r border-[#EDE4DC] last:border-r-0 ${
                              d.isToday ? 'bg-[#FDE8E9]/20' : ''
                            } ${record || (d.date < bdToday && !d.isFriday) ? 'cursor-pointer hover:opacity-90' : ''}`}
                            title={
                              record
                                ? `${record.empName}: ${record.inAt || '--:--'} - ${record.outAt || '--:--'} (${record.status})`
                                : `${emp.nameEn}: ${d.date}`
                            }
                          >
                            {record ? (
                              record.isTyDuty || record.leaveTypeId === 'TY' ? (
                                <div className="bg-cyan-50 text-cyan-700 font-bold p-1.5 rounded-lg border border-cyan-300">
                                  <div className="font-extrabold text-[10px]">TY</div>
                                  <div className="text-[9px] text-cyan-600">
                                    {locale === 'bn' ? 'আউট-অফ-ফ্যাক্টরি' : 'Out-of-Factory'}
                                  </div>
                                </div>
                              ) : record.status === 'present' || record.inAt ? (
                                record.isLate && !record.adjusted ? (
                                  <div className="bg-[#FDE8E9] text-[#EC1C24] font-bold rounded-lg border border-[#EC1C24]/30 overflow-hidden text-[10px]">
                                    <div className="grid grid-cols-3 border-b border-[#EC1C24]/20 bg-white/60 text-[8.5px] font-extrabold text-[#8C7B7C] text-center">
                                      <span className="py-0.5 border-r border-[#EC1C24]/15">IN</span>
                                      <span className="py-0.5 border-r border-[#EC1C24]/15">OUT</span>
                                      <span className="py-0.5 text-[#EC1C24]">LATE</span>
                                    </div>
                                    <div className="grid grid-cols-3 font-mono text-center py-1">
                                      <span className="border-r border-[#EC1C24]/15">{record.inAt || '-'}</span>
                                      <span className="border-r border-[#EC1C24]/15">{record.outAt || '-'}</span>
                                      <span className="font-extrabold">{record.lateMinutes}m</span>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="bg-[#E7F6EC] text-[#15803D] font-semibold rounded-lg border border-[#15803D]/25 overflow-hidden text-[10px]">
                                    <div className="grid grid-cols-3 border-b border-[#15803D]/15 bg-white/60 text-[8.5px] font-extrabold text-[#15803D]/70 text-center">
                                      <span className="py-0.5 border-r border-[#15803D]/15">IN</span>
                                      <span className="py-0.5 border-r border-[#15803D]/15">OUT</span>
                                      <span className="py-0.5">LATE</span>
                                    </div>
                                    <div className="grid grid-cols-3 font-mono font-bold text-center py-1">
                                      <span className="border-r border-[#15803D]/15">{record.inAt || '-'}</span>
                                      <span className="border-r border-[#15803D]/15">{record.outAt || '-'}</span>
                                      <span>0m</span>
                                    </div>
                                  </div>
                                )
                              ) : record.status === 'leave' ? (
                                <div className="bg-[#F5F3FF] text-[#6D28D9] font-semibold p-1.5 rounded-lg border border-[#6D28D9]/20">
                                  <div className="font-bold text-[10px]">
                                    {record.leaveTypeId ? record.leaveTypeId.toUpperCase() : (locale === 'bn' ? 'ছুটি' : 'Leave')}
                                  </div>
                                  <div className="text-[9px] text-[#7C3AED]">
                                    {locale === 'bn' ? 'অনুমোদিত ছুটি' : 'Approved'}
                                  </div>
                                </div>
                              ) : record.status === 'weeklyOff' ? (
                                <div className="bg-[#F3F4F6] text-[#6B7280] font-medium p-1.5 rounded-lg border border-[#E5E7EB]">
                                  <div className="font-bold text-[10px]">{locale === 'bn' ? 'সাপ্তাহিক ছুটি' : 'Weekly Off'}</div>
                                  <div className="text-[9px] text-[#9CA3AF]">{locale === 'bn' ? 'অফ-ডে' : 'Day Off'}</div>
                                </div>
                              ) : (
                                <div className="bg-[#FEE2E2] text-[#B91C1C] font-semibold p-1.5 rounded-lg border border-[#B91C1C]/20">
                                  <div className="font-bold text-[10px]">{locale === 'bn' ? 'অনুপস্থিত' : 'Absent'}</div>
                                  <div className="text-[9px] text-[#DC2626]">{locale === 'bn' ? 'পাঞ্চ নেই' : 'No Punch'}</div>
                                </div>
                              )
                            ) : d.isFriday ? (
                              <div className="bg-[#F8FAFC] text-[#94A3B8] font-medium p-1.5 rounded-lg border border-dashed border-[#E2E8F0]">
                                <div className="font-bold text-[10px]">{locale === 'bn' ? 'শুক্রবার (ছুটি)' : 'Friday (Off)'}</div>
                                <div className="text-[9px] text-[#94A3B8]">{locale === 'bn' ? 'সাপ্তাহিক অফ' : 'Weekly Off'}</div>
                              </div>
                            ) : d.date > bdToday ? (
                              <div className="text-[#CBD5E1] p-1.5 text-center font-mono text-xs">
                                —
                              </div>
                            ) : d.date === bdToday ? (
                              <div className="bg-[#FFFBEB] text-[#B45309] font-medium p-1.5 rounded-lg border border-amber-200">
                                <div className="font-bold text-[10px]">{locale === 'bn' ? 'পাঞ্চ অপেক্ষমাণ' : 'Pending'}</div>
                                <div className="text-[9px] text-amber-600">{locale === 'bn' ? 'আজকের পাঞ্চ নেই' : 'No Punch Yet'}</div>
                              </div>
                            ) : (
                              <div className="bg-[#FEF2F2] text-[#EF4444] font-medium p-1.5 rounded-lg border border-red-200">
                                <div className="font-bold text-[10px]">{locale === 'bn' ? 'অনুপস্থিত' : 'Absent'}</div>
                                <div className="text-[9px] text-red-400">{locale === 'bn' ? 'পাঞ্চ পাওয়া যায়নি' : 'No Punch'}</div>
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 2B: EXCEL ATTENDANCE DATABASE */}
      {subTab === 'excelDb' && showTeamGrid && (
        <ExcelAttendanceDatabase
          employees={employees}
          attendanceLogs={attendanceLogs}
          leaveRequests={leaveRequests}
          holidays={holidays}
          locale={locale}
          onSelectDayRecord={rec => setSelectedDayDetail(rec)}
        />
      )}

      {/* SUBTAB 3: MANUAL ATTENDANCE ENTRY (HR ONLY) */}
      {subTab === 'manualEntry' && isHR && (
        <div className="bg-white rounded-2xl border border-[#EDE4DC] p-6 shadow-sm max-w-xl mx-auto space-y-4">
          <div>
            <h3 className="text-lg font-bold text-[#2A1A1B]">
              {locale === 'bn' ? 'ম্যানুয়াল হাজিরা অন্তর্ভুক্তি' : 'Manual Attendance Entry'}
            </h3>
            <p className="text-xs text-[#8C7B7C]">
              {locale === 'bn'
                ? 'কারখানা ডিভাইসে পাঞ্চ না হলে বা ত্রুটি থাকলে এইচআর কর্মকর্তা কর্তৃক অনুমোদিত এন্ট্রি'
                : 'Audited manual punch logging when biometrics malfunction or official on-duty outdoor shift occurs.'}
            </p>
          </div>

          <form onSubmit={handleManualSubmit} className="space-y-4 text-xs">
            <div>
              <label className="block font-bold text-[#2A1A1B] mb-1">
                {locale === 'bn' ? 'কর্মী নির্বাচন করুন' : 'Select Employee'}
              </label>
              <select
                value={manualEmpId}
                onChange={e => setManualEmpId(e.target.value)}
                className="w-full p-2.5 bg-[#FBF6F2] border border-[#EDE4DC] rounded-xl text-xs text-[#2A1A1B] focus:outline-none"
              >
                {employees.map(e => (
                  <option key={e.empId} value={e.empId}>
                    {e.empId} - {e.nameEn} ({e.employment.deptName})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-[#2A1A1B] mb-1">
                  {locale === 'bn' ? 'তারিখ' : 'Date'}
                </label>
                <input
                  type="date"
                  value={manualDate}
                  onChange={e => setManualDate(e.target.value)}
                  className="w-full p-2.5 bg-[#FBF6F2] border border-[#EDE4DC] rounded-xl text-xs text-[#2A1A1B]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#2A1A1B] mb-1">
                  {locale === 'bn' ? 'শিফট' : 'Shift'}
                </label>
                <input
                  type="text"
                  disabled
                  value="General (08:00 - 17:00)"
                  className="w-full p-2.5 bg-gray-100 border border-[#EDE4DC] rounded-xl text-xs text-[#8C7B7C]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-[#2A1A1B] mb-1">
                  {locale === 'bn' ? 'সংশোধিত ইন পাঞ্চ' : 'Corrected IN Time'}
                </label>
                <input
                  type="time"
                  value={manualIn}
                  onChange={e => setManualIn(e.target.value)}
                  className="w-full p-2.5 bg-[#FBF6F2] border border-[#EDE4DC] rounded-xl text-xs text-[#2A1A1B]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#2A1A1B] mb-1">
                  {locale === 'bn' ? 'সংশোধিত আউট পাঞ্চ' : 'Corrected OUT Time'}
                </label>
                <input
                  type="time"
                  value={manualOut}
                  onChange={e => setManualOut(e.target.value)}
                  className="w-full p-2.5 bg-[#FBF6F2] border border-[#EDE4DC] rounded-xl text-xs text-[#2A1A1B]"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-[#2A1A1B] mb-1">
                {locale === 'bn' ? 'বাধ্যতামূলক কারণ (অডিটের জন্য)' : 'Audited Reason (Mandatory)'}
              </label>
              <textarea
                required
                rows={3}
                placeholder={locale === 'bn' ? 'কেন ম্যানুয়াল এন্ট্রি প্রয়োজন...' : 'Reason for manual logging...'}
                value={manualReason}
                onChange={e => setManualReason(e.target.value)}
                className="w-full p-2.5 bg-[#FBF6F2] border border-[#EDE4DC] rounded-xl text-xs text-[#2A1A1B] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              className="w-full py-3 bg-[#EC1C24] hover:bg-[#C4141B] text-white rounded-xl font-bold text-xs transition shadow-md"
            >
              {locale === 'bn' ? 'ম্যানুয়াল উপস্থিতি অনুমোদন ও সংরক্ষণ' : 'Save & Log Manual Attendance'}
            </button>
          </form>
        </div>
      )}

      {/* SUBTAB 4: LIVE ATTENDANCE MONITOR */}
      {subTab === 'liveMonitor' && showLiveMonitor && (
        <LiveAttendanceMonitor
          currentRole={currentRole}
          locale={locale}
          currentEmpId={currentEmpId}
          currentUserDeptIds={currentUserDeptIds}
          currentUserDeptName={currentUserDeptName}
          canViewAllSections={canViewAllSectionsLive}
          employees={employees}
          attendanceLogs={attendanceLogs}
          onRequestAdjustment={() => {
            if (todayRecord) onRequestAdjustment(todayRecord);
          }}
        />
      )}

      {/* SUBTAB 5: RAW BIOMETRIC DEVICE LOGS (30 DAYS) */}
      {subTab === 'biometricLogs' && showBiometricLogs && (
        <BiometricLogs
          employees={employees}
          locale={locale}
          currentRole={currentRole}
          currentEmpId={currentEmpId}
        />
      )}

      {/* SUBTAB 6: ADJUSTMENTS & TY DUTY (WITH START/END DATE FILTER & HOD APPROVAL) */}
      {subTab === 'adjustments' && (() => {
        const visibleAdjs = adjustments.filter(a => {
          const d = a.fromDate || a.dateKey;
          if (adjFromDate && d < adjFromDate) return false;
          if (adjToDate && d > adjToDate) return false;
          if (adjStatusFilter !== 'all' && a.status !== adjStatusFilter) return false;
          if (!isHR) {
            if (isManager && currentUserDeptIds.length > 0) {
              const emp = employees.find(e => e.empId === a.empId);
              if (emp && !currentUserDeptIds.includes(emp.employment.deptId) && emp.empId !== currentEmpId) return false;
            } else if (!isManager && a.empId !== currentEmpId) {
              return false;
            }
          }
          return true;
        });

        return (
          <div className="bg-white rounded-3xl border border-[#EDE4DC] shadow-xs overflow-hidden">
            <div className="p-4 border-b border-[#EDE4DC] flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#FAF6F2]">
              <div>
                <h3 className="font-bold text-sm text-[#2A1A1B] flex items-center gap-2">
                  <span>{locale === 'bn' ? 'উপস্থিতি সংশোধন তালিকা (Adjustment)' : 'Attendance Adjustments'}</span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-[#EC1C24] text-white">
                    {visibleAdjs.length}
                  </span>
                </h3>
                <p className="text-[11px] text-[#8C7B7C] mt-0.5">
                  {locale === 'bn'
                    ? 'শুরু থেকে শেষ তারিখ অনুযায়ী সংশোধন সংখ্যা ও অনুমোদন পরিচালনা করুন'
                    : 'Filter by Start Date to End Date and review pending HOD/HR approvals'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 bg-white px-2.5 py-1.5 rounded-xl border border-[#EDE4DC]">
                  <span className="text-[10px] font-bold text-[#8C7B7C]">{locale === 'bn' ? 'শুরু' : 'From'}</span>
                  <input
                    type="date"
                    value={adjFromDate}
                    onChange={e => setAdjFromDate(e.target.value)}
                    className="text-xs font-semibold text-[#2A1A1B] bg-transparent focus:outline-none"
                  />
                </div>
                <span className="text-xs text-[#8C7B7C] font-bold">—</span>
                <div className="flex items-center gap-1 bg-white px-2.5 py-1.5 rounded-xl border border-[#EDE4DC]">
                  <span className="text-[10px] font-bold text-[#8C7B7C]">{locale === 'bn' ? 'শেষ' : 'To'}</span>
                  <input
                    type="date"
                    value={adjToDate}
                    onChange={e => setAdjToDate(e.target.value)}
                    className="text-xs font-semibold text-[#2A1A1B] bg-transparent focus:outline-none"
                  />
                </div>
                <select
                  value={adjStatusFilter}
                  onChange={e => setAdjStatusFilter(e.target.value as 'all' | 'pending' | 'approved' | 'rejected')}
                  className="bg-white border border-[#EDE4DC] rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[#2A1A1B]"
                >
                  <option value="all">{locale === 'bn' ? 'সকল স্ট্যাটাস' : 'All Status'}</option>
                  <option value="pending">{locale === 'bn' ? 'অপেক্ষমাণ (Pending)' : 'Pending'}</option>
                  <option value="approved">{locale === 'bn' ? 'অনুমোদিত (Approved)' : 'Approved'}</option>
                  <option value="rejected">{locale === 'bn' ? 'বাতিল (Rejected)' : 'Rejected'}</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FBF6F2] text-[#8C7B7C] uppercase font-bold border-b border-[#EDE4DC]">
                  <tr>
                    <th className="p-3.5">{locale === 'bn' ? 'কর্মী ও আইডি' : 'Employee'}</th>
                    <th className="p-3.5">{locale === 'bn' ? 'তারিখ / পরিসর' : 'Date / Range'}</th>
                    <th className="p-3.5">{locale === 'bn' ? 'ধরন' : 'Type'}</th>
                    <th className="p-3.5">{locale === 'bn' ? 'কারণ' : 'Reason'}</th>
                    <th className="p-3.5">{locale === 'bn' ? 'স্ট্যাটাস' : 'Status'}</th>
                    <th className="p-3.5 text-right">{locale === 'bn' ? 'অনুমোদন' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE4DC]">
                  {visibleAdjs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-8 text-[#8C7B7C]">
                        {locale === 'bn' ? 'এই তারিখে কোনো সংশোধন আবেদন নেই' : 'No adjustment requests in this date range'}
                      </td>
                    </tr>
                  ) : (
                    visibleAdjs.map(adj => (
                      <tr key={adj.id} className="hover:bg-[#FBF6F2]/60">
                        <td className="p-3.5 font-bold text-[#2A1A1B]">
                          <div>{adj.empName}</div>
                          <div className="text-[10px] text-[#8C7B7C] font-mono">#{adj.empId}</div>
                        </td>
                        <td className="p-3.5 font-mono text-[#2A1A1B]">
                          {adj.fromDate && adj.toDate && adj.fromDate !== adj.toDate
                            ? `${adj.fromDate} → ${adj.toDate}`
                            : adj.fromDate || adj.dateKey}
                        </td>
                        <td className="p-3.5">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            adj.type === 'tyDuty'
                              ? 'bg-cyan-50 text-cyan-700 border border-cyan-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}>
                            {adj.type === 'tyDuty'
                              ? 'TY Duty'
                              : adj.type === 'lateWithdrawal'
                              ? (locale === 'bn' ? 'দেরি মার্জনা' : 'Late Waiver')
                              : adj.type}
                          </span>
                        </td>
                        <td className="p-3.5 text-[#5D4E50] max-w-xs truncate" title={adj.reason}>
                          {adj.reason}
                        </td>
                        <td className="p-3.5">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            adj.status === 'approved'
                              ? 'bg-[#E7F6EC] text-[#15803D]'
                              : adj.status === 'rejected'
                              ? 'bg-[#FEE2E2] text-[#B91C1C]'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {adj.status === 'approved'
                              ? (locale === 'bn' ? 'অনুমোদিত / Done' : 'Approved / Done')
                              : adj.status === 'rejected'
                              ? (locale === 'bn' ? 'বাতিল' : 'Rejected')
                              : (locale === 'bn' ? 'অপেক্ষমাণ' : 'Pending')}
                          </span>
                        </td>
                        <td className="p-3.5 text-right">
                          {adj.status === 'pending' && isManager && onDecideAdjustment ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onDecideAdjustment(adj.id, 'approved', 'Approved by HOD/HR')}
                                className="px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-[11px] font-bold transition"
                              >
                                {locale === 'bn' ? 'অনুমোদন' : 'Approve'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onDecideAdjustment(adj.id, 'rejected', 'Rejected by HOD/HR')}
                                className="px-2.5 py-1 rounded-lg bg-[#FEE2E2] hover:bg-[#EC1C24] text-[#B91C1C] hover:text-white text-[11px] font-bold transition"
                              >
                                {locale === 'bn' ? 'বাতিল' : 'Reject'}
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#8C7B7C]">{adj.decisionNote || '—'}</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* BIOMETRIC ATTENDANCE RECORD DETAIL MODAL */}
      {selectedDayDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-lg w-full border border-[#EDE4DC] shadow-2xl overflow-hidden">
            <div className="bg-[#0D0D0D] p-5 text-white flex items-center justify-between border-b-2 border-[#EC1C24]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#EC1C24]/20 border border-[#EC1C24]/40 flex items-center justify-center text-[#EC1C24]">
                  <Fingerprint className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-sm">
                    {locale === 'bn' ? 'বায়োমেট্রিক হাজিরা বিস্তারিত অডিট' : 'Biometric Attendance Audit Detail'}
                  </h4>
                  <p className="text-xs text-white/60">
                    {selectedDayDetail.empName} (#{selectedDayDetail.empId}) · {formatLocalizedDate(selectedDayDetail.dateKey, locale)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDayDetail(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-[#FAF6F2] p-3 rounded-2xl border border-[#EDE4DC]">
                  <span className="text-[#8C7B7C] block font-medium">{locale === 'bn' ? 'প্রথম ইন পাঞ্চ টাইম' : 'First IN Punch Time'}</span>
                  <span className="text-base font-bold text-[#15803D] font-mono mt-0.5 block">
                    {selectedDayDetail.inAt || '--:--'}
                  </span>
                </div>
                <div className="bg-[#FAF6F2] p-3 rounded-2xl border border-[#EDE4DC]">
                  <span className="text-[#8C7B7C] block font-medium">{locale === 'bn' ? 'শেষ আউট পাঞ্চ টাইম' : 'Last OUT Punch Time'}</span>
                  <span className="text-base font-bold text-[#2A1A1B] font-mono mt-0.5 block">
                    {selectedDayDetail.outAt || (locale === 'bn' ? 'অসমাপ্ত / শিফট চলমান' : 'Incomplete / Active')}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="bg-[#FAF6F2] p-3 rounded-2xl border border-[#EDE4DC]">
                  <span className="text-[#8C7B7C] block">{locale === 'bn' ? 'দেরি (মিনিট)' : 'Late Minutes'}</span>
                  <span className={`text-sm font-bold block mt-0.5 ${selectedDayDetail.lateMinutes > 0 ? 'text-[#EC1C24]' : 'text-[#2A1A1B]'}`}>
                    {selectedDayDetail.lateMinutes > 0 ? `${selectedDayDetail.lateMinutes} min` : '0 min'}
                  </span>
                </div>
                <div className="bg-[#FAF6F2] p-3 rounded-2xl border border-[#EDE4DC]">
                  <span className="text-[#8C7B7C] block">{locale === 'bn' ? 'কাজের সময়' : 'Worked Time'}</span>
                  <span className="text-sm font-bold text-[#2A1A1B] block mt-0.5">
                    {Math.floor(selectedDayDetail.workedMinutes / 60)}h {selectedDayDetail.workedMinutes % 60}m
                  </span>
                </div>
                <div className="bg-[#FAF6F2] p-3 rounded-2xl border border-[#EDE4DC]">
                  <span className="text-[#8C7B7C] block">{locale === 'bn' ? 'ওভারটাইম' : 'Overtime'}</span>
                  <span className="text-sm font-bold text-[#FF6B57] block mt-0.5">
                    {selectedDayDetail.otMinutes} min
                  </span>
                </div>
              </div>

              <div className="bg-[#FAF6F2] p-3.5 rounded-2xl border border-[#EDE4DC] space-y-2">
                <div className="flex justify-between">
                  <span className="text-[#8C7B7C]">{locale === 'bn' ? 'শিফট শিডিউল' : 'Shift Schedule'}:</span>
                  <span className="font-semibold text-[#2A1A1B]">
                    {selectedDayDetail.shiftStart || '08:00'} - {selectedDayDetail.shiftEnd || '17:00'} ({selectedDayDetail.shiftId || 'General'})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8C7B7C]">{locale === 'bn' ? 'বিভাগ / সেকশন' : 'Department / Section'}:</span>
                  <span className="font-semibold text-[#2A1A1B]">
                    {selectedDayDetail.deptId} / {selectedDayDetail.sectionId || 'common'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8C7B7C]">{locale === 'bn' ? 'হাজিরা স্ট্যাটাস' : 'Attendance Status'}:</span>
                  <span className="font-bold text-[#15803D] uppercase">
                    {selectedDayDetail.status}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8C7B7C]">{locale === 'bn' ? 'রেকর্ড আইডি' : 'Record ID'}:</span>
                  <span className="font-mono text-[10px] text-[#8C7B7C]">
                    {selectedDayDetail.id}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                {((selectedDayDetail.isLate && !selectedDayDetail.adjusted) || selectedDayDetail.status === 'absent') && (
                  <button
                    type="button"
                    onClick={() => {
                      const rec = selectedDayDetail;
                      setSelectedDayDetail(null);
                      onRequestAdjustment(rec);
                    }}
                    className="px-4 py-2 bg-[#EC1C24] hover:bg-[#C4141B] text-white rounded-xl font-bold transition shadow-xs flex items-center gap-1.5"
                  >
                    <FileEdit className="w-3.5 h-3.5" />
                    <span>
                      {selectedDayDetail.status === 'absent'
                        ? (locale === 'bn' ? 'TY ডিউটি / সংশোধন আবেদন' : 'Request TY Duty / Adjustment')
                        : (locale === 'bn' ? 'দেরি প্রত্যাহারের আবেদন' : 'Request Adjustment')}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedDayDetail(null)}
                  className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-[#2A1A1B] rounded-xl font-bold transition cursor-pointer"
                >
                  {locale === 'bn' ? 'বন্ধ করুন' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
