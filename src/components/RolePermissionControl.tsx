/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Charu HCM — Role & Permission Matrix Control Panel (ক্ষমতা বণ্টন ও পারমিশন কন্ট্রোল)
 * Dynamic granular checklist for Admin, HOD, and Employee power distribution
 */

import React, { useState } from 'react';
import {
  Shield,
  CheckSquare,
  Square,
  RotateCcw,
  Save,
  CheckCircle2,
  AlertCircle,
  Users,
  Clock,
  Calendar,
  Award,
  FileSpreadsheet,
  Edit3,
  Layers,
  Crown,
  Briefcase,
  User,
  ExternalLink,
  Info,
} from 'lucide-react';
import {
  ALL_PERMISSIONS,
  PERMISSION_CATEGORIES,
  HierarchyRole,
  RolePermissionMap,
  toggleRolePermission,
  setAllPermissionsForRole,
  DEFAULT_ROLE_PERMISSIONS,
} from '../data/permissionsData';
import { Locale, Role } from '../types';
import { toBanglaDigits, formatLocalizedNumber } from '../data/translations';
import { MasterOrgSettings } from './MasterOrgSettings';
import { SupabaseUserManager } from './SupabaseUserManager';

interface RolePermissionControlProps {
  permissions: RolePermissionMap;
  onUpdatePermissions: (updated: RolePermissionMap) => void;
  currentRole: Role;
  currentUid?: string;
  onSwitchRole: (role: Role) => void;
  locale: Locale;
}

