/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Charu HCM — Live Attendance Monitor ("লাইভ অ্যাটেন্ডেন্স")
 * Supports 3 perspectives:
 * 1. Employee: Punch In/Out summary, Next Duty Schedule, Leave & Day-off balances.
 * 2. HOD: Shift-wise filters, Headcount metrics, Chronological arrival sequence ("কে কার আগে ঢুকছে"), Graphical progress bar, Line/Station grouping.
 * 3. Admin: 3-Way filtering (Section, Shift, Cadre), Real-time Chronological Leaderboard, Section-wise breakdowns.
 */

import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Clock,
  Users,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Calendar,
  Layers,
  Sparkles,
  Search,
  Filter,
  Medal,
  Award,
  ChevronRight,
  TrendingUp,
  User,
  Shield,
  Briefcase,
  Flame,
  ArrowRight,
  RefreshCw,
  RotateCcw,
  Building2,
  SlidersHorizontal,
  Check,
  Activity,
  Zap,
  Radio,
  MapPin,
  Play,
  Pause,
  ChevronDown,
  ChevronUp,
  Info,
} from 'lucide-react';
import { AttendanceRecord, Employee, Locale, Role } from '../types';
import { toBanglaDigits } from '../data/translations';
import { CHARU_FACTORY_SECTIONS, isEntityInAllowedSections } from '../data/charuSectionsData';
import { getEffectiveCustomShiftTime, resolveEmployeeShiftForDate } from '../utils/rules';
import {
  EMPLOYEE_UPCOMING_SCHEDULE,
  LiveAttendanceEntry,
  EmployeeCadre,
  AttendanceMetricCategory,
  sortChronologicalArrivals,
  calculateLiveHeadcount,
  calculateLateAnalytics,
  calculateLeaveAnalytics,
  calculateAbsentAnalytics,
  FACTORY_DEPARTMENTS,
  calculateAdminDailySummary,
  getAdminFilterLabel,
  filterAdminLiveAttendance,
} from '../data/liveAttendanceData';
import { AttendanceDrilldownModal } from './AttendanceDrilldownModal';

export interface ActiveBiometricMachine {
  id: string; // '205', '201', '203'
  ipEnd: string;
  ip: string;
  nameBn: string;
  nameEn: string;
  labelBn: string;
  labelEn: string;
}

export const ACTIVE_BIOMETRIC_MACHINES: ActiveBiometricMachine[] = [
  { id: '205', ipEnd: '205', ip: '192.168.3.205', nameBn: 'মেশিন ২০৫', nameEn: 'Machine 205', labelBn: 'মেশিন ২০৫ (IP: .205)', labelEn: 'Machine 205 (.205)' },
  { id: '201', ipEnd: '201', ip: '192.168.10.201', nameBn: 'মেশিন ২০১', nameEn: 'Machine 201', labelBn: 'মেশিন ২০১ (IP: .201)', labelEn: 'Machine 201 (.201)' },
  { id: '203', ipEnd: '203', ip: '192.168.3.203', nameBn: 'মেশিন ২০৩', nameEn: 'Machine 203', labelBn: 'মেশিন ২০৩ (IP: .203)', labelEn: 'Machine 203 (.203)' },
];

function resolvePunchMachine(empId: string, punchType: 'in' | 'out'): ActiveBiometricMachine {
  const sum = (empId || '').split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
  const idx = punchType === 'in' ? sum % 3 : (sum + 1) % 3;
  return ACTIVE_BIOMETRIC_MACHINES[idx];
}

interface LiveAttendanceMonitorProps {
  currentRole: Role;
  locale: Locale;
  currentEmpId?: string;
  currentUserDeptIds?: string[];
  currentUserDeptName?: string;
  canViewAllSections?: boolean;
  employees?: Employee[];
  attendanceLogs?: AttendanceRecord[];
  onRequestAdjustment?: () => void;
  onNavigateLeaves?: () => void;
  defaultPerspective?: 'employee' | 'hod' | 'admin';
  isEmbeddedInHome?: boolean;
}

