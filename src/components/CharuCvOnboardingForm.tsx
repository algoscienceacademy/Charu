/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Charu Ceramic Industries Ltd — Official CV-Format Employee Onboarding & Leave Entitlement
 * Designed strictly according to company documents:
 * 1. "CV (Charu New with Logo).pdf" (জীবন বৃত্তান্ত — Official Company CV Layout)
 * 2. "All Section name.pdf" (18 Official Factory Sections with Letter/Hover Autocomplete)
 * 3. 4 Leave Types (CL, EL, SL, FL) Quota Allocation Form at the bottom
 */

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { DEFAULT_AVATAR_URL } from '../utils/avatar';
import {
  User,
  Phone,
  Calendar,
  MapPin,
  Camera,
  Upload,
  Printer,
  CheckCircle2,
  Sparkles,
  Building2,
  Briefcase,
  Layers,
  Search,
  Check,
  RotateCcw,
  ShieldCheck,
  ChevronDown,
  Info,
  Clock,
  Heart,
  AlertCircle,
  X,
} from 'lucide-react';
import { Employee, LeaveBalance, Locale } from '../types';
import { BANGLADESH_DISTRICTS } from '../data/districts';
import { CHARU_FACTORY_SECTIONS, FactorySection } from '../data/charuSectionsData';
import { uploadFileToStorage, deleteFileFromStorage } from '../lib/supabase';
import { toBanglaDigits } from '../data/translations';
import type { ImportedExcelEmployee } from './ExcelOnboardingImport';

interface CharuCvOnboardingFormProps {
  employees: Employee[];
  locale: Locale;
  onAddEmployee: (emp: Employee) => void;
  onAddLeaveBalance?: (balance: LeaveBalance) => void;
  onSuccess?: (emp: Employee) => void;
  prefillData?: ImportedExcelEmployee | null;
  onClearPrefill?: () => void;
}

