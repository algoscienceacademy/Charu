/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Charu Ceramic Industries Ltd — Excel Onboarding Importer ("Punch ok.xlsx" format)
 * Features:
 * - Parses multi-sheet Excel workbooks (.xlsx / .xls) grouped by Department/Sheet
 * - Converts Excel serial dates (Joining, Confirm Date, DOB) to YYYY-MM-DD
 * - Maps Sheet/Department names to official Charu Factory Sections
 * - "Auto-Fill CV Form" per row to populate CharuCvOnboardingForm text boxes
 * - "Bulk Import Selected / Sheet" to create/update employees directly in Supabase
 */

import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  Upload,
  Search,
  CheckCircle2,
  ArrowRightCircle,
  Users,
  Check,
  AlertCircle,
  Fingerprint,
} from 'lucide-react';
import { Employee, LeaveBalance, Locale } from '../types';
import { CHARU_FACTORY_SECTIONS } from '../data/charuSectionsData';

export interface ImportedExcelEmployee {
  uid: string;
  sheetName: string;
  departmentRaw: string;
  mappedSection: string;
  mappedSectionId: string;
  slNo: string;
  regSlNo: string;
  empId: string;
  deviceCode: string;
  nameEn: string;
  designation: string;
  joinDate: string;
  confirmDate: string | null;
  dob: string;
  phone: string;
  bloodGroup: string;
  salaryType: 'HO' | 'Cash';
}

interface ExcelOnboardingImportProps {
  employees: Employee[];
  locale: Locale;
  onFillCvForm: (row: ImportedExcelEmployee) => void;
  onBulkImportEmployees: (emps: Employee[], balances: LeaveBalance[]) => void;
}

function excelSerialToIso(val: unknown, fallback = ''): string {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'number' && val > 1000 && val < 80000) {
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return fallback;
}

function mapDeptToSection(rawDept: string, sheetName: string): { nameEn: string; id: string } {
  const candidates = [rawDept, sheetName]
    .map(s => s.replace(/^Department\s*:\s*/i, '').trim())
    .filter(Boolean);

  for (const raw of candidates) {
    const low = raw.toLowerCase();
    if (low.includes('casting')) return { nameEn: 'Casting', id: 'casting' };
    if (low.includes('spray')) return { nameEn: 'Spray & Inspection', id: 'spray-inspection' };
    if (low.includes('mech')) return { nameEn: 'Mechanical', id: 'mechanical' };
    if (low.includes('elect')) return { nameEn: 'Electrical', id: 'electrical' };
    if (low.includes('body') || low.includes('glaze')) return { nameEn: 'Body & Glaze', id: 'body-glaze' };
    if (low.includes('lab')) return { nameEn: 'Laboratory', id: 'laboratory' };
    if (low.includes('sodium')) return { nameEn: 'Sodium Silicate', id: 'sodium-silicate' };
    if (low.includes('final')) return { nameEn: 'Final Inspection', id: 'final-inspection' };
    if (low === 'ho' || low.includes('head office')) return { nameEn: 'HO', id: 'ho' };

    const exact = CHARU_FACTORY_SECTIONS.find(
      s => s.nameEn.toLowerCase() === low || s.id.toLowerCase() === low
    );
    if (exact) return { nameEn: exact.nameEn, id: exact.id };
  }

  return { nameEn: 'Common', id: 'common' };
}

