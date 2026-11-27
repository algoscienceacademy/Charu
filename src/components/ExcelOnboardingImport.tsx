/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Charu Ceramic Industries Ltd — Excel Onboarding Importer ("Punch ok.xlsx" format)
 * Features:
 * - Parses multi-sheet Excel workbooks (.xlsx / .xls) grouped by Department/Sheet
 * - Detects ALL columns: SL NO, Register SL No, ID, Name, Designation, Joining, Tenure,
 *   Confirm Date, DOB, Age, Confirm Status, Mobile NO, Blood Group, District, Remarks, Education, NID, BC
 * - Detects Excel cell & row fill colors (highlights) so highlighted rows/cells can be viewed & filtered
 * - Maps District to 64 Bangladesh Districts & Sheet/Department to official Charu Factory Sections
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
  Fingerprint,
  Highlighter,
} from 'lucide-react';
import { Employee, LeaveBalance, Locale } from '../types';
import { CHARU_FACTORY_SECTIONS } from '../data/charuSectionsData';
import { BANGLADESH_DISTRICTS } from '../data/districts';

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
  tenure: string;
  confirmDate: string | null;
  dob: string;
  age: string;
  confirmStatus: string;
  phone: string;
  bloodGroup: string;
  districtRaw: string;
  districtId: string;
  divisionId: string;
  remarks: string;
  education: string;
  nid: string;
  bc: string;
  salaryType: 'HO' | 'Cash';
  rowHighlightColor: string | null;
  cellColors: Record<string, string>;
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

function matchDistrict(rawDistrict: string): { districtId: string; divisionId: string } {
  const clean = rawDistrict.trim().toLowerCase();
  if (!clean) return { districtId: 'habiganj', divisionId: 'sylhet' };
  const found = BANGLADESH_DISTRICTS.find(
    d =>
      d.id.toLowerCase() === clean ||
      d.nameEn.toLowerCase() === clean ||
      d.nameBn === rawDistrict.trim() ||
      d.nameEn.toLowerCase().includes(clean) ||
      clean.includes(d.nameEn.toLowerCase())
  );
  if (found) return { districtId: found.id, divisionId: found.divisionId };
  return { districtId: 'habiganj', divisionId: 'sylhet' };
}

