/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Charu Ceramic Industries Ltd — Admin-Only Employee Onboarding & Master Directory
 * Features:
 * 1. Official Paper CV Layout Reproduction (1 to 20 numbered fields)
 * 2. 18 Factory Sections with Letter/Hover Autocomplete
 * 3. 4-Leave Entitlement Form (CL, EL, SL, FL Quota Input)
 * 4. Master Directory with Search, 18-Section Filter, 64-District Filter, Employee Editing & Deletion
 */

import React, { useState, useMemo, useRef } from 'react';
import { DEFAULT_AVATAR_URL, handleAvatarError, isDemoAvatarUrl, resolveEmployeeAvatar } from '../utils/avatar';
import {
  UserPlus,
  Users,
  Search,
  Building2,
  MapPin,
  Trash2,
  Pencil,
  X,
  Check,
  CheckCircle2,
  Camera,
  Calendar,
  Phone,
  User,
  ChevronDown,
  RotateCcw,
  Save,
  Sparkles,
  AlertCircle,
  FileSpreadsheet,
} from 'lucide-react';
import { Employee, EmployeeStatus, LeaveBalance, Locale } from '../types';
import { BANGLADESH_DISTRICTS } from '../data/districts';
import { toBanglaDigits } from '../data/translations';
import { CharuCvOnboardingForm } from './CharuCvOnboardingForm';
import { ExcelOnboardingImport, ImportedExcelEmployee } from './ExcelOnboardingImport';
import { CHARU_FACTORY_SECTIONS, resolveOfficialSection } from '../data/charuSectionsData';
import { uploadFileToStorage, deleteFileFromStorage } from '../lib/supabase';

interface EmployeeManagementProps {
  employees: Employee[];
  locale: Locale;
  onAddEmployee: (emp: Employee) => void;
  onBulkImportEmployees?: (emps: Employee[], balances: LeaveBalance[]) => void;
  onUpdateEmployee?: (emp: Employee) => void;
  onDeleteEmployee?: (empId: string) => void;
  onAddLeaveBalance?: (balance: LeaveBalance) => void;
  onNavigateSettings?: () => void;
}

