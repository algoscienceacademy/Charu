/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Charu Ceramic Industries Ltd — Centralized Official Master Sections (22 Sections)
 * Single source of truth used across Onboarding, Excel Import, Attendance, Leave, Roster & Analytics.
 */

export interface FactorySection {
  id: string;
  code: string;
  nameEn: string;
  nameBn: string;
  category: string;
  aliases?: string[];
  descriptionEn?: string;
  descriptionBn?: string;
}

export const CHARU_FACTORY_SECTIONS: FactorySection[] = [
  {
    id: 'hr-admin',
    code: 'SEC-01',
    nameEn: 'HR and Admin',
    nameBn: 'এইচআর ও এডমিন',
    category: 'Admin',
    aliases: ['hr & admin', 'hr and admin', 'admin', 'hr', 'ho'],
  },
  {
    id: 'accounts',
    code: 'SEC-02',
    nameEn: 'Accounts',
    nameBn: 'অ্যাকাউন্টস (হিসাব)',
    category: 'Finance',
    aliases: ['accounts', 'accounts & finance'],
  },
  {
    id: 'vat',
    code: 'SEC-03',
    nameEn: 'VAT',
    nameBn: 'ভ্যাট (VAT)',
    category: 'Finance',
    aliases: ['vat'],
  },
  {
    id: 'operation',
    code: 'SEC-04',
    nameEn: 'Operation',
    nameBn: 'অপারেশন',
    category: 'Operations',
    aliases: ['operation', 'operations'],
  },
  {
    id: 'store',
    code: 'SEC-05',
    nameEn: 'Store',
    nameBn: 'স্টোর',
    category: 'Supply Chain',
    aliases: ['store'],
  },
  {
    id: 'casting-manual',
    code: 'SEC-06',
    nameEn: 'Casting Manual',
    nameBn: 'কাস্টিং (ম্যানুয়াল)',
    category: 'Production',
    aliases: ['casting manual', 'casting(manual)', 'casting', 'casting & moulding'],
  },
  {
    id: 'hpc',
    code: 'SEC-07',
    nameEn: 'HPC',
    nameBn: 'এইচপিসি (HPC)',
    category: 'Production',
    aliases: ['hpc', 'casting(hpc)', 'casting hpc'],
  },
  {
    id: 'kiln',
    code: 'SEC-08',
    nameEn: 'Kiln',
    nameBn: 'কিলন (চুল্লি)',
    category: 'Production',
    aliases: ['kiln', 'kiln & firing'],
  },
  {
    id: 'model',
    code: 'SEC-09',
    nameEn: 'Model',
    nameBn: 'মডেল',
    category: 'Design & Tooling',
    aliases: ['model'],
  },
  {
    id: 'mold',
    code: 'SEC-10',
    nameEn: 'Mold',
    nameBn: 'মোল্ড',
    category: 'Tooling',
    aliases: ['mold', 'mould'],
  },
  {
    id: 'inspection-spray',
    code: 'SEC-11',
    nameEn: 'Inspection & Spray',
    nameBn: 'ইন্সপেকশন ও স্প্রে',
    category: 'Production',
    aliases: ['inspection & spray', 'inspection and spray', 'spray & inspection', 'spray-inspection', 'spray', 'spray inspection booth', 'glazing'],
  },
  {
    id: 'iqc',
    code: 'SEC-12',
    nameEn: 'IQC',
    nameBn: 'আইকিউসি (IQC)',
    category: 'Quality',
    aliases: ['iqc', 'i q c'],
  },
  {
    id: 'tqa',
    code: 'SEC-13',
    nameEn: 'TQA',
    nameBn: 'টিকিউএ (TQA)',
    category: 'Quality',
    aliases: ['tqa'],
  },
  {
    id: 'mechanical',
    code: 'SEC-14',
    nameEn: 'Mechanical',
    nameBn: 'মেকানিক্যাল',
    category: 'Engineering',
    aliases: ['mechanical', 'mech', 'maintenance'],
  },
  {
    id: 'electrical',
    code: 'SEC-15',
    nameEn: 'Electrical',
    nameBn: 'ইলেকট্রিক্যাল',
    category: 'Engineering',
    aliases: ['electrical', 'elect.', 'elect'],
  },
  {
    id: 'delivery',
    code: 'SEC-16',
    nameEn: 'Delivery (Stock and Distribution)',
    nameBn: 'ডেলিভারি (স্টক ও ডিস্ট্রিবিউশন)',
    category: 'Logistics',
    aliases: ['delivery (stock and distribution)', 'deliver (stock and distribution)', 'delivery', 'stock and distribution', 'stock & distribution', 'logistics'],
  },
  {
    id: 'sodium-silicate',
    code: 'SEC-17',
    nameEn: 'Sodium Silicate',
    nameBn: 'সোডিয়াম সিলিকেট',
    category: 'Chemical',
    aliases: ['sodium silicate'],
  },
  {
    id: 'security',
    code: 'SEC-18',
    nameEn: 'Security',
    nameBn: 'সিকিউরিটি',
    category: 'Admin',
    aliases: ['security', 'sequrity'],
  },
  {
    id: 'vehicle',
    code: 'SEC-19',
    nameEn: 'Vehicle',
    nameBn: 'ভেহিক্যাল (যানবাহন)',
    category: 'Transport',
    aliases: ['vehicle'],
  },
  {
    id: 'lab-body-glaze',
    code: 'SEC-20',
    nameEn: 'Laboratory, Body & Glaze',
    nameBn: 'ল্যাবরেটরি, বডি ও গ্লেজ',
    category: 'R&D & Production',
    aliases: ['laboratory, body & glaze', 'laboratory', 'lab', 'body & glaze', 'body-glaze', 'body', 'r & d'],
  },
  {
    id: 'final-inspection',
    code: 'SEC-21',
    nameEn: 'Final Inspection',
    nameBn: 'ফাইনাল ইন্সপেকশন',
    category: 'Quality',
    aliases: ['final inspection', 'sorting & packing', 'packing'],
  },
  {
    id: 'common',
    code: 'SEC-22',
    nameEn: 'Common',
    nameBn: 'কমন (সাধারণ)',
    category: 'General',
    aliases: ['common', 'general'],
  },
];