export const LiveAttendanceMonitor: React.FC<LiveAttendanceMonitorProps> = ({
  currentRole,
  locale,
  currentEmpId = '',
  currentUserDeptIds = [],
  currentUserDeptName = '',
  canViewAllSections,
  employees = [],
  attendanceLogs = [],
  onRequestAdjustment,
  onNavigateLeaves,
  defaultPerspective,
  isEmbeddedInHome = false,
}) => {
  // Determine natural perspective based strictly on logged-in user role
  const perspective: 'employee' | 'hod' | 'admin' = useMemo(() => {
    if (defaultPerspective) return defaultPerspective;
    if (['superAdmin', 'gm', 'productionManager', 'hrManager', 'hrExecutive', 'accounts'].includes(currentRole)) {
      return 'admin';
    }
    if (['hod', 'assistantHod', 'supervisor'].includes(currentRole)) {
      return 'hod';
    }
    return 'employee';
  }, [currentRole, defaultPerspective]);

  // HOD allowed section/department tokens (so HOD only sees their own section!)
  const hodAllowedTokens = useMemo(() => {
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

  // Common filters
  const [selectedShift, setSelectedShift] = useState<string>('all');
  const [selectedSection, setSelectedSection] = useState<string>('all');
  const [selectedCadre, setSelectedCadre] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Reset all admin filters back to factory-wide total overview
  const handleResetAdminFilters = () => {
    setSelectedSection('all');
    setSelectedShift('all');
    setSelectedCadre('all');
    setSearchQuery('');
  };

  // Interactive drilldown modal state
  const [isDrilldownOpen, setIsDrilldownOpen] = useState(false);
  const [drilldownCategory, setDrilldownCategory] = useState<AttendanceMetricCategory>('present');

  const handleOpenCategoryDrilldown = (cat: AttendanceMetricCategory) => {
    setDrilldownCategory(cat);
    setIsDrilldownOpen(true);
  };

  // Trigger brief refresh animation
  const handleRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => setIsRefreshing(false), 600);
  };

  // Active category tab for inline related manpower view (all, present, late, absent, leave)
  const [activeCategoryTab, setActiveCategoryTab] = useState<AttendanceMetricCategory>('present');
  // Live location arrival/departure tracker open/collapse, IN/OUT mode, and real-punch sync state
  const [isLiveLocationOpen, setIsLiveLocationOpen] = useState(true);
  const [isAutoScrollActive, setIsAutoScrollActive] = useState(true);
  const [liveRadarMode, setLiveRadarMode] = useState<'in' | 'out'>('in');
  const [bottomSerialMode, setBottomSerialMode] = useState<'in' | 'out'>('in');
  const [bottomDeltaFilter, setBottomDeltaFilter] = useState<'all' | 'early' | 'late'>('all');
  const [selectedTerminalFilter, setSelectedTerminalFilter] = useState<string>('all');
  const [timeRangeFrom, setTimeRangeFrom] = useState<string>('');
  const [timeRangeTo, setTimeRangeTo] = useState<string>('');
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const prevPunchCountRef = useRef<number>(0);

  // Build real live attendance entries from Supabase employees & attendanceLogs (deduplicated & aggregated per employee)
  const liveEntries: LiveAttendanceEntry[] = useMemo(() => {
    const logsForDate = attendanceLogs.filter(l => l.dateKey === selectedDate);
    if (employees.length === 0 && logsForDate.length === 0) return [];

    const toMin = (hhmm?: string | null): number | null => {
      if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return null;
      const [h, m] = hhmm.split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };

    // Group logs by resolved empId so each employee appears only once per day
    const groupedLogs = new Map<string, AttendanceRecord[]>();
    for (const log of logsForDate) {
      const matchedEmp = employees.find(
        e => e.empId === log.empId || (e.deviceCode && e.deviceCode === log.empId)
      );
      const key = matchedEmp?.empId || log.empId;
      const list = groupedLogs.get(key) || [];
      list.push(log);
      groupedLogs.set(key, list);
    }

    const entries: LiveAttendanceEntry[] = [];
    const seenEmpIds = new Set<string>();

    for (const [resolvedEmpId, list] of groupedLogs.entries()) {
      seenEmpIds.add(resolvedEmpId);
      const base = list[0];
      const emp = employees.find(e => e.empId === resolvedEmpId);

      // Merge all punches for this employee on selectedDate
      const times: Array<{ str: string; min: number }> = [];
      let maxWorked = 0;
      let anyAdjusted = false;
      let status = base.status;
      for (const r of list) {
        const inM = toMin(r.inAt);
        if (r.inAt && inM !== null) times.push({ str: r.inAt, min: inM });
        const outM = toMin(r.outAt);
        if (r.outAt && outM !== null) times.push({ str: r.outAt, min: outM });
        if (r.workedMinutes > maxWorked) maxWorked = r.workedMinutes;
        if (r.adjusted) anyAdjusted = true;
        if (r.status === 'present' || r.inAt) status = 'present';
      }
      times.sort((a, b) => a.min - b.min);
      const earliest = times[0] || null;
      const latest = times.length > 1 && times[times.length - 1].min > earliest.min ? times[times.length - 1] : null;

      // Determine shift dynamically from Roster (A, B, N, G), custom overrides, or punch time
      const resolvedShift = resolveEmployeeShiftForDate(
        emp?.schedule,
        selectedDate,
        earliest ? earliest.str : base.inAt,
        (base.shiftId as any) || 'general'
      );

      const shiftStartM = toMin(resolvedShift.shiftStart) ?? 480;
      const shiftEndM = toMin(resolvedShift.shiftEnd) ?? 1020;
      const lateMinutes = !anyAdjusted && earliest && earliest.min > shiftStartM + resolvedShift.graceMinutes ? earliest.min - shiftStartM : 0;
      const isLate = lateMinutes > 0;
      const workedMinutes =
        earliest && latest
          ? Math.max(maxWorked, latest.min - earliest.min - (latest.min - earliest.min > 300 ? resolvedShift.breakMinutes : 0), 0)
          : maxWorked;

      const cadre: EmployeeCadre =
        emp?.accessTag === 'hod' || emp?.accessTag === 'admin' || emp?.accessTag === 'officer'
          ? 'officer'
          : emp?.employment?.type === 'contract'
            ? 'casual'
            : 'worker';

      const inMachine = resolvePunchMachine(resolvedEmpId, 'in');
      const outMachine = resolvePunchMachine(resolvedEmpId, 'out');
      const inTerminal = locale === 'bn' ? inMachine.nameBn : inMachine.nameEn;
      const outTerminal = locale === 'bn' ? outMachine.nameBn : outMachine.nameEn;

      entries.push({
        id: base.id,
        empId: resolvedEmpId,
        deviceCode: emp?.deviceCode || resolvedEmpId,
        nameEn: emp?.nameEn || base.empName,
        nameBn: emp?.nameBn || base.empName,
        photoUrl: emp?.photoUrl || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150',
        deptId: base.deptId,
        deptNameEn: emp?.employment?.deptName || base.deptId,
        deptNameBn: emp?.employment?.deptName || base.deptId,
        sectionId: base.sectionId,
        sectionNameEn: emp?.employment?.sectionName || base.sectionId,
        sectionNameBn: emp?.employment?.sectionName || base.sectionId,
        designationNameEn: emp?.employment?.designationName || 'Staff',
        designationNameBn: emp?.employment?.designationName || 'কর্মী',
        designationLevel: cadre === 'officer' ? 3 : 6,
        cadre,
        shiftId: resolvedShift.shiftId,
        shiftNameEn: resolvedShift.shiftNameEn,
        shiftNameBn: resolvedShift.shiftNameBn,
        shiftSchedule: `${resolvedShift.shiftStart} - ${resolvedShift.shiftEnd}`,
        inAt: earliest ? earliest.str : base.inAt,
        outAt: latest ? latest.str : base.outAt,
        status:
          status === 'leave'
            ? 'leave'
            : status === 'absent'
            ? 'absent'
            : status === 'weeklyOff'
            ? 'weeklyOff'
            : isLate || status === 'late'
            ? 'late'
            : 'present',
        isLate,
        lateMinutes,
        terminal: inTerminal,
        inTerminal,
        outTerminal,
        todayWorkedMinutes: workedMinutes,
      });
    }

    // Also include remaining employees as absent for total headcount accuracy
    for (const emp of employees) {
      if (!seenEmpIds.has(emp.empId)) {
        const cadre: EmployeeCadre =
          emp.accessTag === 'hod' || emp.accessTag === 'admin' || emp.accessTag === 'officer'
            ? 'officer'
            : emp.employment?.type === 'contract'
              ? 'casual'
              : 'worker';
        const resolvedAbsentShift = resolveEmployeeShiftForDate(
          emp?.schedule,
          selectedDate,
          null,
          (emp?.schedule?.defaultShiftId as any) || 'general'
        );

        entries.push({
          id: `absent-${emp.empId}-${selectedDate}`,
          empId: emp.empId,
          deviceCode: emp.deviceCode || emp.empId,
          nameEn: emp.nameEn,
          nameBn: emp.nameBn,
          photoUrl: emp.photoUrl || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150',
          deptId: emp.employment.deptId || 'casting',
          deptNameEn: emp.employment.deptName || 'Casting',
          deptNameBn: emp.employment.deptName || 'কাস্টিং',
          sectionId: emp.employment.sectionId || 'casting',
          sectionNameEn: emp.employment.sectionName || 'Casting Line',
          sectionNameBn: emp.employment.sectionName || 'কাস্টিং লাইন',
          designationNameEn: emp.employment.designationName || 'Worker',
          designationNameBn: emp.employment.designationName || 'কর্মী',
          designationLevel: cadre === 'officer' ? 3 : 6,
          cadre,
          shiftId: resolvedAbsentShift.shiftId,
          shiftNameEn: resolvedAbsentShift.shiftNameEn,
          shiftNameBn: resolvedAbsentShift.shiftNameBn,
          shiftSchedule: `${resolvedAbsentShift.shiftStart} - ${resolvedAbsentShift.shiftEnd}`,
          inAt: null,
          outAt: null,
          status: 'absent',
          isLate: false,
          lateMinutes: 0,
          terminal: locale === 'bn' ? 'পাঞ্চ নেই' : 'No Punch',
          inTerminal: locale === 'bn' ? 'পাঞ্চ নেই' : 'No Punch',
          outTerminal: locale === 'bn' ? 'পাঞ্চ নেই' : 'No Punch',
          todayWorkedMinutes: 0,
        });
      }
    }

    return entries;
  }, [employees, attendanceLogs, selectedDate]);

  // Role-scoped entries:
  // - Super Admin: Always all sections
  // - Employee: Self only
  // - If canViewAllSections === true: All sections
  // - If canViewAllSections === false: strictly own section/department only (for GM, PM, Admin, HR Executive, HOD, Asst HOD)
  const scopedLiveEntries = useMemo(() => {
    if (currentRole === 'superAdmin') return liveEntries;
    if (perspective === 'employee') {
      return liveEntries.filter(
        e => e.empId === currentEmpId || e.deviceCode === currentEmpId
      );
    }
    if (canViewAllSections === true) return liveEntries;

    // Restricted scope: strictly own section/department only
    if (hodAllowedTokens.length === 0) {
      return liveEntries.filter(e => e.empId === currentEmpId || e.deviceCode === currentEmpId);
    }
    return liveEntries.filter(e => {
      const match = isEntityInAllowedSections(
        {
          deptId: e.deptId,
          sectionId: e.sectionId,
          deptNameEn: e.deptNameEn,
          sectionNameEn: e.sectionNameEn,
        },
        hodAllowedTokens
      );
      return match || e.empId === currentEmpId || e.deviceCode === currentEmpId;
    });
  }, [liveEntries, perspective, currentRole, currentEmpId, hodAllowedTokens, canViewAllSections]);

  // Filtered entries for HOD & Admin views
  const isRestrictedToOwnSection = !canViewAllSections && currentRole !== 'superAdmin';
  const filteredEntries = useMemo(() => {
    return filterAdminLiveAttendance(scopedLiveEntries, {
      department: isRestrictedToOwnSection ? 'all' : selectedSection,
      shift: selectedShift,
      cadre: selectedCadre,
      searchQuery,
      dateKey: selectedDate,
    });
  }, [scopedLiveEntries, isRestrictedToOwnSection, selectedShift, selectedSection, selectedCadre, searchQuery, selectedDate]);

  // Ranked chronological entries ("কে কার আগে ঢুকছে, কে কার পরে ঢুকছে")
  const rankedEntries = useMemo(() => {
    return sortChronologicalArrivals(filteredEntries);
  }, [filteredEntries]);

  // Headcount statistics
  const stats = useMemo(() => {
    return calculateLiveHeadcount(filteredEntries);
  }, [filteredEntries]);

  // Comprehensive Admin Daily Per-Day Summary (Overall or Filtered)
  const adminDailySummary = useMemo(() => {
    return calculateAdminDailySummary(filteredEntries, liveEntries);
  }, [filteredEntries, liveEntries]);

  // Filter state metadata & readable banner label
  const filterLabelInfo = useMemo(() => {
    return getAdminFilterLabel(
      {
        department: selectedSection,
        shift: selectedShift,
        cadre: selectedCadre,
        searchQuery,
        dateKey: selectedDate,
      },
      locale
    );
  }, [selectedSection, selectedShift, selectedCadre, searchQuery, selectedDate, locale]);

  // Late analytics for deep drilldown preview
  const lateAnalytics = useMemo(() => {
    return calculateLateAnalytics(filteredEntries);
  }, [filteredEntries]);

  // Dynamic punch count per machine for radar filter pills (reflects active in/out mode & time filter)
  const machinePunchCounts = useMemo(() => {
    const toMin = (hhmm?: string | null): number | null => {
      if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return null;
      const [h, m] = hhmm.split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };

    const counts: Record<string, number> = { all: 0, '205': 0, '201': 0, '203': 0 };
    const fromMin = timeRangeFrom ? toMin(timeRangeFrom) : null;
    const toMinVal = timeRangeTo ? toMin(timeRangeTo) : null;

    for (const e of scopedLiveEntries) {
      const punchTime = liveRadarMode === 'in' ? e.inAt : e.outAt;
      if (!punchTime) continue;
      const punchMin = toMin(punchTime);
      if (punchMin === null) continue;
      if (fromMin !== null && punchMin < fromMin) continue;
      if (toMinVal !== null && punchMin > toMinVal) continue;

      counts.all++;
      const term = ((liveRadarMode === 'in' ? (e.inTerminal || e.terminal) : (e.outTerminal || e.terminal)) || '').toLowerCase();
      if (term.includes('205') || term.includes('২০৫')) counts['205']++;
      else if (term.includes('201') || term.includes('২০১')) counts['201']++;
      else if (term.includes('203') || term.includes('২০৩')) counts['203']++;
    }
    return counts;
  }, [scopedLiveEntries, liveRadarMode, timeRangeFrom, timeRangeTo]);

  // Chronological arrivals & departures for Live Location stream ("রিয়েল পাঞ্চ অনুযায়ী")
  const liveArrivalEntries = useMemo(() => {
    const toMin = (hhmm?: string | null): number | null => {
      if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return null;
      const [h, m] = hhmm.split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };

    const base =
      liveRadarMode === 'in'
        ? scopedLiveEntries.filter(e => e.inAt !== null && e.inAt !== undefined && e.inAt !== '')
        : scopedLiveEntries.filter(e => e.outAt !== null && e.outAt !== undefined && e.outAt !== '');

    const sorted =
      liveRadarMode === 'in'
        ? sortChronologicalArrivals(base)
        : [...base]
            .sort((a, b) => (b.outAt || '').localeCompare(a.outAt || ''))
            .map((e, idx) => ({ ...e, rank: idx + 1 }));

    let filtered = sorted;

    // 1. Filter by Machine (205, 201, 203)
    if (selectedTerminalFilter && selectedTerminalFilter !== 'all') {
      filtered = filtered.filter(e => {
        const targetTerminal = ((liveRadarMode === 'in' ? (e.inTerminal || e.terminal) : (e.outTerminal || e.terminal)) || '').toLowerCase();
        const filter = selectedTerminalFilter.toLowerCase();
        if (filter === '205') return targetTerminal.includes('205') || targetTerminal.includes('২০৫');
        if (filter === '201') return targetTerminal.includes('201') || targetTerminal.includes('২০১');
        if (filter === '203') return targetTerminal.includes('203') || targetTerminal.includes('২০৩');
        return targetTerminal.includes(filter) || filter.includes(targetTerminal);
      });
    }

    // 2. Filter by Time Range ("টাইম রেঞ্জ ফিল্টার")
    if (timeRangeFrom || timeRangeTo) {
      const fromMin = timeRangeFrom ? toMin(timeRangeFrom) : null;
      const toMinVal = timeRangeTo ? toMin(timeRangeTo) : null;

      filtered = filtered.filter(e => {
        const timeStr = liveRadarMode === 'in' ? e.inAt : e.outAt;
        if (!timeStr) return false;
        const punchMin = toMin(timeStr);
        if (punchMin === null) return false;

        if (fromMin !== null && punchMin < fromMin) return false;
        if (toMinVal !== null && punchMin > toMinVal) return false;
        return true;
      });
    }

    // Re-rank after filtering
    return filtered.map((e, idx) => ({ ...e, rank: idx + 1 }));
  }, [scopedLiveEntries, selectedTerminalFilter, liveRadarMode, timeRangeFrom, timeRangeTo]);

  // Real-punch-driven scroll: only scrolls smoothly to the newest punch when real punches change
  useEffect(() => {
    if (!isAutoScrollActive || !isLiveLocationOpen) return;
    if (liveArrivalEntries.length !== prevPunchCountRef.current) {
      prevPunchCountRef.current = liveArrivalEntries.length;
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, [liveArrivalEntries.length, isAutoScrollActive, isLiveLocationOpen]);

  // Helper to format early/late minutes or hours
  const formatDeltaText = (diffMin: number, isBn: boolean, positiveLabelBn: string, negativeLabelBn: string, positiveLabelEn: string, negativeLabelEn: string) => {
    const abs = Math.abs(diffMin);
    const hrs = Math.floor(abs / 60);
    const mins = abs % 60;
    const timeStr = isBn
      ? hrs > 0
        ? `${toBanglaDigits(hrs)} ঘণ্টা ${toBanglaDigits(mins)} মি.`
        : `${toBanglaDigits(mins)} মি.`
      : hrs > 0
      ? `${hrs}h ${mins}m`
      : `${mins}m`;
    if (diffMin === 0) return isBn ? 'ঠিক সময়ে' : 'Exact Time';
    if (diffMin > 0) return isBn ? `${timeStr} ${positiveLabelBn}` : `${timeStr} ${positiveLabelEn}`;
    return isBn ? `${timeStr} ${negativeLabelBn}` : `${timeStr} ${negativeLabelEn}`;
  };

  // Fixed Bottom Serial List (Chronological IN or OUT with exact early/late delta)
  const bottomSerialEntries = useMemo(() => {
    const toMinLocal = (hhmm?: string | null) => {
      if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return null;
      const [h, m] = hhmm.split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };

    const list = filteredEntries
      .filter(e => (bottomSerialMode === 'in' ? Boolean(e.inAt) : Boolean(e.outAt)))
      .map(e => {
        const refMin = bottomSerialMode === 'in' ? 480 : 1020; // 08:00 IN, 17:00 OUT
        const punchStr = bottomSerialMode === 'in' ? e.inAt : e.outAt;
        const punchMin = toMinLocal(punchStr) ?? refMin;
        const deltaMin = punchMin - refMin; // negative = early, positive = late / after shift
        return { entry: e, punchStr: punchStr || '--:--', punchMin, deltaMin };
      })
      .sort((a, b) => a.punchMin - b.punchMin);

    if (bottomDeltaFilter === 'early') return list.filter(x => x.deltaMin < 0);
    if (bottomDeltaFilter === 'late') return list.filter(x => x.deltaMin > 0);
    return list;
  }, [filteredEntries, bottomSerialMode, bottomDeltaFilter]);

  // Related manpower entries displayed directly below the Manpower Summary Dashboard
  const relatedCategoryEntries = useMemo(() => {
    return filteredEntries.filter(entry => {
      if (activeCategoryTab === 'present') {
        return entry.inAt !== null;
      }
      if (activeCategoryTab === 'late') {
        return entry.isLate || (entry.lateMinutes && entry.lateMinutes > 0);
      }
      if (activeCategoryTab === 'absent') {
        return entry.status === 'absent';
      }
      if (activeCategoryTab === 'leave') {
        return entry.status === 'leave';
      }
      return true; // 'all'
    });
  }, [filteredEntries, activeCategoryTab]);

  // Current employee's personal today record
  const myRecord: LiveAttendanceEntry = useMemo(() => {
    return (
      liveEntries.find(e => e.empId === currentEmpId) ||
      liveEntries[0] || {
        id: 'empty-self',
        empId: currentEmpId || 'N/A',
        deviceCode: currentEmpId || 'N/A',
        nameEn: 'No Punch Yet Today',
        nameBn: 'আজ এখনো কোনো পাঞ্চ রেকর্ড হয়নি',
        photoUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150',
        deptId: 'casting',
        deptNameEn: 'Charu Ceramic',
        deptNameBn: 'চারু সিরামিক',
        sectionId: 'general',
        sectionNameEn: 'General',
        sectionNameBn: 'সাধারণ',
        designationNameEn: 'Employee',
        designationNameBn: 'কর্মী',
        designationLevel: 5,
        cadre: 'worker',
        shiftId: 'general',
        shiftNameEn: 'General Shift',
        shiftNameBn: 'জেনারেল শিফট',
        shiftSchedule: '08:00 - 17:00',
        inAt: null,
        outAt: null,
        status: 'absent',
        isLate: false,
        lateMinutes: 0,
        terminal: 'No Terminal Punch',
      }
    );
  }, [liveEntries, currentEmpId]);

  // Section-wise breakdown for Admin View
  const sectionBreakdowns = useMemo(() => {
    const map = new Map<string, {
      deptId: string;
      nameBn: string;
      nameEn: string;
      total: number;
      present: number;
      late: number;
      absent: number;
    }>();

    liveEntries.forEach(entry => {
      const existing = map.get(entry.deptId) || {
        deptId: entry.deptId,
        nameBn: entry.deptNameBn,
        nameEn: entry.deptNameEn,
        total: 0,
        present: 0,
        late: 0,
        absent: 0,
      };

      existing.total += 1;
      if (entry.inAt) {
        existing.present += 1;
        if (entry.isLate) existing.late += 1;
      } else {
        existing.absent += 1;
      }

      map.set(entry.deptId, existing);
    });

    return Array.from(map.values());
  }, []);

  return (
    <div className={`w-full ${isEmbeddedInHome ? 'space-y-3.5' : 'space-y-5'}`}>
      {/* 1. Header & Interactive Multi-Perspective Mode Switcher */}
      <div className="bg-white rounded-2xl p-3.5 sm:p-4 border border-[#EDE4DC] shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#EC1C24] to-[#FF6B6B] flex items-center justify-center text-white shadow-sm shrink-0">
              <Clock className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-extrabold text-[#2A1A1B] tracking-tight">
                  {locale === 'bn' ? 'লাইভ উপস্থিতি মনিটর' : 'Live Attendance Monitor'}
                </h3>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                  {locale === 'bn' ? 'রিয়েলটাইম বায়োমেট্রিক' : 'Live Biometric'}
                </span>
              </div>
              <p className="text-[11px] text-[#8C7B7C] font-medium">
                {locale === 'bn'
                  ? 'কে কার আগে প্রবেশ করেছে তার ক্রমানুসারে লাইভ তালিকা'
                  : 'Chronological first-in arrival sequence & shift analytics'}
              </p>
            </div>
          </div>

          {/* Role-Specific Badge & Refresh Control (strictly bound to logged-in user role) */}
          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
            {perspective === 'admin' && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFF5F5] border border-[#FEE2E2] text-[#EC1C24] text-xs font-bold shadow-xs">
                <Shield className="w-3.5 h-3.5" />
                <span>{locale === 'bn' ? 'অ্যাডমিন লাইভ প্যানেল' : 'Admin Live Panel'}</span>
              </div>
            )}
            {perspective === 'hod' && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFFBEB] border border-[#FEF3C7] text-amber-800 text-xs font-bold shadow-xs">
                <Layers className="w-3.5 h-3.5 text-amber-600" />
                <span>{locale === 'bn' ? 'এইচওডি শিফট কন্ট্রোল' : 'HOD Shift Control'}</span>
              </div>
            )}
            {perspective === 'employee' && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-blue-800 text-xs font-bold shadow-xs">
                <User className="w-3.5 h-3.5 text-blue-600" />
                <span>{locale === 'bn' ? 'ব্যক্তিগত উপস্থিতি ও শিফট' : 'My Attendance & Schedule'}</span>
              </div>
            )}

            <button
              onClick={handleRefresh}
              title={locale === 'bn' ? 'ডাটা রিফ্রেশ করুন' : 'Refresh live data'}
              className="p-2 text-[#8C7B7C] hover:text-[#EC1C24] transition rounded-xl bg-[#F9F6F0] hover:bg-[#F3ECE6] border border-[#EDE4DC] flex items-center justify-center shadow-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#EC1C24]' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================
          PERSPECTIVE 1: EMPLOYEE VIEW
          - Punch In/Out Today summary
          - Next Duty / Shift Schedule
          - Leave & Day-Off summary
         ======================================================== */}
      {perspective === 'employee' && (
        <div className="space-y-3.5 animate-in fade-in duration-200">
          {/* Card A: Today's Punch Summary */}
          <div className="bg-gradient-to-br from-[#1E293B] via-[#0F172A] to-[#020617] rounded-2xl p-4 sm:p-5 text-white shadow-md border border-slate-700/50 relative overflow-hidden">
            {/* Background ambient decorative orb */}
            <div className="absolute -top-12 -right-12 w-40 h-40 bg-[#EC1C24]/15 rounded-full blur-2xl pointer-events-none" />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3 mb-3">
              <div className="flex items-center gap-2.5">
                <img
                  src={myRecord.photoUrl}
                  alt={myRecord.nameEn}
                  className="w-10 h-10 rounded-xl object-cover border border-white/20"
                />
                <div>
                  <h4 className="text-xs sm:text-sm font-extrabold text-white">
                    {locale === 'bn' ? myRecord.nameBn : myRecord.nameEn}
                  </h4>
                  <div className="text-[11px] text-white/70">
                    {locale === 'bn'
                      ? `${myRecord.designationNameBn} · ${myRecord.deptNameBn}`
                      : `${myRecord.designationNameEn} · ${myRecord.deptNameEn}`}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-bold text-white border border-white/15">
                  {locale === 'bn' ? myRecord.shiftNameBn : myRecord.shiftNameEn} ({myRecord.shiftSchedule})
                </span>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold border ${
                    myRecord.isLate
                      ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                  }`}
                >
                  {myRecord.isLate
                    ? locale === 'bn'
                      ? `দেরি (${toBanglaDigits(myRecord.lateMinutes)} মিনিট)`
                      : `Late (${myRecord.lateMinutes}m)`
                    : locale === 'bn'
                    ? 'অন-টাইম উপস্থিতি'
                    : 'On-Time'}
                </span>
              </div>
            </div>

            {/* 3 Punch Metrics */}
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="bg-white/5 rounded-xl p-3 border border-white/10 backdrop-blur-xs">
                <div className="text-[10px] text-white/60 uppercase tracking-wider font-semibold">
                  {locale === 'bn' ? 'প্রবেশ সময় (IN)' : 'In Time'}
                </div>
                <div className="text-base sm:text-lg font-black text-emerald-400 mt-1">
                  {myRecord.inAt
                    ? locale === 'bn'
                      ? `${toBanglaDigits(myRecord.inAt)} AM`
                      : `${myRecord.inAt} AM`
                    : '--:--'}
                </div>
                <div className="text-[9px] text-white/50 truncate mt-0.5">
                  {myRecord.terminal}
                </div>
              </div>

              <div className="bg-white/5 rounded-xl p-3 border border-white/10 backdrop-blur-xs">
                <div className="text-[10px] text-white/60 uppercase tracking-wider font-semibold">
                  {locale === 'bn' ? 'প্রস্থান সময় (OUT)' : 'Out Time'}
                </div>
                <div className="text-base sm:text-lg font-black text-amber-300 mt-1">
                  {myRecord.outAt
                    ? locale === 'bn'
                      ? `${toBanglaDigits(myRecord.outAt)}`
                      : myRecord.outAt
                    : locale === 'bn'
                    ? 'চলমান...'
                    : 'Working...'}
                </div>
                <div className="text-[9px] text-white/50 truncate mt-0.5">
                  {locale === 'bn' ? 'ডিউটি চলমান অবস্থায়' : 'Shift Active'}
                </div>
              </div>

              <div className="bg-white/5 rounded-xl p-3 border border-white/10 backdrop-blur-xs">
                <div className="text-[10px] text-white/60 uppercase tracking-wider font-semibold">
                  {locale === 'bn' ? 'কাজের মোট সময়' : 'Total Work'}
                </div>
                <div className="text-base sm:text-lg font-black text-white mt-1">
                  {locale === 'bn' ? '৮ ঘণ্টা ৪৪ মিনিট' : '8h 44m'}
                </div>
                <div className="text-[9px] text-emerald-400 truncate mt-0.5 font-bold">
                  {locale === 'bn' ? 'পূর্ণ কর্মদিবস অর্জিত' : 'Full Day Met'}
                </div>
              </div>
            </div>

            {myRecord.isLate && onRequestAdjustment && (
              <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between">
                <span className="text-[11px] text-amber-200">
                  {locale === 'bn'
                    ? '১১ মিনিট দেরির জন্য আবেদন করতে চান?'
                    : 'Submit late withdrawal adjustment?'}
                </span>
                <button
                  onClick={onRequestAdjustment}
                  className="px-3 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-[11px] rounded-lg transition shadow"
                >
                  {locale === 'bn' ? 'দেরি প্রত্যাহার আবেদন ➜' : 'Apply Adjustment ➜'}
                </button>
              </div>
            )}
          </div>

          {/* Card B: Next Duty / Shift Schedule & Leave Summary Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {/* 1. Next Duty / Shift Schedule Overview */}
            <div className="bg-white rounded-2xl p-4 border border-[#EDE4DC] shadow-sm">
              <div className="flex items-center justify-between mb-3 pb-2 border-b border-[#EDE4DC]">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#EC1C24]" />
                  <h4 className="text-xs font-bold text-[#2A1A1B]">
                    {locale === 'bn' ? 'পরবর্তী ডিউটি ও শিফট শিডিউল' : 'Next Duty & Shift Schedule'}
                  </h4>
                </div>
                <span className="text-[10px] font-bold text-[#EC1C24] bg-[#FDE8E9] px-2 py-0.5 rounded-full">
                  {locale === 'bn' ? 'আগামী ৫ দিন' : 'Next 5 Days'}
                </span>
              </div>

              <div className="space-y-2">
                {EMPLOYEE_UPCOMING_SCHEDULE.map((item, idx) => (
                  <div
                    key={idx}
                    className={`flex items-center justify-between p-2.5 rounded-xl border transition ${
                      item.isOff
                        ? 'bg-amber-50/60 border-amber-200 text-amber-900'
                        : idx === 0
                        ? 'bg-[#FDF2F2] border-[#EC1C24]/30'
                        : 'bg-white border-[#EDE4DC]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs ${
                          item.isOff
                            ? 'bg-amber-500 text-white'
                            : idx === 0
                            ? 'bg-[#EC1C24] text-white'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {idx + 1}
                      </div>
                      <div>
                        <div className="text-xs font-bold text-[#2A1A1B]">
                          {locale === 'bn' ? item.dayBn : item.dayEn}
                        </div>
                        <div className="text-[10px] text-[#8C7B7C]">
                          {locale === 'bn' ? item.shiftNameBn : item.shiftNameEn}
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <span
                        className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md ${
                          item.isOff
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-800'
                        }`}
                      >
                        {item.timeRange}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 2. Leave & Day-Off Summary Card */}
            <div className="bg-white rounded-2xl p-4 border border-[#EDE4DC] shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3 pb-2 border-b border-[#EDE4DC]">
                  <div className="flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#EC1C24]" />
                    <h4 className="text-xs font-bold text-[#2A1A1B]">
                      {locale === 'bn' ? 'ছুটি ব্যালেন্স ও সাপ্তাহিক ছুটি' : 'Leave & Day-Off Summary'}
                    </h4>
                  </div>
                  {onNavigateLeaves && (
                    <button
                      onClick={onNavigateLeaves}
                      className="text-[11px] font-bold text-[#EC1C24] hover:underline"
                    >
                      {locale === 'bn' ? 'ছুটি আবেদন' : 'Apply'}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="bg-[#FAF5FF] border border-[#E9D5FF] rounded-xl p-3">
                    <div className="text-[10px] font-bold text-purple-700">
                      {locale === 'bn' ? 'নৈমিত্তিক ছুটি (CL)' : 'Casual Leave (CL)'}
                    </div>
                    <div className="text-lg font-black text-purple-900 mt-0.5">
                      {locale === 'bn' ? '০৭ দিন' : '07 Days'}
                    </div>
                    <div className="text-[9px] text-purple-600">
                      {locale === 'bn' ? '১০ দিনের কোটা থেকে' : 'Out of 10 days'}
                    </div>
                  </div>

                  <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl p-3">
                    <div className="text-[10px] font-bold text-emerald-700">
                      {locale === 'bn' ? 'চিকিৎসা ছুটি (SL)' : 'Sick Leave (SL)'}
                    </div>
                    <div className="text-lg font-black text-emerald-900 mt-0.5">
                      {locale === 'bn' ? '১২ দিন' : '12 Days'}
                    </div>
                    <div className="text-[9px] text-emerald-600">
                      {locale === 'bn' ? '১৪ দিনের কোটা থেকে' : 'Out of 14 days'}
                    </div>
                  </div>

                  <div className="bg-[#FFF7ED] border border-[#FED7AA] rounded-xl p-3">
                    <div className="text-[10px] font-bold text-amber-700">
                      {locale === 'bn' ? 'অর্জিত বার্ষিক ছুটি (EL)' : 'Earned Leave (EL)'}
                    </div>
                    <div className="text-lg font-black text-amber-900 mt-0.5">
                      {locale === 'bn' ? '১৩ দিন' : '13 Days'}
                    </div>
                    <div className="text-[9px] text-amber-600">
                      {locale === 'bn' ? 'পরবর্তী বছরে যোগযোগ্য' : 'Carry forward eligible'}
                    </div>
                  </div>

                  <div className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl p-3">
                    <div className="text-[10px] font-bold text-blue-700">
                      {locale === 'bn' ? 'সাপ্তাহিক ছুটি (Day-Off)' : 'Weekly Day-Off'}
                    </div>
                    <div className="text-lg font-black text-blue-900 mt-0.5">
                      {locale === 'bn' ? 'শুক্রবার' : 'Friday'}
                    </div>
                    <div className="text-[9px] text-blue-600">
                      {locale === 'bn' ? 'স্থায়ী কারখানা রোস্টার' : 'Fixed factory roster'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-3 pt-3 border-t border-[#EDE4DC] flex items-center justify-between text-[11px] text-[#8C7B7C]">
                <span>
                  {locale === 'bn' ? 'মোট অবশিষ্ট ছুটির পরিমাণ:' : 'Total Available Leaves:'}
                </span>
                <span className="font-extrabold text-[#2A1A1B]">
                  {locale === 'bn' ? '৩২ দিন' : '32 Days Total'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          PERSPECTIVE 2: HOD VIEW (বিভাগীয় প্রধান)
          Positioned below buttons on mobile or inside view:
          - Shift-wise tabs (Shift A, Shift B, Shift C / Night, General)
          - Headcount progress bar & metrics (Total, Present, Absent, Late)
          - Chronological arrival sequence ("কে কার আগে ঢুকছে")
          - Line / Station grouping selector
         ======================================================== */}
      {perspective === 'hod' && (
        <div className="space-y-3.5 animate-in fade-in duration-200">
          {/* Shift Switcher Filter Pills */}
          <div className="bg-white rounded-2xl p-3 border border-[#EDE4DC] shadow-sm space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#2A1A1B]">
                <Layers className="w-3.5 h-3.5 text-[#EC1C24]" />
                <span>{locale === 'bn' ? 'শিফট নির্বাচন করুন:' : 'Select Shift:'}</span>
              </div>

              {/* Station / Section Grouping Selector */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[#8C7B7C] font-semibold">
                  {locale === 'bn' ? 'সেকশন:' : 'Section:'}
                </span>
                {isRestrictedToOwnSection ? (
                  <div className="text-xs bg-amber-500/10 border border-amber-500/30 rounded-xl px-2.5 py-1 font-bold text-amber-900 flex items-center gap-1.5">
                    <span>🔒 {currentUserDeptName || (locale === 'bn' ? 'নিজ সেকশন' : 'Own Section')}</span>
                    <span className="text-[9px] bg-amber-500/20 px-1.5 py-0.5 rounded text-amber-800 font-extrabold">
                      {locale === 'bn' ? 'শুধু নিজ সেকশন' : 'Own Only'}
                    </span>
                  </div>
                ) : (
                  <select
                    value={selectedSection}
                    onChange={e => setSelectedSection(e.target.value)}
                    className="text-xs bg-[#F9F6F0] border border-[#EDE4DC] rounded-xl px-2.5 py-1 font-bold text-[#2A1A1B] focus:outline-none focus:border-[#EC1C24] max-w-[220px]"
                  >
                    <option value="all">
                      {locale === 'bn' ? `সকল সেকশন (${CHARU_FACTORY_SECTIONS.length}টি)` : `All Sections (${CHARU_FACTORY_SECTIONS.length})`}
                    </option>
                    {CHARU_FACTORY_SECTIONS.map(sec => (
                      <option key={sec.id} value={sec.id}>
                        {locale === 'bn' ? `${sec.nameEn} (${sec.nameBn})` : sec.nameEn}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* Shift Pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {[
                { id: 'all', labelBn: 'সকল শিফট', labelEn: 'All Shifts' },
                { id: 'shiftA', labelBn: 'শিফট এ (মর্নিং)', labelEn: 'Shift A (Morning)' },
                { id: 'shiftB', labelBn: 'শিফট বি (ইভনিং)', labelEn: 'Shift B (Evening)' },
                { id: 'night', labelBn: 'শিফট সি (নাইট)', labelEn: 'Shift C (Night)' },
                { id: 'general', labelBn: 'জেনারেল শিফট', labelEn: 'General Shift' },
              ].map(s => (
                <button
                  key={s.id}
                  onClick={() => setSelectedShift(s.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                    selectedShift === s.id
                      ? 'bg-[#EC1C24] text-white shadow-sm'
                      : 'bg-[#F9F6F0] text-[#2A1A1B] hover:bg-[#F3ECE6] border border-[#EDE4DC]'
                  }`}
                >
                  {locale === 'bn' ? s.labelBn : s.labelEn}
                </button>
              ))}
            </div>
          </div>

          {/* Headcount Metrics & Visual Progress Bar */}
          <div className="bg-white rounded-2xl p-4 border border-[#EDE4DC] shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-[#2A1A1B]">
                  {locale === 'bn' ? 'বিভাগীয় উপস্থিতির হার (Headcount Progress)' : 'Department Attendance Progress'}
                </h4>
                <p className="text-[11px] text-[#8C7B7C]">
                  {locale === 'bn'
                    ? `মোট ${toBanglaDigits(stats.totalExpected)} জনের মধ্যে ${toBanglaDigits(stats.presentCount)} জন কারখানায় প্রবেশ করেছেন`
                    : `${stats.presentCount} of ${stats.totalExpected} staff clocked in`}
                </p>
              </div>
              <div className="text-right">
                <span className="text-xl font-black text-emerald-600">
                  {locale === 'bn' ? `${toBanglaDigits(stats.attendanceRate)}%` : `${stats.attendanceRate}%`}
                </span>
                <div className="text-[10px] text-emerald-700 font-bold uppercase tracking-wider">
                  {locale === 'bn' ? 'উপস্থিতির হার' : 'Turnout'}
                </div>
              </div>
            </div>

            {/* Visual Multi-Segment Progress Bar */}
            <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden flex shadow-inner">
              <div
                className="bg-emerald-500 h-full transition-all duration-500"
                style={{ width: `${(stats.onTimeCount / (stats.totalExpected || 1)) * 100}%` }}
                title="On-time"
              />
              <div
                className="bg-amber-400 h-full transition-all duration-500"
                style={{ width: `${(stats.lateCount / (stats.totalExpected || 1)) * 100}%` }}
                title="Late"
              />
              <div
                className="bg-purple-400 h-full transition-all duration-500"
                style={{ width: `${(stats.leaveCount / (stats.totalExpected || 1)) * 100}%` }}
                title="Leave"
              />
              <div
                className="bg-rose-400 h-full transition-all duration-500"
                style={{ width: `${(stats.absentCount / (stats.totalExpected || 1)) * 100}%` }}
                title="Absent"
              />
            </div>

            {/* Tap Hint */}
            <div className="flex items-center justify-between text-[11px] text-[#8C7B7C] font-semibold px-0.5">
              <span>{locale === 'bn' ? 'হাজিরা সামারি (বিস্তারিত দেখতে ট্যাপ করুন)' : 'Attendance Summary (Tap to drilldown)'}</span>
              <span className="text-[#EC1C24] font-bold flex items-center gap-0.5">
                {locale === 'bn' ? 'তালিকায় ক্লিক করুন ↗' : 'Click to view ↗'}
              </span>
            </div>

            {/* 5 Interactive Headcount Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-0.5 text-center">
              {/* 1. Expected / All */}
              <button
                type="button"
                onClick={() => handleOpenCategoryDrilldown('all')}
                className="group bg-[#F8FAFC] hover:bg-slate-100 border border-slate-200 hover:border-slate-400 rounded-xl p-2.5 transition-all active:scale-95 text-center cursor-pointer hover:shadow-sm"
              >
                <div className="text-[10px] text-[#8C7B7C] group-hover:text-slate-800 font-bold uppercase tracking-wider">
                  {locale === 'bn' ? 'মোট লক্ষ্য' : 'Expected'}
                </div>
                <div className="text-base sm:text-lg font-black text-slate-800 mt-0.5">
                  {locale === 'bn' ? toBanglaDigits(stats.totalExpected) : stats.totalExpected}
                </div>
                <div className="text-[9px] text-slate-500 font-bold group-hover:text-slate-800 transition mt-0.5">
                  {locale === 'bn' ? 'সব কর্মী ↗' : 'View all ↗'}
                </div>
              </button>

              {/* 2. Present */}
              <button
                type="button"
                onClick={() => handleOpenCategoryDrilldown('present')}
                className="group bg-[#ECFDF5] hover:bg-emerald-100 border border-emerald-200 hover:border-emerald-400 rounded-xl p-2.5 transition-all active:scale-95 text-center cursor-pointer hover:shadow-sm"
              >
                <div className="text-[10px] text-emerald-700 font-bold uppercase tracking-wider">
                  {locale === 'bn' ? 'উপস্থিত' : 'Present'}
                </div>
                <div className="text-base sm:text-lg font-black text-emerald-800 mt-0.5">
                  {locale === 'bn' ? toBanglaDigits(stats.presentCount) : stats.presentCount}
                </div>
                <div className="text-[9px] text-emerald-600 font-bold group-hover:text-emerald-800 transition mt-0.5">
                  {locale === 'bn' ? 'উপস্থিত তালিকা ↗' : 'Present list ↗'}
                </div>
              </button>

              {/* 3. Late */}
              <button
                type="button"
                onClick={() => handleOpenCategoryDrilldown('late')}
                className="group bg-[#FFFBEB] hover:bg-amber-100 border border-amber-200 hover:border-amber-400 rounded-xl p-2.5 transition-all active:scale-95 text-center cursor-pointer hover:shadow-sm"
              >
                <div className="text-[10px] text-amber-700 font-bold uppercase tracking-wider">
                  {locale === 'bn' ? 'দেরি (Late)' : 'Late'}
                </div>
                <div className="text-base sm:text-lg font-black text-amber-800 mt-0.5">
                  {locale === 'bn' ? toBanglaDigits(stats.lateCount) : stats.lateCount}
                </div>
                <div className="text-[9px] text-amber-700 font-bold group-hover:text-amber-900 transition mt-0.5">
                  {locale === 'bn' ? 'লেট মিনিট বিশ্লেষণ ↗' : 'Late breakdown ↗'}
                </div>
              </button>

              {/* 4. On Leave */}
              <button
                type="button"
                onClick={() => handleOpenCategoryDrilldown('leave')}
                className="group bg-[#FAF5FF] hover:bg-purple-100 border border-purple-200 hover:border-purple-400 rounded-xl p-2.5 transition-all active:scale-95 text-center cursor-pointer hover:shadow-sm"
              >
                <div className="text-[10px] text-purple-700 font-bold uppercase tracking-wider">
                  {locale === 'bn' ? 'ছুটিতে' : 'On Leave'}
                </div>
                <div className="text-base sm:text-lg font-black text-purple-800 mt-0.5">
                  {locale === 'bn' ? toBanglaDigits(stats.leaveCount) : stats.leaveCount}
                </div>
                <div className="text-[9px] text-purple-700 font-bold group-hover:text-purple-900 transition mt-0.5">
                  {locale === 'bn' ? 'ছুটির ধরন (SL/CL) ↗' : 'Leave types ↗'}
                </div>
              </button>

              {/* 5. Absent */}
              <button
                type="button"
                onClick={() => handleOpenCategoryDrilldown('absent')}
                className="group bg-[#FEF2F2] hover:bg-rose-100 border border-rose-200 hover:border-rose-400 rounded-xl p-2.5 transition-all active:scale-95 text-center cursor-pointer hover:shadow-sm col-span-2 sm:col-span-1"
              >
                <div className="text-[10px] text-rose-700 font-bold uppercase tracking-wider">
                  {locale === 'bn' ? 'অনুপস্থিত' : 'Absent'}
                </div>
                <div className="text-base sm:text-lg font-black text-rose-800 mt-0.5">
                  {locale === 'bn' ? toBanglaDigits(stats.absentCount) : stats.absentCount}
                </div>
                <div className="text-[9px] text-rose-700 font-bold group-hover:text-rose-900 transition mt-0.5">
                  {locale === 'bn' ? 'নোটিশ ও অনুসন্ধান ↗' : 'Absent list ↗'}
                </div>
              </button>
            </div>
          </div>

          {/* Chronological Arrival Sequence Leaderboard ("কে কার আগে ঢুকছে, কে কার পরে ঢুকছে") */}
          <div className="bg-white rounded-2xl p-4 border border-[#EDE4DC] shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[#EDE4DC]">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#EC1C24]" />
                <h4 className="text-xs sm:text-sm font-bold text-[#2A1A1B]">
                  {locale === 'bn'
                    ? 'আগমনের সময়ানুক্রমিক ক্রম (কে কার আগে ঢুকছে)'
                    : 'Chronological Arrival Order (First-in to Last-in)'}
                </h4>
              </div>
              <span className="text-[11px] font-bold text-slate-500">
                {locale === 'bn'
                  ? `${toBanglaDigits(rankedEntries.filter(e => e.rank !== null).length)} জন প্রবেশ করেছেন`
                  : `${rankedEntries.filter(e => e.rank !== null).length} Checked In`}
              </span>
            </div>

            <div className="space-y-2">
              {rankedEntries.map((entry, idx) => {
                const isArrived = entry.rank !== null;
                const isFirst = entry.rank === 1;
                const isSecond = entry.rank === 2;
                const isThird = entry.rank === 3;

                return (
                  <div
                    key={entry.id}
                    className={`flex items-center justify-between p-2.5 sm:p-3 rounded-xl border transition ${
                      isFirst
                        ? 'bg-amber-50/70 border-amber-300 shadow-xs'
                        : isArrived
                        ? 'bg-white border-[#EDE4DC] hover:border-[#EC1C24]/30'
                        : 'bg-slate-50/60 border-slate-200 opacity-70'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {/* Rank Badge */}
                      <div
                        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center font-black text-xs shrink-0 ${
                          isFirst
                            ? 'bg-gradient-to-tr from-amber-500 to-yellow-400 text-slate-900 shadow-sm'
                            : isSecond
                            ? 'bg-slate-300 text-slate-800'
                            : isThird
                            ? 'bg-amber-700 text-white'
                            : isArrived
                            ? 'bg-slate-100 text-slate-700'
                            : 'bg-slate-200 text-slate-400'
                        }`}
                      >
                        {isArrived ? (
                          isFirst ? '🥇' : isSecond ? '🥈' : isThird ? '🥉' : `#${entry.rank}`
                        ) : (
                          '✕'
                        )}
                      </div>

                      {/* Photo & Identity */}
                      <img
                        src={entry.photoUrl}
                        alt={entry.nameEn}
                        className="w-8 h-8 rounded-lg object-cover border border-[#EDE4DC] shrink-0"
                      />

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-[#2A1A1B] truncate">
                            {locale === 'bn' ? entry.nameBn : entry.nameEn}
                          </span>
                          {isFirst && (
                            <span className="text-[9px] bg-amber-500 text-slate-950 font-black px-1.5 py-0.2 rounded-full">
                              {locale === 'bn' ? '১ম প্রবেশকারী' : 'Early Bird #1'}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-[#8C7B7C] truncate">
                          {locale === 'bn'
                            ? `${entry.designationNameBn} · ${entry.sectionNameBn}`
                            : `${entry.designationNameEn} · ${entry.sectionNameEn}`}
                        </div>
                      </div>
                    </div>

                    {/* Punch Time & Status */}
                    <div className="text-right shrink-0 pl-2">
                      {isArrived ? (
                        <>
                          <div className="text-xs sm:text-sm font-black text-[#2A1A1B]">
                            {locale === 'bn' ? toBanglaDigits(entry.inAt!) : entry.inAt}
                            <span className="text-[9px] font-normal text-slate-400 ml-0.5">AM</span>
                          </div>
                          <div className="flex items-center justify-end gap-1 mt-0.5">
                            {entry.isLate ? (
                              <span className="text-[9px] font-extrabold text-amber-600 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                                {locale === 'bn'
                                  ? `${toBanglaDigits(entry.lateMinutes)} মি. দেরি`
                                  : `${entry.lateMinutes}m Late`}
                              </span>
                            ) : (
                              <span className="text-[9px] font-extrabold text-emerald-600 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                                {locale === 'bn' ? 'অন-টাইম' : 'On-Time'}
                              </span>
                            )}
                          </div>
                        </>
                      ) : (
                        <span className="text-[10px] font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                          {entry.status === 'leave'
                            ? locale === 'bn'
                              ? 'ছুটিতে'
                              : 'Leave'
                            : locale === 'bn'
                            ? 'অনুপস্থিত'
                            : 'Absent'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          PERSPECTIVE 3: ADMIN PANEL (সুপার এডমিন ও এইচআর)
          - Executive Per-Day Overall Summary Dashboard
          - Initial State: Total 100% Factory Overview (All departments, shifts & cadres)
          - Progressive Cascading Filtering: By Section/Department, Shift, Cadre, Date
          - Interactive Drilldowns: Clicking metric cards opens employee lists
          - Interactive Department Quick-Pills: Instant 1-click drilldown into any section
         ======================================================== */}
      {perspective === 'admin' && (
        <div className="space-y-4 animate-in fade-in duration-200">
          
          {/* ========================================================
              SECTION 1: লাইভ লোকেশন — রিয়েলটাইম প্রবেশ ও বায়োমেট্রিক গেট ট্র্যাকার
              (Live Location: chronological arrival stream with photo, section, ID, gate, auto-scroll)
             ======================================================== */}
          <div className="bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 text-white rounded-3xl p-4 sm:p-5 shadow-xl border border-slate-800 relative overflow-hidden space-y-4">
            {/* Ambient radar glow */}
            <div className="absolute -top-16 -right-16 w-48 h-48 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-16 -left-16 w-48 h-48 rounded-full bg-[#EC1C24]/10 blur-3xl pointer-events-none" />

            {/* Live Location Header */}
            <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0 shadow-inner">
                  <Radio className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm sm:text-base font-black tracking-tight text-white flex items-center gap-1.5">
                      <span>{locale === 'bn' ? 'লাইভ লোকেশন — বায়োমেট্রিক মেশিন রাডার (৩টি সক্রিয় মেশিন)' : 'Live Location & Biometric Machine Radar'}</span>
                    </h4>
                    <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-extrabold">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                      {locale === 'bn' ? 'রিয়েলটাইম স্ট্রিম' : 'Live Feed'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {locale === 'bn'
                      ? 'কারখানার ৩টি অ্যাক্টিভ ZKTeco মেশিন (২০৫, ২০১, ২০৩) এর লাইভ পাঞ্চ, ইন/আউট ডিরেকশন ও টাইম রেঞ্জ ট্র্যাকিং'
                      : 'Real-time arrival & departure tracking across 3 active ZKTeco machines (.205, .201, .203)'}
                  </p>
                </div>
              </div>

              {/* Live Location Controls: IN/OUT Toggle + Real-Punch Sync + Collapse */}
              <div className="flex items-center gap-2 self-start sm:self-auto shrink-0 flex-wrap">
                <div className="inline-flex p-0.5 rounded-xl bg-slate-800 border border-slate-700 text-[11px] font-extrabold">
                  <button
                    type="button"
                    onClick={() => setLiveRadarMode('in')}
                    className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                      liveRadarMode === 'in' ? 'bg-emerald-500 text-slate-950 shadow-xs' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {locale === 'bn' ? 'ইন টাইম (IN Live)' : 'IN Time Live'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLiveRadarMode('out')}
                    className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                      liveRadarMode === 'out' ? 'bg-amber-400 text-slate-950 shadow-xs' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {locale === 'bn' ? 'আউট টাইম (OUT Live)' : 'OUT Time Live'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setIsAutoScrollActive(!isAutoScrollActive)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer ${
                    isAutoScrollActive
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30'
                      : 'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700'
                  }`}
                >
                  {isAutoScrollActive ? (
                    <>
                      <Pause className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{locale === 'bn' ? 'লাইভ পাঞ্চ সিঙ্ক' : 'Live Punch Sync'}</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 text-slate-300" />
                      <span>{locale === 'bn' ? 'সিঙ্ক পজ করা' : 'Sync Paused'}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setIsLiveLocationOpen(!isLiveLocationOpen)}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-xs font-bold transition cursor-pointer"
                >
                  {isLiveLocationOpen ? (
                    <>
                      <span>{locale === 'bn' ? 'সংকুচিত' : 'Collapse'}</span>
                      <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      <span>{locale === 'bn' ? 'প্রসারিত' : 'Expand'}</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Live Location Body (when open) */}
            {isLiveLocationOpen && (
              <div className="relative z-10 space-y-3">
                {/* Active Machine Hardware Quick Filters */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
                  <span className="text-[11px] text-slate-400 font-bold shrink-0 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#EC1C24]" />
                    {locale === 'bn' ? 'মেশিন ফিল্টার:' : 'Machine Filter:'}
                  </span>
                  {[
                    { id: 'all', labelBn: `সকল মেশিন (৩টি)`, labelEn: `All Machines (3)`, count: machinePunchCounts.all },
                    { id: '205', labelBn: `মেশিন ২০৫ (IP: .205)`, labelEn: `Machine 205 (.205)`, count: machinePunchCounts['205'] },
                    { id: '201', labelBn: `মেশিন ২০১ (IP: .201)`, labelEn: `Machine 201 (.201)`, count: machinePunchCounts['201'] },
                    { id: '203', labelBn: `মেশিন ২০৩ (IP: .203)`, labelEn: `Machine 203 (.203)`, count: machinePunchCounts['203'] },
                  ].map(term => (
                    <button
                      key={term.id}
                      type="button"
                      onClick={() => setSelectedTerminalFilter(term.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 ${
                        selectedTerminalFilter === term.id
                          ? 'bg-[#EC1C24] text-white shadow-xs'
                          : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white border border-slate-700/80'
                      }`}
                    >
                      <span>{locale === 'bn' ? term.labelBn : term.labelEn}</span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                        selectedTerminalFilter === term.id ? 'bg-white/20 text-white' : 'bg-slate-700 text-slate-300'
                      }`}>
                        {locale === 'bn' ? toBanglaDigits(term.count) : term.count}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Time Range Filter Bar ("টাইম রেঞ্জ ফিল্টার") */}
                <div className="flex flex-wrap items-center gap-2 pt-2 pb-1 border-t border-slate-800/80 text-xs">
                  <span className="text-[11px] text-slate-400 font-bold shrink-0 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    {locale === 'bn' ? 'টাইম রেঞ্জ ফিল্টার:' : 'Time Window:'}
                  </span>

                  <div className="flex items-center gap-1.5 bg-slate-800/90 px-2.5 py-1 rounded-xl border border-slate-700">
                    <span className="text-[10px] text-slate-400 font-semibold">{locale === 'bn' ? 'শুরু' : 'From'}:</span>
                    <input
                      type="time"
                      value={timeRangeFrom}
                      onChange={e => setTimeRangeFrom(e.target.value)}
                      className="bg-slate-900 text-white text-[11px] px-1.5 py-0.5 rounded border border-slate-700 focus:outline-none focus:border-amber-400 font-mono"
                    />
                    <span className="text-slate-500 text-xs">—</span>
                    <span className="text-[10px] text-slate-400 font-semibold">{locale === 'bn' ? 'শেষ' : 'To'}:</span>
                    <input
                      type="time"
                      value={timeRangeTo}
                      onChange={e => setTimeRangeTo(e.target.value)}
                      className="bg-slate-900 text-white text-[11px] px-1.5 py-0.5 rounded border border-slate-700 focus:outline-none focus:border-amber-400 font-mono"
                    />
                    {(timeRangeFrom || timeRangeTo) && (
                      <button
                        type="button"
                        onClick={() => { setTimeRangeFrom(''); setTimeRangeTo(''); }}
                        className="text-[10px] text-rose-300 hover:text-white font-bold ml-1 px-1.5 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/40 transition"
                        title={locale === 'bn' ? 'টাইম ফিল্টার মুছুন' : 'Clear Time Filter'}
                      >
                        ✕ {locale === 'bn' ? 'মুছুন' : 'Clear'}
                      </button>
                    )}
                  </div>

                  {/* Quick Time Range Presets */}
                  <div className="flex items-center gap-1 overflow-x-auto scrollbar-none">
                    {[
                      { label: '০৮:০০ - ০৯:৩০', from: '08:00', to: '09:30', tipBn: 'সকালের মূল ইন টাইম', tipEn: 'Morning Rush' },
                      { label: '০৯:০১ - ১০:০০', from: '09:01', to: '10:00', tipBn: 'বিলম্বিত ইন পাঞ্চ', tipEn: 'Late Entry' },
                      { label: '১৬:৩০ - ১৮:০০', from: '16:30', to: '18:00', tipBn: 'শিফট সমাপ্তি আউট', tipEn: 'General Exit' },
                      { label: '১৮:০১ - ২০:০০', from: '18:01', to: '20:00', tipBn: 'ওভারটাইম আউট', tipEn: 'Overtime Exit' },
                    ].map(preset => {
                      const isActive = timeRangeFrom === preset.from && timeRangeTo === preset.to;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            if (isActive) {
                              setTimeRangeFrom('');
                              setTimeRangeTo('');
                            } else {
                              setTimeRangeFrom(preset.from);
                              setTimeRangeTo(preset.to);
                            }
                          }}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold transition whitespace-nowrap cursor-pointer ${
                            isActive
                              ? 'bg-amber-400 text-slate-950 font-black shadow-xs'
                              : 'bg-slate-800/70 text-slate-300 hover:bg-slate-700 border border-slate-700/60'
                          }`}
                          title={locale === 'bn' ? preset.tipBn : preset.tipEn}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Vertical Scrolling Arrivals Feed ("কে কারা আগে আসছে, একের পর এক উপর-নিচ ভিউ হতে থাকবে") */}
                <div
                  ref={scrollContainerRef}
                  className="max-h-72 overflow-y-auto space-y-2 pr-1 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-slate-900/40 rounded-2xl p-1"
                >
                  {liveArrivalEntries.length === 0 ? (
                    <div className="text-center py-6 text-slate-400 text-xs font-semibold space-y-1">
                      <p>{locale === 'bn' ? 'নির্বাচিত মেশিন বা নির্দিষ্ট সময়ে কোনো পাঞ্চের তথ্য পাওয়া যায়নি।' : 'No punch records found for this machine or time window.'}</p>
                      {(selectedTerminalFilter !== 'all' || timeRangeFrom || timeRangeTo) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTerminalFilter('all');
                            setTimeRangeFrom('');
                            setTimeRangeTo('');
                          }}
                          className="text-[11px] text-amber-400 hover:underline font-bold"
                        >
                          {locale === 'bn' ? 'সকল ফিল্টার রিসেট করুন' : 'Reset machine & time filters'}
                        </button>
                      )}
                    </div>
                  ) : (
                    liveArrivalEntries.map(entry => {
                      const isFirst = entry.rank === 1;
                      const isSecond = entry.rank === 2;
                      const isThird = entry.rank === 3;

                      return (
                        <div
                          key={entry.id}
                          className={`flex items-center justify-between p-2.5 sm:p-3 rounded-2xl border transition-all ${
                            isFirst
                              ? 'bg-gradient-to-r from-amber-500/15 via-slate-800/80 to-slate-800/60 border-amber-500/40 shadow-xs'
                              : isSecond
                              ? 'bg-gradient-to-r from-slate-700/20 via-slate-800/80 to-slate-800/60 border-slate-600/40'
                              : isThird
                              ? 'bg-gradient-to-r from-amber-700/15 via-slate-800/80 to-slate-800/60 border-amber-600/30'
                              : 'bg-slate-900/80 hover:bg-slate-850 border-slate-800/90'
                          }`}
                        >
                          {/* Left: Rank + Photo + Info */}
                          <div className="flex items-center gap-2.5 min-w-0">
                            {/* Arrival Rank Badge */}
                            <div
                              className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center font-black text-xs shrink-0 shadow-xs ${
                                isFirst
                                  ? 'bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 font-black'
                                  : isSecond
                                  ? 'bg-slate-300 text-slate-950 font-black'
                                  : isThird
                                  ? 'bg-amber-600 text-white font-black'
                                  : 'bg-slate-800 border border-slate-700 text-slate-300'
                              }`}
                            >
                              {isFirst ? '🥇' : isSecond ? '🥈' : isThird ? '🥉' : `#${entry.rank}`}
                            </div>

                            {/* Employee Photo */}
                            <div className="relative shrink-0">
                              <img
                                src={entry.photoUrl}
                                alt={entry.nameEn}
                                className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl object-cover border border-slate-700"
                              />
                              <span className="w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-slate-900 absolute -bottom-0.5 -right-0.5" />
                            </div>

                            {/* Info */}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs sm:text-sm font-black text-white truncate">
                                  {locale === 'bn' ? entry.nameBn : entry.nameEn}
                                </span>
                                <span className="text-[10px] text-slate-400 font-bold">
                                  #{entry.empId}
                                </span>
                                <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-800 border border-slate-700 text-slate-300 font-extrabold">
                                  {entry.cadre === 'officer'
                                    ? locale === 'bn' ? 'কর্মকর্তা' : 'Officer'
                                    : entry.cadre === 'worker'
                                    ? locale === 'bn' ? 'শ্রমিক' : 'Worker'
                                    : locale === 'bn' ? 'চুক্তিভিত্তিক' : 'Casual'}
                                </span>
                              </div>

                              <div className="flex items-center gap-2 text-[10px] sm:text-[11px] text-slate-400 truncate mt-0.5">
                                <span className="font-semibold text-slate-300">
                                  {locale === 'bn' ? entry.deptNameBn : entry.deptNameEn}
                                </span>
                                <span>·</span>
                                <span className="text-slate-400 truncate">
                                  {locale === 'bn' ? entry.designationNameBn : entry.designationNameEn}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Right: Arrival/Departure Time & Gate Location */}
                          <div className="text-right shrink-0 pl-2">
                            <div className={`text-xs sm:text-sm font-black ${liveRadarMode === 'out' ? 'text-amber-400' : 'text-emerald-400'}`}>
                              {liveRadarMode === 'out' ? (
                                <>
                                  <span className="text-[9px] text-slate-400 mr-1">OUT:</span>
                                  {locale === 'bn' ? toBanglaDigits(entry.outAt!) : entry.outAt}
                                </>
                              ) : (
                                <>
                                  <span className="text-[9px] text-slate-400 mr-1">IN:</span>
                                  {locale === 'bn' ? toBanglaDigits(entry.inAt!) : entry.inAt}
                                </>
                              )}
                            </div>
                            {entry.inAt && entry.outAt && (
                              <div className="text-[9.5px] text-slate-300 font-mono">
                                {liveRadarMode === 'in'
                                  ? `OUT: ${entry.outAt}`
                                  : `IN: ${entry.inAt}`}
                              </div>
                            )}
                            <div className="text-[10px] text-slate-300 flex items-center justify-end gap-1 mt-0.5">
                              <MapPin className="w-2.5 h-2.5 text-[#EC1C24]" />
                              <span className="truncate max-w-[150px] sm:max-w-none font-semibold">
                                {liveRadarMode === 'in' ? (entry.inTerminal || entry.terminal) : (entry.outTerminal || entry.terminal)}
                              </span>
                            </div>
                            {entry.inAt && entry.outAt && (
                              <div className="text-[9px] text-slate-400 font-mono text-right mt-0.5">
                                ইন: {entry.inTerminal || 'মেশিন ২০৫'} • আউট: {entry.outTerminal || 'মেশিন ২০১'}
                              </div>
                            )}
                            <div className="mt-0.5">
                              {entry.isLate ? (
                                <span className="text-[9px] font-black text-amber-300 bg-amber-500/20 px-1.5 py-0.2 rounded border border-amber-500/30">
                                  {locale === 'bn' ? `${toBanglaDigits(entry.lateMinutes)} মি. দেরি` : `${entry.lateMinutes}m Late`}
                                </span>
                              ) : (
                                <span className="text-[9px] font-black text-emerald-300 bg-emerald-500/20 px-1.5 py-0.2 rounded border border-emerald-500/30">
                                  {locale === 'bn' ? 'অন-টাইম' : 'On-Time'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Live stream ticker footer */}
                <div className="flex items-center justify-between text-[11px] text-slate-400 px-1 pt-1 border-t border-slate-800">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span>
                      {locale === 'bn'
                        ? 'বায়োমেট্রিক মেশিন সিঙ্ক: ৩/৩ সক্রিয় মেশিন (২০৫, ২০১, ২০৩)'
                        : 'Biometric Machine Sync: 3/3 Active (.205, .201, .203)'}
                    </span>
                  </span>
                  <span className="font-bold text-slate-300">
                    {locale === 'bn'
                      ? `মোট ${toBanglaDigits(liveArrivalEntries.length)} জন ${liveRadarMode === 'in' ? 'ইন (IN)' : 'আউট (OUT)'} পাঞ্চ রেকর্ড`
                      : `${liveArrivalEntries.length} ${liveRadarMode === 'in' ? 'IN' : 'OUT'} Punch Records`}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* ========================================================
              SECTION 2: বহুমাত্রিক ক্যাসকেডিং ফিল্টার
              (Multi-Dimensional Cascading Filter: Search, Section, Shift, Cadre, Quick-Pills)
             ======================================================== */}
          <div className="bg-white rounded-2xl p-4 border border-[#EDE4DC] shadow-sm space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#EC1C24]" />
                <h4 className="text-xs sm:text-sm font-extrabold text-[#2A1A1B]">
                  {locale === 'bn' ? 'বহুমাত্রিক ক্যাসকেডিং ফিল্টার (সেকশন, শিফট ও ক্যাডার)' : 'Multi-Dimensional Cascading Filters'}
                </h4>
              </div>

              {/* Reset Filter Button if Filtered */}
              {filterLabelInfo.isFiltered && (
                <button
                  type="button"
                  onClick={handleResetAdminFilters}
                  className="self-start sm:self-auto flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#FFF5F5] text-[#EC1C24] border border-[#FEE2E2] font-black text-xs hover:bg-[#FDE8E9] transition shadow-xs active:scale-95 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{locale === 'bn' ? 'ফিল্টার রিসেট করুন' : 'Reset Filters'}</span>
                </button>
              )}
            </div>

            {/* Live search input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8C7B7C] absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={locale === 'bn' ? 'নাম, আইডি বা মেশিন (২০৫, ২০১, ২০৩) দিয়ে খুঁজুন...' : 'Search employee, ID or machine (.205, .201, .203)...'}
                className="w-full text-xs pl-8 pr-3 py-2 rounded-xl border border-[#EDE4DC] focus:outline-none focus:border-[#EC1C24] bg-[#F9F6F0] font-medium"
              />
            </div>

            {/* 3 Dropdown Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Filter 1: Department / Section */}
              <div>
                <label className="text-[10px] font-bold text-[#8C7B7C] uppercase tracking-wider block mb-1">
                  {locale === 'bn' ? '১. সেকশন বা ডিপার্টমেন্ট' : '1. Department / Section'}
                </label>
                {isRestrictedToOwnSection ? (
                  <div className="w-full text-xs bg-amber-500/10 border border-amber-500/30 rounded-xl px-2.5 py-1.5 font-bold text-amber-900 flex items-center justify-between">
                    <span className="truncate">
                      🔒 {currentUserDeptName || (locale === 'bn' ? 'নিজ সেকশন' : 'Own Section')}
                    </span>
                    <span className="text-[9px] bg-amber-500/20 px-1.5 py-0.5 rounded text-amber-800 font-extrabold shrink-0 ml-1">
                      {locale === 'bn' ? 'শুধু নিজ সেকশন' : 'Own Only'}
                    </span>
                  </div>
                ) : (
                  <select
                    value={selectedSection}
                    onChange={e => setSelectedSection(e.target.value)}
                    className="w-full text-xs bg-[#F9F6F0] border border-[#EDE4DC] rounded-xl px-2.5 py-1.5 font-bold text-[#2A1A1B] focus:outline-none focus:border-[#EC1C24]"
                  >
                    <option value="all">{locale === 'bn' ? '🏢 সকল বিভাগ (সম্পূর্ণ কারখানা)' : 'All Departments (Entire Factory)'}</option>
                    {CHARU_FACTORY_SECTIONS.map(sec => (
                      <option key={sec.id} value={sec.id}>
                        {locale === 'bn' ? `${sec.nameEn} (${sec.nameBn})` : sec.nameEn}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Filter 2: Shift */}
              <div>
                <label className="text-[10px] font-bold text-[#8C7B7C] uppercase tracking-wider block mb-1">
                  {locale === 'bn' ? '২. কাজের শিফট' : '2. Work Shift'}
                </label>
                <select
                  value={selectedShift}
                  onChange={e => setSelectedShift(e.target.value)}
                  className="w-full text-xs bg-[#F9F6F0] border border-[#EDE4DC] rounded-xl px-2.5 py-1.5 font-bold text-[#2A1A1B] focus:outline-none focus:border-[#EC1C24]"
                >
                  <option value="all">{locale === 'bn' ? 'সকল শিফট (২৪ ঘণ্টা)' : 'All Shifts'}</option>
                  <option value="shiftA">{locale === 'bn' ? 'মর্নিং শিফট এ (০৬:০০ - ১৪:০০)' : 'Shift A (06:00 - 14:00)'}</option>
                  <option value="shiftB">{locale === 'bn' ? 'ইভনিং শিফট বি (১৪:০০ - ২২:০০)' : 'Shift B (14:00 - 22:00)'}</option>
                  <option value="night">{locale === 'bn' ? 'নাইট রোস্টার (২২:০০ - ০৬:০০)' : 'Night (22:00 - 06:00)'}</option>
                  <option value="general">{locale === 'bn' ? 'জেনারেল শিফট (০৮:০০ - ১৭:০০)' : 'General (08:00 - 17:00)'}</option>
                </select>
              </div>

              {/* Filter 3: Employee Cadre / Level */}
              <div>
                <label className="text-[10px] font-bold text-[#8C7B7C] uppercase tracking-wider block mb-1">
                  {locale === 'bn' ? '৩. এমপ্লয়ি ক্যাডার / শ্রেণি' : '3. Employee Cadre'}
                </label>
                <select
                  value={selectedCadre}
                  onChange={e => setSelectedCadre(e.target.value)}
                  className="w-full text-xs bg-[#F9F6F0] border border-[#EDE4DC] rounded-xl px-2.5 py-1.5 font-bold text-[#2A1A1B] focus:outline-none focus:border-[#EC1C24]"
                >
                  <option value="all">{locale === 'bn' ? 'সকল ক্যাডার / স্তর' : 'All Cadres'}</option>
                  <option value="officer">{locale === 'bn' ? 'কর্মকর্তা (Officer Level - ১-৫)' : 'Officer Level'}</option>
                  <option value="worker">{locale === 'bn' ? 'স্থায়ী শ্রমিক / টেকনিশিয়ান (৬-৭)' : 'Permanent Worker'}</option>
                  <option value="casual">{locale === 'bn' ? 'অনিয়মিত / চুক্তিভিত্তিক (লেভেল ৮)' : 'Casual / Contract'}</option>
                </select>
              </div>
            </div>

            {/* Quick Department Filter Pills (Only visible when user has full access across all sections) */}
            {!isRestrictedToOwnSection && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none pt-1">
                {[
                  { id: 'all', nameBn: 'সব বিভাগ', nameEn: 'All' },
                  { id: 'casting', nameBn: 'কাস্টিং', nameEn: 'Casting' },
                  { id: 'glazing', nameBn: 'গ্লেজিং', nameEn: 'Glazing' },
                  { id: 'kiln', nameBn: 'কিলন', nameEn: 'Kiln' },
                  { id: 'packing', nameBn: 'বাছাই ও প্যাকিং', nameEn: 'Packing' },
                  { id: 'qa', nameBn: 'কিউএ (QA)', nameEn: 'QA' },
                  { id: 'maintenance', nameBn: 'রক্ষণাবেক্ষণ', nameEn: 'Maintenance' },
                  { id: 'hr', nameBn: 'এইচআর', nameEn: 'HR' },
                  { id: 'accounts', nameBn: 'হিসাব', nameEn: 'Accounts' },
                ].map(dept => (
                  <button
                    key={dept.id}
                    type="button"
                    onClick={() => setSelectedSection(dept.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                      selectedSection === dept.id
                        ? 'bg-[#EC1C24] text-white shadow-xs'
                        : 'bg-[#F9F6F0] text-[#2A1A1B] hover:bg-[#F3ECE6] border border-[#EDE4DC]'
                    }`}
                  >
                    {locale === 'bn' ? dept.nameBn : dept.nameEn}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* ========================================================
              SECTION 3: টোটাল ম্যানপাওয়ার ড্যাশবোর্ড (৫টি বোল্ড কার্ড)
              (Total Manpower Dashboard: Total, Present, Late, Absent, Leave)
              Note: Factory overall summary, Date filter & Daily shift rotation REMOVED per user request!
             ======================================================== */}
          <div className="bg-gradient-to-br from-slate-900 via-slate-850 to-slate-900 text-white rounded-3xl p-5 sm:p-6 shadow-2xl border border-slate-700/60 relative overflow-hidden space-y-4">
            {/* Ambient Background Glow */}
            <div className="absolute -top-24 -right-24 w-64 h-64 rounded-full bg-[#EC1C24]/15 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-24 -left-24 w-64 h-64 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />

            {/* Header Row */}
            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-700/70">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#EC1C24] text-white flex items-center justify-center font-black shadow-lg shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base sm:text-lg font-black tracking-tight text-white">
                      {locale === 'bn' ? 'চারু সিরামিক — সার্বিক কারখানা দৈনিক ড্যাশবোর্ড' : 'Charu Ceramic — Factory Daily Executive Cockpit'}
                    </h3>
                    <span className="text-[10px] bg-red-500/20 text-red-300 border border-red-500/30 font-extrabold px-2.5 py-0.5 rounded-full">
                      {locale === 'bn' ? 'অ্যাডমিন প্যানেল' : 'Admin Panel'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {locale === 'bn'
                      ? 'প্রতিদিনের সামগ্রিক হাজিরা, উপস্থিতি, বিলম্ব ও ছুটির সার্বিক সামারি'
                      : 'Daily overall workforce turnout, presence, late arrivals & leaves'}
                  </p>
                </div>
              </div>

              {/* Hardware Status & Refresh */}
              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-xs font-bold text-emerald-300">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>{locale === 'bn' ? 'বায়োমেট্রিক মেশিন সিঙ্ক: ৩/৩ সক্রিয় মেশিন (২০৫, ২০১, ২০৩)' : 'Machine Sync: 3/3 Active (.205, .201, .203)'}</span>
                </div>

                <button
                  type="button"
                  onClick={handleRefresh}
                  title={locale === 'bn' ? 'রিয়েলটাইম রিফ্রেশ' : 'Refresh Data'}
                  className="p-2 rounded-xl bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-300 hover:text-white transition shadow-sm active:scale-95 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[#EC1C24]' : ''}`} />
                </button>
              </div>
            </div>

            {/* Manpower Summary Section Title & Interactive Tab Hint */}
            <div className="relative z-10 flex items-center justify-between text-xs font-black pt-1">
              <div className="flex items-center gap-2 text-white">
                <Users className="w-4 h-4 text-[#EC1C24]" />
                <span className="text-sm font-black tracking-tight">
                  {locale === 'bn' ? 'ম্যানপাওয়ার সামারি (Manpower Summary)' : 'Manpower Summary'}
                </span>
                <span className="text-[10px] bg-white/10 text-slate-300 px-2 py-0.5 rounded-full font-bold">
                  {selectedSection === 'all'
                    ? locale === 'bn' ? 'সম্পূর্ণ কারখানা' : 'Full Factory'
                    : locale === 'bn' ? 'সেকশন ভিত্তিক' : 'Section Specific'}
                </span>
              </div>
              <span className="text-[11px] text-[#FF6B57] font-extrabold flex items-center gap-1">
                <span>{locale === 'bn' ? 'কার্ডে ক্লিক করে নিচে তালিকা দেখুন ↓' : 'Click card to view list below ↓'}</span>
              </span>
            </div>

            {/* 5 Bold Manpower Cards (Total, Present, Late, Absent, Leave) */}
            <div className="relative z-10 grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {/* 1. টোটাল এমপ্লয়ি */}
              <button
                type="button"
                onClick={() => setActiveCategoryTab('all')}
                className={`group rounded-2xl p-3.5 border shadow-md transition-all active:scale-95 text-left cursor-pointer relative overflow-hidden ${
                  activeCategoryTab === 'all'
                    ? 'bg-slate-750 border-white ring-2 ring-white/80 shadow-lg scale-[1.02]'
                    : 'bg-slate-800/85 hover:bg-slate-750 border-slate-700/80 hover:border-slate-500'
                }`}
              >
                <div className="text-[11px] text-slate-400 group-hover:text-slate-200 font-extrabold uppercase tracking-wider flex items-center justify-between">
                  <span>{locale === 'bn' ? 'টোটাল এমপ্লয়ি' : 'Total Employees'}</span>
                  <Users className="w-3.5 h-3.5 text-slate-400 group-hover:text-white" />
                </div>
                <div className="text-2xl sm:text-3xl font-black text-white mt-1.5 tracking-tight">
                  {locale === 'bn' ? toBanglaDigits(adminDailySummary.totalExpected) : adminDailySummary.totalExpected}
                  <span className="text-xs font-bold text-slate-400 ml-1">
                    {locale === 'bn' ? 'জন' : 'Staff'}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 font-bold group-hover:text-slate-200 transition mt-1.5 flex items-center justify-between">
                  <span>{locale === 'bn' ? 'সব কর্মী তালিকা' : 'View all'}</span>
                  <span className="text-[9px] bg-slate-700/80 text-slate-300 px-1.5 py-0.2 rounded font-black">১০০%</span>
                </div>
              </button>

              {/* 2. উপস্থিত (ডিউটি করছেন) */}
              <button
                type="button"
                onClick={() => setActiveCategoryTab('present')}
                className={`group rounded-2xl p-3.5 border shadow-md transition-all active:scale-95 text-left cursor-pointer relative overflow-hidden ${
                  activeCategoryTab === 'present'
                    ? 'bg-emerald-900/60 border-emerald-400 ring-2 ring-emerald-400 shadow-lg scale-[1.02]'
                    : 'bg-emerald-950/40 hover:bg-emerald-900/50 border-emerald-500/40 hover:border-emerald-400'
                }`}
              >
                <div className="text-[11px] text-emerald-300 font-extrabold uppercase tracking-wider flex items-center justify-between">
                  <span>{locale === 'bn' ? 'উপস্থিত' : 'Present'}</span>
                  <span className="flex h-2 w-2 relative">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                </div>
                <div className="text-2xl sm:text-3xl font-black text-emerald-400 mt-1.5 tracking-tight">
                  {locale === 'bn' ? toBanglaDigits(adminDailySummary.presentCount) : adminDailySummary.presentCount}
                  <span className="text-xs font-bold text-emerald-500/80 ml-1">
                    ({locale === 'bn' ? toBanglaDigits(adminDailySummary.attendanceRate) : adminDailySummary.attendanceRate}%)
                  </span>
                </div>
                <div className="text-[10px] text-emerald-300/90 font-bold group-hover:text-emerald-200 transition mt-1.5 flex items-center justify-between">
                  <span>{locale === 'bn' ? 'ডিউটিরত তালিকা' : 'On-Duty list'}</span>
                  <span className="text-[9px] text-emerald-300 font-extrabold">
                    {locale === 'bn' ? `অন-টাইম: ${toBanglaDigits(adminDailySummary.onTimeCount)}` : `On-time: ${adminDailySummary.onTimeCount}`}
                  </span>
                </div>
              </button>

              {/* 3. লেট (দেরি) */}
              <button
                type="button"
                onClick={() => setActiveCategoryTab('late')}
                className={`group rounded-2xl p-3.5 border shadow-md transition-all active:scale-95 text-left cursor-pointer relative overflow-hidden ${
                  activeCategoryTab === 'late'
                    ? 'bg-amber-900/60 border-amber-400 ring-2 ring-amber-400 shadow-lg scale-[1.02]'
                    : 'bg-amber-950/40 hover:bg-amber-900/50 border-amber-500/40 hover:border-amber-400'
                }`}
              >
                <div className="text-[11px] text-amber-300 font-extrabold uppercase tracking-wider flex items-center justify-between">
                  <span>{locale === 'bn' ? 'লেট (দেরি)' : 'Late Arrivals'}</span>
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                </div>
                <div className="text-2xl sm:text-3xl font-black text-amber-400 mt-1.5 tracking-tight">
                  {locale === 'bn' ? toBanglaDigits(adminDailySummary.lateCount) : adminDailySummary.lateCount}
                  <span className="text-xs font-bold text-amber-500/80 ml-1">
                    ({locale === 'bn' ? toBanglaDigits(adminDailySummary.lateRate) : adminDailySummary.lateRate}%)
                  </span>
                </div>
                <div className="text-[10px] text-amber-300/90 font-bold group-hover:text-amber-200 transition mt-1.5 flex items-center justify-between">
                  <span>{locale === 'bn' ? 'বিলম্ব তালিকা' : 'Late list'}</span>
                  {lateAnalytics.totalLate > 0 && (
                    <span className="text-[9px] text-amber-300 font-extrabold">
                      {locale === 'bn' ? `গড় ${toBanglaDigits(lateAnalytics.avgLateMinutes)} মি.` : `Avg ${lateAnalytics.avgLateMinutes}m`}
                    </span>
                  )}
                </div>
              </button>

              {/* 4. অনুপস্থিত */}
              <button
                type="button"
                onClick={() => setActiveCategoryTab('absent')}
                className={`group rounded-2xl p-3.5 border shadow-md transition-all active:scale-95 text-left cursor-pointer relative overflow-hidden ${
                  activeCategoryTab === 'absent'
                    ? 'bg-rose-900/60 border-rose-400 ring-2 ring-rose-400 shadow-lg scale-[1.02]'
                    : 'bg-rose-950/40 hover:bg-rose-900/50 border-rose-500/40 hover:border-rose-400'
                }`}
              >
                <div className="text-[11px] text-rose-300 font-extrabold uppercase tracking-wider flex items-center justify-between">
                  <span>{locale === 'bn' ? 'অনুপস্থিত' : 'Absent'}</span>
                  <XCircle className="w-3.5 h-3.5 text-rose-400" />
                </div>
                <div className="text-2xl sm:text-3xl font-black text-rose-400 mt-1.5 tracking-tight">
                  {locale === 'bn' ? toBanglaDigits(adminDailySummary.absentCount) : adminDailySummary.absentCount}
                  <span className="text-xs font-bold text-rose-500/80 ml-1">
                    ({locale === 'bn' ? toBanglaDigits(adminDailySummary.absentRate) : adminDailySummary.absentRate}%)
                  </span>
                </div>
                <div className="text-[10px] text-rose-300/90 font-bold group-hover:text-rose-200 transition mt-1.5 flex items-center justify-between">
                  <span>{locale === 'bn' ? 'অনুপস্থিত তালিকা' : 'Absent list'}</span>
                  <span className="text-[9px] text-rose-300 font-extrabold">
                    {locale === 'bn' ? 'অননুমোদিত' : 'Unexcused'}
                  </span>
                </div>
              </button>

              {/* 5. ছুটিতে */}
              <button
                type="button"
                onClick={() => setActiveCategoryTab('leave')}
                className={`group rounded-2xl p-3.5 border shadow-md transition-all active:scale-95 text-left cursor-pointer col-span-2 sm:col-span-1 relative overflow-hidden ${
                  activeCategoryTab === 'leave'
                    ? 'bg-purple-900/60 border-purple-400 ring-2 ring-purple-400 shadow-lg scale-[1.02]'
                    : 'bg-purple-950/40 hover:bg-purple-900/50 border-purple-500/40 hover:border-purple-400'
                }`}
              >
                <div className="text-[11px] text-purple-300 font-extrabold uppercase tracking-wider flex items-center justify-between">
                  <span>{locale === 'bn' ? 'ছুটিতে' : 'On Leave'}</span>
                  <Calendar className="w-3.5 h-3.5 text-purple-400" />
                </div>
                <div className="text-2xl sm:text-3xl font-black text-purple-400 mt-1.5 tracking-tight">
                  {locale === 'bn' ? toBanglaDigits(adminDailySummary.leaveCount) : adminDailySummary.leaveCount}
                  <span className="text-xs font-bold text-purple-500/80 ml-1">
                    ({locale === 'bn' ? toBanglaDigits(adminDailySummary.leaveRate) : adminDailySummary.leaveRate}%)
                  </span>
                </div>
                <div className="text-[10px] text-purple-300/90 font-bold group-hover:text-purple-200 transition mt-1.5 flex items-center justify-between">
                  <span>{locale === 'bn' ? 'ছুটি তালিকা' : 'Leave list'}</span>
                  <span className="text-[9px] text-purple-300 font-extrabold truncate">
                    {locale === 'bn'
                      ? `SL:${toBanglaDigits(adminDailySummary.leaveBreakdown.sick)} · CL:${toBanglaDigits(adminDailySummary.leaveBreakdown.casual)}`
                      : `SL:${adminDailySummary.leaveBreakdown.sick} · CL:${adminDailySummary.leaveBreakdown.casual}`}
                  </span>
                </div>
              </button>
            </div>
          </div>

          {/* ========================================================
              SECTION 4: রিলেটেড ম্যানপাওয়ার তালিকা (ডিউটি করছে কয়জন, কারা / ছুটিতে কারা ইত্যাদি)
              (Related Manpower List: directly below the Manpower Summary Dashboard)
             ======================================================== */}
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-[#EDE4DC] shadow-sm space-y-3.5">
            {/* Header with Active Category Indicator & Filter Tabs */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2.5 border-b border-[#EDE4DC]">
              <div className="flex items-center gap-2">
                {activeCategoryTab === 'present' && <CheckCircle2 className="w-5 h-5 text-emerald-600" />}
                {activeCategoryTab === 'late' && <Clock className="w-5 h-5 text-amber-600" />}
                {activeCategoryTab === 'leave' && <Calendar className="w-5 h-5 text-purple-600" />}
                {activeCategoryTab === 'absent' && <XCircle className="w-5 h-5 text-rose-600" />}
                {activeCategoryTab === 'all' && <Users className="w-5 h-5 text-[#EC1C24]" />}

                <div>
                  <h4 className="text-sm sm:text-base font-black text-[#2A1A1B]">
                    {activeCategoryTab === 'present' && (locale === 'bn' ? `কারখানায় উপস্থিত ও ডিউটিরত কর্মী (${toBanglaDigits(relatedCategoryEntries.length)} জন)` : `On-Duty Employees (${relatedCategoryEntries.length} Staff)`)}
                    {activeCategoryTab === 'late' && (locale === 'bn' ? `দেরিতে প্রবেশকারী কর্মীদের তালিকা (${toBanglaDigits(relatedCategoryEntries.length)} জন)` : `Late Arrivals (${relatedCategoryEntries.length} Staff)`)}
                    {activeCategoryTab === 'leave' && (locale === 'bn' ? `ছুটিতে থাকা কর্মীদের তালিকা ও ছুটির বিবরণ (${toBanglaDigits(relatedCategoryEntries.length)} জন)` : `Employees On Leave (${relatedCategoryEntries.length} Staff)`)}
                    {activeCategoryTab === 'absent' && (locale === 'bn' ? `অনুপস্থিত কর্মীদের তালিকা (${toBanglaDigits(relatedCategoryEntries.length)} জন)` : `Absent Staff (${relatedCategoryEntries.length})`)}
                    {activeCategoryTab === 'all' && (locale === 'bn' ? `নির্বাচিত ফিল্টারের সকল কর্মী (${toBanglaDigits(relatedCategoryEntries.length)} জন)` : `All Personnel (${relatedCategoryEntries.length})`)}
                  </h4>
                  <p className="text-[11px] text-[#8C7B7C]">
                    {activeCategoryTab === 'present' && (locale === 'bn' ? 'বর্তমানে কারখানায় প্রবেশ করে নিজ নিজ সেকশনে ডিউটি করছেন' : 'Currently active & stationed in factory lines')}
                    {activeCategoryTab === 'late' && (locale === 'bn' ? 'নির্ধারিত শিফট গ্রেস টাইমের পরে বায়োমেট্রিক মেশিনে পাঞ্চ করেছেন' : 'Clocked in past the scheduled shift grace period')}
                    {activeCategoryTab === 'leave' && (locale === 'bn' ? 'অনুমোদিত অসুস্থতাজনিত, নৈমিত্তিক, বার্ষিক বা প্রসূতি ছুটিতে আছেন' : 'Approved sick, casual, earned, or maternity leave')}
                    {activeCategoryTab === 'absent' && (locale === 'bn' ? 'কোনো পূর্ব অনুমতি ছাড়া অনুপস্থিত কর্মীবৃন্দ' : 'Unnotified / unexcused absence today')}
                    {activeCategoryTab === 'all' && (locale === 'bn' ? 'বিভাগ, শিফট ও ক্যাডার ফিল্টার অনুযায়ী সামগ্রিক তালিকা' : 'All employees matching active filter criteria')}
                  </p>
                </div>
              </div>

              {/* Quick Tab Selector */}
              <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none self-start sm:self-auto shrink-0">
                {[
                  { id: 'present', labelBn: `উপস্থিত (${toBanglaDigits(adminDailySummary.presentCount)})`, labelEn: `Present (${adminDailySummary.presentCount})` },
                  { id: 'late', labelBn: `লেট (${toBanglaDigits(adminDailySummary.lateCount)})`, labelEn: `Late (${adminDailySummary.lateCount})` },
                  { id: 'leave', labelBn: `ছুটিতে (${toBanglaDigits(adminDailySummary.leaveCount)})`, labelEn: `Leave (${adminDailySummary.leaveCount})` },
                  { id: 'absent', labelBn: `অনুপস্থিত (${toBanglaDigits(adminDailySummary.absentCount)})`, labelEn: `Absent (${adminDailySummary.absentCount})` },
                  { id: 'all', labelBn: `সব (${toBanglaDigits(adminDailySummary.totalExpected)})`, labelEn: `All (${adminDailySummary.totalExpected})` },
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveCategoryTab(tab.id as AttendanceMetricCategory)}
                    className={`px-2.5 py-1 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      activeCategoryTab === tab.id
                        ? 'bg-[#2A1A1B] text-white shadow-xs'
                        : 'bg-[#F9F6F0] text-[#8C7B7C] hover:bg-[#F3ECE6] hover:text-[#2A1A1B] border border-[#EDE4DC]'
                    }`}
                  >
                    {locale === 'bn' ? tab.labelBn : tab.labelEn}
                  </button>
                ))}
              </div>
            </div>

            {/* List of matching employees */}
            <div className="space-y-2.5">
              {relatedCategoryEntries.length === 0 ? (
                <div className="text-center py-8 bg-[#FAF8F5] rounded-2xl border border-dashed border-[#EDE4DC] text-xs font-semibold text-[#8C7B7C]">
                  {locale === 'bn' ? 'নির্বাচিত ফিল্টারে এই ক্যাটাগরিতে কোনো কর্মী পাওয়া যায়নি।' : 'No employees found in this category for the current filter.'}
                </div>
              ) : (
                relatedCategoryEntries.map((entry, idx) => {
                  const isArrived = entry.inAt !== null;

                  return (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between p-3 rounded-2xl border border-[#EDE4DC] hover:border-[#EC1C24]/30 bg-white hover:bg-[#FDFCFB] transition-all shadow-2xs"
                    >
                      {/* Left: Index + Photo + Details */}
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-6 text-center text-xs font-black text-[#8C7B7C] shrink-0">
                          {locale === 'bn' ? `${toBanglaDigits(idx + 1)}.` : `${idx + 1}.`}
                        </span>

                        <div className="relative shrink-0">
                          <img
                            src={entry.photoUrl}
                            alt={entry.nameEn}
                            className="w-10 h-10 rounded-xl object-cover border border-[#EDE4DC]"
                          />
                          {isArrived && (
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white absolute -bottom-0.5 -right-0.5" />
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs sm:text-sm font-black text-[#2A1A1B] truncate">
                              {locale === 'bn' ? entry.nameBn : entry.nameEn}
                            </span>
                            <span className="text-[10px] text-[#8C7B7C] font-semibold">
                              #{entry.empId}
                            </span>
                            <span
                              className={`text-[9px] font-extrabold px-1.5 py-0.2 rounded ${
                                entry.cadre === 'officer'
                                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                  : entry.cadre === 'worker'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-purple-50 text-purple-700 border border-purple-200'
                              }`}
                            >
                              {entry.cadre === 'officer'
                                ? locale === 'bn' ? 'কর্মকর্তা' : 'Officer'
                                : entry.cadre === 'worker'
                                ? locale === 'bn' ? 'শ্রমিক' : 'Worker'
                                : locale === 'bn' ? 'চুক্তিভিত্তিক' : 'Casual'}
                            </span>
                          </div>

                          <div className="text-[11px] text-[#8C7B7C] truncate mt-0.5">
                            <span className="font-semibold text-slate-700">
                              {locale === 'bn' ? entry.deptNameBn : entry.deptNameEn}
                            </span>
                            <span> · </span>
                            <span>{locale === 'bn' ? entry.designationNameBn : entry.designationNameEn}</span>
                            <span className="hidden sm:inline"> ({locale === 'bn' ? entry.sectionNameBn : entry.sectionNameEn})</span>
                          </div>

                          <div className="flex items-center gap-2 text-[10px] text-slate-500 mt-1">
                            <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 font-bold">
                              {locale === 'bn' ? entry.shiftNameBn : entry.shiftNameEn}
                            </span>
                            {entry.terminal && (
                              <span className="truncate">📍 {entry.terminal}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Dynamic Category Specific Details */}
                      <div className="text-right shrink-0 pl-3">
                        {/* 1. Present / On-Duty Details */}
                        {entry.status === 'present' && !entry.isLate && (
                          <>
                            <div className="text-xs sm:text-sm font-black text-emerald-600">
                              {locale === 'bn' ? toBanglaDigits(entry.inAt!) : entry.inAt}
                            </div>
                            <div className="flex items-center justify-end gap-1 mt-0.5">
                              <span className="text-[9px] font-extrabold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                                {locale === 'bn' ? 'ডিউটি চলছে' : 'Duty Active'}
                              </span>
                            </div>
                            <div className="text-[9px] text-[#8C7B7C] mt-0.5">
                              {locale === 'bn' ? 'অন-টাইম উপস্থিতি' : 'On-Time'}
                            </div>
                          </>
                        )}

                        {/* 2. Late Arrival Details */}
                        {(entry.status === 'late' || (entry.status === 'present' && entry.isLate)) && (
                          <>
                            <div className="text-xs sm:text-sm font-black text-amber-600">
                              {locale === 'bn' ? toBanglaDigits(entry.inAt!) : entry.inAt}
                            </div>
                            <div className="flex items-center justify-end gap-1 mt-0.5">
                              <span className="text-[9px] font-extrabold text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                                {locale === 'bn' ? `${toBanglaDigits(entry.lateMinutes)} মি. দেরি` : `${entry.lateMinutes}m Late`}
                              </span>
                            </div>
                            <div className="text-[9px] text-amber-600 mt-0.5 font-semibold">
                              {entry.lateAdjustmentStatus === 'pending'
                                ? locale === 'bn' ? 'প্রত্যাহার আবেদন পেন্ডিং' : 'Adj. Pending'
                                : locale === 'bn' ? 'অ্যাডজাস্টমেন্টহীন' : 'Unadjusted'}
                            </div>
                          </>
                        )}

                        {/* 3. Leave Details */}
                        {entry.status === 'leave' && (
                          <>
                            <span
                              className={`inline-block text-[10px] font-black px-2 py-0.5 rounded-full border ${
                                entry.leaveType === 'sick'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : entry.leaveType === 'casual'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : entry.leaveType === 'earned'
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : 'bg-purple-50 text-purple-700 border-purple-200'
                              }`}
                            >
                              {entry.leaveType === 'sick'
                                ? locale === 'bn' ? 'অসুস্থতাজনিত (SL)' : 'Sick Leave (SL)'
                                : entry.leaveType === 'casual'
                                ? locale === 'bn' ? 'নৈমিত্তিক (CL)' : 'Casual Leave (CL)'
                                : entry.leaveType === 'earned'
                                ? locale === 'bn' ? 'অর্জিত ছুটি (EL)' : 'Earned Leave (EL)'
                                : locale === 'bn' ? 'প্রসূতি ছুটি (ML)' : 'Maternity (ML)'}
                            </span>
                            <div className="text-[9px] text-[#8C7B7C] mt-1 font-semibold">
                              {(locale === 'bn' ? entry.leaveReasonBn : entry.leaveReasonEn) ||
                                (locale === 'bn' ? 'এইচআর অনুমোদিত' : 'HR Approved')}
                            </div>
                          </>
                        )}

                        {/* 4. Absent Details */}
                        {entry.status === 'absent' && (
                          <>
                            <span className="inline-block text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                              {locale === 'bn' ? 'অনুপস্থিত' : 'Absent'}
                            </span>
                            <div className="text-[9px] text-rose-600 mt-1 font-semibold">
                              {locale === 'bn' ? 'অননুমোদিত ছুটি' : 'Unexcused'}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* ========================================================
              SECTION 5: ডিটেইল সামারি
              (Detailed Summary: Section-by-section breakdown & Turnout health)
             ======================================================== */}
          <div className="bg-[#FAF8F5] rounded-2xl p-4 sm:p-5 border border-[#EDE4DC] shadow-sm space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-[#EDE4DC]">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#EC1C24]" />
                <div>
                  <h4 className="text-xs sm:text-sm font-extrabold text-[#2A1A1B]">
                    {locale === 'bn' ? 'বিভাগ অনুযায়ী বিস্তারিত উপস্থিতি ও ম্যানপাওয়ার সামারি' : 'Department Manpower & Turnout Detailed Summary'}
                  </h4>
                  <p className="text-[11px] text-[#8C7B7C]">
                    {locale === 'bn' ? 'কারখানার ৮টি উৎপাদন ও প্রশাসনিক সেকশনের উপস্থিতির হার ও বিশদ' : 'Detailed metrics across all 8 factory departments'}
                  </p>
                </div>
              </div>

              <div className="text-right">
                <span className="text-xs font-bold text-slate-600">
                  {locale === 'bn' ? 'সার্বিক উপস্থিতি:' : 'Total Turnout:'}{' '}
                  <strong className="text-emerald-600 font-black">
                    {locale === 'bn' ? `${toBanglaDigits(adminDailySummary.attendanceRate)}%` : `${adminDailySummary.attendanceRate}%`}
                  </strong>
                </span>
              </div>
            </div>

            {/* 8 Department Breakdown Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {adminDailySummary.departmentStats
                .filter(dept => {
                  if (!isRestrictedToOwnSection) return true;
                  const hay = [dept.deptId, dept.nameEn, dept.nameBn].map(s => s.toLowerCase());
                  return hay.some(v => hodAllowedTokens.some(tok => v === tok || v.includes(tok) || tok.includes(v)));
                })
                .map(dept => {
                const isSelected = selectedSection === dept.deptId;

                return (
                  <button
                    key={dept.deptId}
                    type="button"
                    onClick={() => setSelectedSection(isSelected ? 'all' : dept.deptId)}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-white border-[#EC1C24] shadow-md ring-2 ring-[#EC1C24]/20'
                        : 'bg-white border-[#EDE4DC] hover:border-slate-300 hover:shadow-xs'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-black text-[#2A1A1B] truncate">
                        {locale === 'bn' ? dept.nameBn : dept.nameEn}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold px-1.5 py-0.2 rounded-full ${
                          dept.attendanceRate >= 80
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : dept.attendanceRate >= 60
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                      >
                        {locale === 'bn' ? `${toBanglaDigits(dept.attendanceRate)}%` : `${dept.attendanceRate}%`}
                      </span>
                    </div>

                    {/* Progress Bar */}
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-2">
                      <div
                        className="bg-emerald-500 h-full rounded-full transition-all duration-300"
                        style={{ width: `${dept.attendanceRate}%` }}
                      />
                    </div>

                    {/* Counts Row */}
                    <div className="flex items-center justify-between text-[10px] text-[#8C7B7C] font-semibold mt-2 pt-1 border-t border-slate-100">
                      <span>
                        {locale === 'bn' ? 'উপস্থিত:' : 'Present:'}{' '}
                        <strong className="text-emerald-700 font-bold">
                          {locale === 'bn' ? `${toBanglaDigits(dept.present)}/${toBanglaDigits(dept.total)}` : `${dept.present}/${dept.total}`}
                        </strong>
                      </span>
                      {dept.late > 0 && (
                        <span className="text-amber-700 font-bold">
                          {locale === 'bn' ? `${toBanglaDigits(dept.late)} লেট` : `${dept.late} Late`}
                        </span>
                      )}
                      {dept.absent > 0 && (
                        <span className="text-rose-600 font-bold">
                          {locale === 'bn' ? `${toBanglaDigits(dept.absent)} অনু.` : `${dept.absent} Abs.`}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ========================================================
              SECTION 6: ফিক্সড সিরিয়াল — কে কার আগে ঢুকছে / কে কার আগে যাচ্ছে
              ======================================================== */}
          <div className="bg-white rounded-2xl border border-[#EDE4DC] shadow-sm overflow-hidden">
            <div className="p-4 bg-[#0D0D0D] text-white border-b-2 border-[#EC1C24] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-extrabold">
                  {locale === 'bn'
                    ? 'ফিক্সড সিরিয়াল — কে কার আগে ঢুকছে ও কে কার আগে যাচ্ছে'
                    : 'Fixed Chronological Serial — Who Arrived & Departed First'}
                </h4>
                <p className="text-[11px] text-white/60">
                  {locale === 'bn'
                    ? 'ক্লিক করে দেখুন কে কত মিনিট/ঘণ্টা আগে বা পরে প্রবেশ ও প্রস্থান করেছে (শিফট: ০৮:০০ - ১৭:০০)'
                    : 'Click to inspect exact early/late arrival and departure differences (Shift: 08:00 - 17:00)'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex p-0.5 rounded-xl bg-white/10 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setBottomSerialMode('in');
                      setBottomDeltaFilter('all');
                    }}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      bottomSerialMode === 'in' ? 'bg-emerald-500 text-slate-950 font-black' : 'text-white/80 hover:text-white'
                    }`}
                  >
                    {locale === 'bn' ? 'কে কার আগে ঢুকছে (IN)' : 'IN Serial'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBottomSerialMode('out');
                      setBottomDeltaFilter('all');
                    }}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      bottomSerialMode === 'out' ? 'bg-amber-400 text-slate-950 font-black' : 'text-white/80 hover:text-white'
                    }`}
                  >
                    {locale === 'bn' ? 'কে কার আগে যাচ্ছে (OUT)' : 'OUT Serial'}
                  </button>
                </div>

                <div className="inline-flex p-0.5 rounded-xl bg-white/10 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setBottomDeltaFilter('all')}
                    className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                      bottomDeltaFilter === 'all' ? 'bg-[#EC1C24] text-white' : 'text-white/70 hover:text-white'
                    }`}
                  >
                    {locale === 'bn' ? 'সকল' : 'All'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBottomDeltaFilter('early')}
                    className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                      bottomDeltaFilter === 'early' ? 'bg-emerald-500 text-slate-950' : 'text-white/70 hover:text-white'
                    }`}
                  >
                    {bottomSerialMode === 'in'
                      ? locale === 'bn' ? 'আগে ঢুকেছে' : 'Early IN'
                      : locale === 'bn' ? 'আগে গেছে' : 'Early OUT'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBottomDeltaFilter('late')}
                    className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                      bottomDeltaFilter === 'late' ? 'bg-amber-400 text-slate-950' : 'text-white/70 hover:text-white'
                    }`}
                  >
                    {bottomSerialMode === 'in'
                      ? locale === 'bn' ? 'পরে ঢুকেছে (Late)' : 'Late IN'
                      : locale === 'bn' ? 'পরে গেছে (OT)' : 'Late OUT'}
                  </button>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FBF6F2] text-[#8C7B7C] uppercase font-bold border-b border-[#EDE4DC] sticky top-0">
                  <tr>
                    <th className="p-3 w-14">{locale === 'bn' ? 'সিরিয়াল' : 'Rank'}</th>
                    <th className="p-3">{locale === 'bn' ? 'কর্মী' : 'Employee'}</th>
                    <th className="p-3">{locale === 'bn' ? 'বিভাগ / মেশিন' : 'Section / Machine'}</th>
                    <th className="p-3">{locale === 'bn' ? 'ইন টাইম' : 'IN Time'}</th>
                    <th className="p-3">{locale === 'bn' ? 'আউট টাইম' : 'OUT Time'}</th>
                    <th className="p-3 text-right">
                      {bottomSerialMode === 'in'
                        ? locale === 'bn' ? 'সময় ব্যবধান (০৮:০০ থেকে)' : 'Delta vs 08:00'
                        : locale === 'bn' ? 'সময় ব্যবধান (১৭:০০ থেকে)' : 'Delta vs 17:00'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE4DC]">
                  {bottomSerialEntries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-[#8C7B7C]">
                        {locale === 'bn' ? 'কোনো রিয়েল পাঞ্চ রেকর্ড পাওয়া যায়নি' : 'No real punch records found'}
                      </td>
                    </tr>
                  ) : (
                    bottomSerialEntries.map((item, idx) => {
                      const deltaText =
                        bottomSerialMode === 'in'
                          ? formatDeltaText(item.deltaMin, locale === 'bn', 'পরে ঢুকেছে', 'আগে ঢুকেছে', 'after 08:00', 'early')
                          : formatDeltaText(item.deltaMin, locale === 'bn', 'পরে গেছে (OT)', 'আগে গেছে', 'after 17:00', 'early');
                      return (
                        <tr
                          key={`${item.entry.empId}-${idx}`}
                          onClick={() => handleOpenCategoryDrilldown(bottomSerialMode === 'in' && item.entry.isLate ? 'late' : 'present')}
                          className="hover:bg-[#FBF6F2] cursor-pointer transition"
                        >
                          <td className="p-3 font-black text-[#2A1A1B]">
                            #{locale === 'bn' ? toBanglaDigits(idx + 1) : idx + 1}
                          </td>
                          <td className="p-3 font-bold text-[#2A1A1B]">
                            <div className="flex items-center gap-2">
                              <img
                                src={item.entry.photoUrl}
                                alt={item.entry.nameEn}
                                className="w-7 h-7 rounded-full object-cover border border-[#EDE4DC]"
                              />
                              <div>
                                <div>{locale === 'bn' ? item.entry.nameBn : item.entry.nameEn}</div>
                                <div className="text-[10px] text-[#8C7B7C] font-mono">#{item.entry.empId}</div>
                              </div>
                            </div>
                          </td>
                          <td className="p-3 text-[#78686A]">
                            <div>{locale === 'bn' ? item.entry.deptNameBn : item.entry.deptNameEn}</div>
                            <div className="text-[10px] text-[#8C7B7C]">
                              {bottomSerialMode === 'in'
                                ? (item.entry.inTerminal || item.entry.terminal)
                                : (item.entry.outTerminal || item.entry.terminal)}
                            </div>
                          </td>
                          <td className="p-3 font-mono font-bold text-emerald-700">{item.entry.inAt || '-'}</td>
                          <td className="p-3 font-mono font-bold text-amber-700">{item.entry.outAt || '-'}</td>
                          <td className="p-3 text-right">
                            <span
                              className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                                bottomSerialMode === 'in'
                                  ? item.deltaMin <= 0
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-red-50 text-[#EC1C24]'
                                  : item.deltaMin >= 0
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {deltaText}
                            </span>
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

      {/* Interactive Drilldown Modal */}
      <AttendanceDrilldownModal
        isOpen={isDrilldownOpen}
        onClose={() => setIsDrilldownOpen(false)}
        initialCategory={drilldownCategory}
        initialShift={selectedShift}
        entries={filteredEntries}
        locale={locale}
        currentRole={currentRole}
        onRequestAdjustment={onRequestAdjustment}
      />
    </div>
  );
};
