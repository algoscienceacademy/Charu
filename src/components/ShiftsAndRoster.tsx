/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Charu HCM — Shifts Master, ID/Section Weekly-Off Control, Monthly Roster Upload & Manual Shift Swap
 * Supports:
 * - Role-based scoping: Admin (All Sections) vs HOD (Own Section Only)
 * - Fast ID + Section search across 1,400+ employees
 * - Monthly Excel/CSV Duty Roster Upload (A, B, N, G, D/O codes) with Month & Section confirmation
 * - Manual Roster Update & Emergency Shift Swap (replacement employee + reason)
 */

import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Clock,
  Calendar,
  Search,
  Upload,
  FileSpreadsheet,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Download,
  ArrowLeftRight,
  ShieldAlert,
  Lock,
} from 'lucide-react';
import { Employee, Holiday, Locale, Role, Shift, DayOffRequest } from '../types';
import { CHARU_FACTORY_SECTIONS, resolveOfficialSection, isEntityInAllowedSections } from '../data/charuSectionsData';
import { formatLocalizedDate, toBanglaDigits } from '../data/translations';
import { upsertCustomShiftOverride } from '../services/supabaseService';

type RosterCode = 'A' | 'B' | 'N' | 'G' | 'D/O';

interface ParsedRosterRow {
  slNo: string;
  excelId: string;
  name: string;
  designation: string;
  matchedEmp: Employee | null;
  dayCodes: Record<number, RosterCode>;
  counts: Record<RosterCode, number>;
}

interface ShiftsAndRosterProps {
  shifts: Shift[];
  holidays: Holiday[];
  employees: Employee[];
  currentRole: Role;
  currentEmpId?: string;
  currentUserDeptIds?: string[];
  currentUserDeptName?: string;
  locale: Locale;
  canUploadRoster?: boolean;
  canManualUpdateRoster?: boolean;
  onUpdateWeeklyOff: (empId: string, weekday: number) => void;
  onBulkUpdateEmployees?: (updatedEmps: Employee[]) => void;
  onUpdateEmployeeSchedule?: (updatedEmp: Employee) => void;
}

function normalizeRosterCode(raw: unknown): RosterCode | null {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return null;
  if (s === 'D/O' || s === 'DO' || s === 'OFF' || s === 'W/O') return 'D/O';
  if (s === 'A' || s === 'SHIFT A') return 'A';
  if (s === 'B' || s === 'SHIFT B') return 'B';
  if (s === 'N' || s === 'NIGHT') return 'N';
  if (s === 'G' || s === 'GEN' || s === 'GENERAL') return 'G';
  return null;
}