/**
 * Resolve any raw section/department name or uploaded Excel sheet name
 * to the canonical official FactorySection.
 */
export function findOfficialSection(raw?: string | null): FactorySection | null {
  const clean = (raw || '')
    .replace(/^(?:Department|Dept|Section)(?:\s*Name)?\s*:\s*/i, '')
    .trim()
    .toLowerCase();
  if (!clean) return null;

  const exact = CHARU_FACTORY_SECTIONS.find(
    s =>
      s.id.toLowerCase() === clean ||
      s.nameEn.toLowerCase() === clean ||
      s.nameBn === (raw || '').trim() ||
      (s.aliases || []).some(a => a === clean)
  );
  if (exact) return exact;

  const words = new Set(clean.split(/[^a-z0-9]+/).filter(Boolean));
  const partial = CHARU_FACTORY_SECTIONS.find(
    s =>
      (clean.length >= 3 && s.nameEn.toLowerCase().includes(clean)) ||
      clean.includes(s.nameEn.toLowerCase()) ||
      (s.aliases || []).some(
        a => (a.length >= 4 && clean.includes(a)) || (clean.length >= 3 && a.includes(clean)) || words.has(a)
      )
  );
  return partial || null;
}

export function resolveOfficialSection(raw?: string | null): FactorySection {
  return findOfficialSection(raw) || CHARU_FACTORY_SECTIONS[CHARU_FACTORY_SECTIONS.length - 1];
}

/**
 * Check if a given raw employee record / department info strictly belongs to one of the allowed sections.
 * Prevents umbrella department words (like "engineering", "quality", "production", "admin")
 * from bleeding other sub-sections (e.g. Mechanical into Electrical).
 */
