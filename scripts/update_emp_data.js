import dotenv from 'dotenv';
import pg from 'pg';
dotenv.config();

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

async function updateEmpAddresses() {
  const emps = await pool.query('SELECT * FROM public.employees');
  for (const emp of emps.rows) {
    const rawData = emp.data || {};
    const distId = emp.home_district_id || 'habiganj';
    const address = {
      permanent: {
        divisionId: 'sylhet',
        districtId: distId,
        upazila: 'Madhabpur',
        details: 'Madhabpur, Habiganj'
      },
      present: {
        divisionId: 'sylhet',
        districtId: distId,
        upazila: 'Madhabpur',
        details: 'Charu Factory Quarters, Madhabpur'
      }
    };
    const employment = {
      joinDate: '2022-01-01',
      confirmationDate: null,
      type: 'permanent',
      deptId: emp.dept_id || 'casting',
      deptName: 'Casting & Moulding',
      sectionId: emp.section_id || 'casting',
      sectionName: 'Casting Line',
      designationId: emp.designation_id || 'desig-6',
      designationName: 'কাস্টিং কারিগর',
      gradeId: 'G-6',
      locationId: 'factory-habiganj',
      managerEmpId: '1012',
      hodEmpId: '1003',
      ...(rawData.employment || {})
    };

    const updatedData = {
      ...rawData,
      empId: emp.emp_id,
      deviceCode: emp.device_code || emp.emp_id,
      nameEn: emp.name_en,
      nameBn: emp.name_bn,
      address,
      employment
    };

    await pool.query('UPDATE public.employees SET data = $1::jsonb WHERE emp_id = $2', [JSON.stringify(updatedData), emp.emp_id]);
    console.log('Updated address and employment for', emp.emp_id);
  }
  await pool.end();
}
updateEmpAddresses().catch(console.error);
