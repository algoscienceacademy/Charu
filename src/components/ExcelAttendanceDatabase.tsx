/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Charu Ceramic Industries Ltd — Excel-Like Attendance Database
 * Mirrors the exact structure of "01. Attendance, Jan-26..xlsx":
 * - Sheet-style Section Tabs (HO, Casting, Kiln, Body & Glaze, etc.)
 * - Onboarding Employee Profile Columns (SL No, ID, Name, Designation, Section, DOJ + Full CV Info)
 * - Daily Matrix (1..31) with P, A, D/O, EL, CL, SL, FL, LWP codes from real Supabase Biometric & Leave data
 * - Summary Columns: Present, Absent, LWP, EL, CL, SL, FL, Weekly Holiday, Total Payable Days, Remarks
 * - Multi-sheet & Filtered .xlsx Excel Export
 */

import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  Download,
  Search,
  Filter,
  ChevronLeft,
  ChevronRight,
  User,
  Eye,
  EyeOff,
  X,
  Phone,
  MapPin,
  Calendar,
  Building2,
  ShieldCheck,
  Briefcase,
  Layers,
} from 'lucide-react';
import { AttendanceRecord, Employee, Holiday, LeaveRequest, Locale } from '../types';
import { CHARU_FACTORY_SECTIONS } from '../data/charuSectionsData';
import { formatLocalizedNumber, toBanglaDigits } from '../data/translations';

interface ExcelAttendanceDatabaseProps {
  employees: Employee[];
  attendanceLogs: AttendanceRecord[];
  leaveRequests?: LeaveRequest[];
  holidays?: Holiday[];
  locale: Locale;
  onSelectDayRecord?: (record: AttendanceRecord) => void;
}

type DayCode = 'P' | 'A' | 'D/O' | 'EL' | 'CL' | 'SL' | 'FL' | 'LWP' | 'H' | '-' | '';

interface ComputedDayCell {
  code: DayCode;
  record?: AttendanceRecord;
  isLate?: boolean;
  tooltip: string;
}

interface ComputedEmployeeRow {
  slNo: number;
  emp: Employee;
  sectionLabel: string;
  dojFormatted: string;
  days: Record<number, ComputedDayCell>;
  presentDays: number;
  absentDays: number;
  lwpDays: number;
  elDays: number;
  clDays: number;
  slDays: number;
  flDays: number;
  weeklyHoliday: number;
  totalPayableDays: number;
  lateDays: number;
  remarks: string;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatExcelDate(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr.slice(0, 10) + 'T00:00:00Z');
  if (isNaN(d.getTime())) return dateStr;
  const day = String(d.getUTCDate()).padStart(2, '0');
  const mon = SHORT_MONTHS[d.getUTCMonth()];
  const yr = d.getUTCFullYear();
  return `${day}-${mon}-${yr}`;
}

function getSectionTabKey(emp: Employee): string {
  const secName = (emp.employment?.sectionName || '').trim();
  const secId = (emp.employment?.sectionId || '').trim().toLowerCase();
  const deptName = (emp.employment?.deptName || '').trim();

  const matched = CHARU_FACTORY_SECTIONS.find(
    s =>
      s.id.toLowerCase() === secId ||
      s.nameEn.toLowerCase() === secName.toLowerCase() ||
      s.nameEn.toLowerCase() === deptName.toLowerCase() ||
      s.nameBn === secName
  );
  if (matched) return matched.nameEn;
  return secName || deptName || 'Common';
}

function mapLeaveCode(raw?: string | null): DayCode {
  const upper = (raw || '').toUpperCase();
  if (upper.includes('EL')) return 'EL';
  if (upper.includes('SL')) return 'SL';
  if (upper.includes('FL')) return 'FL';
  if (upper.includes('LWP')) return 'LWP';
  return 'CL';
}

