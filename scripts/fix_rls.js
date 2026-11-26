require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

async function fixRls() {
  const tables = [
    'employees', 'attendance_logs', 'leave_balances', 'biometric_logs',
    'attendance_adjustments', 'leave_requests', 'overtime_records',
    'notices', 'notifications', 'audit_logs', 'zkteco_devices', 'profiles'
  ];

  for (const t of tables) {
    try {
      await pool.query('ALTER TABLE public.' + t + ' DISABLE ROW LEVEL SECURITY;');
      console.log('Disabled RLS on', t);
    } catch (e) {
      console.error('Error on', t, e.message);
    }
  }

  for (const t of tables) {
    const r = await pool.query('SELECT count(*) FROM public.' + t);
    console.log('Count of ' + t + ': ' + r.rows[0].count);
  }
  await pool.end();
}
fixRls();
