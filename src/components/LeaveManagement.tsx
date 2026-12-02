/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Charu HCM — Leave Management (Balances, Apply Form, Chain Tracker & Approvals)
 * Conforms to PRD §5.7, App-Flow F6/F7, and Schema §2.12–§2.14
 */

import React, { useState, useMemo, useEffect } from 'react';
import { handleAvatarError, resolveEmployeeAvatar } from '../utils/avatar';
import {
  Calendar,
  CheckCircle,
  Clock,
  XCircle,
  PlusCircle,
  AlertCircle,
  FileText,
  User,
  ShieldCheck,
  ChevronRight,
  Filter,
  Plus,
  Search,
  Download,
  Users,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { AttendanceRecord, Employee, LeaveApprovalStep, LeaveBalance, LeaveRequest, LeaveType, Locale, Role } from '../types';
import { formatLocalizedDate, formatLocalizedNumber, toBanglaDigits } from '../data/translations';
import { CHARU_FACTORY_SECTIONS, isEntityInAllowedSections } from '../data/charuSectionsData';
import { calculateLeaveAvailability } from '../utils/rules';

interface LeaveManagementProps {
  currentEmpId: string;
  currentRole: Role;
  currentUserDeptIds?: string[];
  currentUserDeptName?: string;
  locale: Locale;
  employees: Employee[];
  attendanceLogs?: AttendanceRecord[];
  leaveTypes: LeaveType[];
  leaveBalances: Record<string, LeaveBalance>;
  leaveRequests: LeaveRequest[];
  onApplyLeave: (req: Partial<LeaveRequest>) => void;
  onDecideLeave: (reqId: string, level: number, decision: 'approved' | 'rejected', note: string) => void;
  onCancelLeave: (reqId: string) => void;
  canApproveLeave?: boolean;
  canApplyLeave?: boolean;
  canViewAllLeaveBalances?: boolean;
}

export const LeaveManagement: React.FC<LeaveManagementProps> = ({
  currentEmpId,
  currentRole,
  currentUserDeptIds = [],
  currentUserDeptName = '',
  locale,
  employees,
  attendanceLogs = [],
  leaveTypes,
  leaveBalances,
  leaveRequests,
  onApplyLeave,
  onDecideLeave,
  onCancelLeave,
  canApproveLeave,
  canApplyLeave,
  canViewAllLeaveBalances,
}) => {
  const isSuperAdminOrHR = ['superAdmin', 'admin', 'hrManager'].includes(currentRole);
  const canViewAllSectionsQuota = isSuperAdminOrHR;
  const isHR = isSuperAdminOrHR || ['hrExecutive', 'accounts'].includes(currentRole);
  const isPM = currentRole === 'productionManager';
  const isGM = currentRole === 'gm';
  const isHod = ['hod', 'assistantHod', 'supervisor'].includes(currentRole);
  const isManager = isHR || isPM || isGM || isHod;
  const showApprovals = canApproveLeave !== undefined ? canApproveLeave : isManager;
  const showApply = canApplyLeave !== undefined ? canApplyLeave : true;
  const showAllQuotas = canViewAllLeaveBalances !== undefined ? canViewAllLeaveBalances : isManager;

  const bdToday = useMemo(() => new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10), []);

  const [activeTab, setActiveTab] = useState<'myLeaves' | 'balance' | 'allQuotas' | 'approvals'>('myLeaves');
  const [showApplyModal, setShowApplyModal] = useState<boolean>(false);
  const [quotaSearch, setQuotaSearch] = useState<string>('');
  const [quotaSection, setQuotaSection] = useState<string>('all');
  const [quotaStatusFilter, setQuotaStatusFilter] = useState<'all' | 'used' | 'low'>('all');
  const [selectedWorkerForHistory, setSelectedWorkerForHistory] = useState<Employee | null>(null);

  // Apply form state (no hardcoded demo dates)
  const [applyEmpId, setApplyEmpId] = useState<string>(currentEmpId);
  const [leaveTypeCode, setLeaveTypeCode] = useState<string>('CL');
  const [fromDate, setFromDate] = useState<string>(bdToday);
  const [toDate, setToDate] = useState<string>(bdToday);
  const [isHalfDay, setIsHalfDay] = useState<boolean>(false);
  const [reason, setReason] = useState<string>('');

  // Compute real balance for any employee from Supabase leaveBalances + proRataLeaves + leaveRequests + biometric attendanceLogs
  const computeRealBalanceMap = (targetEmpId: string) => {
    const emp = employees.find(e => e.empId === targetEmpId);
    const dbBal = leaveBalances[targetEmpId]?.balances || {};
    const empReqs = leaveRequests.filter(r => r.empId === targetEmpId);
    const empBioLeaves = attendanceLogs.filter(
      l => (l.empId === targetEmpId || (emp?.deviceCode && l.empId === emp.deviceCode)) && l.status === 'leave'
    );

    const buildSlot = (code: 'CL' | 'EL' | 'SL' | 'FL', defaultQuota: number) => {
      const slot = dbBal[code];
      const entitled = slot?.entitled ?? emp?.proRataLeaves?.[code] ?? defaultQuota;
      const carried = slot?.carried ?? 0;
      const reqUsed = empReqs
        .filter(r => r.status === 'approved' && (r.leaveTypeCode || r.leaveTypeId).toUpperCase() === code)
        .reduce((acc, r) => acc + (r.totalDays || 0), 0);
      const bioUsed = empBioLeaves.filter(l => (l.leaveTypeId || 'CL').toUpperCase() === code).length;
      const used = Math.max(slot?.used ?? 0, reqUsed, bioUsed);
      const pending =
        slot?.pending ??
        empReqs
          .filter(
            r =>
              (r.status === 'pending' || r.status === 'processing') &&
              (r.leaveTypeCode || r.leaveTypeId).toUpperCase() === code
          )
          .reduce((acc, r) => acc + (r.totalDays || 0), 0);
      return { entitled, used, pending, carried };
    };

    return {
      CL: buildSlot('CL', 10),
      EL: buildSlot('EL', 16),
      SL: buildSlot('SL', 14),
      FL: buildSlot('FL', 13),
    } as Record<string, { entitled: number; used: number; pending: number; carried: number }>;
  };

  const activeBalance = useMemo(
    () => computeRealBalanceMap(applyEmpId),
    [applyEmpId, employees, leaveBalances, leaveRequests, attendanceLogs]
  );

  // HOD department scoping tokens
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

  // Sections available in the quota dropdown based on role
  // Super Admin & HR Manager have access to all sections; HOD can ONLY see their assigned section(s)
  const availableSectionsForRole = useMemo(() => {
    if (canViewAllSectionsQuota) {
      return CHARU_FACTORY_SECTIONS;
    }

    const matched = CHARU_FACTORY_SECTIONS.filter(s => {
      const sName = s.nameEn.toLowerCase();
      const sBn = s.nameBn.toLowerCase();
      const sId = s.id.toLowerCase();
      return hodAllowedTokens.some(tok => {
        const t = tok.toLowerCase();
        return (
          sName === t ||
          sName.includes(t) ||
          t.includes(sName) ||
          sBn === t ||
          sBn.includes(t) ||
          t.includes(sBn) ||
          sId === t ||
          sId.includes(t) ||
          t.includes(sId)
        );
      });
    });

    if (matched.length > 0) return matched;

    const selfEmp = employees.find(e => e.empId === currentEmpId);
    const fallbackName = selfEmp?.employment?.sectionName || currentUserDeptName || selfEmp?.employment?.deptName;
    if (fallbackName) {
      const exact = CHARU_FACTORY_SECTIONS.find(
        s => s.nameEn.toLowerCase() === fallbackName.toLowerCase() ||
             fallbackName.toLowerCase().includes(s.nameEn.toLowerCase()) ||
             s.nameEn.toLowerCase().includes(fallbackName.toLowerCase())
      );
      if (exact) return [exact];
      return [{ id: fallbackName.toLowerCase().replace(/\s+/g, '-'), nameEn: fallbackName, nameBn: fallbackName }];
    }

    return [CHARU_FACTORY_SECTIONS[0]];
  }, [canViewAllSectionsQuota, hodAllowedTokens, employees, currentEmpId, currentUserDeptName]);

  // Keep quotaSection locked to HOD's section for HOD, or reset when role changes
  useEffect(() => {
    if (!canViewAllSectionsQuota) {
      if (quotaSection === 'all' || !availableSectionsForRole.some(s => s.nameEn.toLowerCase() === quotaSection.toLowerCase())) {
        if (availableSectionsForRole[0]?.nameEn) {
          setQuotaSection(availableSectionsForRole[0].nameEn);
        }
      }
    }
  }, [canViewAllSectionsQuota, availableSectionsForRole, quotaSection]);

  const selectedTypeBalance = activeBalance[leaveTypeCode] || {
    entitled: 10,
    used: 0,
    pending: 0,
    carried: 0,
  };

  const availableDays = calculateLeaveAvailability(
    selectedTypeBalance.entitled,
    selectedTypeBalance.carried,
    selectedTypeBalance.used,
    selectedTypeBalance.pending
  );

  // Calculate requested days
  const requestedDays = useMemo(() => {
    if (isHalfDay) return 0.5;
    const start = new Date(fromDate);
    const end = new Date(toDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return 1;
    const diffTime = Math.abs(end.getTime() - start.getTime());
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
  }, [fromDate, toDate, isHalfDay]);

  const hasBalanceError = requestedDays > availableDays && leaveTypeCode !== 'LWP';

  const handleApplySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (hasBalanceError) {
      alert(
        locale === 'bn'
          ? `অনুরোধকৃত দিন (${requestedDays}) অবশিষ্ট ব্যালেন্সের (${availableDays}) চেয়ে বেশি`
          : `Requested days (${requestedDays}) exceeds available quota (${availableDays})`
      );
      return;
    }
    if (!reason.trim()) {
      alert(locale === 'bn' ? 'দয়া করে ছুটির কারণ লিখুন' : 'Please provide reason');
      return;
    }

    const emp = employees.find(e => e.empId === applyEmpId);
    const applicantRole = emp?.accessTag === 'hod' || (emp?.employment?.designationName || '').toLowerCase().includes('head')
      ? 'hod'
      : currentRole === 'hod'
      ? 'hod'
      : 'employee';

    // Chain Rule:
    // If HOD applies: Level 1: PM, Level 2: HR, Level 3: GM (Final)
    // If Employee applies: Level 1: HOD, Level 2: HR (Final)
    const chain: LeaveApprovalStep[] =
      applicantRole === 'hod'
        ? [
            { level: 1, role: 'productionManager', approverEmpId: '10002', status: 'pending' },
            { level: 2, role: 'hrManager', approverEmpId: '10001', status: 'pending' },
            { level: 3, role: 'gm', approverEmpId: '10000', status: 'pending' },
          ]
        : [
            { level: 1, role: 'hod', approverEmpId: '10003', status: 'pending' },
            { level: 2, role: 'hrManager', approverEmpId: '10001', status: 'pending' },
          ];

    onApplyLeave({
      empId: applyEmpId,
      empName: emp ? emp.nameEn : 'Employee',
      deptId: emp ? emp.employment.deptId : 'casting',
      photoUrl: emp ? emp.photoUrl : '',
      leaveTypeId: leaveTypeCode,
      leaveTypeCode,
      fromDate,
      toDate: isHalfDay ? fromDate : toDate,
      halfDay: isHalfDay,
      totalDays: requestedDays,
      reason,
      status: 'pending',
      chain,
      currentLevel: 1,
      pendingApproverEmpIds: [chain[0].role],
      appliedBy: currentEmpId,
      appliedAt: new Date().toISOString(),
      attendanceFilled: false,
    });

    setShowApplyModal(false);
    setReason('');
    alert(locale === 'bn' ? 'ছুটির আবেদন সফলভাবে জমা হয়েছে' : 'Leave application submitted');
  };

  // Filter requests
  const myRequests = leaveRequests.filter(r => r.empId === currentEmpId);
  // Filter requests pending current role's turn
  const pendingApprovals = useMemo(() => {
    return leaveRequests.filter(r => {
      if (r.status !== 'pending' && r.status !== 'processing') return false;
      const currentStep = r.chain.find(s => s.level === r.currentLevel);
      if (!currentStep) return false;

      // SuperAdmin can approve any level
      if (currentRole === 'superAdmin') return true;

      // PM approves level when step.role is productionManager
      if (isPM) return currentStep.role === 'productionManager';

      // GM approves level when step.role is gm
      if (isGM) return currentStep.role === 'gm';

      // HR approves when step.role is hrManager
      if (isHR) return currentStep.role === 'hrManager';

      // HOD approves when step.role is hod (for their department)
      if (isHod && currentStep.role === 'hod') {
        if (hodAllowedTokens.length === 0) return true;
        const emp = employees.find(e => e.empId === r.empId);
        if (!emp) return false;
        const hay = [emp.employment?.sectionId, emp.employment?.sectionName, emp.employment?.deptId, emp.employment?.deptName]
          .filter(Boolean)
          .map(s => String(s).toLowerCase());
        return hay.some(v => hodAllowedTokens.some(tok => v === tok || v.includes(tok) || tok.includes(v)));
      }

      return false;
    });
  }, [leaveRequests, currentRole, isPM, isGM, isHR, isHod, hodAllowedTokens, employees]);

  return (
    <div className="space-y-6">
      {/* Top Action & Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDE4DC] pb-4">
        <div className="inline-flex p-1 bg-white border border-[#EDE4DC] rounded-2xl shadow-sm text-xs font-bold">
          <button
            onClick={() => setActiveTab('myLeaves')}
            className={`px-4 py-2 rounded-xl transition ${
              activeTab === 'myLeaves'
                ? 'bg-[#EC1C24] text-white shadow-sm'
                : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
            }`}
          >
            {locale === 'bn' ? 'আমার আবেদনসমূহ' : 'My Requests'}
          </button>

          <button
            onClick={() => setActiveTab('balance')}
            className={`px-4 py-2 rounded-xl transition ${
              activeTab === 'balance'
                ? 'bg-[#EC1C24] text-white shadow-sm'
                : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
            }`}
          >
            {locale === 'bn' ? 'আমার ছুটির ব্যালেন্স' : 'My Balances'}
          </button>

          {showAllQuotas && (
            <button
              onClick={() => setActiveTab('allQuotas')}
              className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 ${
                activeTab === 'allQuotas'
                  ? 'bg-[#0D0D0D] text-amber-400 shadow-sm'
                  : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>
                {canViewAllSectionsQuota
                  ? (locale === 'bn' ? 'সকল কর্মীর ছুটি কোটা (EL/CL)' : 'All Workers Quotas')
                  : (locale === 'bn' ? 'আমার সেকশনের ছুটি কোটা (EL/CL)' : 'My Section Quotas')}
              </span>
            </button>
          )}

          {showApprovals && (
            <button
              onClick={() => setActiveTab('approvals')}
              className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 ${
                activeTab === 'approvals'
                  ? 'bg-[#EC1C24] text-white shadow-sm'
                  : 'text-[#8C7B7C] hover:text-[#2A1A1B]'
              }`}
            >
              <span>{locale === 'bn' ? 'অনুমোদন ইনবক্স' : 'Approvals Inbox'}</span>
              {pendingApprovals.length > 0 && (
                <span className="w-5 h-5 rounded-full bg-[#EC1C24] text-white flex items-center justify-center text-[10px] font-black">
                  {pendingApprovals.length}
                </span>
              )}
            </button>
          )}
        </div>

        {showApply && (
          <button
            onClick={() => {
              setApplyEmpId(currentEmpId);
              setShowApplyModal(true);
            }}
            className="px-4 py-2.5 bg-[#EC1C24] hover:bg-[#C4141B] text-white rounded-xl text-xs font-bold transition shadow-md flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>{locale === 'bn' ? '+ ছুটির আবেদন' : '+ Apply Leave'}</span>
          </button>
        )}
      </div>

      {/* SUBTAB 1: MY LEAVE REQUESTS */}
      {activeTab === 'myLeaves' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {myRequests.map(req => {
              const statusColor =
                req.status === 'approved'
                  ? 'bg-[#E7F6EC] text-[#15803D]'
                  : req.status === 'rejected'
                  ? 'bg-[#FEE2E2] text-[#B91C1C]'
                  : 'bg-[#FEF3C7] text-[#B45309]';

              return (
                <div
                  key={req.id}
                  className="bg-white rounded-2xl border border-[#EDE4DC] p-5 shadow-sm space-y-3 relative"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-[#EEF0FF] text-[#3730A3]">
                        {req.leaveTypeCode} -{' '}
                        {req.halfDay ? (locale === 'bn' ? 'অর্ধ দিবস' : 'Half Day') : `${req.totalDays} days`}
                      </span>
                      <h4 className="font-bold text-sm text-[#2A1A1B] mt-2">
                        {req.fromDate} {req.toDate !== req.fromDate ? `to ${req.toDate}` : ''}
                      </h4>
                    </div>

                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${statusColor}`}>
                      {req.status}
                    </span>
                  </div>

                  <p className="text-xs text-[#8C7B7C] italic bg-[#FBF6F2] p-2.5 rounded-xl">
                    "{req.reason}"
                  </p>

                  {/* Multi-Level Approval Chain Visualizer */}
                  <div className="pt-3 border-t border-[#EDE4DC] space-y-2">
                    <div className="text-[11px] font-bold text-[#8C7B7C]">
                      {locale === 'bn' ? 'অনুমোদন পর্যায় (Approval Chain):' : 'Chain Status:'}
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      {req.chain.map(step => (
                        <div key={step.level} className="flex flex-col items-center">
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${
                              step.status === 'approved'
                                ? 'bg-[#15803D] text-white'
                                : step.status === 'rejected'
                                ? 'bg-[#B91C1C] text-white'
                                : 'bg-gray-200 text-gray-600'
                            }`}
                          >
                            L{step.level}
                          </span>
                          <span className="text-[10px] font-medium text-[#8C7B7C] capitalize mt-0.5">
                            {step.role === 'hrManager'
                              ? 'HR'
                              : step.role === 'productionManager'
                              ? 'PM'
                              : step.role === 'gm'
                              ? 'GM'
                              : step.role.toUpperCase()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Cancel Button */}
                  {(req.status === 'pending' || req.status === 'processing') && (
                    <div className="pt-2">
                      <button
                        onClick={() => onCancelLeave(req.id)}
                        className="w-full py-1.5 text-center text-xs font-bold text-[#B91C1C] hover:bg-red-50 rounded-lg transition"
                      >
                        {locale === 'bn' ? 'আবেদন বাতিল করুন' : 'Cancel Request'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUBTAB 2: LEAVE BALANCES */}
      {activeTab === 'balance' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {leaveTypes.map(lt => {
            const b = activeBalance[lt.code] || {
              entitled: lt.annualQuota,
              used: 0,
              pending: 0,
              carried: 0,
            };
            const avail = calculateLeaveAvailability(b.entitled, b.carried, b.used, b.pending);

            return (
              <div
                key={lt.code}
                className="bg-white rounded-2xl border border-[#EDE4DC] p-5 shadow-sm space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#8C7B7C]">
                    {lt.code}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#E7F6EC] text-[#15803D]">
                    {avail} {locale === 'bn' ? 'দিন অবশিষ্ট' : 'days left'}
                  </span>
                </div>

                <div>
                  <h4 className="text-lg font-bold text-[#2A1A1B]">
                    {locale === 'bn' ? lt.nameBn : lt.nameEn}
                  </h4>
                  <p className="text-xs text-[#8C7B7C] mt-0.5">
                    {locale === 'bn' ? lt.descriptionBn : lt.descriptionEn}
                  </p>
                </div>

                {/* Progress bar */}
                <div className="space-y-1">
                  <div className="w-full h-2 bg-[#F2E4DA] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#FF6B57] to-[#EC1C24] rounded-full"
                      style={{ width: `${Math.min(100, (b.used / (b.entitled || 1)) * 100)}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 text-center text-xs pt-2 border-t border-[#EDE4DC]">
                  <div>
                    <span className="text-[#8C7B7C] block text-[10px]">Entitled</span>
                    <strong className="text-[#2A1A1B]">{b.entitled}</strong>
                  </div>
                  <div>
                    <span className="text-[#8C7B7C] block text-[10px]">Carried</span>
                    <strong className="text-[#2A1A1B]">{b.carried}</strong>
                  </div>
                  <div>
                    <span className="text-[#8C7B7C] block text-[10px]">Used</span>
                    <strong className="text-[#EC1C24]">{b.used}</strong>
                  </div>
                  <div>
                    <span className="text-[#8C7B7C] block text-[10px]">Pending</span>
                    <strong className="text-amber-600">{b.pending}</strong>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SUBTAB 2B: ALL WORKERS LEAVE QUOTAS & BIOMETRIC-SYNCED HISTORY (ADMIN / RBAC HOD) */}
      {activeTab === 'allQuotas' && showAllQuotas && (() => {
        // Real Biometric Present Days & Leave Days indexed by empId / deviceCode
        const bioPresentByEmp = new Map<string, Set<string>>();
        const bioLastDateByEmp = new Map<string, string>();
        for (const l of attendanceLogs) {
          if (l.status === 'present' || l.inAt) {
            const set = bioPresentByEmp.get(l.empId) || new Set<string>();
            set.add(l.dateKey);
            bioPresentByEmp.set(l.empId, set);
            const prev = bioLastDateByEmp.get(l.empId) || '';
            if (l.dateKey > prev) bioLastDateByEmp.set(l.empId, l.dateKey);
          }
        }

        // Department scoping: Super Admin & HR Manager see all sections; HOD can ONLY see their assigned section(s)
        const roleScopedEmployees = canViewAllSectionsQuota
          ? employees
          : employees.filter(e => {
              const hay = [
                e.employment?.sectionId,
                e.employment?.sectionName,
                e.employment?.deptId,
                e.employment?.deptName,
              ]
                .filter(Boolean)
                .map(s => String(s).toLowerCase());

              const allowedSectionNames = availableSectionsForRole.map(s => s.nameEn.toLowerCase());
              const matchBySection = allowedSectionNames.some(secName =>
                hay.some(h => h === secName || h.includes(secName) || secName.includes(h))
              );
              const matchByToken = hodAllowedTokens.some(tok =>
                hay.some(h => h === tok || h.includes(tok) || tok.includes(h))
              );

              return matchBySection || matchByToken;
            });

        const computeEmpQuota = (emp: Employee) => {
          const balMap = computeRealBalanceMap(emp.empId);
          const CL = { ...balMap.CL, remaining: Math.max(0, balMap.CL.entitled + balMap.CL.carried - balMap.CL.used - balMap.CL.pending) };
          const EL = { ...balMap.EL, remaining: Math.max(0, balMap.EL.entitled + balMap.EL.carried - balMap.EL.used - balMap.EL.pending) };
          const SL = { ...balMap.SL, remaining: Math.max(0, balMap.SL.entitled + balMap.SL.carried - balMap.SL.used - balMap.SL.pending) };
          const FL = { ...balMap.FL, remaining: Math.max(0, balMap.FL.entitled + balMap.FL.carried - balMap.FL.used - balMap.FL.pending) };

          const bioDays =
            (bioPresentByEmp.get(emp.empId)?.size || 0) ||
            (emp.deviceCode ? bioPresentByEmp.get(emp.deviceCode)?.size || 0 : 0);
          const lastBioDate =
            bioLastDateByEmp.get(emp.empId) ||
            (emp.deviceCode ? bioLastDateByEmp.get(emp.deviceCode) : '') ||
            '';

          const totalUsed = CL.used + EL.used + SL.used + FL.used;
          const totalRemaining = CL.remaining + EL.remaining + SL.remaining + FL.remaining;
          return { emp, CL, EL, SL, FL, totalUsed, totalRemaining, bioDays, lastBioDate };
        };

        const q = quotaSearch.trim().toLowerCase();
        const rows = roleScopedEmployees
          .map(computeEmpQuota)
          .filter(r => {
            if (quotaSection !== 'all') {
              const target = quotaSection.toLowerCase();
              const hay = [
                r.emp.employment?.sectionId,
                r.emp.employment?.sectionName,
                r.emp.employment?.deptId,
                r.emp.employment?.deptName,
              ]
                .filter(Boolean)
                .map(s => String(s).toLowerCase());
              if (!hay.some(v => v === target || v.includes(target))) return false;
            }
            if (quotaStatusFilter === 'used' && r.totalUsed === 0) return false;
            if (quotaStatusFilter === 'low' && r.CL.remaining > 3 && r.EL.remaining > 3) return false;
            if (q) {
              const hay = `${r.emp.empId} ${r.emp.deviceCode || ''} ${r.emp.nameEn} ${r.emp.nameBn} ${
                r.emp.employment?.sectionName || ''
              }`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });

        const handleExportQuotas = () => {
          const aoa: Array<Array<string | number>> = [
            ['Charu Ceramic Industries Ltd. — All Workers Leave Quota & Balance Report'],
            [
              'SL', 'Employee ID', 'Name', 'Section', 'Designation',
              'CL Entitled', 'CL Used', 'CL Remaining',
              'EL Entitled', 'EL Used', 'EL Remaining',
              'SL Entitled', 'SL Used', 'SL Remaining',
              'FL Entitled', 'FL Used', 'FL Remaining',
              'Total Used', 'Total Remaining',
            ],
            ...rows.map((r, i) => [
              i + 1, r.emp.empId, r.emp.nameEn || r.emp.nameBn,
              r.emp.employment?.sectionName || r.emp.employment?.deptName || '',
              r.emp.employment?.designationName || '',
              r.CL.entitled, r.CL.used, r.CL.remaining,
              r.EL.entitled, r.EL.used, r.EL.remaining,
              r.SL.entitled, r.SL.used, r.SL.remaining,
              r.FL.entitled, r.FL.used, r.FL.remaining,
              r.totalUsed, r.totalRemaining,
            ]),
          ];
          const ws = XLSX.utils.aoa_to_sheet(aoa);
          const wb = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(wb, ws, 'Leave Quotas');
          XLSX.writeFile(wb, `Charu_All_Workers_Leave_Quotas.xlsx`);
        };

        return (
          <div className="bg-white rounded-2xl border border-[#EDE4DC] shadow-sm overflow-hidden">
            <div className="p-4 bg-[#0D0D0D] text-white border-b-2 border-[#EC1C24] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold">
                  {canViewAllSectionsQuota
                    ? (locale === 'bn'
                        ? 'সকল কর্মীর ছুটির কোটা, ব্যালেন্স ও ব্যবহারের হিসাব (EL / CL / SL / FL)'
                        : 'All Workers Leave Quotas, Balances & Usage (EL / CL / SL / FL)')
                    : (locale === 'bn'
                        ? 'আমার সেকশনের কর্মীদের ছুটির কোটা ও ব্যালেন্স (EL / CL / SL / FL)'
                        : 'My Section Workers Leave Quotas & Balances (EL / CL / SL / FL)')}
                </h3>
                <p className="text-[11px] text-white/65">
                  {canViewAllSectionsQuota
                    ? (locale === 'bn'
                        ? 'যেকোনো কর্মীর নামের ওপর ক্লিক করে তার বিস্তারিত ছুটির ইতিহাস দেখুন।'
                        : 'Click any worker row to inspect their complete leave request history.')
                    : (locale === 'bn'
                        ? 'আপনার সেকশনের যেকোনো কর্মীর নামের ওপর ক্লিক করে বিস্তারিত ছুটির ইতিহাস দেখুন।'
                        : 'Click any worker row from your section to inspect their complete leave request history.')}
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportQuotas}
                className="px-3.5 py-2 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start lg:self-auto"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{locale === 'bn' ? 'এক্সেল এক্সপোর্ট (.xlsx)' : 'Export Quotas (.xlsx)'}</span>
              </button>
            </div>

            <div className="p-4 bg-[#FAF6F2] border-b border-[#EDE4DC] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#8C7B7C] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={quotaSearch}
                    onChange={e => setQuotaSearch(e.target.value)}
                    placeholder={locale === 'bn' ? 'আইডি, পিন বা নাম দিয়ে খুঁজুন...' : 'Search ID, PIN or Name...'}
                    className="pl-8 pr-3 py-1.5 bg-white border border-[#EDE4DC] rounded-xl text-xs font-bold w-56"
                  />
                </div>
                <select
                  value={quotaSection}
                  onChange={e => setQuotaSection(e.target.value)}
                  className="px-3 py-1.5 bg-white border border-[#EDE4DC] rounded-xl text-xs font-bold"
                >
                  {canViewAllSectionsQuota && (
                    <option value="all">{locale === 'bn' ? 'সকল সেকশন' : 'All Sections'}</option>
                  )}
                  {availableSectionsForRole.map(s => (
                    <option key={s.id} value={s.nameEn}>{s.nameEn}</option>
                  ))}
                </select>
                <select
                  value={quotaStatusFilter}
                  onChange={e => setQuotaStatusFilter(e.target.value as any)}
                  className="px-3 py-1.5 bg-white border border-[#EDE4DC] rounded-xl text-xs font-bold"
                >
                  <option value="all">{locale === 'bn' ? 'সকল কর্মী' : 'All Workers'}</option>
                  <option value="used">{locale === 'bn' ? 'যারা ছুটি কাটিয়েছে' : 'Has Used Leave'}</option>
                  <option value="low">{locale === 'bn' ? 'কম ব্যালেন্স (≤ ৩ দিন)' : 'Low Balance (≤ 3d)'}</option>
                </select>
              </div>
              <span className="text-xs font-bold text-[#78686A]">
                {locale === 'bn' ? `মোট ${toBanglaDigits(rows.length)} জন` : `${rows.length} workers`}
              </span>
            </div>

            <div className="overflow-x-auto max-h-[62vh] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FBF6F2] text-[#8C7B7C] uppercase font-bold border-b border-[#EDE4DC] sticky top-0 z-10">
                  <tr>
                    <th className="p-3">{locale === 'bn' ? 'কর্মী ও আইডি' : 'Worker & ID'}</th>
                    <th className="p-3">{locale === 'bn' ? 'সেকশন' : 'Section'}</th>
                    <th className="p-3 text-center">{locale === 'bn' ? 'বায়োমেট্রিক উপস্থিতি' : 'Biometric Days'}</th>
                    <th className="p-3 text-center">CL (বাকি/মোট)</th>
                    <th className="p-3 text-center">EL (বাকি/মোট)</th>
                    <th className="p-3 text-center">SL (বাকি/মোট)</th>
                    <th className="p-3 text-center">FL (বাকি/মোট)</th>
                    <th className="p-3 text-center">{locale === 'bn' ? 'মোট কাটানো' : 'Total Used'}</th>
                    <th className="p-3 text-right">{locale === 'bn' ? 'বিস্তারিত' : 'History'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE4DC]">
                  {rows.slice(0, 200).map(r => (
                    <tr
                      key={r.emp.empId}
                      onClick={() => setSelectedWorkerForHistory(r.emp)}
                      className="hover:bg-[#FAF6F2] cursor-pointer transition"
                    >
                      <td className="p-3 font-bold text-[#2A1A1B]">
                        <div>{locale === 'bn' ? r.emp.nameBn || r.emp.nameEn : r.emp.nameEn}</div>
                        <div className="text-[10px] text-[#8C7B7C] font-mono">
                          #{r.emp.empId} {r.emp.deviceCode ? `· PIN: ${r.emp.deviceCode}` : ''}
                        </div>
                      </td>
                      <td className="p-3 text-[#5C4E4F]">
                        {r.emp.employment?.sectionName || r.emp.employment?.deptName || '-'}
                      </td>
                      <td className="p-3 text-center font-mono">
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-bold">
                          {r.bioDays}d
                        </span>
                      </td>
                      <td className="p-3 text-center font-mono">
                        <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-800 font-bold">
                          {r.CL.remaining}/{r.CL.entitled}
                        </span>
                      </td>
                      <td className="p-3 text-center font-mono">
                        <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-800 font-bold">
                          {r.EL.remaining}/{r.EL.entitled}
                        </span>
                      </td>
                      <td className="p-3 text-center font-mono">
                        <span className="px-2 py-0.5 rounded bg-orange-50 text-orange-800 font-bold">
                          {r.SL.remaining}/{r.SL.entitled}
                        </span>
                      </td>
                      <td className="p-3 text-center font-mono">
                        <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 font-bold">
                          {r.FL.remaining}/{r.FL.entitled}
                        </span>
                      </td>
                      <td className="p-3 text-center font-extrabold text-[#EC1C24]">
                        {r.totalUsed} {locale === 'bn' ? 'দিন' : 'd'}
                      </td>
                      <td className="p-3 text-right">
                        <span className="text-[11px] font-bold text-[#EC1C24] hover:underline">
                          {locale === 'bn' ? 'ইতিহাস →' : 'View →'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedWorkerForHistory && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
                <div className="bg-white rounded-3xl max-w-xl w-full border border-[#EDE4DC] shadow-2xl overflow-hidden max-h-[85vh] flex flex-col">
                  <div className="bg-[#0D0D0D] p-4 text-white flex items-center justify-between border-b-2 border-[#EC1C24]">
                    <div>
                      <h4 className="font-bold text-sm">
                        #{selectedWorkerForHistory.empId} — {selectedWorkerForHistory.nameEn}
                      </h4>
                      <p className="text-[11px] text-white/70">
                        {selectedWorkerForHistory.employment?.sectionName || selectedWorkerForHistory.employment?.deptName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedWorkerForHistory(null)}
                      className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="p-4 overflow-y-auto space-y-2 text-xs">
                    {leaveRequests.filter(lr => lr.empId === selectedWorkerForHistory.empId).length === 0 ? (
                      <div className="text-center py-8 text-[#8C7B7C]">
                        {locale === 'bn' ? 'এই কর্মীর কোনো ছুটির আবেদন রেকর্ড নেই' : 'No leave requests recorded for this worker.'}
                      </div>
                    ) : (
                      leaveRequests
                        .filter(lr => lr.empId === selectedWorkerForHistory.empId)
                        .map(lr => (
                          <div key={lr.id} className="p-3 rounded-xl bg-[#FAF6F2] border border-[#EDE4DC] flex justify-between items-center">
                            <div>
                              <div className="font-bold text-[#2A1A1B]">
                                {lr.leaveTypeCode} · {lr.totalDays} {locale === 'bn' ? 'দিন' : 'days'} ({lr.fromDate} → {lr.toDate})
                              </div>
                              <div className="text-[#78686A] mt-0.5">{lr.reason}</div>
                            </div>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white border border-[#EDE4DC]">
                              {lr.status}
                            </span>
                          </div>
                        ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* SUBTAB 3: APPROVALS INBOX */}
      {activeTab === 'approvals' && isManager && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#EDE4DC] p-5 shadow-sm">
            <h3 className="text-base font-bold text-[#2A1A1B] mb-1">
              {locale === 'bn' ? 'ছুটি অনুমোদন ইনবক্স' : 'Pending Leave Approvals Inbox'}
            </h3>
            <p className="text-xs text-[#8C7B7C] mb-4">
              {locale === 'bn'
                ? 'আপনার পর্যালোচনা ও অনুমোদনের অপেক্ষায় থাকা ছুটির আবেদনসমূহ'
                : 'Employee leave requests awaiting your decision level.'}
            </p>

            <div className="space-y-3">
              {pendingApprovals.map(req => (
                <div
                  key={req.id}
                  className="p-4 bg-[#FBF6F2] rounded-2xl border border-[#EDE4DC] flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3">
                    <img
                      src={resolveEmployeeAvatar(req.photoUrl)}
                      onError={handleAvatarError}
                      alt={req.empName}
                      className="w-10 h-10 rounded-full object-cover border border-[#EDE4DC]"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <strong className="text-sm font-bold text-[#2A1A1B]">{req.empName}</strong>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#EEF0FF] text-[#3730A3]">
                          {req.leaveTypeCode} ({req.totalDays} {locale === 'bn' ? 'দিন' : 'days'})
                        </span>
                      </div>
                      <div className="text-xs text-[#8C7B7C] mt-0.5">
                        {req.fromDate} to {req.toDate} · {req.reason}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onDecideLeave(req.id, req.currentLevel, 'approved', 'Approved')}
                      className="px-4 py-2 bg-[#15803D] hover:bg-[#166534] text-white rounded-xl text-xs font-bold transition shadow-sm"
                    >
                      {locale === 'bn' ? 'অনুমোদন' : 'Approve'}
                    </button>
                    <button
                      onClick={() => onDecideLeave(req.id, req.currentLevel, 'rejected', 'Staff target pressure')}
                      className="px-4 py-2 bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded-xl text-xs font-bold transition shadow-sm"
                    >
                      {locale === 'bn' ? 'প্রত্যাখ্যান' : 'Reject'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* APPLY FOR LEAVE MODAL */}
      {showApplyModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#FBF6F2] rounded-3xl max-w-lg w-full p-6 border border-[#EDE4DC] shadow-2xl relative animate-in fade-in">
            <button
              onClick={() => setShowApplyModal(false)}
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white border border-[#EDE4DC] text-[#2A1A1B] flex items-center justify-center hover:bg-[#FDE8E9]"
            >
              ✕
            </button>

            <div className="flex items-center gap-2 mb-1">
              <span className="p-2 bg-[#FDE8E9] text-[#EC1C24] rounded-xl">
                <Calendar className="w-5 h-5" />
              </span>
              <div>
                <h3 className="text-lg font-bold text-[#2A1A1B]">
                  {locale === 'bn' ? 'ছুটির আবেদন ফর্ম' : 'Apply for Leave'}
                </h3>
                <span className="text-xs text-[#8C7B7C]">
                  {locale === 'bn' ? 'অনলাইন ছুটির ব্যবস্থাপনা' : 'Digital Paperless Workflow'}
                </span>
              </div>
            </div>

            <form onSubmit={handleApplySubmit} className="mt-5 space-y-4 text-xs">
              {/* HR on behalf */}
              {isHR && (
                <div>
                  <label className="block font-bold text-[#2A1A1B] mb-1">
                    {locale === 'bn' ? 'কর্মী নির্বাচন (অন বিহাফ)' : 'Apply on behalf of:'}
                  </label>
                  <select
                    value={applyEmpId}
                    onChange={e => setApplyEmpId(e.target.value)}
                    className="w-full p-2.5 bg-white border border-[#EDE4DC] rounded-xl text-xs text-[#2A1A1B]"
                  >
                    {employees.map(e => (
                      <option key={e.empId} value={e.empId}>
                        {e.empId} - {e.nameEn} ({e.employment.deptName})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Leave Type Select */}
              <div>
                <label className="block font-bold text-[#2A1A1B] mb-1">
                  {locale === 'bn' ? 'ছুটির ধরন' : 'Leave Type'}
                </label>
                <select
                  value={leaveTypeCode}
                  onChange={e => setLeaveTypeCode(e.target.value)}
                  className="w-full p-2.5 bg-white border border-[#EDE4DC] rounded-xl text-xs text-[#2A1A1B] focus:outline-none"
                >
                  {leaveTypes.map(lt => (
                    <option key={lt.code} value={lt.code}>
                      {lt.code} - {locale === 'bn' ? lt.nameBn : lt.nameEn}
                    </option>
                  ))}
                </select>

                <div className="flex justify-between items-center mt-1.5 px-1 text-[11px] text-[#8C7B7C]">
                  <span>{locale === 'bn' ? 'অবশিষ্ট কোটা:' : 'Available Quota:'}</span>
                  <strong className="text-[#EC1C24]">{availableDays} days</strong>
                </div>
              </div>

              {/* Date Pickers */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#2A1A1B] mb-1">
                    {locale === 'bn' ? 'শুরুর তারিখ' : 'From Date'}
                  </label>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={e => setFromDate(e.target.value)}
                    className="w-full p-2.5 bg-white border border-[#EDE4DC] rounded-xl text-xs text-[#2A1A1B]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#2A1A1B] mb-1">
                    {locale === 'bn' ? 'শেষের তারিখ' : 'To Date'}
                  </label>
                  <input
                    type="date"
                    disabled={isHalfDay}
                    value={toDate}
                    onChange={e => setToDate(e.target.value)}
                    className={`w-full p-2.5 border border-[#EDE4DC] rounded-xl text-xs text-[#2A1A1B] ${
                      isHalfDay ? 'bg-gray-100' : 'bg-white'
                    }`}
                  />
                </div>
              </div>

              {/* Half Day Checkbox */}
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="halfDay"
                  checked={isHalfDay}
                  onChange={e => setIsHalfDay(e.target.checked)}
                  className="w-4 h-4 text-[#EC1C24] rounded"
                />
                <label htmlFor="halfDay" className="font-semibold text-[#2A1A1B]">
                  {locale === 'bn' ? 'অর্ধ দিবস (Half Day - ০.৫ দিন)' : 'Half Day (0.5 day)'}
                </label>
              </div>

              {/* Balance Alert if requested > available */}
              {hasBalanceError && (
                <div className="p-3 bg-[#FEE2E2] border border-[#FECACA] rounded-xl text-[#B91C1C] flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {locale === 'bn'
                      ? `ক্যাজুয়াল ছুটির ব্যালেন্স অবশিষ্ট নেই! অনুরোধকৃত: ${requestedDays} দিন, বিদ্যমান: ${availableDays} দিন।`
                      : `Insufficient balance! Requested: ${requestedDays} days, available: ${availableDays} days.`}
                  </span>
                </div>
              )}

              {/* Reason */}
              <div>
                <label className="block font-bold text-[#2A1A1B] mb-1">
                  {locale === 'bn' ? 'ছুটির কারণ (বাধ্যতামূলক)' : 'Reason (Required)'}
                </label>
                <textarea
                  required
                  rows={3}
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  placeholder={locale === 'bn' ? 'ছুটির সুনির্দিষ্ট কারণ লিখুন...' : 'Specify reason...'}
                  className="w-full p-2.5 bg-white border border-[#EDE4DC] rounded-xl text-xs text-[#2A1A1B] focus:outline-none focus:border-[#EC1C24]"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  disabled={hasBalanceError}
                  className="flex-1 py-3 bg-[#EC1C24] hover:bg-[#C4141B] disabled:opacity-50 text-white rounded-xl font-bold transition shadow-md"
                >
                  {locale === 'bn' ? 'আবেদন সম্পন্ন করুন' : 'Submit Application'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowApplyModal(false)}
                  className="py-3 px-4 bg-white border border-[#EDE4DC] text-[#2A1A1B] rounded-xl font-semibold hover:bg-gray-100"
                >
                  {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