export const EmployeeManagement: React.FC<EmployeeManagementProps> = ({
  employees,
  locale,
  onAddEmployee,
  onBulkImportEmployees,
  onUpdateEmployee,
  onDeleteEmployee,
  onAddLeaveBalance,
}) => {
  // Primary Tabs: 'onboarding' (Official CV Format) | 'excelImport' (Bulk/Row Auto-Fill) | 'directory'
  const [activeTab, setActiveTab] = useState<'onboarding' | 'excelImport' | 'directory'>('onboarding');
  const [prefillExcelRow, setPrefillExcelRow] = useState<ImportedExcelEmployee | null>(null);

  // Master Directory Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [districtFilter, setDistrictFilter] = useState<string>('all');

  // Edit Notification Toast
  const [editToast, setEditToast] = useState<string | null>(null);

  // --------------------------------------------------------------------------
  // EDIT EMPLOYEE STATE & HANDLERS
  // --------------------------------------------------------------------------
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);

  const [editNameBn, setEditNameBn] = useState('');
  const [editNameEn, setEditNameEn] = useState('');
  const [editFatherName, setEditFatherName] = useState('');
  const [editMotherName, setEditMotherName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editDob, setEditDob] = useState('1995-01-01');
  const [editBloodGroup, setEditBloodGroup] = useState('B+');
  const [editMaritalStatus, setEditMaritalStatus] = useState('বিবাহিত');
  const [editNid, setEditNid] = useState('');
  const [editEducation, setEditEducation] = useState('');
  const [editExperience, setEditExperience] = useState('');
  const [editIdMark, setEditIdMark] = useState('');
  const [editHeight, setEditHeight] = useState('');
  const [editDistrictId, setEditDistrictId] = useState('habiganj');
  const [editPermDetails, setEditPermDetails] = useState('');
  const [editPresentDetails, setEditPresentDetails] = useState('');

  const [editDesignation, setEditDesignation] = useState('');
  const [editSection, setEditSection] = useState('Casting');
  const [editSectionSearch, setEditSectionSearch] = useState('Casting');
  const [isEditSectionOpen, setIsEditSectionOpen] = useState(false);
  const [editSalary, setEditSalary] = useState('22000');
  const [editSalaryType, setEditSalaryType] = useState<'HO' | 'Cash'>('HO');
  const [editDeviceCode, setEditDeviceCode] = useState('');
  const [editStatus, setEditStatus] = useState<EmployeeStatus>('active');

  const [editLeaveCL, setEditLeaveCL] = useState(10);
  const [editLeaveEL, setEditLeaveEL] = useState(16);
  const [editLeaveSL, setEditLeaveSL] = useState(14);
  const [editLeaveFL, setEditLeaveFL] = useState(13);

  const [editPhotoUrl, setEditPhotoUrl] = useState('');
  const [isUploadingEditPhoto, setIsUploadingEditPhoto] = useState(false);
  const editPhotoInputRef = useRef<HTMLInputElement>(null);

  // Start editing selected employee
  const handleStartEdit = (emp: Employee) => {
    setEditingEmp(emp);
    setEditNameBn(emp.nameBn || '');
    setEditNameEn(emp.nameEn || '');
    setEditFatherName(emp.fatherNameBn || emp.privateInfo?.family?.[0]?.name || '');
    setEditMotherName(emp.motherNameBn || emp.privateInfo?.family?.[1]?.name || '');
    setEditPhone(emp.phone || '');
    setEditDob(emp.dob || '1995-01-01');
    setEditBloodGroup(emp.privateInfo?.bloodGroup || 'B+');
    setEditMaritalStatus((emp as any).maritalStatus || 'বিবাহিত');
    setEditNid(emp.privateInfo?.nid || '');
    setEditEducation((emp as any).educationBn || (emp as any).education || '৮ম শ্রেণি পাস');
    setEditExperience((emp as any).experience || 'নতুন');
    setEditIdMark((emp as any).idMark || '');
    setEditHeight((emp as any).height || '৫ ফুট ৫ ইঞ্চি');
    setEditDistrictId(emp.homeDistrictId || 'habiganj');
    setEditPermDetails(emp.address?.permanent?.details || '');
    setEditPresentDetails(emp.address?.present?.details || '');
    setEditDesignation(emp.employment?.designationName || 'কাস্টিং কারিগর');
    const sec = emp.employment?.sectionName || emp.employment?.deptName || 'Casting';
    setEditSection(sec);
    setEditSectionSearch(sec);
    setEditSalary(String(emp.privateInfo?.salary?.gross || 22000));
    setEditSalaryType(emp.privateInfo?.salary?.salaryType === 'Cash' || emp.privateInfo?.salary?.salaryType === 'daily' ? 'Cash' : 'HO');
    setEditDeviceCode(emp.deviceCode || emp.empId);
    setEditStatus((emp.status as any) || 'active');
    setEditLeaveCL(emp.proRataLeaves?.CL ?? 10);
    setEditLeaveEL(emp.proRataLeaves?.EL ?? 16);
    setEditLeaveSL(emp.proRataLeaves?.SL ?? 14);
    setEditLeaveFL(emp.proRataLeaves?.FL ?? 13);
    setEditPhotoUrl(emp.photoUrl || '');
  };

  // Section Autocomplete filter for Edit Modal
  const editFilteredSections = useMemo(() => {
    const q = editSectionSearch.trim().toLowerCase();
    if (!q) return CHARU_FACTORY_SECTIONS;
    return CHARU_FACTORY_SECTIONS.filter(
      s => s.nameEn.toLowerCase().includes(q) || s.nameBn.includes(q) || s.id.includes(q)
    );
  }, [editSectionSearch]);

  // Handle Photo selection for Edit
  const handleEditPhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingEmp) return;

    const reader = new FileReader();
    reader.onload = evt => {
      if (evt.target?.result) setEditPhotoUrl(evt.target.result as string);
    };
    reader.readAsDataURL(file);

    const previousEditPhotoUrl = editPhotoUrl;
    try {
      setIsUploadingEditPhoto(true);
      const ext = file.name.split('.').pop() || 'jpg';
      const path = `employee-photos/${editingEmp.empId}-${Date.now()}.${ext}`;
      const url = await uploadFileToStorage('avatars', path, file);
      if (url) {
        setEditPhotoUrl(url);
        if (previousEditPhotoUrl && previousEditPhotoUrl !== url) {
          deleteFileFromStorage(previousEditPhotoUrl).catch(() => {});
        }
      }
    } catch (err) {
      console.warn('Storage upload note:', err);
    } finally {
      setIsUploadingEditPhoto(false);
    }
  };

  // Save changes to Supabase & State
  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmp) return;

    const selectedSecObj = CHARU_FACTORY_SECTIONS.find(
      s => s.nameEn.toLowerCase() === editSection.toLowerCase() || s.nameBn === editSection
    );

    const updatedEmp: Employee = {
      ...editingEmp,
      nameBn: editNameBn.trim() || editingEmp.nameBn,
      nameEn: editNameEn.trim() || editingEmp.nameEn,
      fatherNameBn: editFatherName.trim(),
      motherNameBn: editMotherName.trim(),
      phone: editPhone.trim(),
      dob: editDob,
      homeDistrictId: editDistrictId,
      deviceCode: editDeviceCode.trim() || editingEmp.empId,
      status: editStatus,
      photoUrl: editPhotoUrl || editingEmp.photoUrl,
      address: {
        permanent: {
          divisionId: 'sylhet',
          districtId: editDistrictId,
          upazila: editPermDetails,
          details: editPermDetails,
        },
        present: {
          divisionId: 'sylhet',
          districtId: editDistrictId,
          upazila: editPresentDetails,
          details: editPresentDetails,
        },
      },
      employment: {
        ...editingEmp.employment,
        deptId: selectedSecObj?.category.toLowerCase() || editingEmp.employment?.deptId || 'production',
        deptName: selectedSecObj?.nameEn || editSection,
        sectionId: selectedSecObj?.id || editingEmp.employment?.sectionId || 'casting',
        sectionName: selectedSecObj?.nameEn || editSection,
        designationName: editDesignation.trim() || editingEmp.employment?.designationName || 'Worker',
      },
      privateInfo: {
        ...editingEmp.privateInfo,
        nid: editNid.trim(),
        bloodGroup: editBloodGroup,
        salary: {
          gross: Number(editSalary) || 22000,
          basic: Math.round((Number(editSalary) || 22000) * 0.6),
          structureId: editSalaryType === 'HO' ? 'grade-ho-bank' : 'grade-cash',
          salaryType: editSalaryType,
        },
      },
      proRataLeaves: {
        CL: Number(editLeaveCL) || 10,
        EL: Number(editLeaveEL) || 16,
        SL: Number(editLeaveSL) || 14,
        FL: Number(editLeaveFL) || 13,
        total:
          (Number(editLeaveCL) || 10) +
          (Number(editLeaveEL) || 16) +
          (Number(editLeaveSL) || 14) +
          (Number(editLeaveFL) || 13),
      },
    };

    if (onUpdateEmployee) {
      onUpdateEmployee(updatedEmp);
    }

    if (onAddLeaveBalance) {
      onAddLeaveBalance({
        empId: updatedEmp.empId,
        year: new Date().getFullYear(),
        balances: {
          CL: { entitled: Number(editLeaveCL) || 10, used: 0, pending: 0, carried: 0 },
          EL: { entitled: Number(editLeaveEL) || 16, used: 0, pending: 0, carried: 0 },
          SL: { entitled: Number(editLeaveSL) || 14, used: 0, pending: 0, carried: 0 },
          FL: { entitled: Number(editLeaveFL) || 13, used: 0, pending: 0, carried: 0 },
        },
      });
    }

    setEditingEmp(null);
    setEditToast(
      locale === 'bn'
        ? `${updatedEmp.nameBn} (#${updatedEmp.empId}) এর তথ্য সফলভাবে হালনাগাদ করা হয়েছে!`
        : `Employee ${updatedEmp.nameEn} (#${updatedEmp.empId}) updated successfully!`
    );
    setTimeout(() => setEditToast(null), 4000);
  };

  // --------------------------------------------------------------------------
  // Filtered employees for directory
  // --------------------------------------------------------------------------
  const filteredEmployees = useMemo(() => {
    const selectedSecObj = sectionFilter !== 'all' ? resolveOfficialSection(sectionFilter) : null;

    return employees.filter(emp => {
      if (selectedSecObj) {
        const empSec = resolveOfficialSection(
          emp.employment?.sectionName || emp.employment?.sectionId || emp.employment?.deptName || emp.employment?.deptId || ''
        );
        const matchesSection =
          empSec.id === selectedSecObj.id ||
          empSec.nameEn.toLowerCase() === selectedSecObj.nameEn.toLowerCase() ||
          emp.employment?.sectionId === selectedSecObj.id ||
          emp.employment?.sectionName?.toLowerCase() === selectedSecObj.nameEn.toLowerCase() ||
          emp.employment?.deptName?.toLowerCase() === selectedSecObj.nameEn.toLowerCase() ||
          (selectedSecObj.aliases || []).some(
            alias =>
              alias === emp.employment?.sectionName?.toLowerCase() ||
              alias === emp.employment?.deptName?.toLowerCase() ||
              alias === emp.employment?.sectionId?.toLowerCase()
          );

        if (!matchesSection) {
          return false;
        }
      }
      if (districtFilter !== 'all' && emp.homeDistrictId !== districtFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = emp.nameEn?.toLowerCase().includes(q) || emp.nameBn?.includes(q);
        const matchId = emp.empId?.toLowerCase().includes(q) || (emp.deviceCode && emp.deviceCode.includes(q));
        const matchPhone = emp.phone && emp.phone.includes(q);
        if (!matchName && !matchId && !matchPhone) return false;
      }
      return true;
    });
  }, [employees, sectionFilter, districtFilter, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Toast Notification Banner */}
      {editToast && (
        <div className="bg-emerald-50 border-2 border-emerald-500 rounded-2xl p-4 shadow-lg flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span className="text-sm font-black text-emerald-950">{editToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setEditToast(null)}
            className="p-1 text-emerald-600 hover:text-emerald-900 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Banner & Mode Switcher */}
      <div className="bg-gradient-to-r from-[#042F2E] via-[#0F3836] to-[#042F2E] rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-emerald-800/40">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <span className="px-3 py-1 rounded-full bg-amber-400 text-[#042F2E] text-xs font-black tracking-wider uppercase">
                CHARU HR • অনবোর্ডিং ও মাস্টার ডিরেক্টরি
              </span>
              <span className="text-xs text-emerald-200/80 font-bold">
                চারু সিরামিক ইন্ডাস্ট্রিজ লিমিটেড — মাধবপুর, হবিগঞ্জ
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              {locale === 'bn'
                ? 'কর্মী অনবোর্ডিং, সিভির ছকে এন্ট্রি ও মাস্টার ডিরেক্টরি'
                : 'Employee Onboarding & Master Directory'}
            </h1>
            <p className="text-sm font-semibold text-emerald-100/90 max-w-3xl leading-relaxed">
              {locale === 'bn'
                ? 'কোম্পানির অফিসিয়াল জীবন বৃত্তান্ত (CV) ফরম্যাটে ১ থেকে ২০ পর্যন্ত সকল তথ্য পূরণ, ১৮টি সেকশনের ফিল্টারিং, ছুটি (CL, EL, SL, FL) বরাদ্দ এবং ডিরেক্টরি থেকে যেকোনো কর্মীর তথ্য এডিট করুন।'
                : 'Input employee details following company official CV format, 18 factory sections hover autocomplete, allocate leave quotas, and edit existing employees.'}
            </p>
          </div>

          {/* Mode Switcher Buttons */}
          <div className="flex items-center gap-2 bg-black/40 p-1.5 rounded-2xl border border-white/15 shrink-0 self-start lg:self-center">
            <button
              type="button"
              onClick={() => setActiveTab('onboarding')}
              className={`px-4 py-2.5 rounded-xl text-sm font-black flex items-center gap-2 transition ${
                activeTab === 'onboarding'
                  ? 'bg-amber-400 text-[#042F2E] shadow-md'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <UserPlus className="w-4 h-4" />
              <span>{locale === 'bn' ? 'জীবন বৃত্তান্ত ফরম (CV)' : 'Onboarding CV Form'}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('excelImport')}
              className={`px-4 py-2.5 rounded-xl text-sm font-black flex items-center gap-2 transition ${
                activeTab === 'excelImport'
                  ? 'bg-amber-400 text-[#042F2E] shadow-md'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{locale === 'bn' ? 'এক্সেল ইমপোর্ট' : 'Excel Import'}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('directory')}
              className={`px-4 py-2.5 rounded-xl text-sm font-black flex items-center gap-2 transition ${
                activeTab === 'directory'
                  ? 'bg-amber-400 text-[#042F2E] shadow-md'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>
                {locale === 'bn'
                  ? `মাস্টার কর্মী তালিকা (${toBanglaDigits(employees.length)})`
                  : `Master Directory (${employees.length})`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* =======================================================================
          TAB 1: OFFICIAL CV ONBOARDING FORM
         ======================================================================= */}
      {activeTab === 'onboarding' ? (
        <CharuCvOnboardingForm
          employees={employees}
          locale={locale}
          onAddEmployee={onAddEmployee}
          onAddLeaveBalance={onAddLeaveBalance}
          prefillData={prefillExcelRow}
          onClearPrefill={() => setPrefillExcelRow(null)}
        />
      ) : activeTab === 'excelImport' ? (
        <ExcelOnboardingImport
          employees={employees}
          locale={locale}
          onFillCvForm={row => {
            setPrefillExcelRow(row);
            setActiveTab('onboarding');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onBulkImportEmployees={(newEmps, newBalances) => {
            if (onBulkImportEmployees) {
              onBulkImportEmployees(newEmps, newBalances);
            } else {
              newEmps.forEach(emp => onAddEmployee(emp));
              if (onAddLeaveBalance) {
                newBalances.forEach(bal => onAddLeaveBalance(bal));
              }
            }
            setEditToast(
              locale === 'bn'
                ? `${newEmps.length} জন কর্মী এক্সেল থেকে সফলভাবে ইমপোর্ট / আপডেট করা হয়েছে!`
                : `${newEmps.length} employees imported / updated from Excel!`
            );
            setTimeout(() => setEditToast(null), 5000);
          }}
        />
      ) : (
        /* =====================================================================
            TAB 2: MASTER EMPLOYEE DIRECTORY
           ===================================================================== */
        <div className="bg-white rounded-3xl border-2 border-slate-200 p-6 shadow-sm space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-black text-slate-900">
                {locale === 'bn'
                  ? `মাস্টার কর্মী ডাটাবেজ ডিরেক্টরি (${toBanglaDigits(filteredEmployees.length)} জন)`
                  : `Master Employee Directory (${filteredEmployees.length})`}
              </h2>
              <p className="text-xs font-semibold text-slate-600">
                {locale === 'bn'
                  ? 'নাম, আইডি, সেকশন ও জেলা অনুযায়ী কারখানার সকল কর্মীর পূর্ণাঙ্গ তালিকা (এডিট বা ডিলিট করুন)'
                  : 'All registered employees searchable by name, section, and district. Click Edit to modify.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={locale === 'bn' ? 'নাম বা আইডি দিয়ে খুঁজুন...' : 'Search name or ID...'}
                  className="pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              {/* 18 Sections Filter */}
              <select
                value={sectionFilter}
                onChange={e => setSectionFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
              >
                <option value="all">সকল সেকশন ({CHARU_FACTORY_SECTIONS.length}টি)</option>
                {CHARU_FACTORY_SECTIONS.map(s => (
                  <option key={s.id} value={s.nameEn}>
                    {s.nameEn} ({s.nameBn})
                  </option>
                ))}
              </select>

              {/* 64 District Filter */}
              <select
                value={districtFilter}
                onChange={e => setDistrictFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
              >
                <option value="all">সকল জেলা (৬৪)</option>
                {BANGLADESH_DISTRICTS.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.nameBn} ({d.nameEn})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Employee Grid Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredEmployees.map(emp => {
              const distObj = BANGLADESH_DISTRICTS.find(d => d.id === emp.homeDistrictId);
              return (
                <div
                  key={emp.empId}
                  className="p-4 rounded-2xl bg-slate-50 border border-slate-200 hover:border-red-600 transition space-y-3 shadow-xs relative group"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={resolveEmployeeAvatar(emp.photoUrl)}
                        onError={handleAvatarError}
                        alt={emp.nameEn}
                        className="w-12 h-12 rounded-2xl object-cover border-2 border-white shadow-xs shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-black text-slate-900 truncate">
                          {emp.nameBn || emp.nameEn}
                        </div>
                        <div className="text-xs font-bold text-slate-600 truncate">
                          {emp.employment?.designationName} • {emp.employment?.sectionName || emp.employment?.deptName}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white text-[11px] font-black">
                        #{emp.empId}
                      </span>

                      {/* EDIT BUTTON */}
                      <button
                        type="button"
                        onClick={() => handleStartEdit(emp)}
                        className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 hover:text-amber-900 transition shadow-xs"
                        title={locale === 'bn' ? 'তথ্য এডিট করুন' : 'Edit Employee'}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      {/* DELETE BUTTON */}
                      {onDeleteEmployee && (
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              window.confirm(
                                locale === 'bn'
                                  ? `${emp.nameBn} (#${emp.empId}) কে ডিলিট করবেন?`
                                  : `Delete ${emp.nameEn} (#${emp.empId})?`
                              )
                            ) {
                              onDeleteEmployee(emp.empId);
                            }
                          }}
                          className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 hover:text-red-800 transition shadow-xs"
                          title={locale === 'bn' ? 'ডিলিট করুন' : 'Delete Employee'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] font-bold bg-white p-2.5 rounded-xl border border-slate-200">
                    <div>
                      <span className="text-slate-500 block">নিজ জেলা:</span>
                      <span className="text-slate-900 font-extrabold">
                        {distObj?.nameBn || emp.homeDistrictId}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">ডিভাইস পিন:</span>
                      <span className="text-red-700 font-black">
                        {emp.deviceCode || emp.empId}
                      </span>
                    </div>

                    {emp.reference && emp.reference.nameBn && (
                      <div className="col-span-2 pt-1 border-t border-slate-100">
                        <span className="text-slate-500">রেফারেন্স: </span>
                        <span className="text-emerald-800 font-extrabold">
                          {emp.reference.nameBn} ({emp.reference.empId})
                        </span>
                      </div>
                    )}

                    {emp.proRataLeaves && (
                      <div className="col-span-2 pt-1 border-t border-slate-100 text-[10px] text-slate-600 flex items-center justify-between">
                        <span>ছুটি বরাদ্দ:</span>
                        <span className="font-bold text-slate-800">
                          CL: {emp.proRataLeaves.CL} | EL: {emp.proRataLeaves.EL} | SL: {emp.proRataLeaves.SL} | FL: {emp.proRataLeaves.FL}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =======================================================================
          MODAL: EDIT EMPLOYEE MODAL (হালনাগাদ ও এডিট উইন্ডো)
         ======================================================================= */}
      {editingEmp && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-3xl rounded-3xl p-6 sm:p-8 shadow-2xl relative my-8 max-h-[90vh] overflow-y-auto border-2 border-slate-300">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center font-black">
                  <Pencil className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">
                    {locale === 'bn' ? 'কর্মী তথ্য এডিট / হালনাগাদ করুন' : 'Edit Employee Information'}
                  </h3>
                  <div className="text-xs font-bold text-slate-500">
                    আইডি: <span className="text-red-700 font-black">#{editingEmp.empId}</span> | নাম: {editingEmp.nameBn || editingEmp.nameEn}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setEditingEmp(null)}
                className="p-2 text-slate-400 hover:text-slate-800 rounded-xl hover:bg-slate-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveEdit} className="space-y-5 pt-4 text-xs font-bold">
              {/* Photo Box & Basic Info */}
              <div className="flex flex-col sm:flex-row items-center gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div className="flex flex-col items-center gap-1.5 shrink-0">
                  <div className="relative group">
                    <img
                      src={resolveEmployeeAvatar(editPhotoUrl)}
                      onError={handleAvatarError}
                      alt="Employee"
                      className="w-20 h-24 object-cover rounded-xl border-2 border-slate-300 shadow-sm"
                    />
                    <button
                      type="button"
                      onClick={() => editPhotoInputRef.current?.click()}
                      className="absolute inset-0 bg-black/50 text-white rounded-xl opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-1 text-[10px] font-black"
                    >
                      <Camera className="w-4 h-4" />
                      <span>{isUploadingEditPhoto ? 'আপলোড হচ্ছে...' : 'ছবি পরিবর্তন'}</span>
                    </button>
                    <input
                      ref={editPhotoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleEditPhotoSelect}
                      className="hidden"
                    />
                  </div>
                  {!isDemoAvatarUrl(editPhotoUrl) && (
                    <button
                      type="button"
                      onClick={async () => {
                        const defaultAvatar = DEFAULT_AVATAR_URL;
                        const oldUrl = editPhotoUrl;
                        setEditPhotoUrl(defaultAvatar);
                        await deleteFileFromStorage(oldUrl).catch(() => {});
                        if (editingEmp && onUpdateEmployee) {
                          onUpdateEmployee({
                            ...editingEmp,
                            photoUrl: defaultAvatar,
                          });
                        }
                      }}
                      className="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-[10px] font-extrabold flex items-center gap-1 transition cursor-pointer"
                      title={locale === 'bn' ? 'সুপাবেস স্টোরেজ থেকে ছবি ডিলিট করুন' : 'Delete photo from Supabase Storage'}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{locale === 'bn' ? 'ছবি ডিলিট' : 'Delete Photo'}</span>
                    </button>
                  )}
                </div>

                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                  <div>
                    <label className="text-slate-700 block mb-1">১। শ্রমিকের নাম (বাংলা):</label>
                    <input
                      type="text"
                      required
                      value={editNameBn}
                      onChange={e => setEditNameBn(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-700 block mb-1">Name (English):</label>
                    <input
                      type="text"
                      value={editNameEn}
                      onChange={e => setEditNameEn(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-700 block mb-1">২। পিতার নামঃ</label>
                    <input
                      type="text"
                      value={editFatherName}
                      onChange={e => setEditFatherName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-700 block mb-1">৩। মাতার নামঃ</label>
                    <input
                      type="text"
                      value={editMotherName}
                      onChange={e => setEditMotherName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* Personal & Contact Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-slate-700 block mb-1">মোবাইল নংঃ</label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={e => setEditPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-slate-900 bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 block mb-1">জন্ম তারিখঃ</label>
                  <input
                    type="date"
                    value={editDob}
                    onChange={e => setEditDob(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 block mb-1">রক্তের গ্রুপঃ</label>
                  <select
                    value={editBloodGroup}
                    onChange={e => setEditBloodGroup(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-red-700 bg-white"
                  >
                    <option value="A+">A+</option>
                    <option value="A-">A-</option>
                    <option value="B+">B+</option>
                    <option value="B-">B-</option>
                    <option value="O+">O+</option>
                    <option value="O-">O-</option>
                    <option value="AB+">AB+</option>
                    <option value="AB-">AB-</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-700 block mb-1">জাতীয় পরিচয়পত্র (NID):</label>
                  <input
                    type="text"
                    value={editNid}
                    onChange={e => setEditNid(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 block mb-1">শিক্ষাগত যোগ্যতাঃ</label>
                  <input
                    type="text"
                    value={editEducation}
                    onChange={e => setEditEducation(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 block mb-1">অভিজ্ঞতাঃ</label>
                  <input
                    type="text"
                    value={editExperience}
                    onChange={e => setEditExperience(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 bg-white"
                  />
                </div>
              </div>

              {/* Address Details */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                <div>
                  <label className="text-slate-700 block mb-1">নিজ জেলা (৬৪ জেলা):</label>
                  <select
                    value={editDistrictId}
                    onChange={e => setEditDistrictId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 bg-white"
                  >
                    {BANGLADESH_DISTRICTS.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.nameBn} ({d.nameEn})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-700 block mb-1">স্থায়ী ঠিকানা (গ্রাম/উপজেলা):</label>
                  <input
                    type="text"
                    value={editPermDetails}
                    onChange={e => setEditPermDetails(e.target.value)}
                    placeholder="গ্রাম, ডাকঘর, উপজেলা"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 block mb-1">বর্তমান ঠিকানাঃ</label>
                  <input
                    type="text"
                    value={editPresentDetails}
                    onChange={e => setEditPresentDetails(e.target.value)}
                    placeholder="বর্তমান বাসস্থানের ঠিকানা"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 bg-white"
                  />
                </div>
              </div>

              {/* Official Office Details with 18 Sections Autocomplete */}
              <div className="bg-amber-50/60 p-4 rounded-2xl border border-amber-300 space-y-3">
                <div className="text-xs font-black text-amber-950 uppercase tracking-wider flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-amber-700" />
                  <span>অফিসিয়াল পদায়ন ও সেকশন (Official Employment)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="text-slate-700 block mb-1">পদবী ঃ</label>
                    <input
                      type="text"
                      value={editDesignation}
                      onChange={e => setEditDesignation(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 bg-white"
                    />
                  </div>

                  {/* Section with Autocomplete */}
                  <div className="relative">
                    <label className="text-slate-700 block mb-1">সেকশন (১৮টি) ঃ</label>
                    <input
                      type="text"
                      value={editSectionSearch}
                      onFocus={() => setIsEditSectionOpen(true)}
                      onChange={e => {
                        setEditSectionSearch(e.target.value);
                        setIsEditSectionOpen(true);
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-amber-400 font-black text-slate-900 bg-white"
                    />

                    {isEditSectionOpen && (
                      <div className="absolute z-50 left-0 right-0 mt-1 bg-white rounded-xl border-2 border-slate-300 shadow-xl max-h-48 overflow-y-auto divide-y divide-slate-100 p-1">
                        {editFilteredSections.map(s => (
                          <div
                            key={s.id}
                            onClick={() => {
                              setEditSection(s.nameEn);
                              setEditSectionSearch(s.nameEn);
                              setIsEditSectionOpen(false);
                            }}
                            className="px-2.5 py-1.5 hover:bg-amber-100 cursor-pointer text-xs font-bold text-slate-800 rounded-lg flex items-center justify-between"
                          >
                            <span>{s.nameEn} ({s.nameBn})</span>
                            {editSection === s.nameEn && <Check className="w-3.5 h-3.5 text-red-600" />}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-slate-700 block mb-1">বেতন (৳) ও ধরন (HO / Cash) ঃ</label>
                    <div className="space-y-1.5">
                      <input
                        type="number"
                        value={editSalary}
                        onChange={e => setEditSalary(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-slate-900 bg-white"
                      />
                      <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setEditSalaryType('HO')}
                          className={`flex-1 py-1 rounded-lg text-[11px] font-extrabold transition cursor-pointer ${
                            editSalaryType === 'HO' ? 'bg-[#0D0D0D] text-white' : 'text-slate-600'
                          }`}
                        >
                          HO (Bank)
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditSalaryType('Cash')}
                          className={`flex-1 py-1 rounded-lg text-[11px] font-extrabold transition cursor-pointer ${
                            editSalaryType === 'Cash' ? 'bg-[#EC1C24] text-white' : 'text-slate-600'
                          }`}
                        >
                          Cash
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="text-slate-700 block mb-1">ডিভাইস পিন (মেশিন) ঃ</label>
                    <input
                      type="text"
                      value={editDeviceCode}
                      onChange={e => setEditDeviceCode(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-red-700 bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* 4 Leave Quotas (CL, EL, SL, FL) */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div className="text-xs font-black text-slate-900 mb-2">
                  ছুটি বরাদ্দ কোটা (Leave Allocation):
                </div>
                <div className="grid grid-cols-4 gap-3 text-center">
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                    <span className="text-[10px] font-black text-emerald-800 block">CL (নৈমিত্তিক)</span>
                    <input
                      type="number"
                      value={editLeaveCL}
                      onChange={e => setEditLeaveCL(parseInt(e.target.value) || 0)}
                      className="w-full text-center font-black text-sm py-1 border-b border-slate-300 mt-1"
                    />
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                    <span className="text-[10px] font-black text-blue-800 block">EL (অর্জিত)</span>
                    <input
                      type="number"
                      value={editLeaveEL}
                      onChange={e => setEditLeaveEL(parseInt(e.target.value) || 0)}
                      className="w-full text-center font-black text-sm py-1 border-b border-slate-300 mt-1"
                    />
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                    <span className="text-[10px] font-black text-amber-800 block">SL (চিকিৎসা)</span>
                    <input
                      type="number"
                      value={editLeaveSL}
                      onChange={e => setEditLeaveSL(parseInt(e.target.value) || 0)}
                      className="w-full text-center font-black text-sm py-1 border-b border-slate-300 mt-1"
                    />
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                    <span className="text-[10px] font-black text-purple-800 block">FL (উৎসব)</span>
                    <input
                      type="number"
                      value={editLeaveFL}
                      onChange={e => setEditLeaveFL(parseInt(e.target.value) || 0)}
                      className="w-full text-center font-black text-sm py-1 border-b border-slate-300 mt-1"
                    />
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingEmp(null)}
                  className="px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-black transition"
                >
                  বাতিল (Cancel)
                </button>

                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 transition shadow-lg"
                >
                  <Save className="w-4 h-4" />
                  <span>হালনাগাদ সংরক্ষণ করুন (Save & Update)</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
