/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Charu Ceramic Industries Ltd — Excel Onboarding Importer ("Punch ok.xlsx" format)
 * Features:
 * - Parses multi-sheet Excel workbooks (.xlsx / .xls) grouped by Department/Sheet or Section/Department columns
 * - Detects ALL columns: SL NO, Register SL No, ID, Name, Designation, Section, Department, Joining, Tenure,
 *   Confirm Date, DOB, Age, Confirm Status, Mobile NO, Blood Group, District, Remarks, Education, NID, BC
 * - Detects Excel cell & row fill colors (highlights) so highlighted rows/cells can be viewed & filtered
 * - Maps District to 64 Bangladesh Districts & Section/Department to official Charu Factory Sections (or custom names)
 * - "Auto-Fill CV Form" per row to populate CharuCvOnboardingForm text boxes
 * - "Bulk Import / Update" to add new employees AND re-update existing employees by unique ID (Section, Department, Designation, etc.) while preserving photos, salary, schedule & leave balances
 */

import React, { useMemo, useRef, useState } from 'react';
import { DEFAULT_AVATAR_URL } from '../utils/avatar';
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
  RefreshCw,
} from 'lucide-react';
import { Employee, LeaveBalance, Locale } from '../types';
import { CHARU_FACTORY_SECTIONS, findOfficialSection } from '../data/charuSectionsData';
import { BANGLADESH_DISTRICTS } from '../data/districts';

export interface ImportedExcelEmployee {
  uid: string;
  sheetName: string;
  departmentRaw: string;
  mappedSection: string;
  mappedSectionId: string;
  mappedDeptName: string;
  mappedDeptId: string;
  slNo: string;
  regSlNo: string;
  empId: string;
  deviceCode: string;
  nameEn: string;
  designation: string;
  hasDesignation: boolean;
  joinDate: string;
  hasExplicitJoinDate: boolean;
  tenure: string;
  confirmDate: string | null;
  dob: string;
  hasExplicitDob: boolean;
  age: string;
  confirmStatus: string;
  phone: string;
  bloodGroup: string;
  hasExplicitBlood: boolean;
  districtRaw: string;
  hasExplicitDistrict: boolean;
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

function slugifyOrgId(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'common'
  );
}

function isGenericSheetName(name: string): boolean {
  return /^sheet\d*$/i.test(name.trim()) || name.trim().toLowerCase() === 'all';
}

