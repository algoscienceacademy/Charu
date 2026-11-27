/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Charu Ceramic Industries Ltd — Master Factory Sections
 * Extracted directly from official company document: "All Section name.pdf"
 */

export interface FactorySection {
  id: string;
  code: string;
  nameEn: string;
  nameBn: string;
  category: string;
  descriptionEn?: string;
  descriptionBn?: string;
}

export const CHARU_FACTORY_SECTIONS: FactorySection[] = [
  {
    id: 'ho',
    code: 'SEC-00',
    nameEn: 'HO',
    nameBn: 'এইচও (হেড অফিস)',
    category: 'Head Office',
    descriptionEn: 'Head Office management, accounts, HR, admin, and corporate operations',
    descriptionBn: 'হেড অফিস ব্যবস্থাপনা, হিসাব, এইচআর, প্রশাসন ও কর্পোরেট কার্যক্রম',
  },
  {
    id: 'common',
    code: 'SEC-01',
    nameEn: 'Common',
    nameBn: 'কমন (সাধারণ)',
    category: 'General',
    descriptionEn: 'Factory common operations and utility manpower',
    descriptionBn: 'কারখানার সাধারণ কার্যপরিচালনা ও ইউটিলিটি জনবল',
  },
  {
    id: 'body-glaze',
    code: 'SEC-02',
    nameEn: 'Body & Glaze',
    nameBn: 'বডি ও গ্লেজ',
    category: 'Production',
    descriptionEn: 'Body preparation, slip formulation, and glaze preparation',
    descriptionBn: 'বডি প্রস্তুতকরণ, স্লিপ ফর্মুলেশন এবং গ্লেজ মিশ্রণ প্রস্তুত',
  },
  {
    id: 'iqc',
    code: 'SEC-03',
    nameEn: 'IQC',
    nameBn: 'আইকিউসি (ইনকামিং কোয়ালিটি কন্ট্রোল)',
    category: 'Quality',
    descriptionEn: 'Incoming raw material quality control & testing',
    descriptionBn: 'ইনকামিং কাঁচামাল মান নিয়ন্ত্রণ ও ল্যাব টেস্টিং',
  },
  {
    id: 'casting',
    code: 'SEC-04',
    nameEn: 'Casting',
    nameBn: 'কাস্টিং',
    category: 'Production',
    descriptionEn: 'High pressure & manual greenware sanitary casting',
    descriptionBn: 'হাই প্রেশার ও ম্যানুয়াল কাস্টিং ও মোল্ডিং লাইন',
  },
  {
    id: 'delivery',
    code: 'SEC-05',
    nameEn: 'Delivery',
    nameBn: 'ডেলিভারি',
    category: 'Logistics',
    descriptionEn: 'Finished goods dispatch, shipment, and customer delivery',
    descriptionBn: 'তৈরি পণ্য লোডিং, চালান ও গ্রাহক ডেলিভারি',
  },
  {
    id: 'electrical',
    code: 'SEC-06',
    nameEn: 'Electrical',
    nameBn: 'ইলেকট্রিক্যাল',
    category: 'Engineering',
    descriptionEn: 'Substation, electrical distribution, wiring, and automation',
    descriptionBn: 'সাব-স্টেশন, বিদ্যুৎ বিতরণ, প্যানেল ও কারখানা অটোমেশন',
  },
  {
    id: 'tqa',
    code: 'SEC-07',
    nameEn: 'TQA',
    nameBn: 'টিকিউএ (টোটাল কোয়ালিটি অ্যাসুরেন্স)',
    category: 'Quality',
    descriptionEn: 'Total quality assurance across all stages of production',
    descriptionBn: 'উৎপাদনের সকল ধাপে সামগ্রিক গুণগত মান নিশ্চিতকরণ',
  },
  {
    id: 'final-inspection',
    code: 'SEC-08',
    nameEn: 'Final Inspection',
    nameBn: 'ফাইনাল ইন্সপেকশন',
    category: 'Quality',
    descriptionEn: 'Post-firing acoustic, hydrostatic, and visual inspection',
    descriptionBn: 'ফায়ারিং পরবর্তী সাউন্ড টেস্ট, ফ্লাশিং টেস্ট ও গ্রেডিং',
  },
  {
    id: 'kiln',
    code: 'SEC-09',
    nameEn: 'Kiln',
    nameBn: 'কিলন (চুল্লি)',
    category: 'Production',
    descriptionEn: 'Tunnel and shuttle kiln operations, temperature firing curves',
    descriptionBn: 'টানেল ও শাটল কিলন অপারেশন, তাপমাত্রা নিয়ন্ত্রণ ও ফায়ারিং',
  },
  {
    id: 'mechanical',
    code: 'SEC-10',
    nameEn: 'Mechanical',
    nameBn: 'মেকানিক্যাল',
    category: 'Engineering',
    descriptionEn: 'Plant mechanical maintenance, ball mills, pumps, and tooling',
    descriptionBn: 'প্ল্যান্ট মেকানিক্যাল রক্ষণাবেক্ষণ, বল মিল, পাম্প ও হাইড্রোলিক',
  },
  {
    id: 'mold',
    code: 'SEC-11',
    nameEn: 'Mold',
    nameBn: 'মোল্ড',
    category: 'Tooling',
    descriptionEn: 'Plaster of Paris and resin mold casting and reproduction',
    descriptionBn: 'প্লাস্টার অফ প্যারিস ও রেজিন মোল্ড প্রস্তুত ও প্রতিস্থাপন',
  },
  {
    id: 'model',
    code: 'SEC-12',
    nameEn: 'Model',
    nameBn: 'মডেল',
    category: 'Design & Tooling',
    descriptionEn: 'Master model design, sculpting, and product development',
    descriptionBn: 'মাস্টার মডেল তৈরি, ভাস্কর্য ডিজাইন ও নমুনা উদ্ভাবন',
  },
  {
    id: 'laboratory',
    code: 'SEC-13',
    nameEn: 'Laboratory',
    nameBn: 'ল্যাবরেটরি',
    category: 'R&D',
    descriptionEn: 'Chemical analysis, viscosity, shrinkage, and water absorption',
    descriptionBn: 'রাসায়নিক বিশ্লেষণ, ভিসকোসিটি, সংকোচন ও পানি শোষণ পরীক্ষা',
  },
  {
    id: 'security',
    code: 'SEC-14',
    nameEn: 'Security',
    nameBn: 'সিকিউরিটি',
    category: 'Admin',
    descriptionEn: 'Plant perimeter physical security and biometric gate control',
    descriptionBn: 'কারখানা নিরাপত্তা প্রহরা, গেট পাস ও বায়োমেট্রিক গেট নিয়ন্ত্রণ',
  },
  {
    id: 'spray-inspection',
    code: 'SEC-15',
    nameEn: 'Spray & Inspection',
    nameBn: 'স্প্রে ও ইন্সপেকশন',
    category: 'Production',
    descriptionEn: 'Automated robot and manual glaze spraying and surface checks',
    descriptionBn: 'রোবটিক ও ম্যানুয়াল গ্লেজ স্প্রে এবং প্রাক-ফায়ারিং ইন্সপেকশন',
  },
  {
    id: 'sodium-silicate',
    code: 'SEC-16',
    nameEn: 'Sodium Silicate',
    nameBn: 'সোডিয়াম সিলিকেট',
    category: 'Chemical',
    descriptionEn: 'Sodium silicate synthesis, dissolution, and deflocculant feed',
    descriptionBn: 'সোডিয়াম সিলিকেট দ্রবণ প্রস্তুত ও কাস্টিং স্লিপে সরবরাহ',
  },
  {
    id: 'store',
    code: 'SEC-17',
    nameEn: 'Store',
    nameBn: 'স্টোর',
    category: 'Supply Chain',
    descriptionEn: 'Spare parts, chemicals, packaging materials, and stock control',
    descriptionBn: 'যন্ত্রাংশ, কাঁচামাল, কেমিক্যাল ও প্যাকেজিং উপকরণ স্টোর',
  },
  {
    id: 'vehicle',
    code: 'SEC-18',
    nameEn: 'Vehicle',
    nameBn: 'ভেহিক্যাল (যানবাহন)',
    category: 'Transport',
    descriptionEn: 'Factory transport fleet, forklifts, trucks, and driver team',
    descriptionBn: 'কারখানা পরিবহন বহর, ফর্ক-লিফট, ট্রাক ও ড্রাইভার দল',
  },
];