export const ShiftsAndRoster: React.FC<ShiftsAndRosterProps> = ({
  shifts,
  holidays,
  employees,
  currentRole,
  currentEmpId = '',
  currentUserDeptIds = [],
  currentUserDeptName = '',
  locale,
  canUploadRoster = true,
  canManualUpdateRoster = true,
  onUpdateWeeklyOff,
  onBulkUpdateEmployees,
  onUpdateEmployeeSchedule,
}) => {
  const isAdmin = ['superAdmin', 'hrManager', 'hrExecutive', 'accounts'].includes(currentRole);
  const isPM = currentRole === 'productionManager';
  const isGM = currentRole === 'gm';
  const isHod = ['hod', 'supervisor'].includes(currentRole);
  const isEmployeeOnly = !isAdmin && !isPM && !isGM && !isHod;
  const canDirectlyUpdateDayOff = isAdmin || isHod;

  const bdToday = useMemo(() => new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10), []);
  const [tab, setTab] = useState<'weeklyOff' | 'rosterUpload' | 'manualSwap' | 'shiftsHolidays'>('weeklyOff');

  // HOD section tokens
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

  // Scope employees: Admin = All, HOD = Own Section Only
  const scopedEmployees = useMemo(() => {
    if (isAdmin) return employees;
    if (isHod) {
      if (hodAllowedTokens.length === 0) {
        return employees.filter(e => e.empId === currentEmpId);
      }
      return employees.filter(e => {
        const match = isEntityInAllowedSections(
          {
            deptId: e.employment?.deptId,
            sectionId: e.employment?.sectionId,
            deptName: e.employment?.deptName,
            sectionName: e.employment?.sectionName,
          },
          hodAllowedTokens
        );
        return match || e.empId === currentEmpId;
      });
    }
    return [];
  }, [employees, isAdmin, isHod, hodAllowedTokens, currentEmpId]);

  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  // Tab 1: ID + Section Search for Weekly Off & Date-Wise Roster Summary
  const [searchQuery, setSearchQuery] = useState('');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [selectedRosterEmpId, setSelectedRosterEmpId] = useState<string>('');
  const [rosterFromDate, setRosterFromDate] = useState<string>(`${bdToday.slice(0, 7)}-01`);
  const [rosterToDate, setRosterToDate] = useState<string>(bdToday);

  // Day-Off Application System (HOD -> PM -> HR)
  const [dayOffRequests, setDayOffRequests] = useState<DayOffRequest[]>(() => {
    try {
      const saved = localStorage.getItem('charu_dayoff_requests_v1');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const saveDayOffRequests = (updated: DayOffRequest[]) => {
    setDayOffRequests(updated);
    try {
      localStorage.setItem('charu_dayoff_requests_v1', JSON.stringify(updated));
    } catch (e) {
      console.error(e);
    }
  };

  const [showHodDayOffModal, setShowHodDayOffModal] = useState(false);
  const [hodReqWeekday, setHodReqWeekday] = useState<number>(5);
  const [hodReqReason, setHodReqReason] = useState<string>('');

  const pendingDayOffRequests = useMemo(() => {
    return dayOffRequests.filter(req => {
      if (req.status !== 'pending') return false;
      if (currentRole === 'superAdmin') return true;
      const step = req.chain.find(s => s.level === req.currentLevel);
      if (!step) return false;
      if (isPM && step.role === 'productionManager') return true;
      if (isAdmin && step.role === 'hrManager') return true;
      return false;
    });
  }, [dayOffRequests, currentRole, isPM, isAdmin]);

  const handleApplyHodDayOff = (e: React.FormEvent) => {
    e.preventDefault();
    const selfEmp = employees.find(e => e.empId === currentEmpId);
    const newReq: DayOffRequest = {
      id: `do-req-${Date.now()}`,
      empId: currentEmpId,
      empName: selfEmp ? selfEmp.nameEn : `HOD #${currentEmpId}`,
      deptId: selfEmp?.employment?.deptId || 'hod',
      currentWeekday: selfEmp?.schedule?.weeklyOff?.weekday ?? 5,
      requestedWeekday: hodReqWeekday,
      reason: hodReqReason.trim() || 'HOD Weekly-Off Update Request',
      applicantRole: currentRole,
      chain: [
        { level: 1, role: 'productionManager', status: 'pending' },
        { level: 2, role: 'hrManager', status: 'pending' },
      ],
      currentLevel: 1,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    saveDayOffRequests([newReq, ...dayOffRequests]);
    setShowHodDayOffModal(false);
    setHodReqReason('');
    alert(locale === 'bn' ? 'এইচওডি ডে-অফ পরিবর্তনের আবেদন প্রোডাকশন ম্যানেজারের কাছে জমা হয়েছে।' : 'HOD Day-Off change submitted to Production Manager.');
  };

  const handleDecideDayOffRequest = (reqId: string, decision: 'approved' | 'rejected') => {
    const updated = dayOffRequests.map(r => {
      if (r.id !== reqId) return r;
      const updatedChain = r.chain.map(s => {
        if (s.level === r.currentLevel) {
          return { ...s, status: decision, at: new Date().toISOString() };
        }
        return s;
      });
      const maxLvl = Math.max(...r.chain.map(s => s.level), 1);
      const isFinal = r.currentLevel >= maxLvl || decision === 'rejected';
      const newStatus = decision === 'rejected' ? 'rejected' : isFinal ? 'approved' : 'pending';
      const nextLvl = isFinal ? r.currentLevel : r.currentLevel + 1;

      if (isFinal && decision === 'approved') {
        onUpdateWeeklyOff(r.empId, r.requestedWeekday);
      }

      return {
        ...r,
        chain: updatedChain,
        currentLevel: nextLvl,
        status: newStatus as any,
      };
    });
    saveDayOffRequests(updated);
  };

  const filteredWeeklyEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const targetSecObj = sectionFilter !== 'all' ? resolveOfficialSection(sectionFilter) : null;
    return scopedEmployees.filter(emp => {
      if (targetSecObj) {
        const empSec = resolveOfficialSection(
          emp.employment?.sectionName || emp.employment?.sectionId || emp.employment?.deptName || emp.employment?.deptId || ''
        );
        const matchesSection =
          empSec.id === targetSecObj.id ||
          empSec.nameEn.toLowerCase() === targetSecObj.nameEn.toLowerCase() ||
          emp.employment?.sectionId === targetSecObj.id ||
          (targetSecObj.aliases || []).some(
            alias =>
              alias === emp.employment?.sectionName?.toLowerCase() ||
              alias === emp.employment?.deptName?.toLowerCase() ||
              alias === emp.employment?.sectionId?.toLowerCase()
          );
        if (!matchesSection) return false;
      }
      if (q) {
        const hay = `${emp.empId} ${emp.deviceCode || ''} ${emp.nameEn} ${emp.nameBn} ${
          emp.employment?.sectionName || ''
        } ${emp.employment?.designationName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedEmployees, sectionFilter, searchQuery]);

  // Tab 2: Monthly Roster Upload state
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [uploadMonth, setUploadMonth] = useState<string>(bdToday.slice(0, 7));
  const [uploadSection, setUploadSection] = useState<string>(() => {
    if (isHod && hodAllowedTokens[0]) return hodAllowedTokens[0];
    return 'Laboratory';
  });
  const [uploadFileName, setUploadFileName] = useState<string>('');
  const [parsedRoster, setParsedRoster] = useState<ParsedRosterRow[]>([]);
  const [uploadConfirmed, setUploadConfirmed] = useState<boolean>(false);
  const [uploadStatusMsg, setUploadStatusMsg] = useState<string | null>(null);

  const handleDownloadSampleTemplate = () => {
    const daysInMon = new Date(
      Date.UTC(Number(uploadMonth.slice(0, 4)) || 2026, Number(uploadMonth.slice(5, 7)) || 11, 0)
    ).getUTCDate();
    const dayNums = Array.from({ length: daysInMon }, (_, i) => i + 1);
    const aoa: Array<Array<string | number>> = [
      ['Charu Ceramic Industries Ltd.'],
      [`${uploadSection} section Duty roster month of ${uploadMonth}`],
      ['SL/No.', 'ID', 'Name', 'Designation', ...dayNums],
    ];
    scopedEmployees.slice(0, 25).forEach((emp, idx) => {
      aoa.push([
        idx + 1,
        emp.empId,
        emp.nameEn,
        emp.employment?.designationName || 'Operator',
        ...dayNums.map(d => {
          const dt = `${uploadMonth}-${String(d).padStart(2, '0')}`;
          const dow = new Date(`${dt}T00:00:00Z`).getUTCDay();
          return dow === (emp.schedule?.weeklyOff?.weekday ?? 5) ? 'D/O' : 'G';
        }),
      ]);
    });
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Roster');
    XLSX.writeFile(wb, `Roster_Template_${uploadSection}_${uploadMonth}.xlsx`);
  };

  const handleRosterFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadFileName(file.name);
    setUploadStatusMsg(null);
    setUploadConfirmed(false);

    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });

    // Find day header row (has 1, 2, 3...) and column header row (SL/No., Name, Designation)
    let dayRowIdx = -1;
    let colHeaderIdx = -1;
    for (let i = 0; i < Math.min(8, aoa.length); i++) {
      const nums = aoa[i].filter(c => Number(c) >= 1 && Number(c) <= 31).length;
      if (nums >= 15) dayRowIdx = i;
      const low = aoa[i].map(c => String(c || '').trim().toLowerCase());
      if (low.some(c => c === 'name' || c.includes('name of employee'))) colHeaderIdx = i;
    }

    if (dayRowIdx === -1 && colHeaderIdx === -1) {
      alert(locale === 'bn' ? 'সঠিক রোস্টার ফরম্যাট পাওয়া যায়নি।' : 'Could not detect roster day columns (1..31).');
      return;
    }

    const dayRow = aoa[dayRowIdx >= 0 ? dayRowIdx : colHeaderIdx];
    const headerRow = aoa[colHeaderIdx >= 0 ? colHeaderIdx : dayRowIdx].map(c =>
      String(c || '').trim().toLowerCase()
    );

    const colSl = headerRow.findIndex(h => h.includes('sl'));
    const colId = headerRow.findIndex(h => h === 'id' || h === 'emp id' || h === 'employee id');
    const colName = headerRow.findIndex(h => h === 'name' || h.includes('name of employee'));
    const colDesig = headerRow.findIndex(h => h.includes('designation'));

    const dayColMap: Array<{ colIdx: number; dayNum: number }> = [];
    dayRow.forEach((cell, idx) => {
      const n = Number(String(cell || '').trim());
      if (Number.isInteger(n) && n >= 1 && n <= 31) {
        dayColMap.push({ colIdx: idx, dayNum: n });
      }
    });

    const dataStartIdx = Math.max(dayRowIdx, colHeaderIdx) + 1;
    const result: ParsedRosterRow[] = [];

    for (let r = dataStartIdx; r < aoa.length; r++) {
      const row = aoa[r];
      const rawName = String(colName >= 0 ? row[colName] : row[1] || '').trim();
      const rawId = colId >= 0 ? String(row[colId] || '').trim() : '';
      if (!rawName && !rawId) continue;
      if (rawName.toLowerCase().includes('total')) continue;

      const dayCodes: Record<number, RosterCode> = {};
      const counts: Record<RosterCode, number> = { A: 0, B: 0, N: 0, G: 0, 'D/O': 0 };
      for (const { colIdx, dayNum } of dayColMap) {
        const code = normalizeRosterCode(row[colIdx]);
        if (code) {
          dayCodes[dayNum] = code;
          counts[code]++;
        }
      }

      // Match employee by ID first, then by Name within scopedEmployees
      let matchedEmp: Employee | null = null;
      if (rawId) {
        matchedEmp =
          scopedEmployees.find(
            emp =>
              String(emp.empId).trim().toLowerCase() === rawId.toLowerCase() ||
              String(emp.deviceCode || '').trim().toLowerCase() === rawId.toLowerCase()
          ) || null;
      }
      if (!matchedEmp && rawName) {
        const normName = rawName.toLowerCase().replace(/\s+/g, ' ');
        matchedEmp =
          scopedEmployees.find(
            emp =>
              (emp.nameEn || '').trim().toLowerCase().replace(/\s+/g, ' ') === normName ||
              (emp.nameBn || '').trim().toLowerCase().replace(/\s+/g, ' ') === normName
          ) || null;
      }

      result.push({
        slNo: colSl >= 0 ? String(row[colSl] || '').trim() : String(result.length + 1),
        excelId: rawId,
        name: rawName,
        designation: colDesig >= 0 ? String(row[colDesig] || '').trim() : '',
        matchedEmp,
        dayCodes,
        counts,
      });
    }

    setParsedRoster(result);
  };

  const handleConfirmApplyRoster = () => {
    if (!uploadConfirmed) {
      alert(
        locale === 'bn'
          ? 'দয়া করে মাস এবং সেকশন নিশ্চিত করতে চেকবক্সে টিক দিন।'
          : 'Please check the confirmation box for Month and Section before updating.'
      );
      return;
    }

    const updatedEmployees: Employee[] = [];
    for (const row of parsedRoster) {
      if (!row.matchedEmp) continue;
      const emp = row.matchedEmp;
      const existingRoster = { ...(emp.schedule?.dailyRoster || {}) };
      const existingCustomOffs = new Set(
        (emp.schedule?.weeklyOff?.customDates || []).filter(d => !d.startsWith(uploadMonth))
      );

      const dayOffWeekdays: number[] = [];
      Object.entries(row.dayCodes).forEach(([dayStr, code]) => {
        const dateKey = `${uploadMonth}-${String(dayStr).padStart(2, '0')}`;
        existingRoster[dateKey] = code;
        if (code === 'D/O') {
          existingCustomOffs.add(dateKey);
          const dow = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
          if (!isNaN(dow)) dayOffWeekdays.push(dow);
        } else {
          existingCustomOffs.delete(dateKey);
        }
      });

      // Compute dominant weekly-off weekday from uploaded D/O days (e.g. Monday=1 for Ramjan Ali)
      let resolvedWeekday = emp.schedule?.weeklyOff?.weekday ?? 5;
      if (dayOffWeekdays.length > 0) {
        const freq = new Map<number, number>();
        dayOffWeekdays.forEach(d => freq.set(d, (freq.get(d) || 0) + 1));
        let bestDay = resolvedWeekday;
        let bestCount = -1;
        for (const [d, c] of freq.entries()) {
          if (c > bestCount) {
            bestCount = c;
            bestDay = d;
          }
        }
        resolvedWeekday = bestDay;
      }

      updatedEmployees.push({
        ...emp,
        schedule: {
          ...emp.schedule,
          weeklyOff: {
            mode: dayOffWeekdays.length > 0 ? 'custom' : emp.schedule?.weeklyOff?.mode || 'weekday',
            weekday: resolvedWeekday,
            customDates: Array.from(existingCustomOffs).sort(),
          },
          dailyRoster: existingRoster,
          weeklyOffUpdatedBy: currentEmpId || currentRole,
        },
      });
    }

    if (updatedEmployees.length === 0) {
      alert(locale === 'bn' ? 'কোনো কর্মীর আইডি বা নাম ম্যাচ হয়নি।' : 'No matching employees found to update.');
      return;
    }

    if (onBulkUpdateEmployees) {
      onBulkUpdateEmployees(updatedEmployees);
    } else if (onUpdateEmployeeSchedule) {
      updatedEmployees.forEach(u => onUpdateEmployeeSchedule(u));
    }

    setUploadStatusMsg(
      locale === 'bn'
        ? `${updatedEmployees.length} জন কর্মীর ${uploadMonth} মাসের রোস্টার (A/B/N/G ও D/O) সফলভাবে অটো-আপডেট হয়েছে!`
        : `Successfully auto-updated ${uploadMonth} roster for ${updatedEmployees.length} employees!`
    );
  };

  // Tab 3: Manual Roster Update & Emergency Swap state
  const [swapSearch, setSwapSearch] = useState('');
  const [swapEmpId, setSwapEmpId] = useState(scopedEmployees[0]?.empId || '');
  const [swapDate, setSwapDate] = useState(bdToday);
  const [swapShiftCode, setSwapShiftCode] = useState<RosterCode>('B');
  const [replacementEmpId, setReplacementEmpId] = useState('');
  const [swapReason, setSwapReason] = useState('');
  const [swapSuccess, setSwapSuccess] = useState<string | null>(null);

  // Custom Shift Time by Date & Recurring Day/Everyday state
  const [customShiftMode, setCustomShiftMode] = useState<'specificDate' | 'recurringDay' | 'everyday'>('specificDate');
  const [customShiftDayOfWeek, setCustomShiftDayOfWeek] = useState<'sat' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri'>('sat');
  const [customShiftStart, setCustomShiftStart] = useState('09:00');
  const [customShiftEnd, setCustomShiftEnd] = useState('18:00');
  const [customShiftNote, setCustomShiftNote] = useState('');
  const [customShiftSuccess, setCustomShiftSuccess] = useState<string | null>(null);

  const handleSaveCustomShiftTime = (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmp = scopedEmployees.find(emp => emp.empId === swapEmpId);
    if (!targetEmp) return;

    let updatedSchedule = { ...targetEmp.schedule };

    if (customShiftMode === 'specificDate') {
      const nextCustomTimes = {
        ...(targetEmp.schedule?.customShiftTimes || {}),
        [swapDate]: {
          start: customShiftStart,
          end: customShiftEnd,
          note: customShiftNote.trim() || undefined,
        },
      };
      updatedSchedule = {
        ...updatedSchedule,
        customShiftTimes: nextCustomTimes,
        weeklyOffUpdatedBy: currentEmpId || currentRole,
      };
      upsertCustomShiftOverride({
        empId: targetEmp.empId,
        dateKey: swapDate,
        shiftStart: customShiftStart,
        shiftEnd: customShiftEnd,
        note: customShiftNote.trim(),
        updatedBy: currentEmpId || currentRole,
      }).catch(console.error);

      setCustomShiftSuccess(
        locale === 'bn'
          ? `${swapDate} নির্দিষ্ট তারিখের জন্য #${targetEmp.empId} (${targetEmp.nameEn}) এর শিফট শুরু ${customShiftStart} সেট হয়েছে (৫ মি. গ্রেস প্রযোজ্য)।`
          : `Custom shift start ${customShiftStart} saved for #${targetEmp.empId} on ${swapDate} (5m grace applies).`
      );
    } else if (customShiftMode === 'recurringDay') {
      const dayLabels: Record<string, { bn: string; en: string }> = {
        sat: { bn: 'প্রতি শনিবার', en: 'Every Saturday' },
        sun: { bn: 'প্রতি রবিবার', en: 'Every Sunday' },
        mon: { bn: 'প্রতি সোমবার', en: 'Every Monday' },
        tue: { bn: 'প্রতি মঙ্গলবার', en: 'Every Tuesday' },
        wed: { bn: 'প্রতি বুধবার', en: 'Every Wednesday' },
        thu: { bn: 'প্রতি বৃহস্পতিবার', en: 'Every Thursday' },
        fri: { bn: 'প্রতি শুক্রবার', en: 'Every Friday' },
      };
      const existingRecurring = targetEmp.schedule?.recurringCustomShiftTimes || {};
      const nextByDay = {
        ...(existingRecurring.byDay || {}),
        [customShiftDayOfWeek]: {
          start: customShiftStart,
          end: customShiftEnd,
          note: customShiftNote.trim() || undefined,
        },
      };
      updatedSchedule = {
        ...updatedSchedule,
        recurringCustomShiftTimes: {
          ...existingRecurring,
          byDay: nextByDay,
        },
        weeklyOffUpdatedBy: currentEmpId || currentRole,
      };
      upsertCustomShiftOverride({
        empId: targetEmp.empId,
        dateKey: `DAY_${customShiftDayOfWeek.toUpperCase()}`,
        shiftStart: customShiftStart,
        shiftEnd: customShiftEnd,
        note: customShiftNote.trim() || `Recurring ${customShiftDayOfWeek}`,
        updatedBy: currentEmpId || currentRole,
      }).catch(console.error);

      setCustomShiftSuccess(
        locale === 'bn'
          ? `${dayLabels[customShiftDayOfWeek].bn} #${targetEmp.empId} (${targetEmp.nameEn}) এর শিফট শুরু ${customShiftStart} সেট হয়েছে (৫ মি. গ্রেস প্রযোজ্য)।`
          : `${dayLabels[customShiftDayOfWeek].en} shift start ${customShiftStart} saved for #${targetEmp.empId} (5m grace applies).`
      );
    } else {
      // everyday
      const existingRecurring = targetEmp.schedule?.recurringCustomShiftTimes || {};
      updatedSchedule = {
        ...updatedSchedule,
        recurringCustomShiftTimes: {
          ...existingRecurring,
          everyday: {
            start: customShiftStart,
            end: customShiftEnd,
            note: customShiftNote.trim() || undefined,
          },
        },
        weeklyOffUpdatedBy: currentEmpId || currentRole,
      };
      upsertCustomShiftOverride({
        empId: targetEmp.empId,
        dateKey: 'EVERYDAY',
        shiftStart: customShiftStart,
        shiftEnd: customShiftEnd,
        note: customShiftNote.trim() || 'Recurring everyday',
        updatedBy: currentEmpId || currentRole,
      }).catch(console.error);

      setCustomShiftSuccess(
        locale === 'bn'
          ? `প্রতিদিন (Everyday) #${targetEmp.empId} (${targetEmp.nameEn}) এর শিফট শুরু ${customShiftStart} সেট হয়েছে (৫ মি. গ্রেস প্রযোজ্য)।`
          : `Everyday shift start ${customShiftStart} saved for #${targetEmp.empId} (5m grace applies).`
      );
    }

    const updatedEmp: Employee = {
      ...targetEmp,
      schedule: updatedSchedule,
    };

    if (onUpdateEmployeeSchedule) {
      onUpdateEmployeeSchedule(updatedEmp);
    } else if (onBulkUpdateEmployees) {
      onBulkUpdateEmployees([updatedEmp]);
    }
    setCustomShiftNote('');
  };

  const swapEmployeeCandidates = useMemo(() => {
    const q = swapSearch.trim().toLowerCase();
    if (!q) return scopedEmployees.slice(0, 80);
    return scopedEmployees
      .filter(e => `${e.empId} ${e.deviceCode || ''} ${e.nameEn} ${e.nameBn}`.toLowerCase().includes(q))
      .slice(0, 80);
  }, [scopedEmployees, swapSearch]);

  const handleSaveManualSwap = (e: React.FormEvent) => {
    e.preventDefault();
    const primary = scopedEmployees.find(emp => emp.empId === swapEmpId);
    if (!primary) return;

    const toUpdate: Employee[] = [];
    const primaryRoster = { ...(primary.schedule?.dailyRoster || {}), [swapDate]: swapShiftCode };
    const primaryCustomOffs = new Set(primary.schedule?.weeklyOff?.customDates || []);
    if (swapShiftCode === 'D/O') primaryCustomOffs.add(swapDate);
    else primaryCustomOffs.delete(swapDate);

    const primaryNotes = {
      ...(primary.schedule?.rosterSwapNotes || {}),
      [swapDate]: `${swapShiftCode}${swapReason ? ` (${swapReason})` : ''}`,
    };

    toUpdate.push({
      ...primary,
      schedule: {
        ...primary.schedule,
        weeklyOff: { ...primary.schedule.weeklyOff, customDates: Array.from(primaryCustomOffs).sort() },
        dailyRoster: primaryRoster,
        rosterSwapNotes: primaryNotes,
        weeklyOffUpdatedBy: currentEmpId || currentRole,
      },
    });

    // If replacement employee selected, assign original shift or active duty to replacement
    if (replacementEmpId && replacementEmpId !== primary.empId) {
      const repl = scopedEmployees.find(emp => emp.empId === replacementEmpId);
      if (repl) {
        const origShift = primary.schedule?.dailyRoster?.[swapDate] || 'B';
        const assignedToRepl: RosterCode = origShift === 'D/O' ? swapShiftCode : origShift;
        const replRoster = { ...(repl.schedule?.dailyRoster || {}), [swapDate]: assignedToRepl };
        const replNotes = {
          ...(repl.schedule?.rosterSwapNotes || {}),
          [swapDate]: `Replacement for #${primary.empId} (${assignedToRepl})`,
        };
        toUpdate.push({
          ...repl,
          schedule: {
            ...repl.schedule,
            dailyRoster: replRoster,
            rosterSwapNotes: replNotes,
            weeklyOffUpdatedBy: currentEmpId || currentRole,
          },
        });
      }
    }

    if (onBulkUpdateEmployees) {
      onBulkUpdateEmployees(toUpdate);
    } else if (onUpdateEmployeeSchedule) {
      toUpdate.forEach(u => onUpdateEmployeeSchedule(u));
    }

    setSwapSuccess(
      locale === 'bn'
        ? `${swapDate} তারিখে #${primary.empId} (${primary.nameEn}) এর রোস্টার "${swapShiftCode}" আপডেট হয়েছে।`
        : `Updated ${swapDate} roster for #${primary.empId} (${primary.nameEn}) to "${swapShiftCode}".`
    );
    setSwapReason('');
  };

  // Determine active employee for Date-Wise Roster Summary List
  const inspectedRosterEmp = useMemo(() => {
    if (selectedRosterEmpId) {
      const found = scopedEmployees.find(e => e.empId === selectedRosterEmpId);
      if (found) return found;
    }
    if (filteredWeeklyEmployees.length === 1) {
      return filteredWeeklyEmployees[0];
    }
    return null;
  }, [selectedRosterEmpId, scopedEmployees, filteredWeeklyEmployees]);

  // Build date-wise roster breakdown for inspectedRosterEmp from rosterFromDate -> rosterToDate
  const inspectedRosterDays = useMemo(() => {
    if (!inspectedRosterEmp || !rosterFromDate || !rosterToDate) return [];
    const start = new Date(`${rosterFromDate}T00:00:00Z`);
    const end = new Date(`${rosterToDate}T00:00:00Z`);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return [];
    const actualStart = start <= end ? start : end;
    const actualEnd = start <= end ? end : start;

    const dayNamesEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const dayNamesBn = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
    const customOffs = new Set(inspectedRosterEmp.schedule?.weeklyOff?.customDates || []);
    const defaultWeekday = inspectedRosterEmp.schedule?.weeklyOff?.weekday ?? 5;
    const dailyMap = inspectedRosterEmp.schedule?.dailyRoster || {};
    const swapNotes = inspectedRosterEmp.schedule?.rosterSwapNotes || {};

    const list: Array<{
      dateKey: string;
      dayName: string;
      code: RosterCode;
      source: string;
      note?: string;
    }> = [];

    const cur = new Date(actualStart);
    let count = 0;
    while (cur <= actualEnd && count < 62) {
      const dateKey = cur.toISOString().slice(0, 10);
      const dow = cur.getUTCDay();
      const explicit = dailyMap[dateKey];
      let code: RosterCode;
      let source: string;

      if (explicit) {
        code = explicit;
        source = swapNotes[dateKey]
          ? locale === 'bn'
            ? 'ম্যানুয়াল / বদলি'
            : 'Manual Swap'
          : locale === 'bn'
          ? 'আপলোডকৃত রোস্টার'
          : 'Uploaded Roster';
      } else if (customOffs.has(dateKey)) {
        code = 'D/O';
        source = locale === 'bn' ? 'আপলোডকৃত রোস্টার (D/O)' : 'Uploaded Roster (D/O)';
      } else if (dow === defaultWeekday) {
        code = 'D/O';
        source = locale === 'bn' ? 'সাপ্তাহিক ছুটি' : 'Default Weekly Off';
      } else {
        code = 'G';
        source = locale === 'bn' ? 'ডিফল্ট শিফট' : 'Default Shift';
      }

      list.push({
        dateKey,
        dayName: locale === 'bn' ? dayNamesBn[dow] : dayNamesEn[dow],
        code,
        source,
        note: swapNotes[dateKey],
      });
      cur.setUTCDate(cur.getUTCDate() + 1);
      count++;
    }
    return list;
  }, [inspectedRosterEmp, rosterFromDate, rosterToDate, locale]);

  const inspectedRosterSummary = useMemo(() => {
    const counts: Record<RosterCode, number> = { G: 0, A: 0, B: 0, N: 0, 'D/O': 0 };
    inspectedRosterDays.forEach(d => {
      counts[d.code] = (counts[d.code] || 0) + 1;
    });
    return counts;
  }, [inspectedRosterDays]);

  if (isEmployeeOnly) {
    return (
      <div className="bg-white rounded-2xl border border-[#EDE4DC] p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-[#EC1C24] mx-auto" />
        <h3 className="text-base font-bold text-[#2A1A1B]">
          {locale === 'bn' ? 'রোস্টার অ্যাক্সেস সীমাবদ্ধ' : 'Roster Access Restricted'}
        </h3>
        <p className="text-xs text-[#8C7B7C]">
          {locale === 'bn'
            ? 'শুধুমাত্র অ্যাডমিন, সুপার অ্যাডমিন এবং এইচওডি (নিজ সেকশন) রোস্টার দেখতে ও পরিবর্তন করতে পারবেন।'
            : 'Only Admin, Super Admin, and HOD (own section) can view and manage Duty Rosters.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Scope Banner & Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDE4DC] pb-4">
        <div className="inline-flex flex-wrap p-1 bg-white border border-[#EDE4DC] rounded-2xl shadow-sm text-xs font-bold gap-1">
          <button
            onClick={() => setTab('weeklyOff')}
            className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 cursor-pointer ${
              tab === 'weeklyOff' ? 'bg-[#EC1C24] text-white shadow-sm' : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>{locale === 'bn' ? 'সাপ্তাহিক ছুটি ও আইডি সার্চ' : 'Weekly-Off & ID Search'}</span>
          </button>

          {canUploadRoster && (
            <button
              onClick={() => setTab('rosterUpload')}
              className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 cursor-pointer ${
                tab === 'rosterUpload'
                  ? 'bg-[#15803D] text-white shadow-sm'
                  : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{locale === 'bn' ? 'রোস্টার আপলোড (Excel/CSV)' : 'Roster Upload'}</span>
            </button>
          )}

          {canManualUpdateRoster && (
            <button
              onClick={() => setTab('manualSwap')}
              className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 cursor-pointer ${
                tab === 'manualSwap'
                  ? 'bg-[#0D0D0D] text-white shadow-sm'
                  : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>{locale === 'bn' ? 'ম্যানুয়াল আপডেট ও বদলি' : 'Manual Update / Swap'}</span>
            </button>
          )}

          <button
            onClick={() => setTab('shiftsHolidays')}
            className={`px-4 py-2 rounded-xl transition cursor-pointer ${
              tab === 'shiftsHolidays'
                ? 'bg-[#EC1C24] text-white shadow-sm'
                : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
            }`}
          >
            {locale === 'bn' ? 'শিফট ও ছুটি (২০২৬)' : 'Shifts & Holidays'}
          </button>
        </div>

        <div className="px-3 py-1.5 rounded-xl bg-[#FAF6F2] border border-[#EDE4DC] text-[11px] font-bold text-[#2A1A1B] flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-[#EC1C24]" />
          <span>
            {isAdmin
              ? locale === 'bn'
                ? `অ্যাডমিন ভিউ: সকল সেকশন (${scopedEmployees.length} জন)`
                : `Admin View: All Sections (${scopedEmployees.length})`
              : locale === 'bn'
              ? `এইচওডি ভিউ: নিজ সেকশন (${scopedEmployees.length} জন)`
              : `HOD View: Own Section Only (${scopedEmployees.length})`}
          </span>
        </div>
      </div>

      {/* TAB 1: WEEKLY OFF CONTROL WITH ID + SECTION SEARCH */}
      {tab === 'weeklyOff' && (
        <div className="bg-white rounded-2xl border border-[#EDE4DC] p-5 shadow-sm space-y-4">
          {/* HOD Day-Off Pending Approvals for PM & HR */}
          {pendingDayOffRequests.length > 0 && (
            <div className="bg-[#FAF6F2] border border-amber-200 p-4 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-black text-[#2A1A1B] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600" />
                  <span>
                    {locale === 'bn'
                      ? `এইচওডি ডে-অফ পরিবর্তনের অনুমোদন অপেক্ষমাণ (${pendingDayOffRequests.length}টি)`
                      : `Pending HOD Day-Off Requests (${pendingDayOffRequests.length})`}
                  </span>
                </h4>
                <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
                  {isPM ? 'Level 1: PM Approval' : 'Level 2: HR Final Approval'}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {pendingDayOffRequests.map(req => (
                  <div key={req.id} className="p-3 bg-white rounded-xl border border-[#EDE4DC] flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold text-[#2A1A1B]">{req.empName} (#{req.empId})</div>
                      <div className="text-[11px] text-[#8C7B7C]">
                        {dayNames[req.currentWeekday]} → <strong className="text-[#EC1C24]">{dayNames[req.requestedWeekday]}</strong>
                      </div>
                      <div className="text-[10px] text-slate-500 italic mt-0.5">{req.reason}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDecideDayOffRequest(req.id, 'approved')}
                        className="px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-[11px] font-bold transition cursor-pointer"
                      >
                        {locale === 'bn' ? 'অনুমোদন' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecideDayOffRequest(req.id, 'rejected')}
                        className="px-2.5 py-1 rounded-lg bg-[#FEE2E2] hover:bg-[#EC1C24] text-[#B91C1C] hover:text-white text-[11px] font-bold transition cursor-pointer"
                      >
                        {locale === 'bn' ? 'বাতিল' : 'Reject'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#2A1A1B]">
                {locale === 'bn'
                  ? 'আইডি ও সেকশন অনুযায়ী সাপ্তাহিক ছুটি (Day-Off) কন্ট্রোল'
                  : 'ID & Section-Based Weekly-Off Control'}
              </h3>
              <p className="text-xs text-[#8C7B7C]">
                {locale === 'bn'
                  ? 'স্ক্রোল না করে সরাসরি Employee ID এবং সেকশন দিয়ে কর্মী খুঁজে ডে-অফ পরিবর্তন করুন।'
                  : 'Search directly by Employee ID and Section to update weekly-off without scrolling.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isHod && (
                <button
                  type="button"
                  onClick={() => setShowHodDayOffModal(true)}
                  className="px-3 py-2 bg-[#EC1C24] hover:bg-[#C4141B] text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>{locale === 'bn' ? 'HOD নিজের ডে-অফ পরিবর্তনের আবেদন' : 'Apply for HOD Day-Off Change'}</span>
                </button>
              )}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8C7B7C] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={locale === 'bn' ? 'আইডি বা নাম লিখুন (যেমন: 4517)...' : 'Search Emp ID or Name...'}
                  className="pl-8 pr-3 py-2 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl text-xs font-bold text-[#2A1A1B] w-56 focus:outline-none focus:ring-1 focus:ring-[#EC1C24]"
                />
              </div>

              {isAdmin && (
                <select
                  value={sectionFilter}
                  onChange={e => setSectionFilter(e.target.value)}
                  className="px-3 py-2 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl text-xs font-bold text-[#2A1A1B]"
                >
                  <option value="all">{locale === 'bn' ? 'সকল সেকশন' : 'All Sections'}</option>
                  {CHARU_FACTORY_SECTIONS.map(s => (
                    <option key={s.id} value={s.nameEn}>
                      {s.nameEn}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="overflow-x-auto border border-[#EDE4DC] rounded-xl text-xs max-h-[60vh] overflow-y-auto">
            <table className="w-full text-left">
              <thead className="bg-[#FBF6F2] text-[#8C7B7C] uppercase font-bold border-b border-[#EDE4DC] sticky top-0">
                <tr>
                  <th className="p-3">{locale === 'bn' ? 'কর্মী ও আইডি' : 'Employee & ID'}</th>
                  <th className="p-3">{locale === 'bn' ? 'সেকশন / বিভাগ' : 'Section'}</th>
                  <th className="p-3">{locale === 'bn' ? 'আজকের রোস্টার' : 'Today Roster'}</th>
                  <th className="p-3">{locale === 'bn' ? 'সাপ্তাহিক ছুটি' : 'Weekly Off'}</th>
                  <th className="p-3 text-right">{locale === 'bn' ? 'পরিবর্তন' : 'Assign Day'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDE4DC]">
                {filteredWeeklyEmployees.slice(0, 150).map(emp => {
                  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
                  const todayCode = emp.schedule?.dailyRoster?.[bdToday];

                  // Derive effective weekly-off weekday from uploaded dailyRoster / customDates if present
                  const currentMonthPrefix = bdToday.slice(0, 7);
                  const doDatesFromRoster = Object.entries(emp.schedule?.dailyRoster || {})
                    .filter(([, code]) => code === 'D/O')
                    .map(([dt]) => dt);
                  const doDatesThisMonth = doDatesFromRoster.filter(dt => dt.startsWith(currentMonthPrefix));
                  const sourceDoDates =
                    doDatesThisMonth.length > 0
                      ? doDatesThisMonth
                      : doDatesFromRoster.length > 0
                      ? doDatesFromRoster
                      : emp.schedule?.weeklyOff?.customDates || [];

                  let currentDay = emp.schedule?.weeklyOff?.weekday ?? 5;
                  let isFromRoster = false;
                  if (sourceDoDates.length > 0 && emp.schedule?.weeklyOff?.mode !== 'weekday') {
                    const freq = new Map<number, number>();
                    sourceDoDates.forEach(dt => {
                      const dow = new Date(`${dt}T00:00:00Z`).getUTCDay();
                      if (!isNaN(dow)) freq.set(dow, (freq.get(dow) || 0) + 1);
                    });
                    let bestDay = currentDay;
                    let bestCount = -1;
                    for (const [d, c] of freq.entries()) {
                      if (c > bestCount) {
                        bestCount = c;
                        bestDay = d;
                      }
                    }
                    currentDay = bestDay;
                    isFromRoster = true;
                  } else if (sourceDoDates.length > 0 && emp.schedule?.weeklyOff?.weekday === 5) {
                    // Also override default Friday if uploaded roster has non-Friday D/O days
                    const freq = new Map<number, number>();
                    sourceDoDates.forEach(dt => {
                      const dow = new Date(`${dt}T00:00:00Z`).getUTCDay();
                      if (!isNaN(dow)) freq.set(dow, (freq.get(dow) || 0) + 1);
                    });
                    let bestDay = currentDay;
                    let bestCount = -1;
                    for (const [d, c] of freq.entries()) {
                      if (c > bestCount) {
                        bestCount = c;
                        bestDay = d;
                      }
                    }
                    if (bestDay !== 5) {
                      currentDay = bestDay;
                      isFromRoster = true;
                    }
                  }

                  return (
                    <tr
                      key={emp.empId}
                      onClick={() => setSelectedRosterEmpId(emp.empId)}
                      className={`cursor-pointer transition ${
                        inspectedRosterEmp?.empId === emp.empId ? 'bg-amber-50/70' : 'hover:bg-[#FBF6F2]/50'
                      }`}
                    >
                      <td className="p-3 font-semibold text-[#2A1A1B]">
                        <div>{locale === 'bn' ? emp.nameBn || emp.nameEn : emp.nameEn}</div>
                        <div className="text-[10px] text-[#8C7B7C] font-mono">
                          ID: #{emp.empId} {emp.deviceCode ? `· PIN: ${emp.deviceCode}` : ''}
                        </div>
                      </td>
                      <td className="p-3 text-[#78686A]">
                        {emp.employment?.sectionName || emp.employment?.deptName || '-'}
                      </td>
                      <td className="p-3">
                        {todayCode ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800">
                            {todayCode}
                          </span>
                        ) : (
                          <span className="text-[#8C7B7C]">-</span>
                        )}
                      </td>
                      <td className="p-3">
                        <span className="px-2.5 py-1 rounded-full bg-gray-100 text-[#2A1A1B] font-bold inline-flex items-center gap-1">
                          <span>{dayNames[currentDay]}</span>
                          {isFromRoster && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-extrabold">
                              Roster
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="p-3 text-right" onClick={e => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-2">
                          {canDirectlyUpdateDayOff ? (
                            <select
                              value={currentDay}
                              onChange={e => onUpdateWeeklyOff(emp.empId, Number(e.target.value))}
                              className="bg-[#FBF6F2] border border-[#EDE4DC] rounded-lg px-2 py-1 font-bold text-[#2A1A1B]"
                            >
                              {dayNames.map((d, idx) => (
                                <option key={d} value={idx}>
                                  {d}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-[11px] text-[#8C7B7C] font-semibold italic">
                              {locale === 'bn' ? 'শুধুমাত্র HOD/HR পরিবর্তনযোগ্য' : 'HOD/HR only'}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedRosterEmpId(emp.empId)}
                            className="px-2 py-1 rounded-lg bg-[#EC1C24] text-white text-[10px] font-bold cursor-pointer"
                          >
                            {locale === 'bn' ? 'রোস্টার' : 'Roster'}
                          </button>
                          {canManualUpdateRoster && (
                            <button
                              type="button"
                              onClick={() => {
                                setSwapEmpId(emp.empId);
                                setTab('manualSwap');
                              }}
                              className="px-2 py-1 rounded-lg bg-[#0D0D0D] text-white text-[10px] font-bold cursor-pointer"
                            >
                              {locale === 'bn' ? 'বদলি' : 'Swap'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filteredWeeklyEmployees.length > 150 && (
            <p className="text-[11px] text-[#8C7B7C] font-semibold">
              {locale === 'bn'
                ? `প্রথম ১৫০ জন দেখানো হচ্ছে (মোট ${filteredWeeklyEmployees.length} জন)। নির্দিষ্ট কর্মী পেতে আইডি বা সেকশন দিয়ে সার্চ করুন।`
                : `Showing first 150 of ${filteredWeeklyEmployees.length}. Search by ID or Section to narrow down.`}
            </p>
          )}

          {/* DATE-RANGE ROSTER SUMMARY LIST FOR SELECTED / SEARCHED EMPLOYEE */}
          {inspectedRosterEmp && (
            <div className="mt-4 bg-[#FAF6F2] rounded-2xl border border-[#EDE4DC] overflow-hidden">
              <div className="p-4 bg-[#0D0D0D] text-white border-b-2 border-[#EC1C24] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] uppercase font-bold text-amber-400">
                    {locale === 'bn' ? 'তারিখ-ভিত্তিক ব্যক্তিগত রোস্টার সামারি' : 'Date-Wise Employee Roster Summary'}
                  </div>
                  <h4 className="text-sm sm:text-base font-extrabold mt-0.5">
                    #{inspectedRosterEmp.empId} — {locale === 'bn' ? inspectedRosterEmp.nameBn || inspectedRosterEmp.nameEn : inspectedRosterEmp.nameEn}{' '}
                    <span className="text-xs font-normal text-white/70">
                      ({inspectedRosterEmp.employment?.sectionName || inspectedRosterEmp.employment?.deptName})
                    </span>
                  </h4>
                </div>

                {/* Date Range Filter (From -> To) */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="flex items-center gap-1 bg-white/10 px-2.5 py-1.5 rounded-xl border border-white/15">
                    <span className="text-[10px] text-white/70">{locale === 'bn' ? 'শুরু' : 'From'}</span>
                    <input
                      type="date"
                      value={rosterFromDate}
                      max={rosterToDate}
                      onChange={e => e.target.value && setRosterFromDate(e.target.value)}
                      className="bg-transparent text-white font-bold focus:outline-none cursor-pointer"
                    />
                  </div>
                  <span className="text-white/60">→</span>
                  <div className="flex items-center gap-1 bg-white/10 px-2.5 py-1.5 rounded-xl border border-white/15">
                    <span className="text-[10px] text-white/70">{locale === 'bn' ? 'শেষ' : 'To'}</span>
                    <input
                      type="date"
                      value={rosterToDate}
                      min={rosterFromDate}
                      onChange={e => e.target.value && setRosterToDate(e.target.value)}
                      className="bg-transparent text-white font-bold focus:outline-none cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              {/* Summary Badges */}
              <div className="p-3 bg-white border-b border-[#EDE4DC] flex flex-wrap items-center gap-2 text-xs font-extrabold">
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800">
                  {locale === 'bn' ? `মোট দিন: ${toBanglaDigits(inspectedRosterDays.length)}` : `Total: ${inspectedRosterDays.length}d`}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                  G (General): {inspectedRosterSummary.G}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800 border border-sky-200">
                  A (Shift A): {inspectedRosterSummary.A}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                  B (Shift B): {inspectedRosterSummary.B}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-800 border border-purple-200">
                  N (Night): {inspectedRosterSummary.N}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-red-50 text-[#EC1C24] border border-red-200">
                  D/O (Day Off): {inspectedRosterSummary['D/O']}
                </span>
              </div>

              {/* Date-by-Date Table */}
              <div className="overflow-x-auto max-h-80 overflow-y-auto bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FBF6F2] text-[#8C7B7C] uppercase font-bold border-b border-[#EDE4DC] sticky top-0">
                    <tr>
                      <th className="p-3">{locale === 'bn' ? 'তারিখ' : 'Date'}</th>
                      <th className="p-3">{locale === 'bn' ? 'বার' : 'Day'}</th>
                      <th className="p-3">{locale === 'bn' ? 'রোস্টার শিফট / ছুটি' : 'Shift / Day Off'}</th>
                      <th className="p-3">{locale === 'bn' ? 'উৎস / নোট' : 'Source / Note'}</th>
                      {canManualUpdateRoster && (
                        <th className="p-3 text-right">{locale === 'bn' ? 'বদলি' : 'Swap'}</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDE4DC]">
                    {inspectedRosterDays.map(d => (
                      <tr key={d.dateKey} className={d.code === 'D/O' ? 'bg-red-50/30' : 'hover:bg-[#FBF6F2]/50'}>
                        <td className="p-3 font-mono font-bold text-[#2A1A1B]">{d.dateKey}</td>
                        <td className="p-3 font-semibold text-[#5C4E4F]">{d.dayName}</td>
                        <td className="p-3">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                              d.code === 'D/O'
                                ? 'bg-red-100 text-[#EC1C24]'
                                : d.code === 'A'
                                ? 'bg-sky-100 text-sky-800'
                                : d.code === 'B'
                                ? 'bg-amber-100 text-amber-800'
                                : d.code === 'N'
                                ? 'bg-purple-100 text-purple-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {d.code === 'D/O'
                              ? 'D/O — Weekly Off'
                              : d.code === 'A'
                              ? 'A — Shift A'
                              : d.code === 'B'
                              ? 'B — Shift B'
                              : d.code === 'N'
                              ? 'N — Night Shift'
                              : 'G — General Shift'}
                          </span>
                        </td>
                        <td className="p-3 text-[#78686A]">
                          {d.note || d.source}
                        </td>
                        {canManualUpdateRoster && (
                          <td className="p-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setSwapEmpId(inspectedRosterEmp.empId);
                                setSwapDate(d.dateKey);
                                setSwapShiftCode(d.code);
                                setTab('manualSwap');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#0D0D0D] text-white text-[10px] font-bold cursor-pointer"
                            >
                              {locale === 'bn' ? 'পরিবর্তন' : 'Edit'}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MONTHLY ROSTER UPLOAD (CSV / EXCEL) */}
      {tab === 'rosterUpload' && canUploadRoster && (
        <div className="bg-white rounded-2xl border border-[#EDE4DC] p-5 shadow-sm space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#EDE4DC] pb-4">
            <div>
              <h3 className="text-base font-extrabold text-[#2A1A1B] flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-[#15803D]" />
                <span>
                  {locale === 'bn'
                    ? 'মাসিক ডিউটি রোস্টার আপলোড (Excel / CSV)'
                    : 'Monthly Duty Roster Upload (Excel / CSV)'}
                </span>
              </h3>
              <p className="text-xs text-[#8C7B7C] mt-0.5">
                {locale === 'bn'
                  ? 'শিফট কোড: A = এ শিফট, B = বি শিফট, N = নাইট শিফট, G = জেনারেল, D/O = সাপ্তাহিক ছুটি (ID বা নাম অনুযায়ী অটো আপডেট হবে)'
                  : 'Codes: A = Shift A, B = Shift B, N = Night Shift, G = General Shift, D/O = Weekly Off'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isHod && (
                <button
                  type="button"
                  onClick={() => setShowHodDayOffModal(true)}
                  className="px-3 py-2 bg-[#EC1C24] hover:bg-[#C4141B] text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>{locale === 'bn' ? 'HOD নিজের ডে-অফ পরিবর্তনের আবেদন' : 'Apply for HOD Day-Off Change'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleDownloadSampleTemplate}
                className="px-3.5 py-2 rounded-xl bg-[#FAF6F2] hover:bg-[#F2ECE6] border border-[#EDE4DC] text-xs font-bold text-[#2A1A1B] flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{locale === 'bn' ? 'স্যাম্পল টেমপ্লেট (.xlsx)' : 'Sample Template (.xlsx)'}</span>
              </button>
              <input
                ref={uploadInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleRosterFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                className="px-4 py-2 rounded-xl bg-[#0D0D0D] hover:bg-slate-800 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-amber-400" />
                <span>{uploadFileName || (locale === 'bn' ? 'রোস্টার ফাইল আপলোড' : 'Upload Roster File')}</span>
              </button>
            </div>
          </div>

          {/* Step 1: Target Month & Section Selection + Confirmation */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#FAF6F2] p-4 rounded-2xl border border-[#EDE4DC] text-xs">
            <div>
              <label className="block font-bold text-[#2A1A1B] mb-1">
                {locale === 'bn' ? '১. কোন মাসের রোস্টার?' : '1. Target Month'}
              </label>
              <input
                type="month"
                value={uploadMonth}
                onChange={e => e.target.value && setUploadMonth(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-[#EDE4DC] rounded-xl font-bold text-[#2A1A1B]"
              />
            </div>

            <div>
              <label className="block font-bold text-[#2A1A1B] mb-1">
                {locale === 'bn' ? '২. সেকশন / বিভাগ' : '2. Target Section'}
              </label>
              <select
                value={uploadSection}
                disabled={isHod}
                onChange={e => setUploadSection(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-[#EDE4DC] rounded-xl font-bold text-[#2A1A1B] disabled:bg-gray-100"
              >
                {CHARU_FACTORY_SECTIONS.map(s => (
                  <option key={s.id} value={s.nameEn}>
                    {s.nameEn} ({s.nameBn})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col justify-end">
              <label className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-[#EDE4DC] cursor-pointer">
                <input
                  type="checkbox"
                  checked={uploadConfirmed}
                  onChange={e => setUploadConfirmed(e.target.checked)}
                />
                <span className="font-bold text-[#2A1A1B]">
                  {locale === 'bn'
                    ? `নিশ্চিত করছি: ${uploadMonth} (${uploadSection})`
                    : `Confirm: ${uploadMonth} (${uploadSection})`}
                </span>
              </label>
            </div>
          </div>

          {uploadStatusMsg && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-2xl text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{uploadStatusMsg}</span>
            </div>
          )}

          {parsedRoster.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#2A1A1B]">
                  {locale === 'bn'
                    ? `মোট ${parsedRoster.length} সারি · ম্যাচ হয়েছে: ${
                        parsedRoster.filter(r => r.matchedEmp).length
                      } জন`
                    : `Parsed ${parsedRoster.length} rows · Matched: ${
                        parsedRoster.filter(r => r.matchedEmp).length
                      }`}
                </div>
                <button
                  type="button"
                  onClick={handleConfirmApplyRoster}
                  className="px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-extrabold cursor-pointer shadow-sm"
                >
                  {locale === 'bn' ? '✓ কনফার্ম ও অটো-আপডেট করুন' : '✓ Confirm & Auto-Update Roster'}
                </button>
              </div>

              <div className="overflow-x-auto border border-[#EDE4DC] rounded-xl max-h-80 overflow-y-auto text-xs">
                <table className="w-full text-left">
                  <thead className="bg-[#FBF6F2] text-[#8C7B7C] font-bold border-b border-[#EDE4DC] sticky top-0">
                    <tr>
                      <th className="p-2.5">SL</th>
                      <th className="p-2.5">ID / Match</th>
                      <th className="p-2.5">Name</th>
                      <th className="p-2.5">Designation</th>
                      <th className="p-2.5 text-center">G</th>
                      <th className="p-2.5 text-center">A</th>
                      <th className="p-2.5 text-center">B</th>
                      <th className="p-2.5 text-center">N</th>
                      <th className="p-2.5 text-center">D/O</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDE4DC]">
                    {parsedRoster.map((r, idx) => (
                      <tr key={idx} className={r.matchedEmp ? 'bg-white' : 'bg-red-50/40'}>
                        <td className="p-2.5">{r.slNo}</td>
                        <td className="p-2.5 font-mono font-bold">
                          {r.matchedEmp ? (
                            <span className="text-emerald-700">#{r.matchedEmp.empId} ✓</span>
                          ) : (
                            <span className="text-red-600">{r.excelId || 'Unmatched'}</span>
                          )}
                        </td>
                        <td className="p-2.5 font-bold">{r.name}</td>
                        <td className="p-2.5 text-[#78686A]">{r.designation}</td>
                        <td className="p-2.5 text-center font-bold">{r.counts.G}</td>
                        <td className="p-2.5 text-center font-bold text-sky-700">{r.counts.A}</td>
                        <td className="p-2.5 text-center font-bold text-amber-700">{r.counts.B}</td>
                        <td className="p-2.5 text-center font-bold text-purple-700">{r.counts.N}</td>
                        <td className="p-2.5 text-center font-bold text-[#EC1C24]">{r.counts['D/O']}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: MANUAL ROSTER UPDATE & EMERGENCY SHIFT SWAP */}
      {tab === 'manualSwap' && canManualUpdateRoster && (
        <div className="bg-white rounded-2xl border border-[#EDE4DC] p-6 shadow-sm max-w-2xl space-y-4">
          <div>
            <h3 className="text-base font-extrabold text-[#2A1A1B]">
              {locale === 'bn'
                ? 'ম্যানুয়াল রোস্টার আপডেট ও জরুরি শিফট বদলি (Shift Swap)'
                : 'Manual Roster Update & Emergency Shift Swap'}
            </h3>
            <p className="text-xs text-[#8C7B7C] mt-0.5">
              {locale === 'bn'
                ? 'কেউ অসুস্থ হলে বা জরুরি প্রয়োজনে নির্দিষ্ট তারিখের শিফট পরিবর্তন করুন এবং চাইলে বদলি কর্মী নির্ধারণ করুন।'
                : 'Override a specific date shift (G/A/B/N/D-O) or assign a replacement employee.'}
            </p>
          </div>

          {swapSuccess && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl text-xs font-bold">
              {swapSuccess}
            </div>
          )}

          <form onSubmit={handleSaveManualSwap} className="space-y-4 text-xs">
            <div>
              <label className="block font-bold text-[#2A1A1B] mb-1">
                {locale === 'bn' ? 'কর্মী খুঁজুন (আইডি বা নাম)' : 'Find Employee (ID or Name)'}
              </label>
              <input
                type="text"
                value={swapSearch}
                onChange={e => setSwapSearch(e.target.value)}
                placeholder={locale === 'bn' ? 'আইডি বা নাম লিখে ফিল্টার করুন...' : 'Type ID or name...'}
                className="w-full p-2.5 mb-2 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl font-bold"
              />
              <select
                value={swapEmpId}
                onChange={e => setSwapEmpId(e.target.value)}
                className="w-full p-2.5 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl font-bold"
              >
                {swapEmployeeCandidates.map(e => (
                  <option key={e.empId} value={e.empId}>
                    #{e.empId} — {e.nameEn} ({e.employment?.sectionName || e.employment?.deptName})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-[#2A1A1B] mb-1">
                  {locale === 'bn' ? 'তারিখ' : 'Date'}
                </label>
                <input
                  type="date"
                  value={swapDate}
                  onChange={e => setSwapDate(e.target.value)}
                  className="w-full p-2.5 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl font-bold"
                />
              </div>

              <div>
                <label className="block font-bold text-[#2A1A1B] mb-1">
                  {locale === 'bn' ? 'নতুন শিফট / ছুটি' : 'New Shift / Off'}
                </label>
                <select
                  value={swapShiftCode}
                  onChange={e => setSwapShiftCode(e.target.value as RosterCode)}
                  className="w-full p-2.5 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl font-bold"
                >
                  <option value="G">G — General Shift (08:00 - 17:00)</option>
                  <option value="A">A — Shift A (Morning)</option>
                  <option value="B">B — Shift B (Evening)</option>
                  <option value="N">N — Night Shift</option>
                  <option value="D/O">D/O — Day Off (সাপ্তাহিক ছুটি)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold text-[#2A1A1B] mb-1">
                {locale === 'bn'
                  ? 'বদলি কর্মী (ঐচ্ছিক — অসুস্থ কর্মীর জায়গায় কে ডিউটি করবে)'
                  : 'Replacement Employee (Optional Swap)'}
              </label>
              <select
                value={replacementEmpId}
                onChange={e => setReplacementEmpId(e.target.value)}
                className="w-full p-2.5 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl font-bold"
              >
                <option value="">{locale === 'bn' ? '-- কোনো বদলি কর্মী নয় --' : '-- None --'}</option>
                {swapEmployeeCandidates
                  .filter(e => e.empId !== swapEmpId)
                  .map(e => (
                    <option key={e.empId} value={e.empId}>
                      #{e.empId} — {e.nameEn} ({e.employment?.sectionName || e.employment?.deptName})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-[#2A1A1B] mb-1">
                {locale === 'bn' ? 'কারণ (যেমন: অসুস্থতা / জরুরি)' : 'Reason (e.g. Sick / Emergency)'}
              </label>
              <input
                type="text"
                value={swapReason}
                onChange={e => setSwapReason(e.target.value)}
                placeholder={locale === 'bn' ? 'পরিবর্তনের কারণ লিখুন...' : 'Reason for manual update...'}
                className="w-full p-2.5 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl"
              />
            </div>

            <button
              type="submit"
              className="w-full py-3 bg-[#EC1C24] hover:bg-[#C4141B] text-white rounded-xl font-extrabold cursor-pointer shadow-md"
            >
              {locale === 'bn' ? 'ম্যানুয়াল রোস্টার সংরক্ষণ করুন' : 'Save Manual Roster Update'}
            </button>
          </form>

          {/* CUSTOM SHIFT TIME BY DATE, RECURRING DAY OR EVERYDAY OVERRIDE */}
          <div className="pt-6 mt-6 border-t border-[#EDE4DC] space-y-4">
            <div>
              <h4 className="text-sm font-extrabold text-[#2A1A1B] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#EC1C24]" />
                <span>
                  {locale === 'bn'
                    ? 'কাস্টম শিফট সময় নির্ধারণ (তারিখ, সপ্তাহের দিন বা প্রতিদিন)'
                    : 'Custom Shift Time Override (Date, Day of Week, or Everyday)'}
                </span>
              </h4>
              <p className="text-xs text-[#8C7B7C] mt-0.5">
                {locale === 'bn'
                  ? 'ডিফল্ট শিফট পরিবর্তন না করেই নির্দিষ্ট তারিখে, প্রতি সপ্তাহের নির্দিষ্ট দিনে (যেমন প্রতি শনিবার ০৯:০০), কিংবা প্রতিদিন কাস্টম সময় সেট করুন।'
                  : 'Override shift start time for a specific date, a recurring day of the week (e.g. every Saturday at 09:00), or everyday without altering default shift.'}
              </p>
            </div>

            {customShiftSuccess && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-2.5 rounded-xl text-xs font-bold">
                {customShiftSuccess}
              </div>
            )}

            {/* Mode Selector Radio Pills */}
            <div className="flex flex-wrap items-center gap-2 bg-[#FAF6F2] p-1.5 rounded-2xl border border-[#EDE4DC] max-w-xl">
              <button
                type="button"
                onClick={() => setCustomShiftMode('specificDate')}
                className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer ${
                  customShiftMode === 'specificDate'
                    ? 'bg-[#EC1C24] text-white shadow-xs'
                    : 'text-[#78686A] hover:text-[#2A1A1B]'
                }`}
              >
                {locale === 'bn' ? 'নির্দিষ্ট তারিখ (Date)' : 'Specific Date'}
              </button>
              <button
                type="button"
                onClick={() => setCustomShiftMode('recurringDay')}
                className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer ${
                  customShiftMode === 'recurringDay'
                    ? 'bg-[#EC1C24] text-white shadow-xs'
                    : 'text-[#78686A] hover:text-[#2A1A1B]'
                }`}
              >
                {locale === 'bn' ? 'নির্দিষ্ট বার/দিন (যেমন প্রতি শনি)' : 'Recurring Day (e.g. Sat)'}
              </button>
              <button
                type="button"
                onClick={() => setCustomShiftMode('everyday')}
                className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer ${
                  customShiftMode === 'everyday'
                    ? 'bg-[#EC1C24] text-white shadow-xs'
                    : 'text-[#78686A] hover:text-[#2A1A1B]'
                }`}
              >
                {locale === 'bn' ? 'প্রতিদিন (Everyday)' : 'Everyday'}
              </button>
            </div>

            <form onSubmit={handleSaveCustomShiftTime} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              {customShiftMode === 'specificDate' ? (
                <div>
                  <label className="block font-bold text-[#2A1A1B] mb-1">{locale === 'bn' ? 'তারিখ' : 'Date'}</label>
                  <input
                    type="date"
                    value={swapDate}
                    onChange={e => setSwapDate(e.target.value)}
                    className="w-full p-2.5 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl font-bold"
                  />
                </div>
              ) : customShiftMode === 'recurringDay' ? (
                <div>
                  <label className="block font-bold text-[#2A1A1B] mb-1">{locale === 'bn' ? 'সপ্তাহের দিন (বার)' : 'Day of Week'}</label>
                  <select
                    value={customShiftDayOfWeek}
                    onChange={e => setCustomShiftDayOfWeek(e.target.value as any)}
                    className="w-full p-2.5 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl font-bold text-[#2A1A1B]"
                  >
                    <option value="sat">{locale === 'bn' ? 'প্রতি শনিবার (Saturday)' : 'Every Saturday'}</option>
                    <option value="sun">{locale === 'bn' ? 'প্রতি রবিবার (Sunday)' : 'Every Sunday'}</option>
                    <option value="mon">{locale === 'bn' ? 'প্রতি সোমবার (Monday)' : 'Every Monday'}</option>
                    <option value="tue">{locale === 'bn' ? 'প্রতি মঙ্গলবার (Tuesday)' : 'Every Tuesday'}</option>
                    <option value="wed">{locale === 'bn' ? 'প্রতি বুধবার (Wednesday)' : 'Every Wednesday'}</option>
                    <option value="thu">{locale === 'bn' ? 'প্রতি বৃহস্পতিবার (Thursday)' : 'Every Thursday'}</option>
                    <option value="fri">{locale === 'bn' ? 'প্রতি শুক্রবার (Friday)' : 'Every Friday'}</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block font-bold text-[#2A1A1B] mb-1">{locale === 'bn' ? 'সময়কাল' : 'Schedule'}</label>
                  <div className="p-2.5 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl font-bold text-[#EC1C24]">
                    {locale === 'bn' ? 'প্রতিদিনের জন্য কার্যকর' : 'Active Everyday'}
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-[#2A1A1B] mb-1">{locale === 'bn' ? 'শুরুর সময়' : 'Start Time'}</label>
                <input
                  type="time"
                  value={customShiftStart}
                  onChange={e => setCustomShiftStart(e.target.value)}
                  className="w-full p-2.5 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-[#2A1A1B] mb-1">{locale === 'bn' ? 'শেষের সময়' : 'End Time'}</label>
                <input
                  type="time"
                  value={customShiftEnd}
                  onChange={e => setCustomShiftEnd(e.target.value)}
                  className="w-full p-2.5 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl font-bold"
                />
              </div>
              <div className="flex flex-col justify-end">
                <button
                  type="submit"
                  className="w-full py-2.5 bg-[#0D0D0D] hover:bg-slate-800 text-white rounded-xl font-extrabold cursor-pointer transition shadow-xs"
                >
                  {locale === 'bn' ? 'কাস্টম শিফট সেভ' : 'Save Custom Time'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TAB 4: SHIFTS MASTER & 2026 HOLIDAYS */}
      {tab === 'shiftsHolidays' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {shifts.map(s => (
              <div
                key={s.shiftId}
                className="bg-white rounded-2xl border border-[#EDE4DC] p-5 shadow-sm space-y-3 relative overflow-hidden"
              >
                <div className="absolute top-0 left-0 w-2 h-full" style={{ backgroundColor: s.color }} />
                <div className="pl-2">
                  <span className="text-[10px] uppercase font-bold text-[#8C7B7C] block">{s.shiftId}</span>
                  <h4 className="text-base font-bold text-[#2A1A1B]">{locale === 'bn' ? s.nameBn : s.name}</h4>
                  <div className="text-xl font-black text-[#EC1C24] mt-1">
                    {s.start} – {s.end}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {holidays.map(h => (
              <div
                key={h.id}
                className="bg-white rounded-2xl border border-[#EDE4DC] p-4 shadow-sm space-y-2 border-l-4 border-l-[#EC1C24]"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#EC1C24]">{formatLocalizedDate(h.date, locale)}</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#FBF6F2] text-[#8C7B7C] uppercase">
                    {h.type}
                  </span>
                </div>
                <h4 className="text-sm font-bold text-[#2A1A1B]">{locale === 'bn' ? h.nameBn : h.nameEn}</h4>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* HOD DAY-OFF APPLICATION MODAL */}
      {showHodDayOffModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-[#EDE4DC] shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#EDE4DC]">
              <h3 className="font-black text-sm text-[#2A1A1B] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#EC1C24]" />
                <span>{locale === 'bn' ? 'HOD সাপ্তাহিক ছুটি পরিবর্তনের আবেদন' : 'HOD Day-Off Change Application'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowHodDayOffModal(false)}
                className="text-[#8C7B7C] hover:text-[#2A1A1B] cursor-pointer"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-[#8C7B7C]">
              {locale === 'bn'
                ? 'এইচওডি হিসেবে আপনার ডে-অফ পরিবর্তনের আবেদনটি প্রথমে প্রোডাকশন ম্যানেজার (PM) এবং এরপর এইচআর ম্যানেজারের (HR) অনুমোদনের পর চূড়ান্ত হবে।'
                : 'As an HOD, your day-off change requires Level 1: Production Manager approval, followed by Level 2: HR Manager approval.'}
            </p>

            <form onSubmit={handleApplyHodDayOff} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[#2A1A1B] mb-1">
                  {locale === 'bn' ? 'কাঙ্ক্ষিত নতুন সাপ্তাহিক ছুটি (Day-Off)' : 'Requested Day-Off'}
                </label>
                <select
                  value={hodReqWeekday}
                  onChange={e => setHodReqWeekday(Number(e.target.value))}
                  className="w-full p-2.5 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl font-bold text-[#2A1A1B]"
                >
                  {dayNames.map((d, idx) => (
                    <option key={d} value={idx}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-[#2A1A1B] mb-1">
                  {locale === 'bn' ? 'পরিবর্তনের কারণ' : 'Reason for Change'}
                </label>
                <textarea
                  required
                  rows={3}
                  value={hodReqReason}
                  onChange={e => setHodReqReason(e.target.value)}
                  placeholder={locale === 'bn' ? 'ছুটি পরিবর্তনের সুনির্দিষ্ট কারণ লিখুন...' : 'Specify reason...'}
                  className="w-full p-2.5 bg-[#FAF6F2] border border-[#EDE4DC] rounded-xl font-semibold text-[#2A1A1B]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowHodDayOffModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#EC1C24] hover:bg-[#C4141B] text-white font-bold cursor-pointer shadow-xs"
                >
                  {locale === 'bn' ? 'আবেদন জমা দিন' : 'Submit Application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
