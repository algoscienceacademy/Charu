/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Charu HCM — Live Executive HR Analytics & Workforce Health
 * 100% Real Supabase Data (Zero Demo/Mock Data)
 * Minimalist, Interactive & Insightful HR Findings Dashboard
 */

import React, { useMemo, useState } from 'react';
import {
  Users,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Award,
  Building2,
  Calendar,
  TrendingUp,
  ArrowUpRight,
  Search,
  RotateCcw,
  Wallet,
} from 'lucide-react';
import {
  AttendanceAdjustment,
  AttendanceRecord,
  Employee,
  LeaveRequest,
  Locale,
  OvertimeRecord,
  Role,
} from '../types';
import { CHARU_FACTORY_SECTIONS, isEntityInAllowedSections } from '../data/charuSectionsData';
import { formatLocalizedNumber, toBanglaDigits } from '../data/translations';
import { getEffectiveCustomShiftTime, resolveEmployeeShiftForDate } from '../utils/rules';

interface AnalyticsDashboardProps {
  locale: Locale;
  currentRole: Role;
  currentEmpId?: string;
  currentUserDeptIds?: string[];
  currentUserDeptName?: string;
  canViewAllSections?: boolean;
  employees: Employee[];
  attendanceLogs?: AttendanceRecord[];
  leaveRequests?: LeaveRequest[];
  overtimeRecords?: OvertimeRecord[];
  adjustments?: AttendanceAdjustment[];
  onNavigate?: (nav: string) => void;
}

type PeriodKey = '1D' | '7D' | '15D' | '30D';