export const ExcelOnboardingImport: React.FC<ExcelOnboardingImportProps> = ({
  employees,
  locale,
  onFillCvForm,
  onBulkImportEmployees,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string>('');
  const [rows, setRows] = useState<ImportedExcelEmployee[]>([]);
  const [activeSheet, setActiveSheet] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [defaultSalaryType, setDefaultSalaryType] = useState<'HO' | 'Cash'>('HO');
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const existingEmpIds = useMemo(() => new Set(employees.map(e => String(e.empId).trim())), [employees]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setImportMsg(null);

    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });
    const parsed: ImportedExcelEmployee[] = [];

    wb.SheetNames.forEach(sheetName => {
      const ws = wb.Sheets[sheetName];
      const aoa = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
      if (aoa.length < 4) return;

      // Detect department line (e.g., "Department : Common")
      let departmentRaw = sheetName;
      let headerIdx = -1;

      for (let i = 0; i < Math.min(10, aoa.length); i++) {
        const lineText = aoa[i].map(c => String(c || '').trim()).join(' ');
        const deptMatch = lineText.match(/Department\s*:\s*(.+)/i);
        if (deptMatch && deptMatch[1]) {
          departmentRaw = deptMatch[1].trim();
        }
        const rowLower = aoa[i].map(c => String(c || '').trim().toLowerCase());
        if (rowLower.some(c => c.includes('name of employee') || c === 'name')) {
          headerIdx = i;
          break;
        }
      }

      if (headerIdx === -1) return;

      const headers = aoa[headerIdx].map(c => String(c || '').trim().toLowerCase());
      const findCol = (preds: Array<(h: string) => boolean>, fallbackIdx: number) => {
        const idx = headers.findIndex(h => preds.some(p => p(h)));
        return idx >= 0 ? idx : fallbackIdx;
      };

      const colSl = findCol([h => h === 'sl no' || h === 'sl'], 0);
      const colReg = findCol([h => h.includes('register')], 1);
      const colId = findCol([h => h === 'id' || h === 'emp id' || h === 'employee id'], 2);
      const colName = findCol([h => h.includes('name of employee') || h === 'name'], 3);
      const colDesig = findCol([h => h.includes('designation')], 4);
      const colJoin = findCol([h => h.includes('joining') || h === 'doj'], 5);
      const colConfirm = findCol([h => h.includes('confirm date')], 8);
      const colDob = findCol([h => h === 'dob' || h.includes('birth')], 9);
      const colMobile = findCol([h => h.includes('mobile') || h.includes('phone')], 13);
      const colBlood = findCol([h => h.includes('blood')], 14);

      const { nameEn: mappedSection, id: mappedSectionId } = mapDeptToSection(departmentRaw, sheetName);

      for (let r = headerIdx + 1; r < aoa.length; r++) {
        const row = aoa[r];
        const rawName = String(row[colName] || '').trim();
        const rawId = String(row[colId] || '').trim();
        if (!rawName && !rawId) continue;
        if (rawName.toLowerCase().includes('total')) continue;

        const cleanId = rawId || `EMP-${parsed.length + 1001}`;
        parsed.push({
          uid: `${sheetName}__${r}__${cleanId}`,
          sheetName,
          departmentRaw,
          mappedSection,
          mappedSectionId,
          slNo: String(row[colSl] || '').trim(),
          regSlNo: String(row[colReg] || '').trim(),
          empId: cleanId,
          deviceCode: cleanId,
          nameEn: rawName || `Employee ${cleanId}`,
          designation: String(row[colDesig] || '').trim() || 'Operator',
          joinDate: excelSerialToIso(row[colJoin], new Date().toISOString().slice(0, 10)),
          confirmDate: excelSerialToIso(row[colConfirm], '') || null,
          dob: excelSerialToIso(row[colDob], '1995-01-01'),
          phone: String(row[colMobile] || '').trim(),
          bloodGroup: String(row[colBlood] || '').trim() || 'B+',
          salaryType: defaultSalaryType,
        });
      }
    });

    setRows(parsed);
    setActiveSheet('ALL');
    setSelectedUids(new Set(parsed.map(p => p.uid)));
  };

  const sheetTabs = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach(r => counts.set(r.sheetName, (counts.get(r.sheetName) || 0) + 1));
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter(r => {
      if (activeSheet !== 'ALL' && r.sheetName !== activeSheet) return false;
      if (q) {
        const hay = `${r.empId} ${r.deviceCode} ${r.nameEn} ${r.designation} ${r.mappedSection} ${r.phone} ${r.sheetName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, activeSheet, searchQuery]);

  const toggleSelect = (uid: string) => {
    setSelectedUids(prev => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    const allSelected = filteredRows.length > 0 && filteredRows.every(r => selectedUids.has(r.uid));
    setSelectedUids(prev => {
      const next = new Set(prev);
      if (allSelected) {
        filteredRows.forEach(r => next.delete(r.uid));
      } else {
        filteredRows.forEach(r => next.add(r.uid));
      }
      return next;
    });
  };

  const handleBulkImport = () => {
    const targets = filteredRows.filter(r => selectedUids.has(r.uid));
    if (targets.length === 0) {
      alert(locale === 'bn' ? 'কমপক্ষে একজন কর্মী সিলেক্ট করুন।' : 'Please select at least one row.');
      return;
    }

    const newEmployees: Employee[] = [];
    const newBalances: LeaveBalance[] = [];
    const year = new Date().getFullYear();

    targets.forEach(r => {
      const secObj = CHARU_FACTORY_SECTIONS.find(s => s.id === r.mappedSectionId);
      const emp: Employee = {
        empId: r.empId,
        deviceCode: r.deviceCode,
        nameEn: r.nameEn,
        nameBn: r.nameEn,
        photoUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150',
        gender: 'male',
        dob: r.dob || '1995-01-01',
        phone: r.phone,
        workEmail: `emp${r.empId}@charuceramic.com`,
        homeDistrictId: 'habiganj',
        address: {
          present: { divisionId: 'sylhet', districtId: 'habiganj', upazila: '', details: '' },
          permanent: { divisionId: 'sylhet', districtId: 'habiganj', upazila: '', details: '' },
        },
        employment: {
          joinDate: r.joinDate,
          confirmationDate: r.confirmDate,
          type: 'permanent',
          deptId: secObj?.category.toLowerCase() || 'production',
          deptName: r.mappedSection,
          sectionId: r.mappedSectionId,
          sectionName: r.mappedSection,
          designationId: 'desig-imported',
          designationName: r.designation,
          gradeId: 'G-6',
          locationId: 'factory-habiganj',
          managerEmpId: '1012',
          hodEmpId: '1003',
        },
        schedule: {
          defaultShiftId: 'general',
          weeklyOff: { mode: 'weekday', weekday: 5 },
        },
        status: 'active',
        privateInfo: {
          nid: '',
          bloodGroup: r.bloodGroup || 'B+',
          bank: {
            bankName: 'Dutch-Bangla Bank PLC',
            branch: 'Madhabpur Branch',
            accountNo: '',
            routing: '',
          },
          family: [],
          emergencyContact: { name: '', phone: r.phone },
          salary: {
            gross: 22000,
            basic: 13200,
            structureId: defaultSalaryType === 'HO' ? 'grade-ho-bank' : 'grade-cash',
            salaryType: defaultSalaryType,
          },
        },
        isActive: true,
        proRataLeaves: { CL: 10, SL: 14, FL: 13, EL: 16, total: 53 },
      };
      newEmployees.push(emp);
      newBalances.push({
        empId: r.empId,
        year,
        balances: {
          CL: { entitled: 10, used: 0, pending: 0, carried: 0 },
          EL: { entitled: 16, used: 0, pending: 0, carried: 0 },
          SL: { entitled: 14, used: 0, pending: 0, carried: 0 },
          FL: { entitled: 13, used: 0, pending: 0, carried: 0 },
        },
      });
    });

    onBulkImportEmployees(newEmployees, newBalances);
    setImportMsg(
      locale === 'bn'
        ? `${newEmployees.length} জন কর্মী সফলভাবে ডাটাবেজে ইমপোর্ট হয়েছে! এখন Master Directory থেকে বায়োমেট্রিক পিন/আইডি দিয়ে ছবি ও তথ্য এডিট করতে পারবেন।`
        : `Successfully imported ${newEmployees.length} employees! You can now edit their photos & details individually by Biometric PIN in Master Directory.`
    );
  };

  return (
    <div className="bg-white rounded-3xl border-2 border-slate-200 p-6 shadow-sm space-y-5">
      {/* Header & Upload */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FileSpreadsheet className="w-6 h-6 text-[#15803D]" />
            <span>
              {locale === 'bn'
                ? 'এক্সেল ফাইল থেকে কর্মী অনবোর্ডিং ইমপোর্ট'
                : 'Import Employees from Excel Workbook'}
            </span>
          </h2>
          <p className="text-xs font-semibold text-slate-600 mt-1">
            {locale === 'bn'
              ? 'Punch ok.xlsx বা ডিপার্টমেন্টভিত্তিক এক্সেল আপলোড করুন — যেকোনো সারির তথ্য CV ফর্মে অটো-ফিল করুন অথবা একসাথে সব ইমপোর্ট করে পরে বায়োমেট্রিক পিন অনুযায়ী ছবি/তথ্য এডিট করুন।'
              : 'Upload Punch ok.xlsx or any department workbook — auto-fill the CV form row-by-row or bulk import by department and edit photos individually by Biometric PIN.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="px-4 py-2.5 bg-[#0D0D0D] hover:bg-slate-800 text-white rounded-xl text-xs font-extrabold flex items-center gap-2 shadow-sm cursor-pointer"
          >
            <Upload className="w-4 h-4 text-amber-400" />
            <span>{fileName ? fileName : locale === 'bn' ? 'এক্সেল ফাইল (.xlsx) আপলোড' : 'Upload Excel (.xlsx)'}</span>
          </button>

          {rows.length > 0 && (
            <>
              <select
                value={defaultSalaryType}
                onChange={e => setDefaultSalaryType(e.target.value as 'HO' | 'Cash')}
                className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
                title="Default Payroll Mode for Bulk Import"
              >
                <option value="HO">Default: HO (Bank)</option>
                <option value="Cash">Default: Cash</option>
              </select>

              <button
                type="button"
                onClick={handleBulkImport}
                className="px-4 py-2.5 bg-[#15803D] hover:bg-[#166534] text-white rounded-xl text-xs font-extrabold flex items-center gap-2 shadow-sm cursor-pointer"
              >
                <Users className="w-4 h-4" />
                <span>
                  {locale === 'bn'
                    ? `সিলেক্টেড ইমপোর্ট (${filteredRows.filter(r => selectedUids.has(r.uid)).length})`
                    : `Bulk Import (${filteredRows.filter(r => selectedUids.has(r.uid)).length})`}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {importMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-2xl text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{importMsg}</span>
        </div>
      )}

      {rows.length === 0 ? (
        <div
          onClick={() => fileRef.current?.click()}
          className="border-2 border-dashed border-slate-300 hover:border-[#15803D] rounded-2xl p-12 text-center cursor-pointer transition bg-slate-50/60"
        >
          <FileSpreadsheet className="w-12 h-12 text-slate-400 mx-auto mb-3" />
          <p className="text-sm font-extrabold text-slate-800">
            {locale === 'bn'
              ? 'Punch ok.xlsx বা যেকোনো এক্সেল ফাইল সিলেক্ট করতে ক্লিক করুন'
              : 'Click to upload Punch ok.xlsx or your department Excel file'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Supports multi-sheet workbooks (Common, Store, Casting, Kiln, Delivery, etc.)
          </p>
        </div>
      ) : (
        <>
          {/* Department Sheet Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setActiveSheet('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap border cursor-pointer ${
                activeSheet === 'ALL'
                  ? 'bg-[#0D0D0D] text-amber-400 border-[#0D0D0D]'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              All Sheets ({rows.length})
            </button>
            {sheetTabs.map(t => (
              <button
                key={t.name}
                type="button"
                onClick={() => setActiveSheet(t.name)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap border cursor-pointer ${
                  activeSheet === t.name
                    ? 'bg-[#15803D] text-white border-[#15803D]'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {t.name} ({t.count})
              </button>
            ))}
          </div>

          {/* Search Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={locale === 'bn' ? 'আইডি, বায়োমেট্রিক পিন, নাম, পদবি...' : 'Search ID, Biometric PIN, Name...'}
                className="pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 w-64"
              />
            </div>

            <div className="text-xs font-bold text-slate-500">
              Showing {filteredRows.length} rows
            </div>
          </div>

          {/* Excel Preview Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-2xl max-h-[58vh] overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-100 text-slate-800 font-extrabold border-b border-slate-200 z-10">
                <tr>
                  <th className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={filteredRows.length > 0 && filteredRows.every(r => selectedUids.has(r.uid))}
                      onChange={toggleSelectAllFiltered}
                      className="cursor-pointer"
                    />
                  </th>
                  <th className="p-2.5">ID / PIN</th>
                  <th className="p-2.5">Name</th>
                  <th className="p-2.5">Designation</th>
                  <th className="p-2.5">Excel Sheet → Section</th>
                  <th className="p-2.5">DOJ</th>
                  <th className="p-2.5">DOB</th>
                  <th className="p-2.5">Mobile</th>
                  <th className="p-2.5">Blood</th>
                  <th className="p-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredRows.map(r => {
                  const exists = existingEmpIds.has(r.empId);
                  return (
                    <tr key={r.uid} className="hover:bg-slate-50">
                      <td className="p-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={selectedUids.has(r.uid)}
                          onChange={() => toggleSelect(r.uid)}
                          className="cursor-pointer"
                        />
                      </td>
                      <td className="p-2.5 font-mono font-bold text-slate-900">
                        <div className="flex items-center gap-1">
                          <Fingerprint className="w-3.5 h-3.5 text-[#EC1C24]" />
                          <span>{r.empId}</span>
                        </div>
                        {exists && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                            In DB
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 font-bold text-slate-900">{r.nameEn}</td>
                      <td className="p-2.5 text-slate-700">{r.designation}</td>
                      <td className="p-2.5">
                        <span className="text-[10px] text-slate-500">{r.sheetName} → </span>
                        <span className="font-bold text-emerald-800">{r.mappedSection}</span>
                      </td>
                      <td className="p-2.5 font-mono text-slate-700">{r.joinDate}</td>
                      <td className="p-2.5 font-mono text-slate-700">{r.dob}</td>
                      <td className="p-2.5 font-mono text-slate-700">{r.phone || '-'}</td>
                      <td className="p-2.5 font-bold text-red-700">{r.bloodGroup}</td>
                      <td className="p-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onFillCvForm(r)}
                          className="px-3 py-1.5 bg-amber-400 hover:bg-amber-500 text-[#042F2E] rounded-lg text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ArrowRightCircle className="w-3.5 h-3.5" />
                          <span>{locale === 'bn' ? 'CV ফর্মে লোড' : 'Fill CV Form'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