export const CharuCvOnboardingForm: React.FC<CharuCvOnboardingFormProps> = ({
  employees,
  locale,
  onAddEmployee,
  onAddLeaveBalance,
  onSuccess,
  prefillData,
  onClearPrefill,
}) => {
  // --------------------------------------------------------------------------
  // Auto-Generate Next Sequential ID & Device PIN
  // --------------------------------------------------------------------------
  const nextSeq = useMemo(() => {
    let maxNum = 1000;
    employees.forEach(e => {
      const num = parseInt(e.empId.replace(/\D/g, ''), 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
      const devNum = parseInt((e.deviceCode || '').replace(/\D/g, ''), 10);
      if (!isNaN(devNum) && devNum > maxNum) maxNum = devNum;
    });
    return maxNum + 1;
  }, [employees]);

  // Today's date in BD (UTC+6)
  const getBdToday = () => new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const bdToday = getBdToday();

  // --------------------------------------------------------------------------
  // 1 to 20 CV Fields State (Strictly Matching Company CV PDF)
  // --------------------------------------------------------------------------
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 1| শ্রমিকের নাম (Worker's Name)
  const [nameBn, setNameBn] = useState('');
  const [nameEn, setNameEn] = useState('');

  // 2| পিতার নাম (Father's Name)
  const [fatherNameBn, setFatherNameBn] = useState('');

  // 3| মাতার নাম (Mother's Name)
  const [motherNameBn, setMotherNameBn] = useState('');

  // 4| বর্তমান ঠিকানা (Present Address)
  const [presentVillage, setPresentVillage] = useState('');
  const [presentPostOffice, setPresentPostOffice] = useState('');
  const [presentUpazila, setPresentUpazila] = useState('');
  const [presentDistrict, setPresentDistrict] = useState('habiganj');

  // 5| স্থায়ী ঠিকানা (Permanent Address)
  const [sameAsPresent, setSameAsPresent] = useState(false);
  const [permVillage, setPermVillage] = useState('');
  const [permPostOffice, setPermPostOffice] = useState('');
  const [permUpazila, setPermUpazila] = useState('');
  const [permDistrict, setPermDistrict] = useState('habiganj');

  // Sync permanent when "same as present" is toggled
  useEffect(() => {
    if (sameAsPresent) {
      setPermVillage(presentVillage);
      setPermPostOffice(presentPostOffice);
      setPermUpazila(presentUpazila);
      setPermDistrict(presentDistrict);
    }
  }, [sameAsPresent, presentVillage, presentPostOffice, presentUpazila, presentDistrict]);

  // 6| জাতীয়তা (Nationality)
  const [nationality, setNationality] = useState('বাংলাদেশী');

  // 7| ধর্ম (Religion)
  const [religion, setReligion] = useState('ইসলাম');

  // 8| জন্ম তারিখ (Date of Birth)
  const [dob, setDob] = useState('1998-01-01');

  // 9| বয়স (Age - auto calculated)
  const computedAge = useMemo(() => {
    if (!dob) return 26;
    const birthYear = new Date(dob).getFullYear();
    const currentYear = new Date().getFullYear();
    return Math.max(18, currentYear - birthYear);
  }, [dob]);
  const [manualAge, setManualAge] = useState<string>('');
  const displayAge = manualAge || String(computedAge);

  // 10| জাতীয় পরিচয়পত্র নং (যদি থাকে)
  const [nidNumber, setNidNumber] = useState('');

  // 11| বৈবাহিক অবস্থা (Marital Status)
  const [maritalStatus, setMaritalStatus] = useState('বিবাহিত');

  // 12| রক্তের গ্রুপ (Blood Group)
  const [bloodGroup, setBloodGroup] = useState('B+');

  // 13| শিক্ষাগত যোগ্যতা (Educational Qualification)
  const [education, setEducation] = useState('৮ম শ্রেণি পাস');

  // 14| অভিজ্ঞতা (Experience)
  const [experience, setExperience] = useState('নতুন (ফ্রেশার)');

  // 15| সনাক্তকারী চিহ্ন (যদি থাকে)
  const [idMark, setIdMark] = useState('');

  // 16| উচ্চতা (Height)
  const [height, setHeight] = useState('৫\' ৫"');

  // 17| মোবাইল নং (Mobile No.)
  const [phone, setPhone] = useState('017');

  // 18| সার্ভিস বই খোলার তারিখ (Service Book Opening Date)
  const [serviceBookDate, setServiceBookDate] = useState(bdToday);

  // 19| প্রশিক্ষণ বা বিশেষ দক্ষতা (যদি থাকে)
  const [specialSkills, setSpecialSkills] = useState('');

  // 20| পরিচয়দানকারীর নাম, আইডি ও বিভাগ (Introducer Name, ID, Section)
  const [referrerEmpId, setReferrerEmpId] = useState('');
  const [referrerName, setReferrerName] = useState('');
  const [referrerSection, setReferrerSection] = useState('');

  // Handle introducer auto-lookup from existing employees
  const handleIntroducerIdChange = (id: string) => {
    setReferrerEmpId(id);
    const found = employees.find(e => e.empId.toLowerCase() === id.trim().toLowerCase() || e.deviceCode === id.trim());
    if (found) {
      setReferrerName(found.nameBn || found.nameEn);
      setReferrerSection(found.employment?.sectionName || found.employment?.deptName || '');
    }
  };

  // --------------------------------------------------------------------------
  // Office Employment Section (Bottom of CV)
  // --------------------------------------------------------------------------
  const [designation, setDesignation] = useState('কাস্টিং কারিগর (Casting Craftsman)');
  const [selectedSection, setSelectedSection] = useState<string>('Casting');
  const [sectionSearch, setSectionSearch] = useState<string>('Casting');
  const [isSectionOpen, setIsSectionOpen] = useState<boolean>(false);
  const [activeLetterFilter, setActiveLetterFilter] = useState<string>('ALL');

  const [grossSalary, setGrossSalary] = useState('22000');
  const [salaryType, setSalaryType] = useState<'HO' | 'Cash'>('HO');
  const [joinDate, setJoinDate] = useState(bdToday);
  const [empId, setEmpId] = useState(`EMP-${String(nextSeq).slice(-3) || nextSeq}`);
  const [deviceCode, setDeviceCode] = useState(String(nextSeq));

  // Auto-fill form fields when a row is loaded from Excel Onboarding Import
  useEffect(() => {
    if (!prefillData) return;
    setNameBn(prefillData.nameEn || '');
    setNameEn(prefillData.nameEn || '');
    setEmpId(prefillData.empId || '');
    setDeviceCode(prefillData.deviceCode || prefillData.empId || '');
    setDesignation(prefillData.designation || '');
    setSelectedSection(prefillData.mappedSection || 'Common');
    setSectionSearch(prefillData.mappedSection || 'Common');
    if (prefillData.joinDate) setJoinDate(prefillData.joinDate);
    if (prefillData.dob) setDob(prefillData.dob);
    if (prefillData.phone) setPhone(prefillData.phone);
    if (prefillData.bloodGroup) setBloodGroup(prefillData.bloodGroup);
    if (prefillData.salaryType) setSalaryType(prefillData.salaryType);
    if (prefillData.nid || prefillData.bc) setNidNumber(prefillData.nid || prefillData.bc);
    if (prefillData.education) setEducation(prefillData.education);
    if (prefillData.districtId) {
      setPresentDistrict(prefillData.districtId);
      setPermDistrict(prefillData.districtId);
    }
    if (prefillData.age) setManualAge(prefillData.age);
    if (onClearPrefill) onClearPrefill();
  }, [prefillData, onClearPrefill]);

  // --------------------------------------------------------------------------
  // Section Hover / Autocomplete Filtering (All 18 Sections)
  // When user types 'C', Casting & Common appear
  // --------------------------------------------------------------------------
  const filteredSections = useMemo(() => {
    const q = sectionSearch.trim().toLowerCase();
    return CHARU_FACTORY_SECTIONS.filter(sec => {
      // Check letter pill filter
      if (activeLetterFilter !== 'ALL') {
        if (!sec.nameEn.toUpperCase().startsWith(activeLetterFilter)) return false;
      }
      if (!q) return true;
      return (
        sec.nameEn.toLowerCase().includes(q) ||
        sec.nameBn.toLowerCase().includes(q) ||
        sec.id.toLowerCase().includes(q) ||
        (sec.category && sec.category.toLowerCase().includes(q))
      );
    });
  }, [sectionSearch, activeLetterFilter]);

  // Section letters for quick hover filter
  const sectionLetters = useMemo(() => {
    const set = new Set<string>();
    CHARU_FACTORY_SECTIONS.forEach(s => set.add(s.nameEn.charAt(0).toUpperCase()));
    return Array.from(set).sort();
  }, []);

  // --------------------------------------------------------------------------
  // Leave Entitlement Form State (CL, EL, SL, FL)
  // --------------------------------------------------------------------------
  const [leaveCL, setLeaveCL] = useState<number>(10); // Casual Leave
  const [leaveEL, setLeaveEL] = useState<number>(16); // Earned Leave
  const [leaveSL, setLeaveSL] = useState<number>(14); // Sick Leave
  const [leaveFL, setLeaveFL] = useState<number>(13); // Festival Leave

  const totalLeaveDays = useMemo(() => {
    return (Number(leaveCL) || 0) + (Number(leaveEL) || 0) + (Number(leaveSL) || 0) + (Number(leaveFL) || 0);
  }, [leaveCL, leaveEL, leaveSL, leaveFL]);

  // Quick preset buttons for leaves
  const applyLeavePreset = (type: 'standard' | 'probation' | 'executive') => {
    if (type === 'standard') {
      setLeaveCL(10);
      setLeaveEL(16);
      setLeaveSL(14);
      setLeaveFL(13);
    } else if (type === 'probation') {
      setLeaveCL(10);
      setLeaveEL(0); // No EL in first year
      setLeaveSL(14);
      setLeaveFL(13);
    } else if (type === 'executive') {
      setLeaveCL(12);
      setLeaveEL(18);
      setLeaveSL(14);
      setLeaveFL(13);
    }
  };

  // --------------------------------------------------------------------------
  // Photo Handling
  // --------------------------------------------------------------------------
  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Fast client preview
    const reader = new FileReader();
    reader.onload = evt => {
      if (evt.target?.result) setPhotoUrl(evt.target.result as string);
    };
    reader.readAsDataURL(file);

    // Upload to Supabase Storage avatars
    const previousPhotoUrl = photoUrl;
    try {
      setIsUploadingPhoto(true);
      const ext = file.name.split('.').pop() || 'jpg';
      const path = `employee-photos/${empId}-${Date.now()}.${ext}`;
      const publicUrl = await uploadFileToStorage('avatars', path, file);
      if (publicUrl) {
        setPhotoUrl(publicUrl);
        if (previousPhotoUrl && previousPhotoUrl !== publicUrl) {
          deleteFileFromStorage(previousPhotoUrl).catch(() => {});
        }
      }
    } catch (err) {
      console.warn('Storage upload note:', err);
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  // --------------------------------------------------------------------------
  // Submit & Save Onboarding + Leaves
  // --------------------------------------------------------------------------
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successBanner, setSuccessBanner] = useState<{ empName: string; empId: string } | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameBn.trim()) {
      alert(locale === 'bn' ? 'অনুগ্রহ করে শ্রমিকের নাম বাংলায় লিখুন।' : 'Please enter employee name in Bangla.');
      return;
    }

    const cleanEmpId = empId.trim() || `EMP-${nextSeq}`;
    if (employees.some(existing => String(existing.empId).trim().toLowerCase() === cleanEmpId.toLowerCase())) {
      alert(
        locale === 'bn'
          ? `Employee ID #${cleanEmpId} ইতিমধ্যেই ডাটাবেজে আছে! ডুপ্লিকেট আইডি অনুমোদিত নয়।`
          : `Employee ID #${cleanEmpId} already exists! Duplicate Employee IDs are not allowed.`
      );
      return;
    }
    setIsSubmitting(true);
    const cleanDeviceCode = deviceCode.trim() || String(nextSeq);
    const selectedSecObj = CHARU_FACTORY_SECTIONS.find(
      s => s.nameEn.toLowerCase() === selectedSection.toLowerCase() || s.nameBn === selectedSection
    );

    const newEmp: Employee = {
      empId: cleanEmpId,
      deviceCode: cleanDeviceCode,
      nameBn: nameBn.trim(),
      nameEn: nameEn.trim() || nameBn.trim(),
      photoUrl: photoUrl || DEFAULT_AVATAR_URL,
      gender: 'male',
      dob,
      phone: phone.trim(),
      workEmail: `emp${cleanDeviceCode}@charuceramic.com`,
      homeDistrictId: permDistrict,
      address: {
        present: {
          divisionId: 'sylhet',
          districtId: presentDistrict,
          upazila: presentUpazila,
          details: `গ্রাম: ${presentVillage}, ডাকঘর: ${presentPostOffice}, উপজেলা: ${presentUpazila}, জেলা: ${presentDistrict}`,
        },
        permanent: {
          divisionId: 'sylhet',
          districtId: permDistrict,
          upazila: permUpazila,
          details: `গ্রাম: ${permVillage}, ডাকঘর: ${permPostOffice}, উপজেলা: ${permUpazila}, জেলা: ${permDistrict}`,
        },
      },
      employment: {
        joinDate,
        confirmationDate: null,
        type: 'permanent',
        deptId: selectedSecObj?.category.toLowerCase() || 'production',
        deptName: selectedSecObj?.nameEn || selectedSection,
        sectionId: selectedSecObj?.id || 'casting',
        sectionName: selectedSecObj?.nameEn || selectedSection,
        designationId: 'desig-6',
        designationName: designation.trim() || 'কাস্টিং কারিগর',
        gradeId: 'G-6',
        locationId: 'factory-habiganj',
        managerEmpId: referrerEmpId || '1012',
        hodEmpId: '1003',
      },
      schedule: {
        defaultShiftId: 'general',
        weeklyOff: {
          mode: 'weekday',
          weekday: 5,
        },
      },
      status: 'active',
      privateInfo: {
        nid: nidNumber.trim(),
        bloodGroup,
        bank: {
          bankName: 'Dutch-Bangla Bank PLC',
          branch: 'Madhabpur Branch',
          accountNo: `701.105.${cleanDeviceCode}99`,
          routing: '090360452',
        },
        family: [
          { name: fatherNameBn, relation: 'Father', phone },
          { name: motherNameBn, relation: 'Mother', phone },
        ],
        emergencyContact: { name: fatherNameBn || 'Family', phone },
        salary: {
          gross: Number(grossSalary) || 22000,
          basic: Math.round((Number(grossSalary) || 22000) * 0.6),
          structureId: salaryType === 'HO' ? 'grade-ho-bank' : 'grade-cash',
          salaryType,
        },
      },
      isActive: true,
      fatherNameBn: fatherNameBn.trim(),
      motherNameBn: motherNameBn.trim(),
      proRataLeaves: {
        CL: Number(leaveCL) || 10,
        SL: Number(leaveSL) || 14,
        FL: Number(leaveFL) || 13,
        EL: Number(leaveEL) || 16,
        total: totalLeaveDays,
      },
      reference: {
        empId: referrerEmpId.trim(),
        nameBn: referrerName.trim(),
        sectionName: referrerSection.trim(),
      },
    };

    // 1. Add Employee to state & Supabase
    onAddEmployee(newEmp);

    // 2. Add Leave Balance for the 4 leave types
    if (onAddLeaveBalance) {
      const balanceObj: LeaveBalance = {
        empId: cleanEmpId,
        year: new Date().getFullYear(),
        balances: {
          CL: { entitled: Number(leaveCL) || 10, used: 0, pending: 0, carried: 0 },
          EL: { entitled: Number(leaveEL) || 16, used: 0, pending: 0, carried: 0 },
          SL: { entitled: Number(leaveSL) || 14, used: 0, pending: 0, carried: 0 },
          FL: { entitled: Number(leaveFL) || 13, used: 0, pending: 0, carried: 0 },
        },
      };
      onAddLeaveBalance(balanceObj);
    }

    setIsSubmitting(false);
    setSuccessBanner({ empName: newEmp.nameBn, empId: cleanEmpId });
    if (onSuccess) onSuccess(newEmp);

    // Scroll to top to see confirmation
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // --------------------------------------------------------------------------
  // Print Official CV (Paper Layout Reproduction)
  // --------------------------------------------------------------------------
  const [isPrintPreview, setIsPrintPreview] = useState(false);

  const handlePrint = () => {
    setIsPrintPreview(true);
    setTimeout(() => {
      window.print();
    }, 300);
  };

  // Reset form
  const handleReset = () => {
    setNameBn('');
    setNameEn('');
    setFatherNameBn('');
    setMotherNameBn('');
    setPresentVillage('');
    setPresentPostOffice('');
    setPresentUpazila('');
    setPermVillage('');
    setPermPostOffice('');
    setPermUpazila('');
    setNidNumber('');
    setIdMark('');
    setSpecialSkills('');
    setReferrerEmpId('');
    setReferrerName('');
    setReferrerSection('');
    setPhotoUrl('');
    setSuccessBanner(null);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Success Notification Banner */}
      {successBanner && (
        <div className="bg-emerald-50 border-2 border-emerald-500 rounded-3xl p-5 shadow-lg flex items-center justify-between gap-4 animate-in fade-in slide-in-from-top-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500 text-white flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h4 className="text-lg font-black text-emerald-950">
                {locale === 'bn' ? 'অনবোর্ডিং সফলভাবে সম্পন্ন হয়েছে!' : 'Onboarding Completed Successfully!'}
              </h4>
              <p className="text-sm font-semibold text-emerald-800">
                {locale === 'bn'
                  ? `কর্মী: ${successBanner.empName} | আইডি: ${successBanner.empId} এবং ৪টি ছুটির কোটা (CL, EL, SL, FL) ডেটাবেসে সংরক্ষিত হয়েছে।`
                  : `Employee: ${successBanner.empName} | ID: ${successBanner.empId} and 4 leave balances saved.`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow flex items-center gap-1.5 transition"
            >
              <Printer className="w-4 h-4" />
              <span>{locale === 'bn' ? 'সিভি প্রিন্ট করুন' : 'Print CV'}</span>
            </button>
            <button
              type="button"
              onClick={() => setSuccessBanner(null)}
              className="p-2 text-emerald-600 hover:text-emerald-900 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Action Header Bar */}
      <div className="bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#0F172A] text-white rounded-3xl p-6 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-slate-700">
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <span className="px-2.5 py-0.5 rounded-full bg-red-600 text-white text-xs font-extrabold uppercase tracking-widest">
              OFFICIAL CV FORM
            </span>
            <span className="text-xs text-slate-300 font-medium">
              Charu Ceramic Industries Ltd. — জীবন বৃত্তান্ত ফরম
            </span>
          </div>
          <h2 className="text-2xl font-black tracking-tight text-white flex items-center gap-2">
            {locale === 'bn' ? 'কর্মী অনবোর্ডিং ও জীবন বৃত্তান্ত ফরম' : 'Employee Onboarding & CV Form'}
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">
            {locale === 'bn'
              ? 'কোম্পানির অফিসিয়াল সিভির ছক অনুযায়ী নির্ভুল এন্ট্রি এবং নিচে ৪টি বার্ষিক ছুটির বরাদ্দ (CL, EL, SL, FL)'
              : 'Official company CV format matching paper document with CL, EL, SL, FL quota allocation below.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handlePrint}
            className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-black border border-white/20 flex items-center gap-1.5 transition shadow-sm"
          >
            <Printer className="w-4 h-4 text-amber-400" />
            <span>{locale === 'bn' ? 'প্রিন্ট প্রিভিউ' : 'Print Preview'}</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-600 flex items-center gap-1.5 transition"
          >
            <RotateCcw className="w-4 h-4" />
            <span>{locale === 'bn' ? 'রিসেট' : 'Reset'}</span>
          </button>
        </div>
      </div>

      {/* ======================================================================
          THE OFFICIAL CV DOCUMENT CONTAINER (MATCHING PAPER CV PDF)
         ====================================================================== */}
      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="bg-white rounded-3xl border-2 border-slate-300 p-6 sm:p-10 shadow-2xl relative overflow-hidden text-slate-900 font-sans">
          {/* Top Document Header with Both Logos */}
          <div className="flex items-start justify-between pb-6 border-b-2 border-slate-200 gap-4">
            {/* Left Logo: CHARU STYLISH LIVING */}
            <div className="flex flex-col items-start">
              <img
                src="./assets/charu_cv_logo.png"
                alt="Charu Stylish Living"
                className="h-12 sm:h-14 object-contain"
                onError={e => {
                  // Fallback styled text if image missing
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
              <div className="text-[11px] font-black tracking-widest text-slate-600 uppercase mt-0.5">
                CHARU CERAMIC INDUSTRIES LTD.
              </div>
            </div>

            {/* Center Document Title */}
            <div className="text-center pt-2">
              <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-wider underline decoration-slate-900 decoration-2 underline-offset-8">
                জীবন বৃত্তান্ত
              </h1>
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-widest mt-2">
                CURRICULUM VITAE / BIO-DATA
              </div>
            </div>

            {/* Right Logo: COTTO */}
            <div className="flex flex-col items-end">
              <img
                src="./assets/cotto_cv_logo.png"
                alt="COTTO"
                className="h-12 sm:h-14 object-contain"
                onError={e => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            </div>
          </div>

          {/* Top Right Photo Box (Standard Passport Size 35x45mm) */}
          <div className="flex justify-end pt-4 pb-2">
            <div className="w-32 h-40 border-2 border-dashed border-slate-400 bg-slate-50 rounded-2xl flex flex-col items-center justify-center p-2 relative group hover:border-slate-800 transition overflow-hidden shadow-inner">
              {photoUrl ? (
                <>
                  <img src={photoUrl} alt="Employee" className="w-full h-full object-cover rounded-xl" />
                  <button
                    type="button"
                    onClick={() => {
                      const urlToDelete = photoUrl;
                      setPhotoUrl('');
                      if (urlToDelete) {
                        deleteFileFromStorage(urlToDelete).catch(() => {});
                      }
                    }}
                    className="absolute top-1 right-1 w-6 h-6 rounded-full bg-red-600 text-white flex items-center justify-center shadow hover:bg-red-700 transition"
                    title={locale === 'bn' ? 'সুপাবেস স্টোরেজ থেকে ছবি ডিলিট করুন' : 'Delete Photo from Storage'}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="cursor-pointer flex flex-col items-center text-center p-2"
                >
                  <div className="w-10 h-10 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center mb-1 group-hover:bg-slate-300 transition">
                    <Camera className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-black text-slate-800">ছবি (Photo)</span>
                  <span className="text-[10px] text-slate-500 mt-0.5">পাসপোর্ট সাইজ ছবি আপলোড করুন</span>
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoSelect}
                className="hidden"
              />
            </div>
          </div>

          {/* =================================================================
              NUMBERED CV FIELDS (1 to 20 EXACTLY AS IN PDF)
             ================================================================= */}
          <div className="space-y-4 pt-2 text-sm">
            {/* ১। শ্রমিকের নাম */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center py-1.5 border-b border-slate-100">
              <label className="md:col-span-3 font-extrabold text-slate-900 flex items-center gap-1.5">
                <span className="text-red-700 font-black">১।</span>
                <span>শ্রমিকের নামঃ</span>
                <span className="text-xs text-slate-500 font-normal">(Name)</span>
              </label>
              <div className="md:col-span-5">
                <input
                  type="text"
                  required
                  value={nameBn}
                  onChange={e => setNameBn(e.target.value)}
                  placeholder="বাংলা নাম (যেমন: মোঃ রহিম উদ্দিন)"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 font-semibold focus:ring-2 focus:ring-slate-900 focus:border-slate-900 transition text-sm"
                />
              </div>
              <div className="md:col-span-4">
                <input
                  type="text"
                  value={nameEn}
                  onChange={e => setNameEn(e.target.value)}
                  placeholder="English Name (e.g. Md. Rahim Uddin)"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 font-medium focus:ring-2 focus:ring-slate-900 focus:border-slate-900 transition text-sm"
                />
              </div>
            </div>

            {/* ২। পিতার নাম */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center py-1.5 border-b border-slate-100">
              <label className="md:col-span-3 font-extrabold text-slate-900 flex items-center gap-1.5">
                <span className="text-red-700 font-black">২।</span>
                <span>পিতার নামঃ</span>
                <span className="text-xs text-slate-500 font-normal">(Father's Name)</span>
              </label>
              <div className="md:col-span-9">
                <input
                  type="text"
                  required
                  value={fatherNameBn}
                  onChange={e => setFatherNameBn(e.target.value)}
                  placeholder="পিতার নাম লিখুন"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 font-medium focus:ring-2 focus:ring-slate-900 focus:border-slate-900 transition text-sm"
                />
              </div>
            </div>

            {/* ৩। মাতার নাম */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center py-1.5 border-b border-slate-100">
              <label className="md:col-span-3 font-extrabold text-slate-900 flex items-center gap-1.5">
                <span className="text-red-700 font-black">৩।</span>
                <span>মাতার নামঃ</span>
                <span className="text-xs text-slate-500 font-normal">(Mother's Name)</span>
              </label>
              <div className="md:col-span-9">
                <input
                  type="text"
                  required
                  value={motherNameBn}
                  onChange={e => setMotherNameBn(e.target.value)}
                  placeholder="মাতার নাম লিখুন"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 font-medium focus:ring-2 focus:ring-slate-900 focus:border-slate-900 transition text-sm"
                />
              </div>
            </div>

            {/* ৪। বর্তমান ঠিকানা */}
            <div className="py-2 border-b border-slate-100 space-y-2">
              <label className="font-extrabold text-slate-900 flex items-center gap-1.5">
                <span className="text-red-700 font-black">৪।</span>
                <span>বর্তমান ঠিকানাঃ</span>
                <span className="text-xs text-slate-500 font-normal">(Present Address)</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pl-4">
                <div>
                  <span className="text-xs font-bold text-slate-700 block mb-1">গ্রামঃ (Village)</span>
                  <input
                    type="text"
                    value={presentVillage}
                    onChange={e => setPresentVillage(e.target.value)}
                    placeholder="গ্রামের নাম"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-slate-900"
                  />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-700 block mb-1">ডাকঘরঃ (Post Office)</span>
                  <input
                    type="text"
                    value={presentPostOffice}
                    onChange={e => setPresentPostOffice(e.target.value)}
                    placeholder="ডাকঘর"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-slate-900"
                  />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-700 block mb-1">উপজেলাঃ (Upazila)</span>
                  <input
                    type="text"
                    value={presentUpazila}
                    onChange={e => setPresentUpazila(e.target.value)}
                    placeholder="উপজেলা (যেমন: মাধবপুর)"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-slate-900"
                  />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-700 block mb-1">জেলাঃ (District)</span>
                  <select
                    value={presentDistrict}
                    onChange={e => setPresentDistrict(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-slate-900 bg-white"
                  >
                    {BANGLADESH_DISTRICTS.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.nameBn} ({d.nameEn})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* ৫। স্থায়ী ঠিকানা */}
            <div className="py-2 border-b border-slate-100 space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">৫।</span>
                  <span>স্থায়ী ঠিকানাঃ</span>
                  <span className="text-xs text-slate-500 font-normal">(Permanent Address)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-xs font-black text-slate-700 bg-slate-100 hover:bg-slate-200 px-3 py-1 rounded-lg transition">
                  <input
                    type="checkbox"
                    checked={sameAsPresent}
                    onChange={e => setSameAsPresent(e.target.checked)}
                    className="w-4 h-4 text-slate-900 rounded focus:ring-slate-800"
                  />
                  <span>বর্তমান ও স্থায়ী ঠিকানা একই (Same as Present)</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pl-4">
                <div>
                  <span className="text-xs font-bold text-slate-700 block mb-1">গ্রামঃ (Village)</span>
                  <input
                    type="text"
                    disabled={sameAsPresent}
                    value={permVillage}
                    onChange={e => setPermVillage(e.target.value)}
                    placeholder="গ্রামের নাম"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-slate-900 disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-700 block mb-1">ডাকঘরঃ (Post Office)</span>
                  <input
                    type="text"
                    disabled={sameAsPresent}
                    value={permPostOffice}
                    onChange={e => setPermPostOffice(e.target.value)}
                    placeholder="ডাকঘর"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-slate-900 disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-700 block mb-1">উপজেলাঃ (Upazila)</span>
                  <input
                    type="text"
                    disabled={sameAsPresent}
                    value={permUpazila}
                    onChange={e => setPermUpazila(e.target.value)}
                    placeholder="উপজেলা"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-slate-900 disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-700 block mb-1">জেলাঃ (District)</span>
                  <select
                    disabled={sameAsPresent}
                    value={permDistrict}
                    onChange={e => setPermDistrict(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-slate-900 bg-white disabled:bg-slate-100"
                  >
                    {BANGLADESH_DISTRICTS.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.nameBn} ({d.nameEn})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* ৬। জাতীয়তা ও ৭। ধর্ম */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 py-1.5 border-b border-slate-100">
              <div className="md:col-span-6 flex items-center gap-3">
                <label className="w-36 font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">৬।</span>
                  <span>জাতীয়তাঃ</span>
                </label>
                <input
                  type="text"
                  value={nationality}
                  onChange={e => setNationality(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-semibold"
                />
              </div>

              <div className="md:col-span-6 flex items-center gap-3">
                <label className="w-32 font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">৭।</span>
                  <span>ধর্মঃ</span>
                </label>
                <select
                  value={religion}
                  onChange={e => setReligion(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-semibold bg-white"
                >
                  <option value="ইসলাম">ইসলাম (Islam)</option>
                  <option value="হিন্দু">হিন্দু (Hinduism)</option>
                  <option value="খ্রিস্টান">খ্রিস্টান (Christianity)</option>
                  <option value="বৌদ্ধ">বৌদ্ধ (Buddhism)</option>
                  <option value="অন্যান্য">অন্যান্য (Other)</option>
                </select>
              </div>
            </div>

            {/* ৮। জন্ম তারিখ ও ৯। বয়স */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 py-1.5 border-b border-slate-100">
              <div className="md:col-span-6 flex items-center gap-3">
                <label className="w-36 font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">৮।</span>
                  <span>জন্ম তারিখঃ</span>
                </label>
                <input
                  type="date"
                  value={dob}
                  onChange={e => setDob(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-semibold"
                />
              </div>

              <div className="md:col-span-6 flex items-center gap-3">
                <label className="w-32 font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">৯।</span>
                  <span>বয়সঃ</span>
                </label>
                <div className="flex-1 flex items-center gap-2">
                  <input
                    type="text"
                    value={displayAge}
                    onChange={e => setManualAge(e.target.value)}
                    placeholder="বয়স"
                    className="w-24 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-bold text-center bg-slate-50"
                  />
                  <span className="text-xs font-bold text-slate-600">
                    বছর ({toBanglaDigits(displayAge)} Years)
                  </span>
                </div>
              </div>
            </div>

            {/* ১০। জাতীয় পরিচয়পত্র নং (যদি থাকে) */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center py-1.5 border-b border-slate-100">
              <label className="md:col-span-4 font-extrabold text-slate-900 flex items-center gap-1.5">
                <span className="text-red-700 font-black">১০।</span>
                <span>জাতীয় পরিচয়পত্র নং (যদি থাকে)ঃ</span>
              </label>
              <div className="md:col-span-8">
                <input
                  type="text"
                  value={nidNumber}
                  onChange={e => setNidNumber(e.target.value)}
                  placeholder="১০ অথবা ১৭ ডিজিটের এনআইডি নং (ঐচ্ছিক)"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-medium"
                />
              </div>
            </div>

            {/* ১১। বৈবাহিক অবস্থা ও ১২। রক্তের গ্রুপ */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 py-1.5 border-b border-slate-100">
              <div className="md:col-span-6 flex items-center gap-3">
                <label className="w-36 font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">১১।</span>
                  <span>বৈবাহিক অবস্থাঃ</span>
                </label>
                <select
                  value={maritalStatus}
                  onChange={e => setMaritalStatus(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-semibold bg-white"
                >
                  <option value="বিবাহিত">বিবাহিত (Married)</option>
                  <option value="অবিবাহিত">অবিবাহিত (Unmarried)</option>
                  <option value="তালাকপ্রাপ্ত">তালাকপ্রাপ্ত (Divorced)</option>
                  <option value="বিধবা / বিপত্নীক">বিধবা / বিপত্নীক (Widowed)</option>
                </select>
              </div>

              <div className="md:col-span-6 flex items-center gap-3">
                <label className="w-32 font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">১২।</span>
                  <span>রক্তের গ্রুপঃ</span>
                </label>
                <select
                  value={bloodGroup}
                  onChange={e => setBloodGroup(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-black text-red-700 bg-white"
                >
                  <option value="A+">A Positive (A+)</option>
                  <option value="A-">A Negative (A-)</option>
                  <option value="B+">B Positive (B+)</option>
                  <option value="B-">B Negative (B-)</option>
                  <option value="O+">O Positive (O+)</option>
                  <option value="O-">O Negative (O-)</option>
                  <option value="AB+">AB Positive (AB+)</option>
                  <option value="AB-">AB Negative (AB-)</option>
                </select>
              </div>
            </div>

            {/* ১৩। শিক্ষাগত যোগ্যতা ও ১৪। অভিজ্ঞতা */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 py-1.5 border-b border-slate-100">
              <div className="md:col-span-6 flex items-center gap-3">
                <label className="w-36 font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">১৩।</span>
                  <span>শিক্ষাগত যোগ্যতাঃ</span>
                </label>
                <input
                  type="text"
                  value={education}
                  onChange={e => setEducation(e.target.value)}
                  placeholder="যেমন: ৮ম শ্রেণি / এসএসসি"
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-medium"
                />
              </div>

              <div className="md:col-span-6 flex items-center gap-3">
                <label className="w-32 font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">১৪।</span>
                  <span>অভিজ্ঞতাঃ</span>
                </label>
                <input
                  type="text"
                  value={experience}
                  onChange={e => setExperience(e.target.value)}
                  placeholder="যেমন: ২ বছর / নতুন"
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-medium"
                />
              </div>
            </div>

            {/* ১৫। সনাক্তকারী চিহ্ন ও ১৬। উচ্চতা */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 py-1.5 border-b border-slate-100">
              <div className="md:col-span-6 flex items-center gap-3">
                <label className="w-36 font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">১৫।</span>
                  <span>সনাক্তকারী চিহ্নঃ</span>
                </label>
                <input
                  type="text"
                  value={idMark}
                  onChange={e => setIdMark(e.target.value)}
                  placeholder="যদি থাকে (যেমন: কপালে কাটা দাগ)"
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-medium"
                />
              </div>

              <div className="md:col-span-6 flex items-center gap-3">
                <label className="w-32 font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">১৬।</span>
                  <span>উচ্চতা ঃ</span>
                </label>
                <input
                  type="text"
                  value={height}
                  onChange={e => setHeight(e.target.value)}
                  placeholder="যেমন: ৫ ফুট ৬ ইঞ্চি"
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-medium"
                />
              </div>
            </div>

            {/* ১৭। মোবাইল নং ও ১৮। সার্ভিস বই খোলার তারিখ */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 py-1.5 border-b border-slate-100">
              <div className="md:col-span-6 flex items-center gap-3">
                <label className="w-36 font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">১৭।</span>
                  <span>মোবাইল নংঃ</span>
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-bold tracking-wider"
                />
              </div>

              <div className="md:col-span-6 flex items-center gap-3">
                <label className="w-44 font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span className="text-red-700 font-black">১৮।</span>
                  <span>সার্ভিস বই খোলার তারিখঃ</span>
                </label>
                <input
                  type="date"
                  value={serviceBookDate}
                  onChange={e => setServiceBookDate(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-semibold"
                />
              </div>
            </div>

            {/* ১৯। প্রশিক্ষণ বা বিশেষ দক্ষতা (যদি থাকে) */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center py-1.5 border-b border-slate-100">
              <label className="md:col-span-4 font-extrabold text-slate-900 flex items-center gap-1.5">
                <span className="text-red-700 font-black">১৯।</span>
                <span>প্রশিক্ষণ বা বিশেষ দক্ষতা (যদি থাকে)ঃ</span>
              </label>
              <div className="md:col-span-8">
                <input
                  type="text"
                  value={specialSkills}
                  onChange={e => setSpecialSkills(e.target.value)}
                  placeholder="যেমন: হাই প্রেশার কাস্টিং ডাই সেটিং, ফর্ক-লিফট ড্রাইভিং"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-medium"
                />
              </div>
            </div>

            {/* ২০। পরিচয়দানকারীর নাম, আইডি ও বিভাগ */}
            <div className="py-2 border-b-2 border-slate-200 space-y-2">
              <label className="font-extrabold text-slate-900 flex items-center gap-1.5">
                <span className="text-red-700 font-black">২০।</span>
                <span>পরিচয়দানকারীর তথ্যঃ</span>
                <span className="text-xs text-slate-500 font-normal">(Internal Reference / Introducer)</span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pl-4">
                <div>
                  <span className="text-xs font-bold text-slate-700 block mb-1">পরিচয়দানকারীর নামঃ</span>
                  <input
                    type="text"
                    value={referrerName}
                    onChange={e => setReferrerName(e.target.value)}
                    placeholder="রেফারেন্স কর্মীর নাম"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-medium"
                  />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-700 block mb-1">
                    আইডিঃ (অটো-লুকআপ)
                  </span>
                  <input
                    type="text"
                    value={referrerEmpId}
                    onChange={e => handleIntroducerIdChange(e.target.value)}
                    placeholder="যেমন: 1001, 1012"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-bold text-slate-900 bg-amber-50/50"
                  />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-700 block mb-1">বিভাগঃ</span>
                  <input
                    type="text"
                    value={referrerSection}
                    onChange={e => setReferrerSection(e.target.value)}
                    placeholder="বিভাগ / সেকশন"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-medium"
                  />
                </div>
              </div>
            </div>

            {/* =================================================================
                OFFICIAL APPOINTMENT SECTION (BOTTOM OF OFFICIAL CV)
               ================================================================= */}
            <div className="pt-4 bg-slate-50/80 rounded-2xl p-5 border border-slate-200 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-red-600"></div>
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-wide">
                    অফিসিয়াল নিয়োগ ও পদায়ন বিবরণী (Official Appointment)
                  </h3>
                </div>
                <div className="text-xs font-bold text-slate-600">
                  আইডি: <span className="text-slate-950 font-black">{empId}</span> | পিন: <span className="text-slate-950 font-black">{deviceCode}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* পদবী ঃ */}
                <div className="flex items-center gap-3">
                  <label className="w-28 font-black text-slate-900 text-sm">পদবী ঃ</label>
                  <input
                    type="text"
                    value={designation}
                    onChange={e => setDesignation(e.target.value)}
                    placeholder="যেমন: কাস্টিং কারিগর / সিনিয়র অপারেটর"
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-900 text-sm focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                {/* যোগদানের তারিখ ঃ */}
                <div className="flex items-center gap-3">
                  <label className="w-32 font-black text-slate-900 text-sm">যোগদানের তারিখ ঃ</label>
                  <input
                    type="date"
                    value={joinDate}
                    onChange={e => setJoinDate(e.target.value)}
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-900 text-sm focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                {/* বিভাগ ঃ (WITH 18 SECTIONS HOVER / AUTOCOMPLETE) */}
                <div className="md:col-span-2 relative">
                  <div className="flex items-center gap-3">
                    <label className="w-28 font-black text-slate-900 text-sm shrink-0">
                      বিভাগ ঃ
                      <span className="block text-[10px] text-red-600 font-extrabold uppercase">
                        (১৮ সেকশন)
                      </span>
                    </label>

                    <div className="flex-1 relative">
                      <div className="relative">
                        <input
                          type="text"
                          value={sectionSearch}
                          onFocus={() => setIsSectionOpen(true)}
                          onChange={e => {
                            setSectionSearch(e.target.value);
                            setIsSectionOpen(true);
                          }}
                          placeholder="সেকশনের নাম লিখুন বা অক্ষরের ওপর ক্লিক করুন (যেমন: C চাপলে Casting আসবে)"
                          className="w-full px-3.5 py-2.5 rounded-xl border-2 border-amber-400 bg-white font-extrabold text-slate-900 text-sm pr-10 focus:ring-2 focus:ring-amber-500 shadow-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setIsSectionOpen(!isSectionOpen)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Quick Letter Pills for Fast Filtering (User asked: when I click C, Casting appears) */}
                      <div className="flex items-center flex-wrap gap-1 mt-1.5">
                        <span className="text-[10px] font-bold text-slate-500 mr-1">দ্রুত ফিল্টার:</span>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveLetterFilter('ALL');
                            setSectionSearch('');
                            setIsSectionOpen(true);
                          }}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-black transition ${
                            activeLetterFilter === 'ALL'
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                          }`}
                        >
                          ALL
                        </button>
                        {sectionLetters.map(letter => (
                          <button
                            key={letter}
                            type="button"
                            onClick={() => {
                              setActiveLetterFilter(letter);
                              setSectionSearch(letter);
                              setIsSectionOpen(true);
                            }}
                            className={`px-2 py-0.5 rounded text-xs font-black transition ${
                              activeLetterFilter === letter
                                ? 'bg-red-600 text-white shadow'
                                : 'bg-slate-200 text-slate-800 hover:bg-red-100 hover:text-red-700'
                            }`}
                          >
                            {letter}
                          </button>
                        ))}
                      </div>

                      {/* Dropdown Floating Menu with Hover Highlight */}
                      {isSectionOpen && (
                        <div className="absolute z-50 left-0 right-0 mt-2 bg-white rounded-2xl border-2 border-slate-300 shadow-2xl p-2 max-h-72 overflow-y-auto divide-y divide-slate-100 animate-in fade-in zoom-in-95">
                          <div className="px-3 py-1.5 bg-slate-50 rounded-xl mb-1 flex items-center justify-between text-xs text-slate-600 font-bold">
                            <span>
                              {filteredSections.length} টি সেকশন পাওয়া গেছে ({CHARU_FACTORY_SECTIONS.length} টির মধ্যে)
                            </span>
                            <button
                              type="button"
                              onClick={() => setIsSectionOpen(false)}
                              className="text-slate-400 hover:text-slate-700"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          {filteredSections.length === 0 ? (
                            <div className="p-4 text-center text-xs text-slate-500 font-medium">
                              কোনো সেকশন মেলেনি। অনুগ্রহ করে অন্য অক্ষর চেষ্টা করুন।
                            </div>
                          ) : (
                            filteredSections.map(sec => {
                              const isSelected =
                                selectedSection.toLowerCase() === sec.nameEn.toLowerCase() ||
                                selectedSection === sec.nameBn;
                              return (
                                <div
                                  key={sec.id}
                                  onClick={() => {
                                    setSelectedSection(sec.nameEn);
                                    setSectionSearch(sec.nameEn);
                                    setIsSectionOpen(false);
                                  }}
                                  className={`px-3.5 py-2.5 rounded-xl cursor-pointer transition flex items-center justify-between group ${
                                    isSelected
                                      ? 'bg-amber-100 text-slate-950 font-black'
                                      : 'hover:bg-amber-50 hover:text-slate-950'
                                  }`}
                                >
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <span className="font-extrabold text-sm text-slate-900 group-hover:text-red-700 transition">
                                        {sec.nameEn}
                                      </span>
                                      <span className="text-xs font-semibold text-slate-600">
                                        ({sec.nameBn})
                                      </span>
                                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                                        {sec.code}
                                      </span>
                                    </div>
                                    {sec.descriptionBn && (
                                      <div className="text-[11px] text-slate-500 mt-0.5">
                                        {sec.descriptionBn}
                                      </div>
                                    )}
                                  </div>

                                  {isSelected && <Check className="w-4 h-4 text-red-600 shrink-0" />}
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* বেতন ঃ */}
                <div className="flex items-start gap-3">
                  <label className="w-28 font-black text-slate-900 text-sm pt-2">বেতন ঃ</label>
                  <div className="flex-1 space-y-2">
                    <div className="relative">
                      <input
                        type="number"
                        value={grossSalary}
                        onChange={e => setGrossSalary(e.target.value)}
                        placeholder="মোট বেতন"
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-black text-slate-900 text-sm pl-8 focus:ring-2 focus:ring-slate-900"
                      />
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-black">
                        ৳
                      </span>
                    </div>

                    {/* HO (Bank) vs Cash Swipe Toggle */}
                    <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setSalaryType('HO')}
                        className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                          salaryType === 'HO'
                            ? 'bg-[#0D0D0D] text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        HO (Bank Account)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSalaryType('Cash')}
                        className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                          salaryType === 'Cash'
                            ? 'bg-[#EC1C24] text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Cash (ক্যাশ বেতন)
                      </button>
                    </div>
                  </div>
                </div>

                {/* আইডি নং ঃ */}
                <div className="flex items-center gap-3">
                  <label className="w-32 font-black text-slate-900 text-sm">আইডি ও পিন ঃ</label>
                  <div className="flex-1 grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={empId}
                      onChange={e => setEmpId(e.target.value)}
                      placeholder="EMP-XXX"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-extrabold text-slate-900 text-xs"
                      title="Company Employee ID"
                    />
                    <input
                      type="text"
                      value={deviceCode}
                      onChange={e => setDeviceCode(e.target.value)}
                      placeholder="PIN 1001"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-extrabold text-slate-900 text-xs text-center"
                      title="ZKTeco Machine PIN"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* =====================================================================
            LEAVE ENTITLEMENT FORM AT THE BOTTOM (CL, EL, SL, FL)
            "Leave is the bottom of the our onboarding form or CV form.
             There are we offer the four kinds of leave. One is CL, EL, SL, FL."
           ===================================================================== */}
        <div className="bg-gradient-to-br from-white to-amber-50/40 rounded-3xl border-2 border-amber-300 p-6 sm:p-8 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 pb-4 border-b border-amber-200">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-md">
                <Calendar className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-xl font-black text-slate-950 flex items-center gap-2">
                  <span>ছুটি বরাদ্দ ফরম (Leave Quota Entitlement)</span>
                  <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 text-xs font-black">
                    ৪ প্রকার ছুটি
                  </span>
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {locale === 'bn'
                    ? 'অনবোর্ডিংকৃত নতুন কর্মীর জন্য CL, EL, SL, FL এর বাৎসরিক ছুটির দিন সংখ্যা নির্ধারণ করুন।'
                    : 'Input how many days of CL, EL, SL, and FL the employee will get.'}
                </p>
              </div>
            </div>

            {/* Presets and Total Badge */}
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => applyLeavePreset('standard')}
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold transition shadow-sm"
              >
                স্ট্যান্ডার্ড (১০/১৬/১৪/১৩)
              </button>
              <button
                type="button"
                onClick={() => applyLeavePreset('probation')}
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold transition shadow-sm"
              >
                ১ম বর্ষ/প্রবেশন (0 EL)
              </button>
              <div className="px-3.5 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-black text-xs shadow">
                মোট বার্ষিক ছুটি: {toBanglaDigits(totalLeaveDays)} দিন
              </div>
            </div>
          </div>

          {/* 4 Leave Input Cards (CL, EL, SL, FL) */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {/* 1. CL (Casual Leave) */}
            <div className="bg-white rounded-2xl p-4 border-2 border-emerald-200 hover:border-emerald-500 transition shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 font-black text-sm tracking-wide">
                  CL
                </span>
                <span className="text-[11px] font-bold text-slate-500">নৈমিত্তিক ছুটি</span>
              </div>
              <div className="text-xs font-bold text-slate-700 mb-2">Casual Leave</div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max="30"
                  value={leaveCL}
                  onChange={e => setLeaveCL(Math.max(0, parseInt(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-xl text-center text-slate-900 focus:ring-2 focus:ring-emerald-500"
                />
                <span className="text-xs font-extrabold text-slate-600 shrink-0">দিন</span>
              </div>
            </div>

            {/* 2. EL (Earned Leave) */}
            <div className="bg-white rounded-2xl p-4 border-2 border-blue-200 hover:border-blue-500 transition shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-900 font-black text-sm tracking-wide">
                  EL
                </span>
                <span className="text-[11px] font-bold text-slate-500">অর্জিত ছুটি</span>
              </div>
              <div className="text-xs font-bold text-slate-700 mb-2">Earned Leave</div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max="40"
                  value={leaveEL}
                  onChange={e => setLeaveEL(Math.max(0, parseInt(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-xl text-center text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
                <span className="text-xs font-extrabold text-slate-600 shrink-0">দিন</span>
              </div>
            </div>

            {/* 3. SL (Sick Leave) */}
            <div className="bg-white rounded-2xl p-4 border-2 border-amber-200 hover:border-amber-500 transition shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 font-black text-sm tracking-wide">
                  SL
                </span>
                <span className="text-[11px] font-bold text-slate-500">চিকিৎসা ছুটি</span>
              </div>
              <div className="text-xs font-bold text-slate-700 mb-2">Sick Leave</div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max="30"
                  value={leaveSL}
                  onChange={e => setLeaveSL(Math.max(0, parseInt(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-xl text-center text-slate-900 focus:ring-2 focus:ring-amber-500"
                />
                <span className="text-xs font-extrabold text-slate-600 shrink-0">দিন</span>
              </div>
            </div>

            {/* 4. FL (Festival Leave) */}
            <div className="bg-white rounded-2xl p-4 border-2 border-purple-200 hover:border-purple-500 transition shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="px-2.5 py-1 rounded-lg bg-purple-100 text-purple-900 font-black text-sm tracking-wide">
                  FL
                </span>
                <span className="text-[11px] font-bold text-slate-500">উৎসব ছুটি</span>
              </div>
              <div className="text-xs font-bold text-slate-700 mb-2">Festival Leave</div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max="30"
                  value={leaveFL}
                  onChange={e => setLeaveFL(Math.max(0, parseInt(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-xl text-center text-slate-900 focus:ring-2 focus:ring-purple-500"
                />
                <span className="text-xs font-extrabold text-slate-600 shrink-0">দিন</span>
              </div>
            </div>
          </div>
        </div>

        {/* Submit Actions */}
        <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={handleReset}
            className="w-full sm:w-auto px-6 py-3.5 rounded-2xl border-2 border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-700 text-sm transition"
          >
            {locale === 'bn' ? 'ফরম রিসেট করুন' : 'Reset Form'}
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="w-full sm:w-auto px-6 py-3.5 rounded-2xl border-2 border-slate-800 bg-slate-900 hover:bg-black font-black text-white text-sm transition flex items-center justify-center gap-2 shadow"
          >
            <Printer className="w-4 h-4 text-amber-400" />
            <span>{locale === 'bn' ? 'জীবন বৃত্তান্ত প্রিন্ট করুন' : 'Print Official CV'}</span>
          </button>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-red-600 hover:bg-red-700 font-black text-white text-base transition flex items-center justify-center gap-2 shadow-xl hover:shadow-red-500/30 disabled:opacity-50"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>
              {isSubmitting
                ? locale === 'bn'
                  ? 'সংরক্ষণ হচ্ছে...'
                  : 'Saving...'
                : locale === 'bn'
                ? 'অনবোর্ডিং সম্পন্ন করুন ও ডেটাবেসে সংরক্ষণ করুন'
                : 'Complete Onboarding & Save'}
            </span>
          </button>
        </div>
      </form>

      {/* =====================================================================
          PRINT MODAL / VIEW (CLEAN A4 PAPER CV IDENTICAL TO PDF)
         ===================================================================== */}
      {isPrintPreview && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto print:p-0 print:bg-white print:fixed print:inset-0">
          <div className="bg-white w-full max-w-4xl rounded-3xl p-6 sm:p-12 shadow-2xl relative my-8 print:m-0 print:p-8 print:w-full print:shadow-none print:rounded-none">
            {/* Close button for non-print */}
            <div className="print:hidden flex justify-between items-center mb-6 pb-4 border-b">
              <span className="text-sm font-black text-slate-800">
                অফিসিয়াল সিভি প্রিন্ট প্রিভিউ (Print Preview)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-red-600 text-white text-xs font-black rounded-xl shadow flex items-center gap-1.5"
                >
                  <Printer className="w-4 h-4" />
                  <span>এখনই প্রিন্ট করুন</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsPrintPreview(false)}
                  className="p-2 text-slate-500 hover:text-slate-800 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* The Actual Printed Document */}
            <div className="space-y-4 text-[13px] leading-relaxed text-slate-900">
              <div className="flex items-start justify-between pb-4 border-b-2 border-slate-900">
                <img src="./assets/charu_cv_logo.png" alt="Charu" className="h-12 object-contain" />
                <div className="text-center pt-2">
                  <h1 className="text-2xl font-black underline underline-offset-8">জীবন বৃত্তান্ত</h1>
                </div>
                <img src="./assets/cotto_cv_logo.png" alt="COTTO" className="h-12 object-contain" />
              </div>

              {/* Photo Box */}
              <div className="flex justify-end">
                <div className="w-28 h-36 border-2 border-slate-900 rounded flex items-center justify-center text-xs font-black text-slate-700 overflow-hidden">
                  {photoUrl ? (
                    <img src={photoUrl} alt="Photo" className="w-full h-full object-cover" />
                  ) : (
                    <span>ছবি</span>
                  )}
                </div>
              </div>

              {/* Dotted lines reproduction */}
              <div className="space-y-2">
                <p>
                  <span className="font-black">১। শ্রমিকের নামঃ </span>
                  <span className="font-bold">{nameBn || '..............................................................................................'}</span>
                  {nameEn && <span className="text-xs text-slate-600 ml-2">({nameEn})</span>}
                </p>
                <p>
                  <span className="font-black">২। পিতার নামঃ </span>
                  <span className="font-bold">{fatherNameBn || '........................................................................................................................'}</span>
                </p>
                <p>
                  <span className="font-black">৩। মাতার নামঃ </span>
                  <span className="font-bold">{motherNameBn || '........................................................................................................................'}</span>
                </p>
                <p>
                  <span className="font-black">৪। বর্তমান ঠিকানাঃ গ্রামঃ </span>
                  <span className="font-bold">{presentVillage || '..............................................'}</span>
                  <span className="font-black ml-4">ডাকঘরঃ </span>
                  <span className="font-bold">{presentPostOffice || '....................................................'}</span>
                </p>
                <p className="pl-6">
                  <span className="font-black">উপজেলাঃ </span>
                  <span className="font-bold">{presentUpazila || '.............................................'}</span>
                  <span className="font-black ml-4">জেলাঃ </span>
                  <span className="font-bold">{presentDistrict || '.....................................................'}</span>
                </p>
                <p>
                  <span className="font-black">৫। স্থায়ী ঠিকানাঃ গ্রামঃ </span>
                  <span className="font-bold">{permVillage || '.................................................'}</span>
                  <span className="font-black ml-4">ডাকঘরঃ </span>
                  <span className="font-bold">{permPostOffice || '....................................................'}</span>
                </p>
                <p className="pl-6">
                  <span className="font-black">উপজেলাঃ </span>
                  <span className="font-bold">{permUpazila || '.............................................'}</span>
                  <span className="font-black ml-4">জেলাঃ </span>
                  <span className="font-bold">{permDistrict || '.....................................................'}</span>
                </p>
                <div className="grid grid-cols-2">
                  <p>
                    <span className="font-black">৬। জাতীয়তাঃ </span>
                    <span className="font-bold">{nationality || '........................................................'}</span>
                  </p>
                  <p>
                    <span className="font-black">৭। ধর্মঃ </span>
                    <span className="font-bold">{religion || '.......................................................'}</span>
                  </p>
                </div>
                <div className="grid grid-cols-2">
                  <p>
                    <span className="font-black">৮। জন্ম তারিখঃ </span>
                    <span className="font-bold">{dob || '......................................................'}</span>
                  </p>
                  <p>
                    <span className="font-black">৯। বয়সঃ </span>
                    <span className="font-bold">{toBanglaDigits(displayAge)} বছর</span>
                  </p>
                </div>
                <p>
                  <span className="font-black">১০। জাতীয় পরিচয়পত্র নং (যদি থাকে)ঃ </span>
                  <span className="font-bold">{nidNumber || '...........................................................................................'}</span>
                </p>
                <div className="grid grid-cols-2">
                  <p>
                    <span className="font-black">১১। বৈবাহিক অবস্থাঃ </span>
                    <span className="font-bold">{maritalStatus || '...................................................'}</span>
                  </p>
                  <p>
                    <span className="font-black">১২। রক্তের গ্রুপঃ </span>
                    <span className="font-bold text-red-700">{bloodGroup || '.........................................'}</span>
                  </p>
                </div>
                <div className="grid grid-cols-2">
                  <p>
                    <span className="font-black">১৩। শিক্ষাগত যোগ্যতাঃ </span>
                    <span className="font-bold">{education || '.................................................'}</span>
                  </p>
                  <p>
                    <span className="font-black">১৪। অভিজ্ঞতাঃ </span>
                    <span className="font-bold">{experience || '.........................................'}</span>
                  </p>
                </div>
                <div className="grid grid-cols-2">
                  <p>
                    <span className="font-black">১৫। সনাক্তকারী চিহ্ন (যদি থাকে)ঃ </span>
                    <span className="font-bold">{idMark || '.....................................'}</span>
                  </p>
                  <p>
                    <span className="font-black">১৬। উচ্চতা ঃ </span>
                    <span className="font-bold">{height || '...........................................'}</span>
                  </p>
                </div>
                <div className="grid grid-cols-2">
                  <p>
                    <span className="font-black">১৭। মোবাইল নংঃ </span>
                    <span className="font-bold">{phone || '........................................'}</span>
                  </p>
                  <p>
                    <span className="font-black">১৮। সার্ভিস বই খোলার তারিখঃ </span>
                    <span className="font-bold">{serviceBookDate || '.....................................'}</span>
                  </p>
                </div>
                <p>
                  <span className="font-black">১৯। প্রশিক্ষণ বা বিশেষ দক্ষতা (যদি থাকে)ঃ </span>
                  <span className="font-bold">{specialSkills || '......................................................................................'}</span>
                </p>
                <p>
                  <span className="font-black">২০। পরিচয়দানকারীর নামঃ </span>
                  <span className="font-bold">{referrerName || '........................................'}</span>
                  <span className="font-black ml-4">আইডিঃ </span>
                  <span className="font-bold">{referrerEmpId || '...................'}</span>
                  <span className="font-black ml-4">বিভাগঃ </span>
                  <span className="font-bold">{referrerSection || '...........................'}</span>
                </p>
              </div>

              {/* Office Details */}
              <div className="pt-4 border-t-2 border-slate-900 space-y-1.5">
                <p>
                  <span className="font-black">পদবী ঃ </span>
                  <span className="font-bold">{designation}</span>
                </p>
                <p>
                  <span className="font-black">বিভাগ ঃ </span>
                  <span className="font-bold">{selectedSection}</span>
                </p>
                <p>
                  <span className="font-black">বেতন ঃ </span>
                  <span className="font-bold">৳ {grossSalary}</span>
                </p>
                <p>
                  <span className="font-black">যোগদানের তারিখ ঃ </span>
                  <span className="font-bold">{joinDate}</span>
                </p>
                <p>
                  <span className="font-black">আইডি / বায়োমেট্রিক পিন ঃ </span>
                  <span className="font-bold">{empId} / {deviceCode}</span>
                </p>
              </div>

              {/* Leave Allocation Summary */}
              <div className="pt-3 border-t border-dashed border-slate-400 flex items-center justify-between text-xs font-bold text-slate-700">
                <span>ছুটি বরাদ্দ: CL: {leaveCL} দিন | EL: {leaveEL} দিন | SL: {leaveSL} দিন | FL: {leaveFL} দিন</span>
                <span>মোট বার্ষিক ছুটি: {totalLeaveDays} দিন</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