export const RolePermissionControl: React.FC<RolePermissionControlProps> = ({
  permissions,
  onUpdatePermissions,
  currentRole,
  currentUid,
  onSwitchRole,
  locale,
}) => {
  const [selectedRole, setSelectedRole] = useState<HierarchyRole>('hod');
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);

  const rolePerms = permissions[selectedRole] || {};
  const activeCount = Object.values(rolePerms).filter(Boolean).length;
  const totalCount = ALL_PERMISSIONS.length;

  const handleToggle = (permId: string) => {
    const updated = toggleRolePermission(permissions, selectedRole, permId);
    onUpdatePermissions(updated);
    showSaveNotification();
  };

  const handleSelectAll = (val: boolean) => {
    const updated = setAllPermissionsForRole(permissions, selectedRole, val);
    onUpdatePermissions(updated);
    showSaveNotification();
  };

  const handleResetDefaults = () => {
    onUpdatePermissions(DEFAULT_ROLE_PERMISSIONS);
    setSaveSuccessMessage(
      locale === 'bn'
        ? 'সকল ভূমিকার ক্ষমতা চারু এইচসিএম স্ট্যান্ডার্ডে রিসেট করা হয়েছে।'
        : 'All role permissions have been reset to Charu standard defaults.'
    );
    setTimeout(() => setSaveSuccessMessage(null), 3000);
  };

  const showSaveNotification = () => {
    setSaveSuccessMessage(
      locale === 'bn'
        ? 'পারমিশন সফলভাবে আপডেট করা হয়েছে এবং অ্যাপে তাৎক্ষণিক কার্যকর হয়েছে।'
        : 'Permissions successfully updated and applied in real-time across the app.'
    );
    setTimeout(() => setSaveSuccessMessage(null), 2500);
  };

  // Get active system role to switch to for this hierarchy tier
  const getSystemRoleForHierarchy = (hRole: HierarchyRole): Role => {
    if (hRole === 'superAdmin') return 'superAdmin';
    if (hRole === 'gm') return 'gm';
    if (hRole === 'productionManager') return 'productionManager';
    if (hRole === 'admin') return 'hrManager';
    if (hRole === 'hrExecutive') return 'hrExecutive';
    if (hRole === 'hod') return 'hod';
    if (hRole === 'assistantHod') return 'assistantHod';
    return 'employee';
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white rounded-3xl p-6 border border-[#EDE4DC] shadow-sm relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-br from-[#EC1C24]/10 via-[#FF6B57]/5 to-transparent rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-[#8C7B7C] flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-[#EC1C24]" />
                {locale === 'bn' ? 'ক্ষমতা বণ্টন ও রোল এক্সেস কন্ট্রোল' : 'ROLE ACCESS & POWER DISTRIBUTION'}
              </span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#E7F6EC] text-[#15803D]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#15803D] animate-ping mr-1" />
                {locale === 'bn' ? 'লাইভ ম্যাট্রিক্স' : 'Live Matrix'}
              </span>
            </div>
            <h2 className="text-2xl md:text-3xl font-extrabold text-[#2A1A1B]">
              {locale === 'bn' ? 'ভূমিকাভিত্তিক ক্ষমতা ও ফিচার কন্ট্রোল প্যানেল' : 'Role-Based Power Distribution Panel'}
            </h2>
            <p className="text-xs text-[#8C7B7C] mt-1 max-w-2xl">
              {locale === 'bn'
                ? 'এইচআর অ্যাডমিন, বিভাগীয় প্রধান (HOD) এবং সাধারণ কর্মীর ক্ষমতা চেকবক্সের মাধ্যমে সরাসরি বণ্টন করুন। আপনি যা টিক দেবেন, ব্যবহারকারী অ্যাপে ঠিক সেই ফিচারটি দেখতে ও ব্যবহার করতে পারবে।'
                : 'Distribute granular permissions between Admin, HOD, and Employee. Checkboxes directly govern which modules, action buttons, and approval workflows each role can access.'}
            </p>
          </div>

          {/* Quick Reset & Status */}
          <div className="flex items-center gap-2.5">
            <button
              onClick={handleResetDefaults}
              className="px-3.5 py-2 bg-[#FBF6F2] hover:bg-[#FDE8E9] border border-[#EDE4DC] hover:border-[#EC1C24] text-[#2A1A1B] hover:text-[#EC1C24] rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
              title="Reset to Charu HCM Default Rules"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{locale === 'bn' ? 'ডিফল্ট রিসেট' : 'Reset Defaults'}</span>
            </button>
          </div>
        </div>

        {/* Success Alert Banner */}
        {saveSuccessMessage && (
          <div className="mt-4 p-3.5 bg-[#E7F6EC] border border-[#86EFAC] text-[#15803D] rounded-2xl text-xs font-bold flex items-center justify-between animate-in fade-in slide-in-from-top-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
              <span>{saveSuccessMessage}</span>
            </div>
            <span className="text-[10px] bg-white px-2 py-0.5 rounded-full shadow-sm uppercase">
              {locale === 'bn' ? 'সরাসরি সক্রিয়' : 'Live Enforced'}
            </span>
          </div>
        )}
      </div>

      {/* MASTER DEPARTMENT, EMPLOYEE TYPE & DESIGNATION CREATOR (Moved from Onboarding per user instruction) */}
      <MasterOrgSettings locale={locale} />

      {/* 8 ROLE SELECTOR CARDS (SUPER ADMIN, GM, PM, HR ADMIN, HR EXECUTIVE, HOD, ASSISTANT HOD, EMPLOYEE) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            key: 'superAdmin' as HierarchyRole,
            sysRole: 'superAdmin' as Role,
            badge: locale === 'bn' ? 'সুপার ব্যাকএন্ড' : 'CORE ADMIN',
            title: locale === 'bn' ? 'সুপার অ্যাডমিন' : 'Super Admin',
            desc: locale === 'bn' ? 'ব্যাকএন্ড ও সম্পূর্ণ সিস্টেম, জেডকেটেকো মেশিন সেটআপ ও সকল ক্ষমতা।' : 'Full backend, ZKTeco ADMS machine setup & total system powers.',
            color: 'from-amber-600 to-red-600',
            icon: Crown,
          },
          {
            key: 'gm' as HierarchyRole,
            sysRole: 'gm' as Role,
            badge: locale === 'bn' ? 'টপ এক্সিকিউটিভ' : 'TOP EXECUTIVE',
            title: locale === 'bn' ? 'জেনারেল ম্যানেজার (GM)' : 'General Manager (GM)',
            desc: locale === 'bn' ? 'কারখানার চূড়ান্ত অনুমোদন, এইচওডি ছুটির ৩য় পর্যায় ও পূর্ণ অডিট।' : 'Factory top authority, HOD leave final approval, reports & audits.',
            color: 'from-indigo-600 to-purple-600',
            icon: Shield,
          },
          {
            key: 'productionManager' as HierarchyRole,
            sysRole: 'productionManager' as Role,
            badge: locale === 'bn' ? 'অপারেশনস হেড' : 'PLANT HEAD',
            title: locale === 'bn' ? 'প্রোডাকশন ম্যানেজার (PM)' : 'Production Manager (PM)',
            desc: locale === 'bn' ? 'উৎপাদন ও রোস্টার, এইচওডি ছুটি ও ডে-অফ ১ম পর্যায় অনুমোদন।' : 'Plant operations, HOD leave & day-off 1st level approvals.',
            color: 'from-emerald-600 to-teal-700',
            icon: Briefcase,
          },
          {
            key: 'admin' as HierarchyRole,
            sysRole: 'hrManager' as Role,
            badge: locale === 'bn' ? 'এইচআর প্রশাসন' : 'HR ADMIN',
            title: locale === 'bn' ? 'এইচআর অ্যাডমিন / ম্যানেজার' : 'Admin (HR Manager)',
            desc: locale === 'bn' ? 'এইচআর প্রশাসন, ছুটির চূড়ান্ত অনুমোদন ও পলিসি (মেশিন সেটআপ ছাড়া)।' : 'Core HR administration, employee leave finalization & policies.',
            color: 'from-red-600 to-rose-700',
            icon: Crown,
          },
          {
            key: 'hrExecutive' as HierarchyRole,
            sysRole: 'hrExecutive' as Role,
            badge: locale === 'bn' ? 'এইচআর ডেস্ক' : 'HR DESK',
            title: locale === 'bn' ? 'এইচআর এক্সিকিউটিভ' : 'HR Executive',
            desc: locale === 'bn' ? 'দৈনন্দিন অনবোর্ডিং, এন্ট্রি, হাজিরা ও অ্যাডজাস্টমেন্ট পর্যবেক্ষণ।' : 'Daily attendance monitoring, onboarding, salary export & logs.',
            color: 'from-sky-600 to-blue-700',
            icon: Users,
          },
          {
            key: 'hod' as HierarchyRole,
            sysRole: 'hod' as Role,
            badge: locale === 'bn' ? 'সেকশন হেড' : 'DEPT HEAD',
            title: locale === 'bn' ? 'বিভাগীয় প্রধান (HOD)' : 'Head of Dept (HOD)',
            desc: locale === 'bn' ? 'নিজ সেকশনের ছুটি অনুমোদন, লেট প্রত্যাহার সুপারিশ ও ওভারটাইম ভেরিফাই।' : 'Section leave approvals, late waivers, OT verifications & roster.',
            color: 'from-amber-500 to-orange-600',
            icon: Briefcase,
          },
          {
            key: 'assistantHod' as HierarchyRole,
            sysRole: 'assistantHod' as Role,
            badge: locale === 'bn' ? 'সহকারী এইচওডি' : 'ASST HOD',
            title: locale === 'bn' ? 'অ্যাসিস্ট্যান্ট এইচওডি' : 'Assistant of HOD',
            desc: locale === 'bn' ? 'এইচওডির সহকারী হিসেবে রোস্টার ও প্রাথমিক হাজিরা পর্যবেক্ষণ ও ক্ষমতা।' : 'Assists HOD in section rosters, checks & custom delegated powers.',
            color: 'from-teal-600 to-emerald-600',
            icon: User,
          },
          {
            key: 'employee' as HierarchyRole,
            sysRole: 'employee' as Role,
            badge: locale === 'bn' ? 'সেলফ সার্ভিস' : 'SELF-SERVICE',
            title: locale === 'bn' ? 'সাধারণ কর্মী (Employee)' : 'General Employee',
            desc: locale === 'bn' ? 'উপস্থিতি দেখা, ছুটির আবেদন, লেট সমন্বয় আবেদন ও নোটিশ পড়া।' : 'Personal attendance logs, apply leave, request adjustments & notice view.',
            color: 'from-slate-700 to-zinc-800',
            icon: User,
          },
        ].map(item => {
          const isSelected = selectedRole === item.key;
          const activeRolePerms = permissions[item.key] || {};
          const activePowersCount = Object.values(activeRolePerms).filter(Boolean).length;
          const IconComp = item.icon;

          return (
            <div
              key={item.key}
              onClick={() => setSelectedRole(item.key)}
              className={`p-3.5 rounded-2xl border transition-all cursor-pointer relative overflow-hidden flex flex-col justify-between ${
                isSelected
                  ? 'border-[#EC1C24] bg-white ring-2 ring-[#EC1C24]/30 shadow-md'
                  : 'border-[#EDE4DC] bg-[#FBF6F2] hover:bg-white hover:border-[#8C7B7C]'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-white shadow-xs bg-gradient-to-br ${item.color}`}
                    >
                      <IconComp className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-[9px] uppercase font-bold text-[#8C7B7C] tracking-wider block">
                        {item.badge}
                      </span>
                      <h4 className="text-xs font-black text-[#2A1A1B] leading-tight">
                        {item.title}
                      </h4>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                      isSelected ? 'bg-[#EC1C24] text-white' : 'bg-[#F2E4DA] text-[#2A1A1B]'
                    }`}
                  >
                    {formatLocalizedNumber(activePowersCount, locale)}/{formatLocalizedNumber(totalCount, locale)}
                  </span>
                </div>
                <p className="text-[10px] text-[#8C7B7C] mt-2 line-clamp-2">
                  {item.desc}
                </p>
              </div>

              <div className="mt-2.5 pt-2 border-t border-[#EDE4DC] flex items-center justify-between text-xs">
                <span className="text-[9px] text-[#15803D] font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-2.5 h-2.5" />
                  <span>{isSelected ? (locale === 'bn' ? 'নির্বাচিত' : 'Active') : (locale === 'bn' ? 'সক্রিয়' : 'Select')}</span>
                </span>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onSwitchRole(item.sysRole);
                  }}
                  className="text-[10px] font-bold text-[#EC1C24] hover:underline flex items-center gap-0.5"
                >
                  <span>{locale === 'bn' ? 'সুইচ' : 'Switch'}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* ACTIVE ROLE CONTROL TOOLBAR */}
      <div className="bg-white rounded-2xl p-4 border border-[#EDE4DC] shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-[#FDE8E9] text-[#EC1C24] flex items-center justify-center font-black text-sm">
            ✓
          </div>
          <div>
            <div className="text-xs font-bold text-[#2A1A1B] flex items-center gap-2">
              <span>
                {locale === 'bn' ? 'নির্বাচিত ভূমিকার ক্ষমতা:' : 'Active Role Power Matrix:'}{' '}
                <strong className="text-[#EC1C24] uppercase">{selectedRole}</strong>
              </span>
              <span className="text-[11px] font-bold text-[#8C7B7C] bg-[#FBF6F2] px-2 py-0.5 rounded-full border border-[#EDE4DC]">
                {formatLocalizedNumber(activeCount, locale)}/{formatLocalizedNumber(totalCount, locale)}{' '}
                {locale === 'bn' ? 'টি ক্ষমতা সক্রিয়' : 'enabled'}
              </span>
            </div>
            <p className="text-[11px] text-[#8C7B7C]">
              {locale === 'bn'
                ? 'চেকবক্সে ক্লিক করে যে কোনো ক্ষমতা যুক্ত বা প্রত্যাহার করুন।'
                : 'Click checkboxes below to grant or revoke specific feature capabilities.'}
            </p>
          </div>
        </div>

        {/* Bulk Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleSelectAll(true)}
            className="px-3 py-1.5 bg-[#FBF6F2] hover:bg-[#E7F6EC] text-[#15803D] hover:border-[#15803D] border border-[#EDE4DC] rounded-xl text-xs font-bold transition flex items-center gap-1"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>{locale === 'bn' ? 'সকল চেক করুন' : 'Select All'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectAll(false)}
            className="px-3 py-1.5 bg-[#FBF6F2] hover:bg-[#FDE8E9] text-[#EC1C24] hover:border-[#EC1C24] border border-[#EDE4DC] rounded-xl text-xs font-bold transition flex items-center gap-1"
          >
            <Square className="w-3.5 h-3.5" />
            <span>{locale === 'bn' ? 'সকল আনচেক' : 'Deselect All'}</span>
          </button>
        </div>
      </div>

      {/* QUICK RBAC CONTROL: LIVE ATTENDANCE (কে কার আগে) & SECTION SCOPE */}
      <div className="bg-gradient-to-r from-[#0D0D0D] via-[#1B1B1B] to-[#2B0B0E] text-white rounded-2xl border border-[#EC1C24]/40 p-5 shadow-lg space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <h4 className="text-sm sm:text-base font-extrabold flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>
                {locale === 'bn'
                  ? 'লাইভ হাজিরা (কে কার আগে) — রোল ও সেকশন ক্ষমতা বণ্টন'
                  : 'Live Attendance (Who Arrived First) — Role & Section Scope'}
              </span>
            </h4>
            <p className="text-[11px] text-white/70 mt-0.5">
              {locale === 'bn'
                ? 'এমপ্লয়ি বা এইচওডি-কে লাইভ হাজিরার ক্ষমতা দিন এবং এইচওডি শুধু নিজ সেকশন নাকি সকল সেকশন দেখবে তা নির্ধারণ করুন।'
                : 'Enable/disable Live Attendance for Employee & HOD, and restrict HOD to their own section only.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          {/* Admin Card */}
          <div className="bg-white/5 border border-white/10 rounded-xl p-3.5 space-y-2">
            <div className="font-extrabold text-amber-400">
              {locale === 'bn' ? 'অ্যাডমিন (Admin)' : 'Admin'}
            </div>
            <div className="text-[11px] text-white/80">
              {locale === 'bn'
                ? 'সকল সেকশন ও সকল কর্মীর লাইভ হাজিরা (কে কার আগে) দেখতে পারবেন।'
                : 'Full access to all sections and all employees.'}
            </div>
            <span className="inline-block px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold text-[10px] border border-emerald-500/30">
              {locale === 'bn' ? '✓ সকল সেকশন চালু' : '✓ All Sections Enabled'}
            </span>
          </div>

          {/* HOD Card with Section Scope Sub-toggle */}
          <div className="bg-white/5 border border-white/15 rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-sky-300">
                {locale === 'bn' ? 'এইচওডি (HOD)' : 'HOD'}
              </span>
              <button
                type="button"
                onClick={() => {
                  onUpdatePermissions(toggleRolePermission(permissions, 'hod', 'view_live_attendance'));
                }}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold cursor-pointer transition ${
                  permissions.hod?.view_live_attendance
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-white/10 text-white/70'
                }`}
              >
                {permissions.hod?.view_live_attendance
                  ? locale === 'bn' ? '✓ চালু (ON)' : '✓ ON'
                  : locale === 'bn' ? '✕ বন্ধ (OFF)' : '✕ OFF'}
              </button>
            </div>

            {permissions.hod?.view_live_attendance && (
              <div className="pt-2 border-t border-white/10 space-y-1.5">
                <div className="text-[10px] font-bold text-white/70">
                  {locale === 'bn' ? 'এইচওডি-র দেখার সীমা (Scope):' : 'HOD Visibility Scope:'}
                </div>
                <div className="flex gap-1.5 bg-black/40 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      if (permissions.hod?.view_live_attendance_all_sections) {
                        onUpdatePermissions(
                          toggleRolePermission(permissions, 'hod', 'view_live_attendance_all_sections')
                        );
                      }
                    }}
                    className={`flex-1 py-1 px-2 rounded text-[10px] font-extrabold cursor-pointer transition ${
                      !permissions.hod?.view_live_attendance_all_sections
                        ? 'bg-[#EC1C24] text-white'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    {locale === 'bn' ? 'শুধু নিজ সেকশন' : 'Own Section Only'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!permissions.hod?.view_live_attendance_all_sections) {
                        onUpdatePermissions(
                          toggleRolePermission(permissions, 'hod', 'view_live_attendance_all_sections')
                        );
                      }
                    }}
                    className={`flex-1 py-1 px-2 rounded text-[10px] font-extrabold cursor-pointer transition ${
                      permissions.hod?.view_live_attendance_all_sections
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    {locale === 'bn' ? 'সকল সেকশন' : 'All Sections'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Employee Card */}
          <div className="bg-white/5 border border-white/10 rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-rose-300">
                {locale === 'bn' ? 'এমপ্লয়ি (Employee)' : 'Employee'}
              </span>
              <button
                type="button"
                onClick={() => {
                  onUpdatePermissions(toggleRolePermission(permissions, 'employee', 'view_live_attendance'));
                }}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold cursor-pointer transition ${
                  permissions.employee?.view_live_attendance
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-red-500/20 text-red-300 border border-red-500/30'
                }`}
              >
                {permissions.employee?.view_live_attendance
                  ? locale === 'bn' ? '✓ চালু (শুধু নিজের)' : '✓ ON (Self Only)'
                  : locale === 'bn' ? '✕ বন্ধ (OFF)' : '✕ OFF'}
              </button>
            </div>
            <div className="text-[11px] text-white/70">
              {locale === 'bn'
                ? 'বন্ধ থাকলে এমপ্লয়ি এই ট্যাব দেখবে না। চালু করলেও শুধু নিজের হাজিরা ছাড়া অন্য কারোটা দেখতে পারবে না।'
                : 'Hidden when OFF. Even if ON, employees only see their own attendance.'}
            </div>
          </div>
        </div>

        {/* Roster Upload & Manual Update RBAC Strip */}
        <div className="pt-3 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div>
            <div className="font-extrabold text-amber-300">
              {locale === 'bn'
                ? 'রোস্টার আপলোড ও ম্যানুয়াল আপডেট ক্ষমতা (HOD নিজ সেকশন / Admin সকল সেকশন)'
                : 'Roster Upload & Manual Shift Update Permissions'}
            </div>
            <div className="text-[11px] text-white/65">
              {locale === 'bn'
                ? 'এইচওডি-র জন্য রোস্টার ট্যাব, মাসিক রোস্টার আপলোড এবং ম্যানুয়াল শিফট/বদলি আপডেট চালু বা বন্ধ করুন।'
                : 'Control who can view Roster, upload monthly rosters, and perform manual shift swaps.'}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'manage_shifts_roster', labelBn: 'HOD রোস্টার ট্যাব', labelEn: 'HOD Roster Tab' },
              { id: 'upload_section_roster', labelBn: 'HOD রোস্টার আপলোড', labelEn: 'HOD Roster Upload' },
              { id: 'manual_update_roster', labelBn: 'HOD ম্যানুয়াল বদলি', labelEn: 'HOD Manual Swap' },
              { id: 'view_all_leave_balances', labelBn: 'HOD সকল কর্মীর ছুটি কোটা', labelEn: 'HOD All Leave Quotas' },
            ].map(item => {
              const on = permissions.hod?.[item.id] === true;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onUpdatePermissions(toggleRolePermission(permissions, 'hod', item.id))}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold border cursor-pointer transition ${
                    on
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                      : 'bg-white/10 text-white/70 border-white/15 hover:text-white'
                  }`}
                >
                  {on ? '✓ ' : '✕ '}
                  {locale === 'bn' ? item.labelBn : item.labelEn}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* CHECKLIST BY CATEGORIES */}
      <div className="space-y-5">
        {PERMISSION_CATEGORIES.map(category => {
          const catPermissions = ALL_PERMISSIONS.filter(p => p.category === category.id);
          const catActiveCount = catPermissions.filter(p => rolePerms[p.id]).length;

          return (
            <div
              key={category.id}
              className="bg-white rounded-2xl border border-[#EDE4DC] overflow-hidden shadow-sm"
            >
              {/* Category Header */}
              <div className="px-5 py-3.5 bg-[#FBF6F2] border-b border-[#EDE4DC] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-6 h-6 rounded-lg bg-white border border-[#EDE4DC] flex items-center justify-center text-[#EC1C24]">
                    <Layers className="w-3.5 h-3.5" />
                  </div>
                  <h4 className="text-sm font-bold text-[#2A1A1B]">
                    {locale === 'bn' ? category.titleBn : category.titleEn}
                  </h4>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-[#8C7B7C]">
                    {formatLocalizedNumber(catActiveCount, locale)}/
                    {formatLocalizedNumber(catPermissions.length, locale)}
                  </span>
                  <div className="w-16 h-2 bg-[#EDE4DC] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#EC1C24] transition-all"
                      style={{
                        width: `${(catActiveCount / catPermissions.length) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Items List */}
              <div className="divide-y divide-[#EDE4DC]/70">
                {catPermissions.map(item => {
                  const isChecked = rolePerms[item.id] === true;

                  return (
                    <div
                      key={item.id}
                      onClick={() => handleToggle(item.id)}
                      className={`p-4 flex items-start justify-between gap-4 cursor-pointer transition-colors ${
                        isChecked ? 'hover:bg-[#FDE8E9]/20' : 'hover:bg-gray-50 bg-[#FBF6F2]/30'
                      }`}
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        {/* Custom styled checkbox */}
                        <div
                          className={`mt-0.5 w-5 h-5 rounded-lg flex items-center justify-center transition shadow-sm ${
                            isChecked
                              ? 'bg-[#EC1C24] text-white border border-[#C4141B]'
                              : 'bg-white border-2 border-[#8C7B7C]/60 hover:border-[#EC1C24]'
                          }`}
                        >
                          {isChecked && <CheckCircle2 className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-xs font-bold ${
                                isChecked ? 'text-[#2A1A1B]' : 'text-[#8C7B7C] line-through'
                              }`}
                            >
                              {locale === 'bn' ? item.nameBn : item.nameEn}
                            </span>
                            {item.badge && (
                              <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.2 rounded bg-[#FDE8E9] text-[#EC1C24] border border-[#EC1C24]/20">
                                {item.badge}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#8C7B7C] mt-0.5 leading-relaxed">
                            {locale === 'bn' ? item.descriptionBn : item.descriptionEn}
                          </p>
                        </div>
                      </div>

                      {/* Power State Status Chip */}
                      <span
                        className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                          isChecked
                            ? 'bg-[#E7F6EC] text-[#15803D]'
                            : 'bg-gray-100 text-gray-400'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isChecked ? 'bg-[#15803D] animate-pulse' : 'bg-gray-400'
                          }`}
                        />
                        <span>
                          {isChecked
                            ? locale === 'bn'
                              ? 'অনুমোদিত'
                              : 'Granted'
                            : locale === 'bn'
                            ? 'নিষিদ্ধ / লুকানো'
                            : 'Restricted'}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Supabase Auth Users & Role Assignment */}
      <SupabaseUserManager locale={locale} currentUid={currentUid} />

      {/* Sticky Bottom Summary Bar */}
      <div className="bg-[#0D0D0D] text-white p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#EC1C24] flex items-center justify-center font-bold text-lg">
            ✓
          </div>
          <div>
            <h4 className="text-sm font-bold text-white">
              {locale === 'bn'
                ? `${selectedRole.toUpperCase()} ভূমিকা এখন সক্রিয় রুলস দ্বারা নিয়ন্ত্রিত`
                : `${selectedRole.toUpperCase()} permissions live in application state`}
            </h4>
            <p className="text-xs text-white/60">
              {locale === 'bn'
                ? 'এই পেজে যে কোনো টিক পরিবর্তনের সাথে সাথে সংশ্লিষ্ট রোলের সাইডবার ও অ্যাকশন বাটন পরিবর্তিত হবে।'
                : 'Any change takes instant effect on module visibility, approval buttons, and action gates.'}
            </p>
          </div>
        </div>

        <button
          onClick={() => onSwitchRole(getSystemRoleForHierarchy(selectedRole))}
          className="px-5 py-2.5 bg-[#EC1C24] hover:bg-[#C4141B] text-white text-xs font-bold rounded-xl transition shadow flex items-center justify-center gap-2"
        >
          <ExternalLink className="w-4 h-4" />
          <span>
            {locale === 'bn'
              ? `${selectedRole.toUpperCase()} হিসেবে ইন্টারফেস দেখুন`
              : `Switch to ${selectedRole.toUpperCase()} View`}
          </span>
        </button>
      </div>
    </div>
  );
};