function mapSectionAndDept(
  rowSectionRaw: string,
  rowDeptRaw: string,
  sheetDeptHeader: string,
  sheetName: string
): {
  mappedSection: string;
  mappedSectionId: string;
  mappedDeptName: string;
  mappedDeptId: string;
  departmentDisplay: string;
} {
  const candidates = [rowSectionRaw, rowDeptRaw, sheetDeptHeader, sheetName]
    .map(v => String(v || '').trim())
    .filter(Boolean);

  for (const cand of candidates) {
    const sec = findOfficialSection(cand);
    if (sec) {
      const explicitDept = rowDeptRaw.trim();
      const useSeparateDept =
        Boolean(explicitDept) &&
        explicitDept.toLowerCase() !== sec.nameEn.toLowerCase() &&
        explicitDept.toLowerCase() !== rowSectionRaw.trim().toLowerCase();
      return {
        mappedSection: sec.nameEn,
        mappedSectionId: sec.id,
        mappedDeptName: useSeparateDept ? explicitDept : sec.nameEn,
        mappedDeptId: useSeparateDept ? slugifyOrgId(explicitDept) : sec.category.toLowerCase(),
        departmentDisplay: explicitDept || sheetDeptHeader || sec.nameEn,
      };
    }
  }

  const meaningfulSection =
    rowSectionRaw.trim() ||
    rowDeptRaw.trim() ||
    (!isGenericSheetName(sheetDeptHeader) ? sheetDeptHeader.trim() : '') ||
    (!isGenericSheetName(sheetName) ? sheetName.trim() : '');

  if (meaningfulSection) {
    const deptName = rowDeptRaw.trim() || meaningfulSection;
    return {
      mappedSection: meaningfulSection,
      mappedSectionId: slugifyOrgId(meaningfulSection),
      mappedDeptName: deptName,
      mappedDeptId: slugifyOrgId(deptName),
      departmentDisplay: deptName,
    };
  }

  const fallback = CHARU_FACTORY_SECTIONS[CHARU_FACTORY_SECTIONS.length - 1];
  return {
    mappedSection: fallback.nameEn,
    mappedSectionId: fallback.id,
    mappedDeptName: fallback.nameEn,
    mappedDeptId: fallback.category.toLowerCase(),
    departmentDisplay: fallback.nameEn,
  };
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
  const [updateExisting, setUpdateExisting] = useState<boolean>(true);
  const [duplicateInFileCount, setDuplicateInFileCount] = useState<number>(0);
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [defaultSalaryType, setDefaultSalaryType] = useState<'HO' | 'Cash'>('HO');
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const existingEmpMap = useMemo(() => {
    const map = new Map<string, Employee>();
    for (const emp of employees) {
      const key = String(emp.empId || '').trim().toLowerCase();
      if (key) map.set(key, emp);
    }
    return map;
  }, [employees]);

  const getExistingMatch = (empId: string): Employee | undefined =>
    existingEmpMap.get(String(empId || '').trim().toLowerCase());

  const hasSectionOrDeptChange = (r: ImportedExcelEmployee, existing: Employee): boolean => {
    const curSecId = String(existing.employment?.sectionId || '').trim().toLowerCase();
    const curSecName = String(existing.employment?.sectionName || '').trim().toLowerCase();
    const curDeptName = String(existing.employment?.deptName || '').trim().toLowerCase();
    const newSecId = r.mappedSectionId.trim().toLowerCase();
    const newSecName = r.mappedSection.trim().toLowerCase();
    const newDeptName = r.mappedDeptName.trim().toLowerCase();
    return curSecId !== newSecId || curSecName !== newSecName || curDeptName !== newDeptName;
  };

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
      if (aoa.length < 2) return;

      let sheetDeptHeader = '';
      let headerIdx = -1;

      for (let i = 0; i < Math.min(12, aoa.length); i++) {
        const lineText = aoa[i].map(c => String(c || '').trim()).join(' ');
        const deptMatch = lineText.match(/(?:Department|Dept|Section)(?:\s*Name)?\s*:\s*(.+)/i);
        if (deptMatch && deptMatch[1]) {
          sheetDeptHeader = deptMatch[1].trim();
        }
        const rowLower = aoa[i].map(c => String(c || '').trim().toLowerCase());
        if (rowLower.some(c => c.includes('name of employee') || c === 'name' || c === 'employee name')) {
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
      const findOptionalCol = (preds: Array<(h: string) => boolean>) => {
        return headers.findIndex(h => preds.some(p => p(h)));
      };

      const colSl = findCol([h => h === 'sl no' || h === 'sl'], 0);
      const colReg = findCol([h => h.includes('register')], 1);
      const colId = findCol(
        [h => h === 'id' || h === 'emp id' || h === 'employee id' || h === 'emp_id' || h === 'id no' || h === 'pin'],
        2
      );
      const colName = findCol(
        [h => h.includes('name of employee') || h === 'name' || h === 'employee name'],
        3
      );
      const colDesig = findCol([h => h.includes('designation')], 4);
      const colSection = findOptionalCol([
        h => h === 'section' || h === 'section name' || h === 'sec' || h.includes('section'),
      ]);
      const colDepartment = findOptionalCol([
        h => h === 'department' || h === 'department name' || h === 'dept' || h === 'dept name' || h.includes('department'),
      ]);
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

      let activeSheetDept = sheetDeptHeader;

      for (let r = headerIdx + 1; r < aoa.length; r++) {
        const row = aoa[r];
        const rawName = String(row[colName] || '').trim();
        const rawId = String(row[colId] || '').trim();

        // Support mid-sheet group header rows like "Department : Kiln" or "Section : Mechanical"
        if (!rawId) {
          const lineText = row.map(c => String(c || '').trim()).join(' ').trim();
          const midDeptMatch = lineText.match(/^(?:Department|Dept|Section)(?:\s*Name)?\s*:\s*(.+)/i);
          if (midDeptMatch && midDeptMatch[1]) {
            activeSheetDept = midDeptMatch[1].trim();
            continue;
          }
        }

        if (!rawName && !rawId) continue;
        if (rawName.toLowerCase().includes('total')) continue;

        const rowSectionRaw = colSection >= 0 ? String(row[colSection] || '').trim() : '';
        const rowDeptRaw = colDepartment >= 0 ? String(row[colDepartment] || '').trim() : '';
        const {
          mappedSection,
          mappedSectionId,
          mappedDeptName,
          mappedDeptId,
          departmentDisplay,
        } = mapSectionAndDept(rowSectionRaw, rowDeptRaw, activeSheetDept, sheetName);

        // Detect fill colors across all cells in this Excel row
        const cellColors: Record<string, string> = {};
        let rowHighlightColor: string | null = null;
        const colorMap: Array<[string, number]> = [
          ['id', colId],
          ['name', colName],
          ['designation', colDesig],
          ['section', colSection],
          ['department', colDepartment],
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
        const desigRaw = String(row[colDesig] || '').trim();
        const joinIso = excelSerialToIso(row[colJoin], '');
        const dobIso = excelSerialToIso(row[colDob], '');
        const bloodRaw = String(row[colBlood] || '').trim();

        parsed.push({
          uid: `${sheetName}__${r}__${cleanId}`,
          sheetName,
          departmentRaw: departmentDisplay,
          mappedSection,
          mappedSectionId,
          mappedDeptName,
          mappedDeptId,
          slNo: String(row[colSl] || '').trim(),
          regSlNo: String(row[colReg] || '').trim(),
          empId: cleanId,
          deviceCode: cleanId,
          nameEn: rawName || `Employee ${cleanId}`,
          designation: desigRaw || 'Operator',
          hasDesignation: Boolean(desigRaw),
          joinDate: joinIso || new Date().toISOString().slice(0, 10),
          hasExplicitJoinDate: Boolean(joinIso),
          tenure: String(row[colTenure] || '').trim(),
          confirmDate: excelSerialToIso(row[colConfirm], '') || null,
          dob: dobIso || '1995-01-01',
          hasExplicitDob: Boolean(dobIso),
          age: String(row[colAge] || '').trim(),
          confirmStatus: String(row[colConfirmStatus] || '').trim(),
          phone: String(row[colMobile] || '').trim(),
          bloodGroup: bloodRaw || 'B+',
          hasExplicitBlood: Boolean(bloodRaw),
          districtRaw,
          hasExplicitDistrict: Boolean(districtRaw),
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
    e.target.value = '';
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
        const hay = `${r.empId} ${r.deviceCode} ${r.nameEn} ${r.designation} ${r.mappedSection} ${r.mappedDeptName} ${r.phone} ${r.districtRaw} ${r.nid} ${r.bc} ${r.education} ${r.sheetName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, activeSheet, onlyHighlighted, searchQuery]);

  const selectionStats = useMemo(() => {
    let newCount = 0;
    let updateCount = 0;
    let orgChangedCount = 0;
    for (const r of filteredRows) {
      if (!selectedUids.has(r.uid)) continue;
      const existing = existingEmpMap.get(String(r.empId).trim().toLowerCase());
      if (existing) {
        updateCount++;
        if (hasSectionOrDeptChange(r, existing)) orgChangedCount++;
      } else {
        newCount++;
      }
    }
    return { newCount, updateCount, orgChangedCount };
  }, [filteredRows, selectedUids, existingEmpMap]);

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
    const skippedExisting = !updateExisting
      ? selectedTargets.filter(r => Boolean(getExistingMatch(r.empId))).length
      : 0;
    const targets = updateExisting
      ? selectedTargets
      : selectedTargets.filter(r => !getExistingMatch(r.empId));

    if (targets.length === 0) {
      alert(
        !updateExisting && skippedExisting > 0
          ? locale === 'bn'
            ? `সিলেক্ট করা সবগুলো (${skippedExisting} টি) Employee ID ইতিমধ্যেই ডাটাবেজে আছে! আপডেট করতে "বিদ্যমান কর্মী আপডেট করুন" অপশনটি চালু করুন।`
            : `All ${skippedExisting} selected Employee IDs already exist in the database. Enable "Update Existing Employees" to update them.`
          : locale === 'bn'
            ? 'কমপক্ষে একজন কর্মী সিলেক্ট করুন।'
            : 'Please select at least one row.'
      );
      return;
    }

    const upsertedEmployees: Employee[] = [];
    const newBalances: LeaveBalance[] = [];
    const year = new Date().getFullYear();
    let addedCount = 0;
    let updatedCount = 0;

    targets.forEach(r => {
      const existing = getExistingMatch(r.empId);
      const idNum = r.nid || r.bc || '';

      if (existing) {
        updatedCount++;
        const districtChanged = r.hasExplicitDistrict && r.districtId !== existing.homeDistrictId;
        const mergedAddress = r.hasExplicitDistrict
          ? {
              present: {
                divisionId: r.divisionId,
                districtId: r.districtId,
                upazila: districtChanged ? '' : existing.address?.present?.upazila || '',
                details: districtChanged
                  ? `জেলা: ${r.districtRaw}`
                  : existing.address?.present?.details || `জেলা: ${r.districtRaw}`,
              },
              permanent: {
                divisionId: r.divisionId,
                districtId: r.districtId,
                upazila: districtChanged ? '' : existing.address?.permanent?.upazila || '',
                details: districtChanged
                  ? `জেলা: ${r.districtRaw}`
                  : existing.address?.permanent?.details || `জেলা: ${r.districtRaw}`,
              },
            }
          : existing.address;

        const keepCustomNameBn =
          Boolean(existing.nameBn) && existing.nameBn.trim() !== existing.nameEn.trim();

        const updatedEmp: Employee = {
          ...existing,
          deviceCode: existing.deviceCode || r.deviceCode,
          nameEn: r.nameEn || existing.nameEn,
          nameBn: keepCustomNameBn ? existing.nameBn : r.nameEn || existing.nameBn,
          dob: r.hasExplicitDob ? r.dob : existing.dob,
          phone: r.phone || existing.phone,
          homeDistrictId: r.hasExplicitDistrict ? r.districtId : existing.homeDistrictId,
          address: mergedAddress,
          employment: {
            ...existing.employment,
            joinDate: r.hasExplicitJoinDate ? r.joinDate : existing.employment.joinDate,
            confirmationDate: r.confirmDate ?? existing.employment.confirmationDate ?? null,
            deptId: r.mappedDeptId,
            deptName: r.mappedDeptName,
            sectionId: r.mappedSectionId,
            sectionName: r.mappedSection,
            designationName: r.hasDesignation ? r.designation : existing.employment.designationName,
          },
          idDocType: r.nid ? 'nid' : r.bc ? 'brn' : existing.idDocType,
          nidOrBrn: idNum || existing.nidOrBrn,
          educationBn: r.education || existing.educationBn,
          privateInfo: {
            ...existing.privateInfo,
            nid: idNum || existing.privateInfo?.nid || '',
            bloodGroup: r.hasExplicitBlood ? r.bloodGroup : existing.privateInfo?.bloodGroup || 'B+',
            emergencyContact: {
              name: existing.privateInfo?.emergencyContact?.name || '',
              phone: existing.privateInfo?.emergencyContact?.phone || r.phone || '',
            },
          },
        };
        upsertedEmployees.push(updatedEmp);
        return;
      }

      addedCount++;
      const emp: Employee = {
        empId: r.empId,
        deviceCode: r.deviceCode,
        nameEn: r.nameEn,
        nameBn: r.nameEn,
        photoUrl: DEFAULT_AVATAR_URL,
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
          deptId: r.mappedDeptId,
          deptName: r.mappedDeptName,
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
      upsertedEmployees.push(emp);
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

    onBulkImportEmployees(upsertedEmployees, newBalances);
    setImportMsg(
      locale === 'bn'
        ? `সফলভাবে সম্পন্ন: নতুন ${addedCount} জন যোগ এবং ${updatedCount} জন কর্মীর তথ্য (Section, Department ও প্রোফাইল) আপডেট হয়েছে!`
        : `Completed successfully: ${addedCount} new employees added and ${updatedCount} existing employees updated (Section, Department & profile preserved)!`
    );
  };

  const activeTargetCount = updateExisting
    ? selectionStats.newCount + selectionStats.updateCount
    : selectionStats.newCount;

  return (
    <div className="bg-white rounded-3xl border-2 border-slate-200 p-6 shadow-sm space-y-5">
      {/* Header & Upload */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FileSpreadsheet className="w-6 h-6 text-[#15803D]" />
            <span>
              {locale === 'bn'
                ? 'এক্সেল ফাইল থেকে কর্মী অনবোর্ডিং ইমপোর্ট / আপডেট'
                : 'Import or Update Employees from Excel Workbook'}
            </span>
          </h2>
          <p className="text-xs font-semibold text-slate-600 mt-1">
            {locale === 'bn'
              ? 'একই Unique ID থাকলে Section, Department, Designation ও পরিবর্তিত তথ্য স্বয়ংক্রিয়ভাবে আপডেট হবে (ছবি, বেতন ও ছুটি অক্ষুণ্ণ থাকবে)।'
              : 'Auto-detects all columns (ID, Name, Section, Department, Designation, Joining, DOB, Mobile, Blood, District, NID, BC) and updates existing employees by Unique ID.'}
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
                <option value="HO">New Default: HO (Bank)</option>
                <option value="Cash">New Default: Cash</option>
              </select>

              <button
                type="button"
                onClick={handleBulkImport}
                className="px-4 py-2.5 bg-[#15803D] hover:bg-[#166534] text-white rounded-xl text-xs font-extrabold flex items-center gap-2 shadow-sm cursor-pointer"
              >
                {updateExisting && selectionStats.updateCount > 0 ? (
                  <RefreshCw className="w-4 h-4" />
                ) : (
                  <Users className="w-4 h-4" />
                )}
                <span>
                  {locale === 'bn'
                    ? `ইমপোর্ট / আপডেট (${activeTargetCount})`
                    : `Import / Update (${activeTargetCount})`}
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
              ? 'Punch ok.xlsx বা আপডেটেড এক্সেল ফাইল সিলেক্ট করতে ক্লিক করুন'
              : 'Click to upload Punch ok.xlsx or your updated department Excel file'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Detects all columns (ID, Name, Section, Department, Designation, Joining, Confirm Date, DOB, Mobile, Blood, District, Education, NID, BC) + Fill Colors
          </p>
        </div>
      ) : (
        <>
          {/* Department Sheet Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setActiveSheet('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap border cursor-pointer ${activeSheet === 'ALL'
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
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap border cursor-pointer ${activeSheet === t.name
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
                  placeholder={locale === 'bn' ? 'আইডি, নাম, সেকশন, জেলা, NID...' : 'Search ID, Name, Section, District...'}
                  className="pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 w-64"
                />
              </div>

              <button
                type="button"
                onClick={() => setOnlyHighlighted(v => !v)}
                className={`px-3 py-2 rounded-xl text-xs font-extrabold border flex items-center gap-1.5 cursor-pointer transition ${onlyHighlighted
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
                  checked={updateExisting}
                  onChange={e => setUpdateExisting(e.target.checked)}
                  className="cursor-pointer"
                />
                <span>
                  {locale === 'bn'
                    ? 'বিদ্যমান কর্মী আপডেট করুন (Unique ID অনুযায়ী)'
                    : 'Update Existing Employees by Unique ID'}
                </span>
              </label>
            </div>

            <div className="text-xs font-bold text-slate-500 flex flex-wrap items-center gap-2">
              <span>{filteredRows.length} unique IDs</span>
              <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                New: {selectionStats.newCount}
              </span>
              <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800">
                Update: {selectionStats.updateCount}
              </span>
              {selectionStats.orgChangedCount > 0 && (
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900">
                  Section/Dept Changed: {selectionStats.orgChangedCount}
                </span>
              )}
              {duplicateInFileCount > 0 && (
                <span>· {duplicateInFileCount} duplicate IDs skipped from Excel</span>
              )}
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
                  <th className="p-2">Department</th>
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
                  const existing = getExistingMatch(r.empId);
                  const orgChanged = existing ? hasSectionOrDeptChange(r, existing) : false;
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
                        {existing ? (
                          orgChanged ? (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                              {updateExisting ? 'Update · Sec/Dept' : 'Skip · Sec/Dept'}
                            </span>
                          ) : (
                            <span
                              className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${
                                updateExisting
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {updateExisting ? 'In DB · Update' : 'In DB · Skip'}
                            </span>
                          )
                        ) : (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                            New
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
                      <td
                        style={r.cellColors.section ? { backgroundColor: r.cellColors.section } : undefined}
                        className="p-2 font-bold text-emerald-800"
                      >
                        {r.mappedSection}
                      </td>
                      <td
                        style={r.cellColors.department ? { backgroundColor: r.cellColors.department } : undefined}
                        className="p-2 font-semibold text-slate-700"
                      >
                        {r.mappedDeptName}
                      </td>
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
