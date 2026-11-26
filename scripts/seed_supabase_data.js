import dotenv from 'dotenv';
import pg from 'pg';
dotenv.config();

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function main() {
  console.log('Seeding initial data into Supabase PostgreSQL...');

  const tables = ['employees', 'attendance_logs', 'leave_balances', 'biometric_logs'];
  for (const t of tables) {
    await pool.query(`ALTER TABLE public.${t} DISABLE ROW LEVEL SECURITY;`).catch(() => {});
  }

  const coreEmployees = [
    {
      empId: '1001',
      deviceCode: '1001',
      nameEn: 'MD. Rahim Uddin',
      nameBn: 'মোঃ রহিম উদ্দিন',
      gender: 'male',
      dob: '1988-03-15',
      phone: '01711223344',
      workEmail: 'emp1001@charuceramic.com',
      homeDistrictId: 'sylhet',
      deptId: 'casting',
      sectionId: 'casting',
      designationId: 'desig-6',
      status: 'active',
      accessTag: 'employee',
      isActive: true,
      photoUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150',
      employment: {
        joinDate: '2021-01-10',
        type: 'permanent',
        deptId: 'casting',
        deptName: 'Casting',
        sectionId: 'casting',
        sectionName: 'Casting Line 1',
        designationName: 'কাস্টিং কারিগর (Casting Craftsman)',
        salary: { gross: 22000, basic: 13200 }
      }
    },
    {
      empId: '1002',
      deviceCode: '1002',
      nameEn: 'Karim Ahmed',
      nameBn: 'করিম আহমেদ',
      gender: 'male',
      dob: '1990-07-22',
      phone: '01812334455',
      workEmail: 'emp1002@charuceramic.com',
      homeDistrictId: 'dhaka',
      deptId: 'casting',
      sectionId: 'casting',
      designationId: 'desig-5',
      status: 'active',
      accessTag: 'employee',
      isActive: true,
      photoUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150',
      employment: {
        joinDate: '2020-05-12',
        type: 'permanent',
        deptId: 'casting',
        deptName: 'Casting',
        sectionId: 'casting',
        sectionName: 'Casting Line 2',
        designationName: 'সিনিয়র অপারেটর (Senior Operator)',
        salary: { gross: 25000, basic: 15000 }
      }
    },
    {
      empId: '1003',
      deviceCode: '1003',
      nameEn: 'Engr. Shahrear Hossain',
      nameBn: 'প্রকো. শাহরিয়ার হোসেন',
      gender: 'male',
      dob: '1985-11-10',
      phone: '01710000001',
      workEmail: 'sshahrearhossain@gmail.com',
      homeDistrictId: 'dhaka',
      deptId: 'casting',
      sectionId: 'casting',
      designationId: 'desig-2',
      status: 'active',
      accessTag: 'hod',
      isActive: true,
      photoUrl: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150',
      employment: {
        joinDate: '2018-02-01',
        type: 'permanent',
        deptId: 'casting',
        deptName: 'Casting',
        sectionId: 'casting',
        sectionName: 'Casting & Moulding Management',
        designationName: 'বিভাগীয় প্রধান (Head of Department)',
        salary: { gross: 75000, basic: 45000 }
      }
    },
    {
      empId: '1012',
      deviceCode: '1012',
      nameEn: 'Anisur Rahman',
      nameBn: 'আনিসুর রহমান',
      gender: 'male',
      dob: '1987-04-12',
      phone: '01712223344',
      workEmail: 'emp1012@charuceramic.com',
      homeDistrictId: 'habiganj',
      deptId: 'casting',
      sectionId: 'casting',
      designationId: 'desig-4',
      status: 'active',
      accessTag: 'supervisor',
      isActive: true,
      photoUrl: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=150',
      employment: {
        joinDate: '2019-06-15',
        type: 'permanent',
        deptId: 'casting',
        deptName: 'Casting',
        sectionId: 'casting',
        sectionName: 'Line Supervision',
        designationName: 'ফ্লোর সুপারভাইজার (Floor Supervisor)',
        salary: { gross: 35000, basic: 21000 }
      }
    },
    {
      empId: '1020',
      deviceCode: '1020',
      nameEn: 'Sultana Razia',
      nameBn: 'সুলতানা রাজিয়া',
      gender: 'female',
      dob: '1993-09-08',
      phone: '01911223344',
      workEmail: 'emp1020@charuceramic.com',
      homeDistrictId: 'cumilla',
      deptId: 'qc',
      sectionId: 'tqa',
      designationId: 'desig-5',
      status: 'active',
      accessTag: 'employee',
      isActive: true,
      photoUrl: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150',
      employment: {
        joinDate: '2022-03-01',
        type: 'permanent',
        deptId: 'qc',
        deptName: 'Quality Control',
        sectionId: 'tqa',
        sectionName: 'TQA & Final Inspection',
        designationName: 'কিউসি ইন্সপেক্টর (QC Inspector)',
        salary: { gross: 24000, basic: 14400 }
      }
    }
  ];

  for (const emp of coreEmployees) {
    await pool.query(
      `INSERT INTO public.employees 
       (emp_id, device_code, name_en, name_bn, gender, dob, phone, work_email, home_district_id, dept_id, section_id, designation_id, status, access_tag, is_active, photo_url, data, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, now(), now())
       ON CONFLICT (emp_id) DO UPDATE SET name_en = EXCLUDED.name_en, name_bn = EXCLUDED.name_bn`,
      [
        emp.empId, emp.deviceCode, emp.nameEn, emp.nameBn, emp.gender, emp.dob, emp.phone,
        emp.workEmail, emp.homeDistrictId, emp.deptId, emp.sectionId, emp.designationId,
        emp.status, emp.accessTag, emp.isActive, emp.photoUrl, JSON.stringify(emp)
      ]
    );

    // Seed leave balance for CL, EL, SL, FL
    await pool.query(
      `INSERT INTO public.leave_balances (emp_id, year, balances)
       VALUES ($1, 2026, $2)
       ON CONFLICT (emp_id, year) DO UPDATE SET balances = EXCLUDED.balances`,
      [
        emp.empId,
        JSON.stringify({
          CL: { entitled: 10, used: 2, pending: 0, carried: 0 },
          EL: { entitled: 16, used: 0, pending: 0, carried: 0 },
          SL: { entitled: 14, used: 1, pending: 0, carried: 0 },
          FL: { entitled: 13, used: 3, pending: 0, carried: 0 }
        })
      ]
    );
  }
  console.log(`Seeded ${coreEmployees.length} core employees and leave balances.`);

  const todayKey = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const currentMonth = todayKey.slice(0, 7);

  const sampleAttendance = [
    {
      id: `att-1001-${todayKey}`,
      emp_id: '1001',
      emp_name: 'MD. Rahim Uddin',
      dept_id: 'casting',
      section_id: 'casting',
      date_key: todayKey,
      month: currentMonth,
      year: 2026,
      shift_id: 'general',
      shift_start: '08:00',
      shift_end: '17:00',
      in_at: '07:54',
      out_at: null,
      punch_count: 1,
      worked_minutes: 0,
      late_minutes: 0,
      is_late: false,
      early_out_minutes: 0,
      ot_minutes: 0,
      status: 'present'
    },
    {
      id: `att-1002-${todayKey}`,
      emp_id: '1002',
      emp_name: 'Karim Ahmed',
      dept_id: 'casting',
      section_id: 'casting',
      date_key: todayKey,
      month: currentMonth,
      year: 2026,
      shift_id: 'general',
      shift_start: '08:00',
      shift_end: '17:00',
      in_at: '08:08',
      out_at: null,
      punch_count: 1,
      worked_minutes: 0,
      late_minutes: 8,
      is_late: false,
      early_out_minutes: 0,
      ot_minutes: 0,
      status: 'present'
    },
    {
      id: `att-1003-${todayKey}`,
      emp_id: '1003',
      emp_name: 'Engr. Shahrear Hossain',
      dept_id: 'casting',
      section_id: 'casting',
      date_key: todayKey,
      month: currentMonth,
      year: 2026,
      shift_id: 'general',
      shift_start: '08:00',
      shift_end: '17:00',
      in_at: '07:48',
      out_at: null,
      punch_count: 1,
      worked_minutes: 0,
      late_minutes: 0,
      is_late: false,
      early_out_minutes: 0,
      ot_minutes: 0,
      status: 'present'
    },
    {
      id: `att-1012-${todayKey}`,
      emp_id: '1012',
      emp_name: 'Anisur Rahman',
      dept_id: 'casting',
      section_id: 'casting',
      date_key: todayKey,
      month: currentMonth,
      year: 2026,
      shift_id: 'general',
      shift_start: '08:00',
      shift_end: '17:00',
      in_at: '07:58',
      out_at: null,
      punch_count: 1,
      worked_minutes: 0,
      late_minutes: 0,
      is_late: false,
      early_out_minutes: 0,
      ot_minutes: 0,
      status: 'present'
    },
    {
      id: `att-1020-${todayKey}`,
      emp_id: '1020',
      emp_name: 'Sultana Razia',
      dept_id: 'qc',
      section_id: 'tqa',
      date_key: todayKey,
      month: currentMonth,
      year: 2026,
      shift_id: 'general',
      shift_start: '08:00',
      shift_end: '17:00',
      in_at: '08:18',
      out_at: null,
      punch_count: 1,
      worked_minutes: 0,
      late_minutes: 18,
      is_late: true,
      early_out_minutes: 0,
      ot_minutes: 0,
      status: 'late'
    }
  ];

  for (const log of sampleAttendance) {
    await pool.query(
      `INSERT INTO public.attendance_logs
       (id, emp_id, emp_name, dept_id, section_id, date_key, month, year, shift_id, shift_start, shift_end, in_at, out_at, punch_count, worked_minutes, late_minutes, is_late, early_out_minutes, ot_minutes, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, now())
       ON CONFLICT (id) DO UPDATE SET in_at = EXCLUDED.in_at, punch_count = EXCLUDED.punch_count`,
      [
        log.id, log.emp_id, log.emp_name, log.dept_id, log.section_id, log.date_key,
        log.month, log.year, log.shift_id, log.shift_start, log.shift_end,
        log.in_at, log.out_at, log.punch_count, log.worked_minutes, log.late_minutes,
        log.is_late, log.early_out_minutes, log.ot_minutes, log.status
      ]
    );
  }
  console.log(`Seeded ${sampleAttendance.length} attendance records for ${todayKey}.`);

  await pool.end();
  console.log('Seeding completed successfully!');
}

main().catch(err => {
  console.error('Seeding error:', err);
  process.exit(1);
});