export function isEntityInAllowedSections(
  entity: {
    deptId?: string | null;
    sectionId?: string | null;
    deptName?: string | null;
    sectionName?: string | null;
    deptNameEn?: string | null;
    sectionNameEn?: string | null;
  },
  allowedSectionTokens: string[]
): boolean {
  if (!allowedSectionTokens || allowedSectionTokens.length === 0) return false;

  // Resolve canonical section IDs for all allowed tokens (excluding generic umbrella words)
  const genericUmbrellas = new Set(['all', 'engineering', 'production', 'quality', 'general', 'factory']);
  const allowedCanonicalIds = new Set<string>();

  for (const tok of allowedSectionTokens) {
    const cleanTok = String(tok || '').trim().toLowerCase();
    if (!cleanTok || genericUmbrellas.has(cleanTok)) continue;

    // Check direct ID or alias in master list
    const found = CHARU_FACTORY_SECTIONS.find(
      s =>
        s.id.toLowerCase() === cleanTok ||
        s.nameEn.toLowerCase() === cleanTok ||
        (s.aliases || []).includes(cleanTok)
    );
    if (found) {
      allowedCanonicalIds.add(found.id.toLowerCase());
    } else {
      allowedCanonicalIds.add(cleanTok);
    }
  }

  // If only generic tokens were provided (e.g. 'all')
  if (allowedCanonicalIds.size === 0) return true;

  // Resolve canonical section ID for the entity. Section ID/Name has strictly higher specificity than Dept ID.
  const canonicalEntity =
    findOfficialSection(entity.sectionId) ||
    findOfficialSection(entity.sectionName) ||
    findOfficialSection(entity.sectionNameEn) ||
    findOfficialSection(entity.deptName) ||
    findOfficialSection(entity.deptNameEn) ||
    findOfficialSection(entity.deptId);

  const specificEntitySection =
    entity.sectionId ||
    entity.sectionName ||
    entity.sectionNameEn ||
    entity.deptName ||
    entity.deptNameEn ||
    entity.deptId ||
    '';

  const cleanEntitySection = String(specificEntitySection).trim().toLowerCase();
  const entityCanonicalId = canonicalEntity ? canonicalEntity.id.toLowerCase() : cleanEntitySection;

  if (allowedCanonicalIds.has(entityCanonicalId)) {
    return true;
  }

  // Also check if any direct field matches allowed canonical IDs
  const fields = [
    entity.sectionId,
    entity.sectionName,
    entity.sectionNameEn,
    entity.deptName,
    entity.deptNameEn,
  ]
    .filter(Boolean)
    .map(f => String(f).trim().toLowerCase());

  return fields.some(f => allowedCanonicalIds.has(f));
}

/**
 * Match an employee or attendance record against a UI section/department dropdown filter value.
 * Supports canonical 22-section IDs (including legacy DB IDs/names like 'casting', 'spray-inspection', 'body-glaze'),
 * broad administration umbrella filters ('engineering', 'production', 'general'), and custom section names.
 */
export function matchesSectionFilter(
  entity: {
    deptId?: string | null;
    sectionId?: string | null;
    deptName?: string | null;
    sectionName?: string | null;
    deptNameEn?: string | null;
    sectionNameEn?: string | null;
  },
  filterValue?: string | null
): boolean {
  const cleanFilter = String(filterValue || '').trim().toLowerCase();
  if (!cleanFilter || cleanFilter === 'all') return true;

  const targetSec = findOfficialSection(cleanFilter);
  if (targetSec) {
    const entitySec =
      findOfficialSection(entity.sectionId) ||
      findOfficialSection(entity.sectionName) ||
      findOfficialSection(entity.sectionNameEn) ||
      findOfficialSection(entity.deptName) ||
      findOfficialSection(entity.deptNameEn);

    if (entitySec && entitySec.id.toLowerCase() === targetSec.id.toLowerCase()) {
      return true;
    }

    const targetId = targetSec.id.toLowerCase();
    const targetName = targetSec.nameEn.toLowerCase();
    const aliases = new Set((targetSec.aliases || []).map(a => a.toLowerCase()));
    const fields = [
      entity.sectionId,
      entity.sectionName,
      entity.sectionNameEn,
      entity.deptName,
      entity.deptNameEn,
      entity.deptId,
    ]
      .filter(Boolean)
      .map(v => String(v).trim().toLowerCase());

    return fields.some(v => v === targetId || v === targetName || aliases.has(v));
  }

  const hay = [
    entity.deptId,
    entity.sectionId,
    entity.deptName,
    entity.sectionName,
    entity.deptNameEn,
    entity.sectionNameEn,
  ]
    .filter(Boolean)
    .map(v => String(v).trim().toLowerCase());

  return hay.some(v => v === cleanFilter || v.includes(cleanFilter));
}
