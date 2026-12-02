/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Charu HCM — Reports Hub, Salary-Sheet Input Export & Month Close
 * Conforms to PRD §5.9, App-Flow F11/F12, and Schema §2.11
 * 100% Real Supabase Data (Zero Mock/Demo Data)
 */

import React, { useState, useMemo } from 'react';
import {
  FileSpreadsheet,
  Download,
  Lock,
  Unlock,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  Building,
  Filter,
  FileText,
  DollarSign,
  ShieldAlert,
  Search,
} from 'lucide-react';
import { AttendanceRecord, Employee, Holiday, LeaveRequest, Locale, Role } from '../types';
import { formatLocalizedDate, formatLocalizedNumber, toBanglaDigits } from '../data/translations';
import { CHARU_FACTORY_SECTIONS, isEntityInAllowedSections } from '../data/charuSectionsData';

interface ReportsAndMonthCloseProps {
  employees: Employee[];
  attendanceLogs: AttendanceRecord[];
  currentRole: Role;
  locale: Locale;
  isMonthLocked: boolean;
  onToggleMonthLock: (locked: boolean, reason?: string) => void;
  canLock?: boolean;
  canViewAllSections?: boolean;
  currentEmpId?: string;
  currentUserDeptIds?: string[];
  currentUserDeptName?: string;
  leaveRequests?: LeaveRequest[];
  holidays?: Holiday[];
}