export const ExcelAttendanceDatabase: React.FC<ExcelAttendanceDatabaseProps> = ({
  employees,
  attendanceLogs,
  leaveRequests = [],
  holidays = [],
  locale,
  onSelectDayRecord,
}) => {
  const bdToday = useMemo(() => new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10), []);

  const [selectedMonth, setSelectedMonth] = useState<string>(bdToday.slice(0, 7)); // YYYY-MM
  const [activeSheet, setActiveSheet] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'withAbsent' | 'withLeave' | 'withLate'>('all');
  const [showFullProfileCols, setShowFullProfileCols] = useState<boolean>(false);
  const [showEmptySheets, setShowEmptySheets] = useState<boolean>(false);
  const [profileModalEmp, setProfileModalEmp] = useState<Employee | null>(null);

  const shiftMonth = (delta: number) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setSelectedMonth(d.toISOString().slice(0, 7));
  };

  const { year, monthNum, daysInMonth, monthTitle } = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const yr = y || 2026;
    const mn = m || 1;
    const total = new Date(Date.UTC(yr, mn, 0)).getUTCDate();
    return {
      year: yr,
      monthNum: mn,
      daysInMonth: total,
      monthTitle: `${SHORT_MONTHS[mn - 1]}-${yr}`,
    };
  }, [selectedMonth]);

  const dayNumbers = useMemo(() => Array.from({ length: daysInMonth }, (_, i) => i + 1), [daysInMonth]);

  // Index attendance logs by empId/deviceCode + dateKey for O(1) lookup
  const logIndex = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const log of attendanceLogs) {
      if (log.dateKey && log.dateKey.startsWith(selectedMonth)) {
        map.set(`${log.empId}__${log.dateKey}`, log);
      }
    }
    return map;
  }, [attendanceLogs, selectedMonth]);

  // Index holidays by date
  const holidaySet = useMemo(() => {
    const set = new Set<string>();
    for (const h of holidays) {
      if (h.date && h.date.startsWith(selectedMonth)) {
        set.add(h.date);
      }
    }
    return set;
  }, [holidays, selectedMonth]);

  // Pre-filter approved leaves in selected month
  const monthLeaves = useMemo(
    () => leaveRequests.filter(r => r.status === 'approved'),
    [leaveRequests]
  );

  // Compute Excel rows for all employees
  const allComputedRows = useMemo<ComputedEmployeeRow[]>(() => {
    return employees.map((emp, idx) => {
      const sectionLabel = getSectionTabKey(emp);
      const dojFormatted = formatExcelDate(emp.employment?.joinDate);
      const joinDate = emp.employment?.joinDate ? emp.employment.joinDate.slice(0, 10) : '';
      const weeklyOffDay = emp.schedule?.weeklyOff?.weekday ?? 5; // Default Friday=5
      const customOffs = new Set(emp.schedule?.weeklyOff?.customDates || []);

      const days: Record<number, ComputedDayCell> = {};
      let presentDays = 0;
      let absentDays = 0;
      let lwpDays = 0;
      let elDays = 0;
      let clDays = 0;
      let slDays = 0;
      let flDays = 0;
      let weeklyHoliday = 0;
      let lateDays = 0;

      for (let d = 1; d <= daysInMonth; d++) {
        const dayStr = String(d).padStart(2, '0');
        const dateKey = `${selectedMonth}-${dayStr}`;
        const dateObj = new Date(`${dateKey}T00:00:00Z`);
        const dow = dateObj.getUTCDay();

        const rec =
          logIndex.get(`${emp.empId}__${dateKey}`) ||
          (emp.deviceCode ? logIndex.get(`${emp.deviceCode}__${dateKey}`) : undefined);

        let code: DayCode = '';
        let isLate = false;
        let tooltip = `${emp.nameEn} (${dateKey})`;

        if (rec) {
          if (rec.status === 'present' || rec.inAt) {
            code = 'P';
            presentDays++;
            isLate = Boolean(rec.isLate && !rec.adjusted);
            if (isLate) lateDays++;
            tooltip = `${dateKey}: Present (${rec.inAt || '--:--'} - ${rec.outAt || '--:--'})${
              isLate ? ` [Late ${rec.lateMinutes}m]` : ''
            }`;
          } else if (rec.status === 'leave') {
            code = mapLeaveCode(rec.leaveTypeId);
            if (code === 'EL') elDays++;
            else if (code === 'SL') slDays++;
            else if (code === 'FL') flDays++;
            else if (code === 'LWP') lwpDays++;
            else clDays++;
            tooltip = `${dateKey}: Leave (${code})`;
          } else if (rec.status === 'weeklyOff') {
            code = 'D/O';
            weeklyHoliday++;
            tooltip = `${dateKey}: Weekly Off (D/O)`;
          } else if (rec.status === 'holiday') {
            code = 'H';
            weeklyHoliday++;
            tooltip = `${dateKey}: Holiday`;
          } else {
            code = 'A';
            absentDays++;
            tooltip = `${dateKey}: Absent`;
          }
        } else {
          // Check approved leave request
          const approvedLeave = monthLeaves.find(
            lr => lr.empId === emp.empId && lr.fromDate <= dateKey && lr.toDate >= dateKey
          );
          if (approvedLeave) {
            code = mapLeaveCode(approvedLeave.leaveTypeCode || approvedLeave.leaveTypeId);
            if (code === 'EL') elDays++;
            else if (code === 'SL') slDays++;
            else if (code === 'FL') flDays++;
            else if (code === 'LWP') lwpDays++;
            else clDays++;
            tooltip = `${dateKey}: Approved ${code}`;
          } else if (dow === weeklyOffDay || customOffs.has(dateKey)) {
            code = 'D/O';
            weeklyHoliday++;
            tooltip = `${dateKey}: Weekly Holiday (D/O)`;
          } else if (holidaySet.has(dateKey)) {
            code = 'H';
            weeklyHoliday++;
            tooltip = `${dateKey}: Public/Company Holiday`;
          } else if (joinDate && dateKey < joinDate) {
            code = '-';
            tooltip = `${dateKey}: Before DOJ (${joinDate})`;
          } else if (dateKey > bdToday) {
            code = '';
            tooltip = `${dateKey}: Upcoming`;
          } else if (dateKey === bdToday) {
            code = '';
            tooltip = `${dateKey}: Today (Pending Punch)`;
          } else {
            code = 'A';
            absentDays++;
            tooltip = `${dateKey}: Absent (No Punch)`;
          }
        }

        days[d] = { code, record: rec, isLate, tooltip };
      }

      const totalPayableDays = presentDays + elDays + clDays + slDays + flDays + weeklyHoliday;
      const remarkParts: string[] = [];
      if (lateDays > 0) remarkParts.push(`Late: ${lateDays}d`);
      if (emp.status && emp.status !== 'active') remarkParts.push(emp.status.toUpperCase());

      return {
        slNo: idx + 1,
        emp,
        sectionLabel,
        dojFormatted,
        days,
        presentDays,
        absentDays,
        lwpDays,
        elDays,
        clDays,
        slDays,
        flDays,
        weeklyHoliday,
        totalPayableDays,
        lateDays,
        remarks: remarkParts.join(' | '),
      };
    });
  }, [employees, daysInMonth, selectedMonth, logIndex, monthLeaves, holidaySet, bdToday]);

  // Section tabs matching Excel workbook sheets
  const sheetCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const row of allComputedRows) {
      counts[row.sectionLabel] = (counts[row.sectionLabel] || 0) + 1;
    }
    return counts;
  }, [allComputedRows]);

  const sheetTabs = useMemo(() => {
    const base = CHARU_FACTORY_SECTIONS.map(s => ({
      key: s.nameEn,
      label: locale === 'bn' ? s.nameBn : s.nameEn,
      count: sheetCounts[s.nameEn] || 0,
    }));
    // Include any extra section names present in employee records that aren't in CHARU_FACTORY_SECTIONS
    Object.keys(sheetCounts).forEach(k => {
      if (!base.some(b => b.key.toLowerCase() === k.toLowerCase())) {
        base.push({ key: k, label: k, count: sheetCounts[k] });
      }
    });
    return showEmptySheets ? base : base.filter(t => t.count > 0);
  }, [sheetCounts, locale, showEmptySheets]);

  // Apply sheet tab, search, and status filters
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allComputedRows
      .filter(row => {
        if (activeSheet !== 'ALL' && row.sectionLabel.toLowerCase() !== activeSheet.toLowerCase()) {
          return false;
        }
        if (statusFilter === 'active' && row.emp.status !== 'active') return false;
        if (statusFilter === 'withAbsent' && row.absentDays === 0) return false;
        if (statusFilter === 'withLeave' && row.elDays + row.clDays + row.slDays + row.flDays + row.lwpDays === 0) {
          return false;
        }
        if (statusFilter === 'withLate' && row.lateDays === 0) return false;

        if (q) {
          const hay = [
            row.emp.empId,
            row.emp.deviceCode,
            row.emp.nameEn,
            row.emp.nameBn,
            row.emp.employment?.designationName,
            row.sectionLabel,
            row.emp.phone,
            row.emp.homeDistrictId,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((row, i) => ({ ...row, slNo: i + 1 }));
  }, [allComputedRows, activeSheet, statusFilter, searchQuery]);

  // Build SheetJS worksheet matching "01. Attendance, Jan-26..xlsx"
  const buildAttendanceWorksheet = (rows: ComputedEmployeeRow[], sheetTitle: string) => {
    const aoa: Array<Array<string | number>> = [];
    aoa.push(['Charu Ceramic Industries Ltd.']);
    aoa.push([`Attendance, ${monthTitle} — ${sheetTitle}`]);

    const header: Array<string | number> = [
      'SL No',
      'ID',
      'Name',
      'Designation',
      'Section',
      'DOJ',
      ...dayNumbers,
      'Present (Days)',
      'Absent (Days)',
      'LWP (Days)',
      'EL (Days)',
      'CL (Days)',
      'SL (Days)',
      'FL (Days)',
      'Weekly Holiday',
      'Total Payable Days',
      'Remarks',
    ];
    aoa.push(header);

    rows.forEach((r, idx) => {
      const dayCells = dayNumbers.map(d => r.days[d]?.code || '');
      aoa.push([
        idx + 1,
        r.emp.empId,
        r.emp.nameEn || r.emp.nameBn,
        r.emp.employment?.designationName || '',
        r.sectionLabel,
        r.dojFormatted,
        ...dayCells,
        r.presentDays,
        r.absentDays,
        r.lwpDays,
        r.elDays,
        r.clDays,
        r.slDays,
        r.flDays,
        r.weeklyHoliday,
        r.totalPayableDays,
        r.remarks,
      ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 10 },
      { wch: 24 },
      { wch: 22 },
      { wch: 18 },
      { wch: 12 },
      ...dayNumbers.map(() => ({ wch: 4.5 })),
      { wch: 13 },
      { wch: 13 },
      { wch: 11 },
      { wch: 10 },
      { wch: 10 },
      { wch: 10 },
      { wch: 10 },
      { wch: 14 },
      { wch: 17 },
      { wch: 20 },
    ];
    return ws;
  };

  // Build Onboarding Profile Master Sheet
  const buildProfilesWorksheet = (rows: ComputedEmployeeRow[]) => {
    const aoa: Array<Array<string | number>> = [];
    aoa.push(['Charu Ceramic Industries Ltd. — Employee Onboarding Master Profiles']);
    aoa.push([
      'SL No',
      'Employee ID',
      'Device PIN',
      'Name (English)',
      'Name (Bangla)',
      'Designation',
      'Section',
      'Department',
      'DOJ',
      'Status',
      'Phone',
      'Work Email',
      'DOB',
      'Blood Group',
      'NID',
      'Father Name',
      'Mother Name',
      'District',
      'Present Address',
      'Permanent Address',
      'Gross Salary',
      'CL Quota',
      'EL Quota',
      'SL Quota',
      'FL Quota',
    ]);

    rows.forEach((r, idx) => {
      const e = r.emp;
      aoa.push([
        idx + 1,
        e.empId,
        e.deviceCode || '',
        e.nameEn || '',
        e.nameBn || '',
        e.employment?.designationName || '',
        r.sectionLabel,
        e.employment?.deptName || '',
        r.dojFormatted,
        e.status || 'active',
        e.phone || '',
        e.workEmail || '',
        e.dob || '',
        e.privateInfo?.bloodGroup || '',
        e.privateInfo?.nid || e.nidOrBrn || '',
        e.fatherNameBn || e.privateInfo?.family?.[0]?.name || '',
        e.motherNameBn || e.privateInfo?.family?.[1]?.name || '',
        e.homeDistrictId || '',
        e.address?.present?.details || e.presentAddressText || '',
        e.address?.permanent?.details || '',
        e.privateInfo?.salary?.gross || 0,
        e.proRataLeaves?.CL ?? 10,
        e.proRataLeaves?.EL ?? 16,
        e.proRataLeaves?.SL ?? 14,
        e.proRataLeaves?.FL ?? 13,
      ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = Array.from({ length: 25 }, (_, i) => ({ wch: i === 3 || i === 4 || i >= 18 ? 24 : 14 }));
    return ws;
  };

  const handleExportCurrent = () => {
    const wb = XLSX.utils.book_new();
    const sheetName = activeSheet === 'ALL' ? 'All Employees' : activeSheet.slice(0, 31);
    XLSX.utils.book_append_sheet(wb, buildAttendanceWorksheet(filteredRows, sheetName), sheetName);
    XLSX.utils.book_append_sheet(wb, buildProfilesWorksheet(filteredRows), 'Onboarding Profiles');
    XLSX.writeFile(wb, `Attendance_${monthTitle}_${sheetName.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
  };

  const handleExportMultiSheet = () => {
    const wb = XLSX.utils.book_new();
    const grouped = new Map<string, ComputedEmployeeRow[]>();
    for (const row of allComputedRows) {
      const list = grouped.get(row.sectionLabel) || [];
      list.push(row);
      grouped.set(row.sectionLabel, list);
    }

    // Order sheets: HO first, then CHARU_FACTORY_SECTIONS order, then any remaining
    const orderedKeys: string[] = [];
    for (const sec of CHARU_FACTORY_SECTIONS) {
      if (grouped.has(sec.nameEn)) orderedKeys.push(sec.nameEn);
    }
    for (const key of grouped.keys()) {
      if (!orderedKeys.includes(key)) orderedKeys.push(key);
    }

    if (orderedKeys.length === 0) {
      XLSX.utils.book_append_sheet(wb, buildAttendanceWorksheet([], 'Empty'), 'Attendance');
    } else {
      for (const secKey of orderedKeys) {
        const safeName = secKey.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Section';
        XLSX.utils.book_append_sheet(
          wb,
          buildAttendanceWorksheet(grouped.get(secKey) || [], secKey),
          safeName
        );
      }
    }
    XLSX.utils.book_append_sheet(wb, buildProfilesWorksheet(allComputedRows), 'Onboarding Profiles');
    XLSX.writeFile(wb, `Charu_Attendance_${monthTitle}_All_Sections.xlsx`);
  };

  const getCellStyle = (code: DayCode, isLate?: boolean) => {
    switch (code) {
      case 'P':
        return isLate
          ? 'bg-amber-100 text-amber-900 font-extrabold border-amber-300'
          : 'bg-emerald-50 text-emerald-800 font-bold border-emerald-200';
      case 'A':
        return 'bg-red-100 text-red-800 font-extrabold border-red-200';
      case 'D/O':
        return 'bg-slate-100 text-slate-600 font-semibold border-slate-200';
      case 'EL':
        return 'bg-sky-100 text-sky-800 font-bold border-sky-200';
      case 'CL':
        return 'bg-purple-100 text-purple-800 font-bold border-purple-200';
      case 'SL':
        return 'bg-orange-100 text-orange-800 font-bold border-orange-200';
      case 'FL':
        return 'bg-teal-100 text-teal-800 font-bold border-teal-200';
      case 'LWP':
        return 'bg-rose-200 text-rose-900 font-extrabold border-rose-300';
      case 'H':
        return 'bg-indigo-100 text-indigo-800 font-bold border-indigo-200';
      default:
        return 'bg-white text-slate-400 border-[#EDE4DC]';
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-[#EDE4DC] shadow-sm overflow-hidden">
      {/* Top Corporate Excel Header */}
      <div className="bg-[#0D0D0D] text-white px-5 py-4 border-b-2 border-[#EC1C24] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#15803D] flex items-center justify-center shadow-md shrink-0">
            <FileSpreadsheet className="w-5 h-5 text-white" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold tracking-tight">
              Charu Ceramic Industries Ltd. — {locale === 'bn' ? 'এক্সেল হাজিরা ডেটাবেস' : 'Excel Attendance Database'}
            </h3>
            <p className="text-[11px] text-white/70">
              {locale === 'bn'
                ? `হাজিরা শীট: ${monthTitle} • অনবোর্ডিং প্রোফাইল ও লাইভ বায়োমেট্রিক ডেটা ভিত্তিক`
                : `Attendance Sheet: ${monthTitle} • Linked to Onboarding Profiles & Live Biometrics`}
            </p>
          </div>
        </div>

        {/* Export Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCurrent}
            className="px-3.5 py-2 bg-[#15803D] hover:bg-[#166534] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-sm cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{locale === 'bn' ? 'ফিল্টারকৃত এক্সেল (.xlsx)' : 'Export Filtered (.xlsx)'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportMultiSheet}
            className="px-3.5 py-2 bg-[#EC1C24] hover:bg-[#C4141B] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-sm cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{locale === 'bn' ? 'সকল সেকশন ওয়ার্কবুক (.xlsx)' : 'Export All Sheets (.xlsx)'}</span>
          </button>
        </div>
      </div>

      {/* Filter & Controls Toolbar */}
      <div className="p-4 bg-[#FAF6F2] border-b border-[#EDE4DC] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Month Selector */}
          <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-xl border border-[#EDE4DC] shadow-2xs">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="p-1 hover:bg-[#FAF6F2] rounded-lg"
              title="Previous Month"
            >
              <ChevronLeft className="w-3.5 h-3.5 text-[#78686A]" />
            </button>
            <input
              type="month"
              value={selectedMonth}
              onChange={e => e.target.value && setSelectedMonth(e.target.value)}
              className="text-xs font-bold text-[#2A1A1B] bg-transparent focus:outline-none cursor-pointer"
            />
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="p-1 hover:bg-[#FAF6F2] rounded-lg"
              title="Next Month"
            >
              <ChevronRight className="w-3.5 h-3.5 text-[#78686A]" />
            </button>
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8C7B7C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={locale === 'bn' ? 'আইডি, নাম, পদবি, সেকশন...' : 'Search ID, Name, Designation...'}
              className="pl-8 pr-3 py-1.5 bg-white border border-[#EDE4DC] rounded-xl text-xs text-[#2A1A1B] focus:outline-none focus:ring-1 focus:ring-[#EC1C24] w-48 sm:w-56"
            />
          </div>

          {/* Section Dropdown Filter */}
          <div className="flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-[#8C7B7C]" />
            <select
              value={activeSheet}
              onChange={e => setActiveSheet(e.target.value)}
              className="px-3 py-1.5 bg-white border border-[#EDE4DC] rounded-xl text-xs font-semibold text-[#2A1A1B] focus:outline-none focus:ring-1 focus:ring-[#EC1C24]"
            >
              <option value="ALL">
                {locale === 'bn' ? `সকল সেকশন (${allComputedRows.length})` : `All Sections (${allComputedRows.length})`}
              </option>
              {CHARU_FACTORY_SECTIONS.map(sec => (
                <option key={sec.id} value={sec.nameEn}>
                  {sec.nameEn} ({sheetCounts[sec.nameEn] || 0})
                </option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as any)}
            className="px-3 py-1.5 bg-white border border-[#EDE4DC] rounded-xl text-xs font-semibold text-[#2A1A1B] focus:outline-none focus:ring-1 focus:ring-[#EC1C24]"
          >
            <option value="all">{locale === 'bn' ? 'সকল স্ট্যাটাস' : 'All Status'}</option>
            <option value="active">{locale === 'bn' ? 'শুধু সক্রিয় (Active)' : 'Active Only'}</option>
            <option value="withAbsent">{locale === 'bn' ? 'অনুপস্থিত আছে (A > 0)' : 'Has Absences (A > 0)'}</option>
            <option value="withLeave">{locale === 'bn' ? 'ছুটি আছে (Leave > 0)' : 'Has Leave'}</option>
            <option value="withLate">{locale === 'bn' ? 'দেরি আছে (Late > 0)' : 'Has Late'}</option>
          </select>
        </div>

        {/* Toggle Full Onboarding Info Columns */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFullProfileCols(v => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition cursor-pointer ${
              showFullProfileCols
                ? 'bg-[#2A1A1B] text-white border-[#2A1A1B]'
                : 'bg-white text-[#2A1A1B] border-[#EDE4DC] hover:bg-[#F2ECE6]'
            }`}
          >
            {showFullProfileCols ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{locale === 'bn' ? 'সম্পূর্ণ অনবোর্ডিং তথ্য' : 'Full Onboarding Info'}</span>
          </button>

          <span className="text-xs font-bold text-[#78686A] bg-white px-2.5 py-1.5 rounded-xl border border-[#EDE4DC]">
            {locale === 'bn' ? 'মোট সারি:' : 'Rows:'} {formatLocalizedNumber(filteredRows.length, locale)}
          </span>
        </div>
      </div>

      {/* Excel Workbook Sheet Tabs (HO, Admin, Casting, Kiln, etc.) */}
      <div className="px-4 py-2 bg-[#F2ECE6]/60 border-b border-[#EDE4DC] flex items-center gap-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveSheet('ALL')}
          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap border transition cursor-pointer ${
            activeSheet === 'ALL'
              ? 'bg-white text-[#EC1C24] border-[#EC1C24] shadow-2xs'
              : 'bg-transparent text-[#78686A] border-transparent hover:bg-white/60'
          }`}
        >
          {locale === 'bn' ? 'সকল' : 'All'} ({allComputedRows.length})
        </button>

        {sheetTabs.map(tab => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveSheet(tab.key)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap border transition cursor-pointer ${
              activeSheet.toLowerCase() === tab.key.toLowerCase()
                ? 'bg-white text-[#15803D] border-[#15803D] shadow-2xs'
                : 'bg-transparent text-[#78686A] border-transparent hover:bg-white/60'
            }`}
          >
            {tab.key} ({tab.count})
          </button>
        ))}

        <button
          type="button"
          onClick={() => setShowEmptySheets(v => !v)}
          className="ml-auto px-2.5 py-1 rounded-lg text-[10px] font-semibold text-[#8C7B7C] hover:text-[#2A1A1B] whitespace-nowrap cursor-pointer"
        >
          {showEmptySheets
            ? locale === 'bn'
              ? 'খালি সেকশন লুকান'
              : 'Hide Empty'
            : locale === 'bn'
            ? '+ সব সেকশন দেখুন'
            : '+ Show All Sections'}
        </button>
      </div>

      {/* Excel-Style Spreadsheet Table */}
      <div className="overflow-x-auto max-h-[68vh] overflow-y-auto">
        <table className="w-full text-[11px] border-collapse">
          <thead className="sticky top-0 z-20 bg-[#FBF6F2] text-[#2A1A1B] font-extrabold border-b-2 border-[#D6C7BC]">
            <tr>
              <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[46px] sticky left-0 z-30 bg-[#FBF6F2]">
                SL No
              </th>
              <th className="p-2 border-r border-[#EDE4DC] text-left min-w-[78px] sticky left-[46px] z-30 bg-[#FBF6F2]">
                ID
              </th>
              <th className="p-2 border-r border-[#EDE4DC] text-left min-w-[175px] sticky left-[124px] z-30 bg-[#FBF6F2] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                Name
              </th>
              <th className="p-2 border-r border-[#EDE4DC] text-left min-w-[140px]">Designation</th>
              <th className="p-2 border-r border-[#EDE4DC] text-left min-w-[115px]">Section</th>
              <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[92px]">DOJ</th>

              {showFullProfileCols && (
                <>
                  <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[80px] bg-amber-50/70">Device PIN</th>
                  <th className="p-2 border-r border-[#EDE4DC] text-left min-w-[105px] bg-amber-50/70">Phone</th>
                  <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[65px] bg-amber-50/70">Blood</th>
                  <th className="p-2 border-r border-[#EDE4DC] text-left min-w-[110px] bg-amber-50/70">NID</th>
                  <th className="p-2 border-r border-[#EDE4DC] text-left min-w-[95px] bg-amber-50/70">District</th>
                  <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[105px] bg-amber-50/70">
                    Quota (CL/EL/SL/FL)
                  </th>
                </>
              )}

              {dayNumbers.map(d => {
                const dateKey = `${selectedMonth}-${String(d).padStart(2, '0')}`;
                const isFri = new Date(`${dateKey}T00:00:00Z`).getUTCDay() === 5;
                const isToday = dateKey === bdToday;
                return (
                  <th
                    key={d}
                    className={`p-1.5 border-r border-[#EDE4DC] text-center min-w-[34px] ${
                      isToday
                        ? 'bg-[#EC1C24] text-white'
                        : isFri
                        ? 'bg-slate-200/80 text-slate-700'
                        : ''
                    }`}
                  >
                    {d}
                  </th>
                );
              })}

              <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[68px] bg-emerald-50 text-emerald-900">
                Present (Days)
              </th>
              <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[68px] bg-red-50 text-red-900">
                Absent (Days)
              </th>
              <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[60px] bg-rose-50 text-rose-900">
                LWP (Days)
              </th>
              <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[56px] bg-sky-50 text-sky-900">
                EL (Days)
              </th>
              <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[56px] bg-purple-50 text-purple-900">
                CL (Days)
              </th>
              <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[56px] bg-orange-50 text-orange-900">
                SL (Days)
              </th>
              <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[56px] bg-teal-50 text-teal-900">
                FL (Days)
              </th>
              <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[68px] bg-slate-100 text-slate-800">
                Weekly Holiday
              </th>
              <th className="p-2 border-r border-[#EDE4DC] text-center min-w-[76px] bg-[#0D0D0D] text-white">
                Total Payable Days
              </th>
              <th className="p-2 text-left min-w-[110px]">Remarks</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[#EDE4DC]">
            {filteredRows.length === 0 ? (
              <tr>
                <td
                  colSpan={16 + dayNumbers.length + (showFullProfileCols ? 6 : 0)}
                  className="p-10 text-center text-xs text-[#8C7B7C]"
                >
                  {locale === 'bn'
                    ? 'এই ফিল্টারে কোনো অনবোর্ডিং কর্মী পাওয়া যায়নি'
                    : 'No onboarding employees found matching the selected filters'}
                </td>
              </tr>
            ) : (
              filteredRows.map(row => (
                <tr key={row.emp.empId} className="hover:bg-[#FAF6F2]/80 transition-colors">
                  <td className="p-2 border-r border-[#EDE4DC] text-center font-mono text-[#78686A] sticky left-0 z-10 bg-white">
                    {row.slNo}
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] font-mono font-bold text-[#2A1A1B] sticky left-[46px] z-10 bg-white">
                    {row.emp.empId}
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] sticky left-[124px] z-10 bg-white shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                    <button
                      type="button"
                      onClick={() => setProfileModalEmp(row.emp)}
                      className="text-left group flex items-center gap-1.5 w-full cursor-pointer"
                      title={locale === 'bn' ? 'সম্পূর্ণ অনবোর্ডিং প্রোফাইল দেখুন' : 'View Full Onboarding Profile'}
                    >
                      <span className="font-bold text-[#2A1A1B] group-hover:text-[#EC1C24] truncate max-w-[145px]">
                        {row.emp.nameEn || row.emp.nameBn}
                      </span>
                      <User className="w-3 h-3 text-[#8C7B7C] opacity-0 group-hover:opacity-100 shrink-0" />
                    </button>
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] text-[#5C4E4F] truncate max-w-[160px]">
                    {row.emp.employment?.designationName || '-'}
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] font-semibold text-[#2A1A1B] whitespace-nowrap">
                    {row.sectionLabel}
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] text-center font-mono text-[#5C4E4F] whitespace-nowrap">
                    {row.dojFormatted}
                  </td>

                  {showFullProfileCols && (
                    <>
                      <td className="p-2 border-r border-[#EDE4DC] text-center font-mono bg-amber-50/30">
                        {row.emp.deviceCode || '-'}
                      </td>
                      <td className="p-2 border-r border-[#EDE4DC] font-mono bg-amber-50/30">
                        {row.emp.phone || '-'}
                      </td>
                      <td className="p-2 border-r border-[#EDE4DC] text-center font-bold bg-amber-50/30">
                        {row.emp.privateInfo?.bloodGroup || '-'}
                      </td>
                      <td className="p-2 border-r border-[#EDE4DC] font-mono bg-amber-50/30">
                        {row.emp.privateInfo?.nid || row.emp.nidOrBrn || '-'}
                      </td>
                      <td className="p-2 border-r border-[#EDE4DC] capitalize bg-amber-50/30">
                        {row.emp.homeDistrictId || '-'}
                      </td>
                      <td className="p-2 border-r border-[#EDE4DC] text-center font-mono bg-amber-50/30">
                        {row.emp.proRataLeaves
                          ? `${row.emp.proRataLeaves.CL}/${row.emp.proRataLeaves.EL}/${row.emp.proRataLeaves.SL}/${row.emp.proRataLeaves.FL}`
                          : '10/16/14/13'}
                      </td>
                    </>
                  )}

                  {dayNumbers.map(d => {
                    const cell = row.days[d];
                    return (
                      <td
                        key={d}
                        onClick={() => {
                          if (cell.record && onSelectDayRecord) {
                            onSelectDayRecord(cell.record);
                          }
                        }}
                        title={cell.tooltip}
                        className={`p-1 border-r text-center font-mono text-[10px] select-none ${getCellStyle(
                          cell.code,
                          cell.isLate
                        )} ${cell.record && onSelectDayRecord ? 'cursor-pointer hover:opacity-80' : ''}`}
                      >
                        {cell.code}
                      </td>
                    );
                  })}

                  <td className="p-2 border-r border-[#EDE4DC] text-center font-extrabold text-emerald-800 bg-emerald-50/50">
                    {row.presentDays}
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] text-center font-extrabold text-red-700 bg-red-50/50">
                    {row.absentDays}
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] text-center font-bold text-rose-800 bg-rose-50/50">
                    {row.lwpDays}
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] text-center font-bold text-sky-800 bg-sky-50/50">
                    {row.elDays}
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] text-center font-bold text-purple-800 bg-purple-50/50">
                    {row.clDays}
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] text-center font-bold text-orange-800 bg-orange-50/50">
                    {row.slDays}
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] text-center font-bold text-teal-800 bg-teal-50/50">
                    {row.flDays}
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] text-center font-bold text-slate-700 bg-slate-50">
                    {row.weeklyHoliday}
                  </td>
                  <td className="p-2 border-r border-[#EDE4DC] text-center font-black text-[#2A1A1B] bg-amber-50">
                    {row.totalPayableDays}
                  </td>
                  <td className="p-2 text-[10px] text-[#78686A] whitespace-nowrap">
                    {row.remarks || '-'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Legend Footer */}
      <div className="px-4 py-2.5 bg-[#FAF6F2] border-t border-[#EDE4DC] flex flex-wrap items-center gap-3 text-[10px] font-bold text-[#5C4E4F]">
        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">P = Present</span>
        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">P (Amber) = Late</span>
        <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 border border-red-200">A = Absent</span>
        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">D/O = Weekly Off</span>
        <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 border border-sky-200">EL = Earned Leave</span>
        <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-800 border border-purple-200">CL = Casual Leave</span>
        <span className="px-2 py-0.5 rounded bg-orange-100 text-orange-800 border border-orange-200">SL = Sick Leave</span>
        <span className="px-2 py-0.5 rounded bg-teal-100 text-teal-800 border border-teal-200">FL = Festival Leave</span>
        <span className="px-2 py-0.5 rounded bg-rose-200 text-rose-900 border border-rose-300">LWP = Leave Without Pay</span>
      </div>

      {/* Full Onboarding Profile Modal */}
      {profileModalEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full border border-[#EDE4DC] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="bg-[#0D0D0D] p-5 text-white flex items-center justify-between border-b-2 border-[#EC1C24]">
              <div className="flex items-center gap-3">
                <img
                  src={profileModalEmp.photoUrl || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150'}
                  alt={profileModalEmp.nameEn}
                  className="w-12 h-12 rounded-2xl object-cover border-2 border-[#EC1C24]"
                />
                <div>
                  <h4 className="font-bold text-base">
                    {profileModalEmp.nameEn} {profileModalEmp.nameBn ? `(${profileModalEmp.nameBn})` : ''}
                  </h4>
                  <p className="text-xs text-white/70">
                    ID: #{profileModalEmp.empId} · Device PIN: {profileModalEmp.deviceCode || 'N/A'} ·{' '}
                    {getSectionTabKey(profileModalEmp)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfileModalEmp(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-[#FAF6F2] p-3 rounded-2xl border border-[#EDE4DC] space-y-1.5">
                  <div className="font-extrabold text-[#EC1C24] flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5" />
                    <span>{locale === 'bn' ? 'চাকরি ও সেকশন তথ্য' : 'Employment & Section'}</span>
                  </div>
                  <div><span className="text-[#8C7B7C]">Designation:</span> <strong>{profileModalEmp.employment?.designationName || '-'}</strong></div>
                  <div><span className="text-[#8C7B7C]">Section:</span> <strong>{getSectionTabKey(profileModalEmp)}</strong></div>
                  <div><span className="text-[#8C7B7C]">Department:</span> <strong>{profileModalEmp.employment?.deptName || '-'}</strong></div>
                  <div><span className="text-[#8C7B7C]">DOJ:</span> <strong>{formatExcelDate(profileModalEmp.employment?.joinDate)}</strong></div>
                  <div><span className="text-[#8C7B7C]">Status:</span> <strong className="uppercase">{profileModalEmp.status}</strong></div>
                </div>

                <div className="bg-[#FAF6F2] p-3 rounded-2xl border border-[#EDE4DC] space-y-1.5">
                  <div className="font-extrabold text-[#EC1C24] flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5" />
                    <span>{locale === 'bn' ? 'ব্যক্তিগত ও যোগাযোগ' : 'Personal & Contact'}</span>
                  </div>
                  <div><span className="text-[#8C7B7C]">Phone:</span> <strong>{profileModalEmp.phone || '-'}</strong></div>
                  <div><span className="text-[#8C7B7C]">Email:</span> <strong>{profileModalEmp.workEmail || '-'}</strong></div>
                  <div><span className="text-[#8C7B7C]">DOB / Blood:</span> <strong>{profileModalEmp.dob || '-'} · {profileModalEmp.privateInfo?.bloodGroup || '-'}</strong></div>
                  <div><span className="text-[#8C7B7C]">NID:</span> <strong>{profileModalEmp.privateInfo?.nid || profileModalEmp.nidOrBrn || '-'}</strong></div>
                  <div><span className="text-[#8C7B7C]">Father / Mother:</span> <strong>{profileModalEmp.fatherNameBn || '-'} / {profileModalEmp.motherNameBn || '-'}</strong></div>
                </div>
              </div>

              <div className="bg-[#FAF6F2] p-3 rounded-2xl border border-[#EDE4DC] space-y-1.5">
                <div className="font-extrabold text-[#EC1C24] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{locale === 'bn' ? 'ঠিকানা ও ছুটি কোটা' : 'Address & Leave Entitlement'}</span>
                </div>
                <div><span className="text-[#8C7B7C]">District:</span> <strong className="capitalize">{profileModalEmp.homeDistrictId || '-'}</strong></div>
                <div><span className="text-[#8C7B7C]">Present Address:</span> <strong>{profileModalEmp.address?.present?.details || profileModalEmp.presentAddressText || '-'}</strong></div>
                <div><span className="text-[#8C7B7C]">Permanent Address:</span> <strong>{profileModalEmp.address?.permanent?.details || '-'}</strong></div>
                <div className="pt-1 flex flex-wrap gap-2">
                  <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-800 font-bold">CL: {profileModalEmp.proRataLeaves?.CL ?? 10}</span>
                  <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 font-bold">EL: {profileModalEmp.proRataLeaves?.EL ?? 16}</span>
                  <span className="px-2 py-0.5 rounded bg-orange-100 text-orange-800 font-bold">SL: {profileModalEmp.proRataLeaves?.SL ?? 14}</span>
                  <span className="px-2 py-0.5 rounded bg-teal-100 text-teal-800 font-bold">FL: {profileModalEmp.proRataLeaves?.FL ?? 13}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