function extractCellHexColor(cell: XLSX.CellObject | undefined): string | null {
  if (!cell || !cell.s) return null;
  const style = cell.s as any;
  if (style.patternType === 'none') return null;
  const rgb: string | undefined = style.fgColor?.rgb || style.bgColor?.rgb;
  if (!rgb || typeof rgb !== 'string') return null;
  const clean = rgb.length === 8 ? rgb.slice(2) : rgb;
  if (/^[0-9A-Fa-f]{6}$/.test(clean) && clean.toUpperCase() !== 'FFFFFF' && clean.toUpperCase() !== '000000') {
    return `#${clean}`;
  }
  return null;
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
  const [onlyHighlighted, setOnlyHighlighted] = useState<boolean>(false);
  const [skipExistingIds, setSkipExistingIds] = useState<boolean>(true);
  const [duplicateInFileCount, setDuplicateInFileCount] = useState<number>(0);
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
    const wb = XLSX.read(buffer, { type: 'array', cellStyles: true });
    const parsed: ImportedExcelEmployee[] = [];
    const seenIds = new Set<string>();
    let dupCount = 0;

    wb.SheetNames.forEach(sheetName => {
      const ws = wb.Sheets[sheetName];
      const aoa = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
      if (aoa.length < 4) return;

      let departmentRaw = sheetName;
      let headerIdx = -1;

      for (let i = 0; i < Math.min(12, aoa.length); i++) {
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
      const colTenure = findCol([h => h.includes('tenure')], 7);
      const colConfirm = findCol([h => h.includes('confirm date')], 8);
      const colDob = findCol([h => h === 'dob' || h.includes('birth')], 9);
      const colAge = findCol([h => h === 'age'], 11);
      const colConfirmStatus = findCol([h => h.includes('confirm status')], 12);
      const colMobile = findCol([h => h.includes('mobile') || h.includes('phone')], 13);
      const colBlood = findCol([h => h.includes('blood')], 14);
      const colDistrict = findCol([h => h.includes('district')], 15);
      const colRemarks = findCol([h => h.includes('remark')], 16);
      const colEducation = findCol([h => h.includes('education')], 17);
      const colNid = findCol([h => h === 'nid' || h.includes('national id')], 18);
      const colBc = findCol([h => h === 'bc' || h.includes('birth cert')], 19);

      const { nameEn: mappedSection, id: mappedSectionId } = mapDeptToSection(departmentRaw, sheetName);

      for (let r = headerIdx + 1; r < aoa.length; r++) {
        const row = aoa[r];
        const rawName = String(row[colName] || '').trim();
        const rawId = String(row[colId] || '').trim();
        if (!rawName && !rawId) continue;
        if (rawName.toLowerCase().includes('total')) continue;

        // Detect fill colors across all cells in this Excel row
        const cellColors: Record<string, string> = {};
        let rowHighlightColor: string | null = null;
        const colorMap: Array<[string, number]> = [
          ['id', colId],
          ['name', colName],
          ['designation', colDesig],
          ['joining', colJoin],
          ['confirmDate', colConfirm],
          ['dob', colDob],
          ['mobile', colMobile],
          ['blood', colBlood],
          ['district', colDistrict],
          ['education', colEducation],
          ['nid', colNid],
          ['bc', colBc],
        ];
        for (const [key, cIdx] of colorMap) {
          if (cIdx >= 0) {
            const addr = XLSX.utils.encode_cell({ r, c: cIdx });
            const hex = extractCellHexColor(ws[addr]);
            if (hex) {
              cellColors[key] = hex;
              if (!rowHighlightColor) rowHighlightColor = hex;
            }
          }
        }

        const cleanId = rawId || `EMP-${parsed.length + 1001}`;
        const normId = cleanId.toLowerCase();
        if (seenIds.has(normId)) {
          dupCount++;
          continue;
        }
        seenIds.add(normId);
        const districtRaw = String(row[colDistrict] || '').trim();
        const { districtId, divisionId } = matchDistrict(districtRaw);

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
          tenure: String(row[colTenure] || '').trim(),
          confirmDate: excelSerialToIso(row[colConfirm], '') || null,
          dob: excelSerialToIso(row[colDob], '1995-01-01'),
          age: String(row[colAge] || '').trim(),
          confirmStatus: String(row[colConfirmStatus] || '').trim(),
          phone: String(row[colMobile] || '').trim(),
          bloodGroup: String(row[colBlood] || '').trim() || 'B+',
          districtRaw,
          districtId,
          divisionId,
          remarks: String(row[colRemarks] || '').trim(),
          education: String(row[colEducation] || '').trim(),
          nid: String(row[colNid] || '').trim(),
          bc: String(row[colBc] || '').trim(),
          salaryType: defaultSalaryType,
          rowHighlightColor,
          cellColors,
        });
      }
    });

    setRows(parsed);
    setDuplicateInFileCount(dupCount);
    setActiveSheet('ALL');
    setOnlyHighlighted(false);
    setSelectedUids(new Set(parsed.map(p => p.uid)));
  };

  const sheetTabs = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach(r => counts.set(r.sheetName, (counts.get(r.sheetName) || 0) + 1));
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [rows]);

  const highlightedCount = useMemo(() => rows.filter(r => Boolean(r.rowHighlightColor)).length, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter(r => {
      if (activeSheet !== 'ALL' && r.sheetName !== activeSheet) return false;
      if (onlyHighlighted && !r.rowHighlightColor) return false;
      if (q) {
        const hay = `${r.empId} ${r.deviceCode} ${r.nameEn} ${r.designation} ${r.mappedSection} ${r.phone} ${r.districtRaw} ${r.nid} ${r.bc} ${r.education} ${r.sheetName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, activeSheet, onlyHighlighted, searchQuery]);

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
    const selectedTargets = filteredRows.filter(r => selectedUids.has(r.uid));
    const skippedExisting = skipExistingIds
      ? selectedTargets.filter(r => existingEmpIds.has(r.empId)).length
      : 0;
    const targets = skipExistingIds
      ? selectedTargets.filter(r => !existingEmpIds.has(r.empId))
      : selectedTargets;

    if (targets.length === 0) {
      alert(
        skipExistingIds && skippedExisting > 0
          ? locale === 'bn'
            ? `সিলেক্ট করা সবগুলো (${skippedExisting} টি) Employee ID ইতিমধ্যেই ডাটাবেজে আছে! ডুপ্লিকেট এড়াতে সেগুলো স্কিপ করা হয়েছে।`
            : `All ${skippedExisting} selected Employee IDs already exist in the database and were skipped to prevent duplicates.`
          : locale === 'bn'
          ? 'কমপক্ষে একজন কর্মী সিলেক্ট করুন।'
          : 'Please select at least one row.'
      );
      return;
    }

    const newEmployees: Employee[] = [];
    const newBalances: LeaveBalance[] = [];
    const year = new Date().getFullYear();

    targets.forEach(r => {
      const secObj = CHARU_FACTORY_SECTIONS.find(s => s.id === r.mappedSectionId);
      const idNum = r.nid || r.bc || '';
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
        homeDistrictId: r.districtId,
        address: {
          present: {
            divisionId: r.divisionId,
            districtId: r.districtId,
            upazila: '',
            details: r.districtRaw ? `জেলা: ${r.districtRaw}` : '',
          },
          permanent: {
            divisionId: r.divisionId,
            districtId: r.districtId,
            upazila: '',
            details: r.districtRaw ? `জেলা: ${r.districtRaw}` : '',
          },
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
        idDocType: r.nid ? 'nid' : r.bc ? 'brn' : 'nid',
        nidOrBrn: idNum,
        educationBn: r.education || undefined,
        privateInfo: {
          nid: idNum,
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
        ? `${newEmployees.length} জন কর্মী (জেলা, শিক্ষা, NID/BC সহ) সফলভাবে ইমপোর্ট হয়েছে! এখন Master Directory থেকে বায়োমেট্রিক পিন/আইডি দিয়ে ছবি ও তথ্য এডিট করতে পারবেন।`
        : `Successfully imported ${newEmployees.length} employees with District, Education & NID/BC! Edit photos individually by Biometric PIN in Master Directory.`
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
              ? 'সব কলাম (ID, Name, Designation, Joining, Confirm Date, DOB, Mobile, Blood, District, Education, NID, BC) ও হাইলাইট কালার অটো-ডিটেক্ট হবে।'
              : 'Auto-detects all columns (ID, Name, Designation, Joining, Confirm Date, DOB, Mobile, Blood, District, Education, NID, BC) and Excel row/cell highlight colors.'}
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
              ? 'Punch ok.xlsx বা হাইলাইট করা এক্সেল ফাইল সিলেক্ট করতে ক্লিক করুন'
              : 'Click to upload Punch ok.xlsx or your highlighted department Excel file'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Detects all 20 columns (ID, Name, Designation, Joining, Confirm Date, DOB, Mobile, Blood, District, Education, NID, BC) + Fill Colors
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

          {/* Search & Highlight Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={locale === 'bn' ? 'আইডি, নাম, জেলা, NID, শিক্ষা...' : 'Search ID, Name, District, NID...'}
                  className="pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 w-64"
                />
              </div>

              <button
                type="button"
                onClick={() => setOnlyHighlighted(v => !v)}
                className={`px-3 py-2 rounded-xl text-xs font-extrabold border flex items-center gap-1.5 cursor-pointer transition ${
                  onlyHighlighted
                    ? 'bg-yellow-300 text-slate-950 border-yellow-500 shadow-xs'
                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-yellow-50'
                }`}
              >
                <Highlighter className="w-3.5 h-3.5" />
                <span>
                  {locale === 'bn'
                    ? `হাইলাইট সারি (${highlightedCount})`
                    : `Highlighted Rows (${highlightedCount})`}
                </span>
              </button>

              <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-50 border border-slate-300 text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={skipExistingIds}
                  onChange={e => setSkipExistingIds(e.target.checked)}
                  className="cursor-pointer"
                />
                <span>
                  {locale === 'bn' ? 'বিদ্যমান ID স্কিপ করুন (Unique Only)' : 'Skip Existing IDs (Unique Only)'}
                </span>
              </label>
            </div>

            <div className="text-xs font-bold text-slate-500">
              {filteredRows.length} unique IDs
              {duplicateInFileCount > 0 ? ` · ${duplicateInFileCount} duplicate IDs skipped from Excel` : ''}
            </div>
          </div>

          {/* Excel Preview Table with All Columns & Highlight Colors */}
          <div className="overflow-x-auto border border-slate-200 rounded-2xl max-h-[58vh] overflow-y-auto">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead className="sticky top-0 bg-slate-100 text-slate-900 font-extrabold border-b border-slate-300 z-10 whitespace-nowrap">
                <tr>
                  <th className="p-2 text-center">
                    <input
                      type="checkbox"
                      checked={filteredRows.length > 0 && filteredRows.every(r => selectedUids.has(r.uid))}
                      onChange={toggleSelectAllFiltered}
                      className="cursor-pointer"
                    />
                  </th>
                  <th className="p-2">ID / PIN</th>
                  <th className="p-2">Name of Employee</th>
                  <th className="p-2">Designation</th>
                  <th className="p-2">Section</th>
                  <th className="p-2">Joining</th>
                  <th className="p-2">Confirm Date</th>
                  <th className="p-2">DOB</th>
                  <th className="p-2">Age</th>
                  <th className="p-2">Mobile NO</th>
                  <th className="p-2">Blood</th>
                  <th className="p-2">District</th>
                  <th className="p-2">Education</th>
                  <th className="p-2">NID</th>
                  <th className="p-2">BC</th>
                  <th className="p-2">Remarks</th>
                  <th className="p-2 text-right sticky right-0 bg-slate-100">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 whitespace-nowrap">
                {filteredRows.map(r => {
                  const exists = existingEmpIds.has(r.empId);
                  return (
                    <tr
                      key={r.uid}
                      style={r.rowHighlightColor ? { backgroundColor: `${r.rowHighlightColor}44` } : undefined}
                      className="hover:bg-slate-50"
                    >
                      <td className="p-2 text-center">
                        <input
                          type="checkbox"
                          checked={selectedUids.has(r.uid)}
                          onChange={() => toggleSelect(r.uid)}
                          className="cursor-pointer"
                        />
                      </td>
                      <td
                        style={r.cellColors.id ? { backgroundColor: r.cellColors.id } : undefined}
                        className="p-2 font-mono font-bold text-slate-900"
                      >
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
                      <td
                        style={r.cellColors.name ? { backgroundColor: r.cellColors.name } : undefined}
                        className="p-2 font-bold text-slate-900"
                      >
                        {r.nameEn}
                      </td>
                      <td
                        style={r.cellColors.designation ? { backgroundColor: r.cellColors.designation } : undefined}
                        className="p-2 text-slate-700"
                      >
                        {r.designation}
                      </td>
                      <td className="p-2 font-bold text-emerald-800">{r.mappedSection}</td>
                      <td
                        style={r.cellColors.joining ? { backgroundColor: r.cellColors.joining } : undefined}
                        className="p-2 font-mono text-slate-700"
                      >
                        {r.joinDate}
                      </td>
                      <td
                        style={r.cellColors.confirmDate ? { backgroundColor: r.cellColors.confirmDate } : undefined}
                        className="p-2 font-mono text-slate-700"
                      >
                        {r.confirmDate || '-'}
                      </td>
                      <td
                        style={r.cellColors.dob ? { backgroundColor: r.cellColors.dob } : undefined}
                        className="p-2 font-mono text-slate-700"
                      >
                        {r.dob}
                      </td>
                      <td className="p-2 font-mono text-slate-700">{r.age || '-'}</td>
                      <td
                        style={r.cellColors.mobile ? { backgroundColor: r.cellColors.mobile } : undefined}
                        className="p-2 font-mono text-slate-700"
                      >
                        {r.phone || '-'}
                      </td>
                      <td
                        style={r.cellColors.blood ? { backgroundColor: r.cellColors.blood } : undefined}
                        className="p-2 font-bold text-red-700"
                      >
                        {r.bloodGroup}
                      </td>
                      <td
                        style={r.cellColors.district ? { backgroundColor: r.cellColors.district } : undefined}
                        className="p-2 font-semibold text-slate-800"
                      >
                        {r.districtRaw || '-'}
                      </td>
                      <td
                        style={r.cellColors.education ? { backgroundColor: r.cellColors.education } : undefined}
                        className="p-2 text-slate-700"
                      >
                        {r.education || '-'}
                      </td>
                      <td
                        style={r.cellColors.nid ? { backgroundColor: r.cellColors.nid } : undefined}
                        className="p-2 font-mono text-slate-700"
                      >
                        {r.nid || '-'}
                      </td>
                      <td
                        style={r.cellColors.bc ? { backgroundColor: r.cellColors.bc } : undefined}
                        className="p-2 font-mono text-slate-700"
                      >
                        {r.bc || '-'}
                      </td>
                      <td className="p-2 text-slate-600">{r.remarks || '-'}</td>
                      <td className="p-2 text-right sticky right-0 bg-white">
                        <button
                          type="button"
                          onClick={() => onFillCvForm(r)}
                          className="px-2.5 py-1.5 bg-amber-400 hover:bg-amber-500 text-[#042F2E] rounded-lg text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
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