function toMin(hhmm?: string | null): number | null {
  if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export const AnalyticsDashboard: React.FC<AnalyticsDashboardProps> = ({
  locale,
  currentRole,
  currentEmpId = '',
  currentUserDeptIds = [],
  currentUserDeptName = '',
  canViewAllSections,
  employees,
  attendanceLogs = [],
  leaveRequests = [],
  overtimeRecords = [],
  adjustments = [],
  onNavigate,
}) => {
  const isBn = locale === 'bn';
  const isEmployeeOnly = currentRole === 'employee';
  const isRestrictedToOwnSection = currentRole !== 'superAdmin' && !isEmployeeOnly && canViewAllSections === false;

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

  const [activeTab, setActiveTab] = useState<'overview' | 'trends' | 'findings'>(
    isEmployeeOnly ? 'trends' : 'overview'
  );
  const [period, setPeriod] = useState<PeriodKey>('7D');
  const [selectedSection, setSelectedSection] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedKpiDrill, setSelectedKpiDrill] = useState<'all' | 'late' | 'absent' | 'pending'>('all');

  const bdToday = useMemo(() => new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10), []);

  const { startDate, daysList } = useMemo(() => {
    const daysCount = period === '1D' ? 1 : period === '7D' ? 7 : period === '15D' ? 15 : 30;
    const list: string[] = [];
    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(Date.now() + 6 * 60 * 60 * 1000 - i * 86400000).toISOString().slice(0, 10);
      list.push(d);
    }
    return { startDate: list[0], daysList: list };
  }, [period]);

  // 1. Scope employees by Role & Section filter
  const scopedEmployees = useMemo(() => {
    let base = isEmployeeOnly ? employees.filter(e => e.empId === currentEmpId) : employees;
    if (isRestrictedToOwnSection) {
      if (allowedDeptTokens.length === 0) {
        base = base.filter(e => e.empId === currentEmpId || e.deviceCode === currentEmpId);
      } else {
        base = base.filter(e => {
          const match = isEntityInAllowedSections(
            {
              deptId: e.employment?.deptId,
              sectionId: e.employment?.sectionId,
              deptName: e.employment?.deptName,
              sectionName: e.employment?.sectionName,
            },
            allowedDeptTokens
          );
          return match || e.empId === currentEmpId || e.deviceCode === currentEmpId;
        });
      }
    } else if (selectedSection !== 'all') {
      const target = selectedSection.toLowerCase();
      base = base.filter(e => {
        const hay = [
          e.employment?.sectionId,
          e.employment?.sectionName,
          e.employment?.deptId,
          e.employment?.deptName,
        ]
          .filter(Boolean)
          .map(s => String(s).toLowerCase());
        return hay.some(v => v === target || v.includes(target));
      });
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      base = base.filter(e =>
        `${e.empId} ${e.deviceCode || ''} ${e.nameEn} ${e.nameBn} ${e.employment?.designationName || ''}`
          .toLowerCase()
          .includes(q)
      );
    }
    return base;
  }, [employees, isEmployeeOnly, isRestrictedToOwnSection, allowedDeptTokens, currentEmpId, selectedSection, searchQuery]);

  const scopedEmpIds = useMemo(() => {
    const set = new Set<string>();
    scopedEmployees.forEach(e => {
      set.add(e.empId);
      if (e.deviceCode) set.add(e.deviceCode);
    });
    return set;
  }, [scopedEmployees]);

  // 2. Unify daily punches within timeframe
  const unifiedPeriodLogs = useMemo(() => {
    const grouped = new Map<string, AttendanceRecord[]>();
    for (const log of attendanceLogs) {
      if (!log.dateKey || log.dateKey < startDate || log.dateKey > bdToday) continue;
      if (scopedEmployees.length > 0 && !scopedEmpIds.has(log.empId)) continue;
      const emp = scopedEmployees.find(e => e.empId === log.empId || e.deviceCode === log.empId);
      const resolvedId = emp?.empId || log.empId;
      const key = `${resolvedId}__${log.dateKey}`;
      const list = grouped.get(key) || [];
      list.push({ ...log, empId: resolvedId });
      grouped.set(key, list);
    }

    const out: AttendanceRecord[] = [];
    for (const list of grouped.values()) {
      const base = list[0];
      const times: Array<{ str: string; min: number }> = [];
      let maxWorked = 0;
      let maxOt = 0;
      let anyAdjusted = false;
      let status = base.status;

      for (const r of list) {
        const inM = toMin(r.inAt);
        if (r.inAt && inM !== null) times.push({ str: r.inAt, min: inM });
        const outM = toMin(r.outAt);
        if (r.outAt && outM !== null) times.push({ str: r.outAt, min: outM });
        if (r.workedMinutes > maxWorked) maxWorked = r.workedMinutes;
        if (r.otMinutes > maxOt) maxOt = r.otMinutes;
        if (r.adjusted) anyAdjusted = true;
        if (r.status === 'present' || r.inAt) status = 'present';
      }

      times.sort((a, b) => a.min - b.min);
      const earliest = times[0] || null;
      const latest = times.length > 1 && times[times.length - 1].min > earliest.min ? times[times.length - 1] : null;
      const matchedEmp = scopedEmployees.find(e => e.empId === base.empId);

      const resolvedShift = resolveEmployeeShiftForDate(
        matchedEmp?.schedule,
        base.dateKey,
        earliest?.str || base.inAt,
        (base.shiftId as any) || 'general'
      );

      const shiftStartM = toMin(resolvedShift.shiftStart) ?? 480;
      const shiftEndM = toMin(resolvedShift.shiftEnd) ?? 1020;
      const lateMinutes = !anyAdjusted && earliest && earliest.min > shiftStartM + resolvedShift.graceMinutes ? earliest.min - shiftStartM : 0;
      const otMinutes = Math.max(maxOt, latest && latest.min > shiftEndM ? latest.min - shiftEndM : 0, 0);
      const workedMinutes =
        earliest && latest
          ? Math.max(maxWorked, latest.min - earliest.min - (latest.min - earliest.min > 300 ? resolvedShift.breakMinutes : 0), 0)
          : maxWorked;

      out.push({
        ...base,
        inAt: earliest ? earliest.str : base.inAt,
        outAt: latest ? latest.str : base.outAt,
        lateMinutes,
        isLate: anyAdjusted ? false : lateMinutes > 0,
        otMinutes,
        workedMinutes,
        status,
        adjusted: anyAdjusted,
      });
    }
    return out;
  }, [attendanceLogs, startDate, bdToday, scopedEmployees, scopedEmpIds]);

  // 3. Core Executive KPIs (100% Real)
  const kpis = useMemo(() => {
    const totalStaff = scopedEmployees.length;
    const hoBankCount = scopedEmployees.filter(
      e => e.privateInfo?.salary?.salaryType !== 'Cash' && e.privateInfo?.salary?.salaryType !== 'daily'
    ).length;
    const cashCount = totalStaff - hoBankCount;

    const todayLogs = unifiedPeriodLogs.filter(l => l.dateKey === bdToday);
    const todayPresent = todayLogs.filter(l => l.status === 'present' || Boolean(l.inAt)).length;
    const todayLate = todayLogs.filter(l => l.isLate && !l.adjusted).length;
    const todayAttendanceRate = totalStaff > 0 ? Math.round((todayPresent / totalStaff) * 1000) / 10 : 0;

    const periodPresent = unifiedPeriodLogs.filter(l => l.status === 'present' || Boolean(l.inAt)).length;
    const periodLate = unifiedPeriodLogs.filter(l => l.isLate && !l.adjusted).length;
    const periodOtMinutes = unifiedPeriodLogs.reduce((acc, l) => acc + (l.otMinutes || 0), 0);
    const periodOtHours = Math.round((periodOtMinutes / 60) * 10) / 10;

    const pendingLeaves = leaveRequests.filter(r => r.status === 'pending' || r.status === 'processing').length;
    const pendingAdj = adjustments.filter(a => a.status === 'pending').length;
    const pendingOt = overtimeRecords.filter(o => o.status === 'pending').length;

    return {
      totalStaff,
      hoBankCount,
      cashCount,
      todayPresent,
      todayLate,
      todayAbsent: Math.max(0, totalStaff - todayPresent),
      todayAttendanceRate,
      periodPresent,
      periodLate,
      periodOtHours,
      pendingLeaves,
      pendingAdj,
      pendingOt,
      totalPendingActions: pendingLeaves + pendingAdj + pendingOt,
    };
  }, [scopedEmployees, unifiedPeriodLogs, bdToday, leaveRequests, adjustments, overtimeRecords]);

  // 4. Daily Trend Data (Real day-by-day across daysList)
  const dailyTrend = useMemo(() => {
    return daysList.map(dateKey => {
      const logs = unifiedPeriodLogs.filter(l => l.dateKey === dateKey);
      const present = logs.filter(l => l.status === 'present' || Boolean(l.inAt)).length;
      const late = logs.filter(l => l.isLate && !l.adjusted).length;
      const onTime = Math.max(0, present - late);
      const rate = scopedEmployees.length > 0 ? Math.round((present / scopedEmployees.length) * 100) : 0;
      return { dateKey, label: dateKey.slice(5), present, late, onTime, rate };
    });
  }, [daysList, unifiedPeriodLogs, scopedEmployees.length]);

  // 5. Real Arrival Time Histogram
  const arrivalBins = useMemo(() => {
    const bins = [
      { label: '< 07:45', count: 0, color: '#10B981' },
      { label: '07:45–08:00', count: 0, color: '#22C55E' },
      { label: '08:01–08:10', count: 0, color: '#84CC16' },
      { label: '08:11–08:30', count: 0, color: '#F59E0B' },
      { label: '08:30+', count: 0, color: '#EC1C24' },
    ];
    for (const l of unifiedPeriodLogs) {
      const m = toMin(l.inAt);
      if (m === null) continue;
      if (m < 465) bins[0].count++;
      else if (m <= 480) bins[1].count++;
      else if (m <= 490) bins[2].count++;
      else if (m <= 510) bins[3].count++;
      else bins[4].count++;
    }
    const maxCount = Math.max(1, ...bins.map(b => b.count));
    return bins.map(b => ({ ...b, pct: Math.round((b.count / maxCount) * 100) }));
  }, [unifiedPeriodLogs]);

  // 6. Section-Wise Workforce Health (Real sections)
  const sectionHealth = useMemo(() => {
    const map = new Map<string, { name: string; total: number; todayPresent: number; periodLate: number }>();
    const todayPresentSet = new Set(
      unifiedPeriodLogs.filter(l => l.dateKey === bdToday && (l.status === 'present' || l.inAt)).map(l => l.empId)
    );
    const lateCountMap = new Map<string, number>();
    unifiedPeriodLogs
      .filter(l => l.isLate && !l.adjusted)
      .forEach(l => lateCountMap.set(l.empId, (lateCountMap.get(l.empId) || 0) + 1));

    for (const emp of employees) {
      const sec = emp.employment?.sectionName || emp.employment?.deptName || 'Common';
      const cur = map.get(sec) || { name: sec, total: 0, todayPresent: 0, periodLate: 0 };
      cur.total++;
      if (todayPresentSet.has(emp.empId)) cur.todayPresent++;
      cur.periodLate += lateCountMap.get(emp.empId) || 0;
      map.set(sec, cur);
    }

    return Array.from(map.values())
      .map(s => ({
        ...s,
        rate: s.total > 0 ? Math.round((s.todayPresent / s.total) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }, [employees, unifiedPeriodLogs, bdToday]);

  // 7. Actionable HR Findings (Real Auto-Detected Latecomers & Absentees)
  const hrFindings = useMemo(() => {
    const lateMap = new Map<string, { emp: Employee; lateDays: number; totalLateMin: number }>();
    const presentDaysMap = new Map<string, number>();

    for (const l of unifiedPeriodLogs) {
      if (l.status === 'present' || l.inAt) {
        presentDaysMap.set(l.empId, (presentDaysMap.get(l.empId) || 0) + 1);
      }
      if (l.isLate && !l.adjusted) {
        const emp = scopedEmployees.find(e => e.empId === l.empId);
        if (emp) {
          const cur = lateMap.get(emp.empId) || { emp, lateDays: 0, totalLateMin: 0 };
          cur.lateDays++;
          cur.totalLateMin += l.lateMinutes || 0;
          lateMap.set(emp.empId, cur);
        }
      }
    }

    const frequentLate = Array.from(lateMap.values())
      .sort((a, b) => b.lateDays - a.lateDays || b.totalLateMin - a.totalLateMin)
      .slice(0, 15);

    const todayPresentSet = new Set(
      unifiedPeriodLogs.filter(l => l.dateKey === bdToday && (l.status === 'present' || l.inAt)).map(l => l.empId)
    );
    const todayAbsentSample = scopedEmployees
      .filter(e => !todayPresentSet.has(e.empId))
      .slice(0, 20);

    return { frequentLate, todayAbsentSample };
  }, [unifiedPeriodLogs, scopedEmployees, bdToday]);

  const fmt = (n: number | string) => formatLocalizedNumber(n, locale);

  return (
    <div className="bg-[#0B0B0D] text-white rounded-3xl p-5 sm:p-6 border border-white/10 shadow-2xl space-y-6">
      {/* Minimalist Executive Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-[11px] uppercase font-bold tracking-widest text-white/50">
              {isBn ? 'লাইভ এইচআর ইন্টেলিজেন্স' : 'LIVE HR EXECUTIVE ANALYTICS'}
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
            {isBn ? 'কার্যনির্বাহী বিশ্লেষণ ও কর্মী স্বাস্থ্য' : 'Workforce Health & Executive Insights'}
          </h2>
        </div>

        {/* Minimalist Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 bg-white/5 border border-white/10 rounded-xl text-xs">
            {(['1D', '7D', '15D', '30D'] as PeriodKey[]).map(p => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer ${
                  period === p ? 'bg-[#EC1C24] text-white shadow-sm' : 'text-white/60 hover:text-white'
                }`}
              >
                {p === '1D' ? (isBn ? 'আজ' : 'Today') : p}
              </button>
            ))}
          </div>

          {!isEmployeeOnly && (
            isRestrictedToOwnSection ? (
              <div className="bg-amber-500/15 border border-amber-500/30 text-amber-300 rounded-xl px-3 py-1.5 text-xs font-bold flex items-center gap-1.5">
                <span>🔒 {currentUserDeptName || (isBn ? 'নিজ সেকশন' : 'Own Section')}</span>
                <span className="text-[9px] bg-amber-500/25 px-1.5 py-0.5 rounded text-amber-200 font-extrabold">
                  {isBn ? 'শুধু নিজ সেকশন' : 'Own Only'}
                </span>
              </div>
            ) : (
              <select
                value={selectedSection}
                onChange={e => setSelectedSection(e.target.value)}
                className="bg-white/5 border border-white/10 text-white rounded-xl px-3 py-1.5 text-xs font-semibold focus:outline-none"
              >
                <option value="all" className="bg-[#141417]">
                  {isBn ? 'সকল সেকশন' : 'All Sections'}
                </option>
                {CHARU_FACTORY_SECTIONS.map(sec => (
                  <option key={sec.id} value={sec.nameEn} className="bg-[#141417]">
                    {sec.nameEn}
                  </option>
                ))}
              </select>
            )
          )}

          {!isRestrictedToOwnSection && selectedSection !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedSection('all')}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white/80 cursor-pointer"
              title="Reset"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
        {[
          { id: 'overview', labelBn: 'কার্যনির্বাহী সারসংক্ষেপ', labelEn: 'Executive Overview' },
          { id: 'trends', labelBn: 'উপস্থিতি ও আগমন প্রবণতা', labelEn: 'Attendance & Arrival Trends' },
          {
            id: 'findings',
            labelBn: `এইচআর ফাইন্ডিংস ও অ্যাকশন (${toBanglaDigits(kpis.totalPendingActions + hrFindings.frequentLate.length)})`,
            labelEn: `HR Findings (${kpis.totalPendingActions + hrFindings.frequentLate.length})`,
          },
        ].map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as any)}
            className={`px-4 py-2 rounded-xl transition cursor-pointer ${
              activeTab === t.id
                ? 'bg-white text-[#0B0B0D] font-extrabold'
                : 'bg-white/5 text-white/65 hover:text-white border border-white/10'
            }`}
          >
            {isBn ? t.labelBn : t.labelEn}
          </button>
        ))}
      </div>

      {/* Interactive KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setSelectedKpiDrill('all')}
          className={`text-left p-4 rounded-2xl border transition cursor-pointer ${
            selectedKpiDrill === 'all'
              ? 'bg-white/10 border-white/30'
              : 'bg-white/5 border-white/10 hover:bg-white/10'
          }`}
        >
          <div className="flex items-center justify-between text-white/60 text-[11px] font-bold">
            <span>{isBn ? 'মোট জনবল' : 'Total Workforce'}</span>
            <Users className="w-4 h-4 text-white/50" />
          </div>
          <div className="text-2xl font-black mt-1.5">{fmt(kpis.totalStaff)}</div>
          <div className="text-[10px] text-white/55 mt-1 flex items-center gap-2">
            <span>HO: {fmt(kpis.hoBankCount)}</span>
            <span>·</span>
            <span>Cash: {fmt(kpis.cashCount)}</span>
          </div>
        </button>

        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25">
          <div className="flex items-center justify-between text-emerald-300 text-[11px] font-bold">
            <span>{isBn ? 'আজকের উপস্থিতি' : 'Today Present'}</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-white mt-1.5">
            {fmt(kpis.todayPresent)}{' '}
            <span className="text-xs font-bold text-emerald-400">({fmt(kpis.todayAttendanceRate)}%)</span>
          </div>
          <div className="text-[10px] text-emerald-200/70 mt-1">
            {isBn ? `অনুপস্থিত: ${fmt(kpis.todayAbsent)} জন` : `Absent: ${kpis.todayAbsent}`}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setSelectedKpiDrill('late');
            setActiveTab('findings');
          }}
          className="text-left p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 hover:bg-amber-500/15 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-amber-300 text-[11px] font-bold">
            <span>{isBn ? `দেরি (${period})` : `Late (${period})`}</span>
            <Clock className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-black text-white mt-1.5">{fmt(kpis.periodLate)}</div>
          <div className="text-[10px] text-amber-200/70 mt-1 flex items-center gap-1">
            <span>{isBn ? `আজ: ${fmt(kpis.todayLate)} জন` : `Today: ${kpis.todayLate}`}</span>
            <ArrowUpRight className="w-3 h-3" />
          </div>
        </button>

        <div className="p-4 rounded-2xl bg-sky-500/10 border border-sky-500/25">
          <div className="flex items-center justify-between text-sky-300 text-[11px] font-bold">
            <span>{isBn ? `মোট ওভারটাইম (${period})` : `Overtime (${period})`}</span>
            <Award className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-2xl font-black text-white mt-1.5">
            {fmt(kpis.periodOtHours)} <span className="text-xs font-bold text-sky-300">hrs</span>
          </div>
          <div className="text-[10px] text-sky-200/70 mt-1">
            {isBn ? `মোট পাঞ্চ: ${fmt(kpis.periodPresent)}` : `Total punches: ${kpis.periodPresent}`}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setSelectedKpiDrill('pending');
            setActiveTab('findings');
          }}
          className="text-left p-4 rounded-2xl bg-[#EC1C24]/15 border border-[#EC1C24]/35 hover:bg-[#EC1C24]/25 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-rose-300 text-[11px] font-bold">
            <span>{isBn ? 'বকেয়া অনুমোদন' : 'Pending Approvals'}</span>
            <AlertTriangle className="w-4 h-4 text-[#EC1C24]" />
          </div>
          <div className="text-2xl font-black text-white mt-1.5">{fmt(kpis.totalPendingActions)}</div>
          <div className="text-[10px] text-rose-200/80 mt-1">
            {isBn
              ? `ছুটি ${fmt(kpis.pendingLeaves)} · লেট ${fmt(kpis.pendingAdj)} · OT ${fmt(kpis.pendingOt)}`
              : `Leave ${kpis.pendingLeaves} · Adj ${kpis.pendingAdj} · OT ${kpis.pendingOt}`}
          </div>
        </button>
      </div>

      {/* TAB 1: EXECUTIVE OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Daily Attendance Bar Trend */}
          <div className="lg:col-span-2 bg-white/5 border border-white/10 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                  <span>{isBn ? `দৈনিক উপস্থিতির প্রবণতা (${period})` : `Daily Turnout Trend (${period})`}</span>
                </h4>
                <p className="text-[11px] text-white/50">
                  {isBn ? 'রিয়েল বায়োমেট্রিক পাঞ্চ অনুযায়ী প্রতিদিন উপস্থিত ও লেট' : 'Real daily present & late counts'}
                </p>
              </div>
            </div>

            <div className="h-44 flex items-end gap-1.5 pt-4">
              {dailyTrend.map(d => (
                <div
                  key={d.dateKey}
                  className="flex-1 flex flex-col items-center gap-1 group"
                  title={`${d.dateKey}: ${d.present} Present (${d.late} Late) — ${d.rate}%`}
                >
                  <span className="text-[9px] font-bold text-white/60 opacity-0 group-hover:opacity-100 transition">
                    {d.present}
                  </span>
                  <div className="w-full bg-white/5 rounded-t-lg h-32 flex flex-col justify-end overflow-hidden border border-white/5">
                    {d.late > 0 && (
                      <div
                        className="w-full bg-amber-400 transition-all"
                        style={{
                          height: `${Math.min(100, Math.round((d.late / Math.max(1, kpis.totalStaff)) * 100))}%`,
                        }}
                      />
                    )}
                    <div
                      className="w-full bg-emerald-500 transition-all"
                      style={{
                        height: `${Math.min(100, Math.round((d.onTime / Math.max(1, kpis.totalStaff)) * 100))}%`,
                      }}
                    />
                  </div>
                  <span className="text-[9px] text-white/50 font-mono truncate max-w-full">{d.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Section-Wise Turnout Health (Clickable) */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#EC1C24]" />
                <span>{isBn ? 'সেকশনভিত্তিক উপস্থিতি' : 'Section Health'}</span>
              </h4>
              <span className="text-[10px] text-white/50">{isBn ? 'ক্লিক করে ফিল্টার করুন' : 'Click to filter'}</span>
            </div>

            <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
              {sectionHealth.map(sec => (
                <button
                  key={sec.name}
                  type="button"
                  onClick={() => setSelectedSection(prev => (prev === sec.name ? 'all' : sec.name))}
                  className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer ${
                    selectedSection.toLowerCase() === sec.name.toLowerCase()
                      ? 'bg-[#EC1C24]/20 border-[#EC1C24]'
                      : 'bg-white/5 border-white/5 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="truncate">{sec.name}</span>
                    <span className="text-emerald-400 font-mono">
                      {fmt(sec.todayPresent)}/{fmt(sec.total)} ({fmt(sec.rate)}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden mt-1.5">
                    <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${sec.rate}%` }} />
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ATTENDANCE & ARRIVAL TRENDS */}
      {activeTab === 'trends' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Real Arrival Time Histogram */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-4">
            <div>
              <h4 className="text-sm font-extrabold text-white">
                {isBn ? `প্রবেশ সময়ের বিন্যাস (${period})` : `Arrival Time Distribution (${period})`}
              </h4>
              <p className="text-[11px] text-white/50">
                {isBn ? 'সকাল ০৮:০০ শিফট ও ১০ মিনিট গ্রেস অনুযায়ী রিয়েল পাঞ্চ' : 'Real punch-in buckets vs 08:00 shift'}
              </p>
            </div>
            <div className="space-y-3">
              {arrivalBins.map(bin => (
                <div key={bin.label} className="space-y-1 text-xs">
                  <div className="flex justify-between font-bold">
                    <span className="text-white/80 font-mono">{bin.label}</span>
                    <span className="text-white font-mono">{fmt(bin.count)}</span>
                  </div>
                  <div className="w-full h-2.5 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${bin.pct}%`, backgroundColor: bin.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Payroll & Roster Readiness */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-4">
            <h4 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Wallet className="w-4 h-4 text-amber-400" />
              <span>{isBn ? 'পে-রোল (HO Bank বনাম Cash) ও ডেটা স্ট্যাটাস' : 'Payroll & System Readiness'}</span>
            </h4>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                <div className="text-white/60">HO (Bank Account)</div>
                <div className="text-xl font-black text-amber-300 mt-1">{fmt(kpis.hoBankCount)}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                <div className="text-white/60">Cash Salary</div>
                <div className="text-xl font-black text-rose-300 mt-1">{fmt(kpis.cashCount)}</div>
              </div>
            </div>
            {onNavigate && (
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('attendance')}
                  className="px-3.5 py-2 rounded-xl bg-[#15803D] text-white text-xs font-bold cursor-pointer"
                >
                  {isBn ? 'এক্সেল হাজিরা ডেটাবেস দেখুন →' : 'Open Excel Attendance DB →'}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('schedules')}
                  className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                >
                  {isBn ? 'রোস্টার ও শিফট →' : 'Open Roster →'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ACTIONABLE HR FINDINGS & QUEUE */}
      {activeTab === 'findings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Frequent Latecomers */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-amber-300">
                {isBn ? `সর্বোচ্চ দেরিতে আগমন (${period})` : `Frequent Latecomers (${period})`}
              </h4>
              <span className="text-[11px] text-white/50">{fmt(hrFindings.frequentLate.length)}</span>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-white/10 text-xs">
              {hrFindings.frequentLate.length === 0 ? (
                <div className="py-6 text-center text-white/50">
                  {isBn ? 'এই সময়ে কোনো লেট পাওয়া যায়নি' : 'No late check-ins in this period'}
                </div>
              ) : (
                hrFindings.frequentLate.map(item => (
                  <div key={item.emp.empId} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-white">
                        #{item.emp.empId} — {isBn ? item.emp.nameBn || item.emp.nameEn : item.emp.nameEn}
                      </div>
                      <div className="text-[10px] text-white/50">
                        {item.emp.employment?.sectionName || item.emp.employment?.deptName}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-extrabold">
                        {fmt(item.lateDays)} {isBn ? 'দিন' : 'days'} ({fmt(item.totalLateMin)}m)
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Pending Approvals & Absent Snapshot */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-4">
            <h4 className="text-sm font-extrabold text-rose-300">
              {isBn ? 'দ্রুত এইচআর অ্যাকশন ও আজকের অনুপস্থিতি' : 'HR Pending Actions & Today Absences'}
            </h4>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <button
                type="button"
                onClick={() => onNavigate?.('leaves')}
                className="p-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-left cursor-pointer"
              >
                <div className="text-white/60 text-[10px]">{isBn ? 'বকেয়া ছুটি' : 'Leaves'}</div>
                <div className="text-lg font-black text-white mt-0.5">{fmt(kpis.pendingLeaves)}</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('attendance')}
                className="p-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-left cursor-pointer"
              >
                <div className="text-white/60 text-[10px]">{isBn ? 'লেট সংশোধন' : 'Adjustments'}</div>
                <div className="text-lg font-black text-white mt-0.5">{fmt(kpis.pendingAdj)}</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('overtime')}
                className="p-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-left cursor-pointer"
              >
                <div className="text-white/60 text-[10px]">{isBn ? 'ওভারটাইম' : 'OT'}</div>
                <div className="text-lg font-black text-white mt-0.5">{fmt(kpis.pendingOt)}</div>
              </button>
            </div>

            <div className="max-h-44 overflow-y-auto divide-y divide-white/10 text-xs">
              {hrFindings.todayAbsentSample.map(emp => (
                <div key={emp.empId} className="py-2 flex items-center justify-between">
                  <span className="font-semibold text-white/90">
                    #{emp.empId} — {isBn ? emp.nameBn || emp.nameEn : emp.nameEn}
                  </span>
                  <span className="text-[10px] text-white/50">
                    {emp.employment?.sectionName || emp.employment?.deptName}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