export const ReportsAndMonthClose: React.FC<ReportsAndMonthCloseProps> = ({
  employees,
  attendanceLogs,
  currentRole,
  locale,
  isMonthLocked,
  onToggleMonthLock,
  canLock,
  canViewAllSections = true,
  currentEmpId = '',
  currentUserDeptIds = [],
  currentUserDeptName = '',
  leaveRequests = [],
  holidays = [],
}) => {
  const isHRManager = ['superAdmin', 'hrManager', 'admin'].includes(currentRole);
  const showMonthClose = canLock !== undefined ? canLock : isHRManager;

  const [activeReport, setActiveReport] = useState<'salaryInput' | 'monthClose'>('salaryInput');
  const [selectedDept, setSelectedDept] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [reopenReason, setReopenReason] = useState<string>('');
  const [showReopenDialog, setShowReopenDialog] = useState<boolean>(false);

  // Month selector (Default to current month, e.g. 2026-11)
  const currentMonthKey = useMemo(() => {
    const now = new Date(Date.now() + 6 * 60 * 60 * 1000);
    return now.toISOString().slice(0, 7);
  }, []);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);

  // Allowed department tokens for restricted roles (e.g. HOD own section only)
  const isRestrictedToOwnSection = currentRole !== 'superAdmin' && canViewAllSections === false;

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
      if (!selfEmp.employment?.sectionId && !selfEmp.employment?.sectionName) {
        if (selfEmp.employment?.deptId) tokens.add(selfEmp.employment.deptId.trim().toLowerCase());
        if (selfEmp.employment?.deptName) tokens.add(selfEmp.employment.deptName.trim().toLowerCase());
      }
    }
    return Array.from(tokens).filter(Boolean);
  }, [currentUserDeptIds, currentUserDeptName, employees, currentEmpId]);

  // Scoped employees based on section permission
  const scopedEmployees = useMemo(() => {
    return employees.filter(emp => {
      if (isRestrictedToOwnSection) {
        if (allowedDeptTokens.length === 0) {
          return emp.empId === currentEmpId || emp.deviceCode === currentEmpId;
        }
        const matchesOwn = isEntityInAllowedSections(
          {
            deptId: emp.employment?.deptId,
            sectionId: emp.employment?.sectionId,
            deptName: emp.employment?.deptName,
            sectionName: emp.employment?.sectionName,
          },
          allowedDeptTokens
        );
        return matchesOwn || emp.empId === currentEmpId || emp.deviceCode === currentEmpId;
      }
      return true;
    });
  }, [employees, isRestrictedToOwnSection, allowedDeptTokens, currentEmpId]);

  // Available sections for the filter dropdown
  const availableSections = useMemo(() => {
    if (isRestrictedToOwnSection) {
      return CHARU_FACTORY_SECTIONS.filter(sec =>
        isEntityInAllowedSections({ sectionId: sec.id, sectionName: sec.nameEn }, allowedDeptTokens)
      );
    }
    return CHARU_FACTORY_SECTIONS;
  }, [isRestrictedToOwnSection, allowedDeptTokens]);

  // Compute total scheduled working days in the selected month
  const scheduledDaysInMonth = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    if (!y || !m) return 26;
    const daysInMonth = new Date(y, m, 0).getDate();
    let fridays = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(Date.UTC(y, m - 1, day));
      if (d.getUTCDay() === 5) fridays++;
    }
    return Math.max(1, daysInMonth - fridays);
  }, [selectedMonth]);

  // Compile 100% Real Salary Input Data for scoped employees
  const salaryRows = useMemo(() => {
    return scopedEmployees.map(emp => {
      // Filter attendance logs matching employee and selected month
      const logs = attendanceLogs.filter(
        l =>
          (l.empId === emp.empId || l.empId === emp.deviceCode) &&
          (l.dateKey ? l.dateKey.startsWith(selectedMonth) : l.month === selectedMonth)
      );

      // Unique punch dates where employee was present
      const presentDates = new Set<string>();
      let lateCount = 0;
      let totalOtMinutes = 0;

      for (const log of logs) {
        if (log.status === 'present' || log.inAt) {
          presentDates.add(log.dateKey);
        }
        if (log.isLate && !log.adjusted) {
          lateCount++;
        }
        if (log.otMinutes) {
          totalOtMinutes += log.otMinutes;
        }
      }

      const presentDays = presentDates.size;

      // Count approved leaves in the month from leaveRequests
      const empLeaves = leaveRequests.filter(
        lr =>
          (lr.empId === emp.empId || (emp.deviceCode ? lr.empId === emp.deviceCode : false)) &&
          lr.status === 'approved' &&
          ((lr.fromDate && lr.fromDate.startsWith(selectedMonth)) ||
            (lr.toDate && lr.toDate.startsWith(selectedMonth)))
      );

      let clDays = 0;
      let slDays = 0;
      let elDays = 0;
      let flDays = 0;

      for (const lr of empLeaves) {
        const days = lr.totalDays || 1;
        const leaveCode = (lr.leaveTypeCode || lr.leaveTypeId || '').toUpperCase();
        if (leaveCode === 'CL') clDays += days;
        else if (leaveCode === 'SL') slDays += days;
        else if (leaveCode === 'EL') elDays += days;
        else if (leaveCode === 'FL') flDays += days;
      }

      // If logs explicitly recorded leave status
      const logLeaves = logs.filter(l => l.status === 'leave');
      for (const ll of logLeaves) {
        if (ll.leaveTypeId === 'CL' && clDays === 0) clDays++;
        else if (ll.leaveTypeId === 'SL' && slDays === 0) slDays++;
        else if (ll.leaveTypeId === 'EL' && elDays === 0) elDays++;
        else if (ll.leaveTypeId === 'FL' && flDays === 0) flDays++;
      }

      const absentDays = Math.max(0, scheduledDaysInMonth - presentDays - clDays - slDays - elDays - flDays);
      const otHours = (totalOtMinutes / 60).toFixed(1);

      return {
        empId: emp.empId,
        deviceCode: emp.deviceCode || emp.empId,
        name: emp.nameEn,
        nameBn: emp.nameBn || emp.nameEn,
        dept: emp.employment?.deptName || 'General',
        section: emp.employment?.sectionName || emp.employment?.deptName || 'General',
        sectionId: emp.employment?.sectionId || '',
        totalScheduled: scheduledDaysInMonth,
        presentDays,
        absentDays,
        lateCount,
        clDays,
        slDays,
        elDays,
        flDays,
        otHours,
      };
    });
  }, [scopedEmployees, attendanceLogs, selectedMonth, scheduledDaysInMonth, leaveRequests]);

  // Filter salary rows by search and department dropdown
  const filteredRows = useMemo(() => {
    return salaryRows.filter(r => {
      if (selectedDept !== 'all') {
        const matchDept =
          r.dept.toLowerCase() === selectedDept.toLowerCase() ||
          r.section.toLowerCase() === selectedDept.toLowerCase() ||
          r.sectionId.toLowerCase() === selectedDept.toLowerCase();
        if (!matchDept) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchSearch =
          r.name.toLowerCase().includes(q) ||
          r.nameBn.includes(q) ||
          r.empId.toLowerCase().includes(q) ||
          r.deviceCode.toLowerCase().includes(q) ||
          r.section.toLowerCase().includes(q);
        if (!matchSearch) return false;
      }
      return true;
    });
  }, [salaryRows, selectedDept, searchQuery]);

  const exportSalaryCSV = () => {
    const headers = [
      'Employee ID',
      'Device Code',
      'Name (EN)',
      'Name (BN)',
      'Section',
      'Scheduled Days',
      'Present Days',
      'Late Count',
      'Absent Days',
      'CL Days',
      'SL Days',
      'EL Days',
      'FL Days',
      'Overtime Hours',
    ];

    const rows = filteredRows.map(r => [
      r.empId,
      r.deviceCode,
      `"${r.name}"`,
      `"${r.nameBn}"`,
      `"${r.section}"`,
      r.totalScheduled,
      r.presentDays,
      r.lateCount,
      r.absentDays,
      r.clDays,
      r.slDays,
      r.elDays,
      r.flDays,
      r.otHours,
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers.join(','), ...rows.map(e => e.join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Charu_Salary_Input_${selectedMonth}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const monthLabel = useMemo(() => {
    const [y, m] = selectedMonth.split('-');
    const monthNamesEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const monthNamesBn = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
    const idx = Number(m) - 1;
    if (idx >= 0 && idx < 12) {
      return locale === 'bn' ? `${monthNamesBn[idx]} ${toBanglaDigits(y)}` : `${monthNamesEn[idx]} ${y}`;
    }
    return selectedMonth;
  }, [selectedMonth, locale]);

  return (
    <div className="space-y-6">
      {/* Top Navigation & Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDE4DC] pb-4">
        <div className="inline-flex p-1 bg-white border border-[#EDE4DC] rounded-2xl shadow-sm text-xs font-bold">
          <button
            onClick={() => setActiveReport('salaryInput')}
            className={`px-4 py-2 rounded-xl transition cursor-pointer ${
              activeReport === 'salaryInput'
                ? 'bg-[#EC1C24] text-white shadow-sm'
                : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
            }`}
          >
            {locale === 'bn' ? 'বেতন ইনপুট শীট (Salary Input)' : 'Salary Sheet Input'}
          </button>

          {showMonthClose && (
            <button
              onClick={() => setActiveReport('monthClose')}
              className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 cursor-pointer ${
                activeReport === 'monthClose'
                  ? 'bg-[#EC1C24] text-white shadow-sm'
                  : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
              }`}
            >
              {isMonthLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{locale === 'bn' ? 'মাস ক্লোজ ও লক' : 'Month Close & Lock'}</span>
            </button>
          )}
        </div>

        {/* Lock Status Badge & Export Button */}
        <div className="flex items-center gap-2">
          <span
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              isMonthLocked
                ? 'bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]'
                : 'bg-[#E7F6EC] text-[#15803D] border border-[#BBF7D0]'
            }`}
          >
            {isMonthLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            <span>
              {isMonthLocked
                ? locale === 'bn'
                  ? `${monthLabel} লক করা (Read-Only)`
                  : `${monthLabel} Locked (Read-Only)`
                : locale === 'bn'
                ? `${monthLabel} চলমান (Open)`
                : `${monthLabel} Open`}
            </span>
          </span>

          <button
            onClick={exportSalaryCSV}
            className="px-4 py-2 bg-[#15803D] hover:bg-[#166534] text-white rounded-xl text-xs font-bold transition shadow-sm flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{locale === 'bn' ? 'এক্সপোর্ট CSV / Excel' : 'Export CSV / Excel'}</span>
          </button>
        </div>
      </div>

      {/* REPORT 1: SALARY INPUT SHEET */}
      {activeReport === 'salaryInput' && (
        <div className="bg-white rounded-2xl border border-[#EDE4DC] p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-[#2A1A1B]">
                  {locale === 'bn'
                    ? `${monthLabel} বেতন প্রসেসিং ইনপুট রেজিস্টার`
                    : `${monthLabel} Payroll Calculation Input Register`}
                </h3>
                {isRestrictedToOwnSection && (
                  <span className="text-[10px] font-extrabold bg-amber-500/15 text-amber-900 border border-amber-500/30 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <span>🔒</span>
                    <span>{currentUserDeptName || (locale === 'bn' ? 'নিজ সেকশন' : 'Own Section')}</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-[#8C7B7C] mt-0.5">
                {locale === 'bn'
                  ? 'সুপাবেজের রিয়েল বায়োমেট্রিক উপস্থিতি, অনুপস্থিতি, নৈমিত্তিক/অসুস্থতা ছুটি ও ওভারটাইম ঘণ্টার নির্ভুল হিসাব'
                  : '100% Real Supabase biometric attendance, absence, leaves and overtime data'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Month Picker */}
              <input
                type="month"
                value={selectedMonth}
                onChange={e => setSelectedMonth(e.target.value)}
                className="px-3 py-1.5 bg-[#FBF6F2] border border-[#EDE4DC] rounded-xl text-xs font-bold text-[#2A1A1B] focus:outline-none focus:ring-1 focus:ring-[#EC1C24]"
              />

              {/* Search Staff */}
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

              {/* Department Dropdown (Filtered to own section when restricted) */}
              {isRestrictedToOwnSection && availableSections.length <= 1 ? (
                <div className="px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-xl text-xs font-bold text-amber-900">
                  {currentUserDeptName || (locale === 'bn' ? 'নিজ সেকশন' : 'Own Section')}
                </div>
              ) : (
                <select
                  value={selectedDept}
                  onChange={e => setSelectedDept(e.target.value)}
                  className="px-3 py-1.5 bg-[#FBF6F2] border border-[#EDE4DC] rounded-xl text-xs font-semibold text-[#2A1A1B] focus:outline-none focus:ring-1 focus:ring-[#EC1C24] max-w-[220px]"
                >
                  <option value="all">
                    {locale === 'bn'
                      ? `সকল বিভাগ (${availableSections.length}টি সেকশন)`
                      : `All Sections (${availableSections.length})`}
                  </option>
                  {availableSections.map(sec => (
                    <option key={sec.id} value={sec.nameEn}>
                      {sec.code}: {locale === 'bn' ? sec.nameBn : sec.nameEn}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            <div className="bg-[#FAF6F2] p-3 rounded-xl border border-[#EDE4DC]">
              <div className="text-[#8C7B7C] text-[11px] font-bold">{locale === 'bn' ? 'মোট কর্মী' : 'Total Staff'}</div>
              <div className="text-lg font-black text-[#2A1A1B]">
                {locale === 'bn' ? toBanglaDigits(filteredRows.length) : filteredRows.length}
              </div>
            </div>
            <div className="bg-[#FAF6F2] p-3 rounded-xl border border-[#EDE4DC]">
              <div className="text-[#8C7B7C] text-[11px] font-bold">{locale === 'bn' ? 'গড় উপস্থিতি' : 'Avg Present'}</div>
              <div className="text-lg font-black text-emerald-700">
                {locale === 'bn'
                  ? toBanglaDigits(
                      Math.round(
                        (filteredRows.reduce((a, b) => a + b.presentDays, 0) / (filteredRows.length || 1)) * 10
                      ) / 10
                    )
                  : Math.round(
                      (filteredRows.reduce((a, b) => a + b.presentDays, 0) / (filteredRows.length || 1)) * 10
                    ) / 10}{' '}
                {locale === 'bn' ? 'দিন' : 'd'}
              </div>
            </div>
            <div className="bg-[#FAF6F2] p-3 rounded-xl border border-[#EDE4DC]">
              <div className="text-[#8C7B7C] text-[11px] font-bold">{locale === 'bn' ? 'দেরি আগমন' : 'Total Late'}</div>
              <div className="text-lg font-black text-amber-700">
                {locale === 'bn'
                  ? toBanglaDigits(filteredRows.reduce((a, b) => a + b.lateCount, 0))
                  : filteredRows.reduce((a, b) => a + b.lateCount, 0)}
              </div>
            </div>
            <div className="bg-[#FAF6F2] p-3 rounded-xl border border-[#EDE4DC]">
              <div className="text-[#8C7B7C] text-[11px] font-bold">{locale === 'bn' ? 'অনুপস্থিতি' : 'Total Absent'}</div>
              <div className="text-lg font-black text-red-700">
                {locale === 'bn'
                  ? toBanglaDigits(filteredRows.reduce((a, b) => a + b.absentDays, 0))
                  : filteredRows.reduce((a, b) => a + b.absentDays, 0)}
              </div>
            </div>
            <div className="bg-[#FAF6F2] p-3 rounded-xl border border-[#EDE4DC]">
              <div className="text-[#8C7B7C] text-[11px] font-bold">{locale === 'bn' ? 'মোট ওভারটাইম' : 'Total OT'}</div>
              <div className="text-lg font-black text-[#EC1C24]">
                {locale === 'bn'
                  ? toBanglaDigits(Math.round(filteredRows.reduce((a, b) => a + Number(b.otHours || 0), 0) * 10) / 10)
                  : Math.round(filteredRows.reduce((a, b) => a + Number(b.otHours || 0), 0) * 10) / 10}{' '}
                {locale === 'bn' ? 'ঘণ্টা' : 'hrs'}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#EDE4DC] rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FBF6F2] text-[#8C7B7C] uppercase font-bold border-b border-[#EDE4DC]">
                <tr>
                  <th className="p-3">{locale === 'bn' ? 'কর্মী ও আইডি' : 'Employee & ID'}</th>
                  <th className="p-3">{locale === 'bn' ? 'বিভাগ / সেকশন' : 'Section'}</th>
                  <th className="p-3 text-center">{locale === 'bn' ? 'কর্মদিবস' : 'Sched'}</th>
                  <th className="p-3 text-center text-emerald-700">{locale === 'bn' ? 'উপস্থিত' : 'Present'}</th>
                  <th className="p-3 text-center text-amber-700">{locale === 'bn' ? 'দেরি' : 'Late'}</th>
                  <th className="p-3 text-center text-red-700">{locale === 'bn' ? 'অনুপস্থিত' : 'Absent'}</th>
                  <th className="p-3 text-center">CL</th>
                  <th className="p-3 text-center">SL</th>
                  <th className="p-3 text-center">EL</th>
                  <th className="p-3 text-center">FL</th>
                  <th className="p-3 text-right font-black text-[#EC1C24]">
                    {locale === 'bn' ? 'ওটি (ঘণ্টা)' : 'OT (Hrs)'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDE4DC]">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="p-8 text-center text-gray-400">
                      {locale === 'bn' ? 'কোনো কর্মীর ডাটা পাওয়া যায়নি' : 'No employee records found'}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map(row => (
                    <tr key={row.empId} className="hover:bg-[#FBF6F2]/50 transition">
                      <td className="p-3 font-semibold text-[#2A1A1B]">
                        <div>{locale === 'bn' ? row.nameBn : row.name}</div>
                        <div className="text-[10px] text-[#8C7B7C]">#{row.empId}</div>
                      </td>
                      <td className="p-3 text-[#8C7B7C]">{row.section}</td>
                      <td className="p-3 text-center font-bold">
                        {locale === 'bn' ? toBanglaDigits(row.totalScheduled) : row.totalScheduled}
                      </td>
                      <td className="p-3 text-center font-black text-emerald-700">
                        {locale === 'bn' ? toBanglaDigits(row.presentDays) : row.presentDays}
                      </td>
                      <td className="p-3 text-center font-bold text-amber-700">
                        {locale === 'bn' ? toBanglaDigits(row.lateCount) : row.lateCount}
                      </td>
                      <td className="p-3 text-center font-bold text-red-700">
                        {locale === 'bn' ? toBanglaDigits(row.absentDays) : row.absentDays}
                      </td>
                      <td className="p-3 text-center">{locale === 'bn' ? toBanglaDigits(row.clDays) : row.clDays}</td>
                      <td className="p-3 text-center">{locale === 'bn' ? toBanglaDigits(row.slDays) : row.slDays}</td>
                      <td className="p-3 text-center">{locale === 'bn' ? toBanglaDigits(row.elDays) : row.elDays}</td>
                      <td className="p-3 text-center">{locale === 'bn' ? toBanglaDigits(row.flDays) : row.flDays}</td>
                      <td className="p-3 text-right font-black text-[#EC1C24]">
                        {locale === 'bn' ? toBanglaDigits(row.otHours) : row.otHours}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REPORT 2: MONTH CLOSE & LOCK */}
      {activeReport === 'monthClose' && showMonthClose && (
        <div className="bg-white rounded-2xl border border-[#EDE4DC] p-6 shadow-sm space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-[#EDE4DC]">
            <div className={`p-3 rounded-2xl ${isMonthLocked ? 'bg-[#FEE2E2] text-[#EC1C24]' : 'bg-[#E7F6EC] text-[#15803D]'}`}>
              {isMonthLocked ? <Lock className="w-6 h-6" /> : <Unlock className="w-6 h-6" />}
            </div>
            <div>
              <h3 className="text-base font-bold text-[#2A1A1B]">
                {locale === 'bn'
                  ? `${monthLabel} অফিসিয়াল মাস ক্লোজ ও অডিট সিল`
                  : `${monthLabel} Official Month-End Seal & Lock`}
              </h3>
              <p className="text-xs text-[#8C7B7C]">
                {locale === 'bn'
                  ? 'বেতন অনুমোদনের পর অতীত উপস্থিতি পরিবর্তন রোধে মাস লক করুন'
                  : 'Seal attendance records to prevent retro adjustments before sending data to accounts'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 bg-[#FAF6F2] rounded-xl border border-[#EDE4DC] space-y-3">
              <h4 className="font-bold text-sm text-[#2A1A1B] flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#EC1C24]" />
                <span>{locale === 'bn' ? 'লক নীতি ও সুরক্ষা বিধি' : 'Lock Rules & Audit'}</span>
              </h4>
              <ul className="text-xs text-[#8C7B7C] space-y-2 list-disc list-inside">
                <li>{locale === 'bn' ? 'লক করার পর কোনো কর্মীর ইন/আউট টাইম পরিবর্তন করা যাবে না' : 'Punch times cannot be modified when locked.'}</li>
                <li>{locale === 'bn' ? 'অপেক্ষমান ছুটি ও ওটি অনুমোদন স্বয়ংক্রিয়ভাবে স্থগিত হবে' : 'Pending adjustments become read-only.'}</li>
                <li>{locale === 'bn' ? 'পুনরায় উন্মুক্ত করতে হলে কারণ উল্লেখ করতে হবে যা অডিটে লিপিবদ্ধ হবে' : 'Reopening requires an audit reason.'}</li>
              </ul>
            </div>

            <div className="flex flex-col justify-center items-center p-6 border border-dashed border-[#EDE4DC] rounded-xl text-center space-y-4">
              <div className="text-xs text-[#8C7B7C]">
                {isMonthLocked
                  ? locale === 'bn'
                    ? 'মাসটি বর্তমানে সিল করা আছে। জরুরি প্রয়োজনে উন্মুক্ত করতে পারেন।'
                    : 'Month is currently locked. You can reopen it if necessary.'
                  : locale === 'bn'
                  ? 'সমস্ত হিসাব যাচাই সম্পন্ন হলে মাসটি সিল করে লক করুন।'
                  : 'Lock the month to freeze records before finalizing payroll.'}
              </div>

              {isMonthLocked ? (
                <button
                  onClick={() => setShowReopenDialog(true)}
                  className="px-6 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition shadow-sm flex items-center gap-2 cursor-pointer"
                >
                  <Unlock className="w-4 h-4" />
                  <span>{locale === 'bn' ? 'মাস পুনরায় উন্মুক্ত করুন' : 'Reopen Month'}</span>
                </button>
              ) : (
                <button
                  onClick={() => onToggleMonthLock(true)}
                  className="px-6 py-2.5 bg-[#EC1C24] hover:bg-[#d1171e] text-white rounded-xl text-xs font-bold transition shadow-sm flex items-center gap-2 cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>{locale === 'bn' ? 'মাস সম্পূর্ণ ক্লোজ ও লক করুন' : 'Lock & Seal Month'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Reopen Dialog */}
          {showReopenDialog && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-gray-200">
                <div className="flex items-center gap-2 text-amber-600">
                  <AlertTriangle className="w-5 h-5" />
                  <h4 className="font-bold text-sm text-gray-900">
                    {locale === 'bn' ? 'মাস উন্মুক্ত করার কারণ উল্লেখ করুন' : 'Reason for Reopening'}
                  </h4>
                </div>
                <textarea
                  value={reopenReason}
                  onChange={e => setReopenReason(e.target.value)}
                  placeholder={locale === 'bn' ? 'যেমন: বিশেষ অনুমোদনে ছুটি অ্যাডজাস্টমেন্ট...' : 'e.g., Special leave adjustment approved...'}
                  className="w-full p-3 border border-gray-300 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-[#EC1C24]"
                  rows={3}
                />
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => setShowReopenDialog(false)}
                    className="px-4 py-2 border border-gray-300 text-gray-700 rounded-xl text-xs font-bold hover:bg-gray-50"
                  >
                    {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                  </button>
                  <button
                    disabled={!reopenReason.trim()}
                    onClick={() => {
                      onToggleMonthLock(false, reopenReason);
                      setShowReopenDialog(false);
                      setReopenReason('');
                    }}
                    className="px-4 py-2 bg-amber-600 text-white rounded-xl text-xs font-bold hover:bg-amber-700 disabled:opacity-50"
                  >
                    {locale === 'bn' ? 'উন্মুক্ত নিশ্চিত করুন' : 'Confirm Reopen'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
