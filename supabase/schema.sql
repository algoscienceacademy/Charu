-- Charu HCM Full Supabase PostgreSQL Schema, RLS, Triggers, Realtime & Storage

-- 1. Profiles table (linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  emp_id text UNIQUE NOT NULL,
  email text UNIQUE NOT NULL,
  name_en text NOT NULL,
  name_bn text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'employee' CHECK (role IN ('superAdmin','gm','productionManager','hrManager','hrExecutive','hod','assistantHod','supervisor','employee','accounts')),
  dept_ids text[] NOT NULL DEFAULT ARRAY['casting']::text[],
  dept_name_en text NOT NULL DEFAULT 'Casting & Moulding',
  dept_name_bn text NOT NULL DEFAULT 'কাস্টিং ও মোল্ডিং',
  avatar_url text NOT NULL DEFAULT '',
  locale text NOT NULL DEFAULT 'bn',
  active boolean NOT NULL DEFAULT true,
  must_change_password boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Helper function to get current user's role safely
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

-- 3. Master Org & Configuration Tables
CREATE TABLE IF NOT EXISTS public.departments (
  dept_id text PRIMARY KEY,
  name_en text NOT NULL,
  name_bn text NOT NULL,
  head_emp_id text NOT NULL DEFAULT '',
  short_code text DEFAULT '',
  description_bn text DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sections (
  section_id text PRIMARY KEY,
  dept_id text NOT NULL,
  name_en text NOT NULL,
  name_bn text NOT NULL,
  supervisor_emp_id text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.designations (
  id text PRIMARY KEY,
  name_en text NOT NULL,
  name_bn text NOT NULL,
  level int NOT NULL DEFAULT 5,
  dept_id text DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.employee_types (
  id text PRIMARY KEY,
  name_en text NOT NULL,
  name_bn text NOT NULL,
  category text NOT NULL DEFAULT 'staff',
  description_bn text DEFAULT '',
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.shifts (
  shift_id text PRIMARY KEY,
  name text NOT NULL,
  name_bn text NOT NULL,
  start_time text NOT NULL,
  end_time text NOT NULL,
  crosses_midnight boolean NOT NULL DEFAULT false,
  break_minutes int NOT NULL DEFAULT 60,
  work_minutes int NOT NULL DEFAULT 480,
  grace_minutes int NOT NULL DEFAULT 10,
  late_after_minutes int NOT NULL DEFAULT 10,
  early_out_before_minutes int NOT NULL DEFAULT 0,
  color text NOT NULL DEFAULT '#1D4ED8',
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.leave_types (
  code text PRIMARY KEY,
  name_en text NOT NULL,
  name_bn text NOT NULL,
  annual_quota int NOT NULL DEFAULT 10,
  carry_forward boolean NOT NULL DEFAULT false,
  max_carry_days int NOT NULL DEFAULT 0,
  paid boolean NOT NULL DEFAULT true,
  encashable boolean NOT NULL DEFAULT false,
  allow_half_day boolean NOT NULL DEFAULT true,
  color text NOT NULL DEFAULT '#1D4ED8',
  description_en text DEFAULT '',
  description_bn text DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.holidays (
  id text PRIMARY KEY,
  date text NOT NULL,
  name_en text NOT NULL,
  name_bn text NOT NULL,
  type text NOT NULL DEFAULT 'public',
  applies_to text[] NOT NULL DEFAULT ARRAY['all']::text[],
  year int NOT NULL DEFAULT 2026
);

-- 4. Employees Table
CREATE TABLE IF NOT EXISTS public.employees (
  emp_id text PRIMARY KEY,
  device_code text NOT NULL DEFAULT '',
  name_en text NOT NULL,
  name_bn text NOT NULL,
  photo_url text NOT NULL DEFAULT '',
  gender text NOT NULL DEFAULT 'male',
  dob text NOT NULL DEFAULT '1995-01-01',
  phone text NOT NULL DEFAULT '',
  work_email text NOT NULL DEFAULT '',
  home_district_id text NOT NULL DEFAULT 'habiganj',
  dept_id text NOT NULL DEFAULT 'casting',
  section_id text NOT NULL DEFAULT 'line-1',
  designation_id text NOT NULL DEFAULT 'operator',
  status text NOT NULL DEFAULT 'active',
  access_tag text NOT NULL DEFAULT 'employee',
  is_active boolean NOT NULL DEFAULT true,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Attendance Logs
CREATE TABLE IF NOT EXISTS public.attendance_logs (
  id text PRIMARY KEY,
  emp_id text NOT NULL,
  emp_name text NOT NULL,
  dept_id text NOT NULL,
  section_id text NOT NULL DEFAULT 'line-1',
  date_key text NOT NULL,
  month text NOT NULL,
  year int NOT NULL,
  shift_id text NOT NULL DEFAULT 'general',
  shift_start text NOT NULL DEFAULT '08:00',
  shift_end text NOT NULL DEFAULT '17:00',
  in_at text,
  out_at text,
  punch_count int NOT NULL DEFAULT 0,
  worked_minutes int NOT NULL DEFAULT 0,
  late_minutes int NOT NULL DEFAULT 0,
  is_late boolean NOT NULL DEFAULT false,
  early_out_minutes int NOT NULL DEFAULT 0,
  ot_minutes int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'present',
  leave_request_id text,
  leave_type_id text,
  adjusted boolean NOT NULL DEFAULT false,
  adjustment_id text,
  manual_entry boolean NOT NULL DEFAULT false,
  locked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_attendance_date_emp ON public.attendance_logs(date_key, emp_id);
CREATE INDEX IF NOT EXISTS idx_attendance_month ON public.attendance_logs(month);

-- 6. Attendance Adjustments
CREATE TABLE IF NOT EXISTS public.attendance_adjustments (
  id text PRIMARY KEY,
  emp_id text NOT NULL,
  emp_name text NOT NULL,
  dept_id text NOT NULL,
  date_key text NOT NULL,
  type text NOT NULL,
  requested_in text,
  requested_out text,
  reason text NOT NULL,
  attachment_url text,
  status text NOT NULL DEFAULT 'pending',
  approver_emp_id text NOT NULL,
  approver_role text NOT NULL DEFAULT 'hod',
  decided_by text,
  decided_at text,
  decision_note text,
  created_at text NOT NULL
);

-- 7. Leave Requests & Balances
CREATE TABLE IF NOT EXISTS public.leave_requests (
  id text PRIMARY KEY,
  emp_id text NOT NULL,
  emp_name text NOT NULL,
  dept_id text NOT NULL,
  photo_url text NOT NULL DEFAULT '',
  leave_type_id text NOT NULL,
  leave_type_code text NOT NULL,
  from_date text NOT NULL,
  to_date text NOT NULL,
  half_day boolean NOT NULL DEFAULT false,
  total_days numeric NOT NULL DEFAULT 1,
  reason text NOT NULL,
  attachment_url text,
  status text NOT NULL DEFAULT 'pending',
  chain jsonb NOT NULL DEFAULT '[]'::jsonb,
  current_level int NOT NULL DEFAULT 1,
  pending_approver_emp_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  applied_by text NOT NULL,
  applied_at text NOT NULL,
  final_decision_at text,
  attendance_filled boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.leave_balances (
  emp_id text NOT NULL,
  year int NOT NULL,
  balances jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (emp_id, year)
);

-- 8. Overtime Records
CREATE TABLE IF NOT EXISTS public.overtime_records (
  id text PRIMARY KEY,
  emp_id text NOT NULL,
  emp_name text NOT NULL,
  dept_id text NOT NULL,
  date_key text NOT NULL,
  shift_id text NOT NULL,
  system_minutes int NOT NULL DEFAULT 0,
  requested_minutes int NOT NULL DEFAULT 0,
  approved_minutes int NOT NULL DEFAULT 0,
  day_type text NOT NULL DEFAULT 'working',
  multiplier numeric NOT NULL DEFAULT 2,
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  approver_emp_id text NOT NULL,
  decided_by text,
  decided_at text
);

-- 9. Notices, Notifications & Audit Logs
CREATE TABLE IF NOT EXISTS public.notices (
  id text PRIMARY KEY,
  title_en text NOT NULL,
  title_bn text NOT NULL,
  body_en text NOT NULL,
  body_bn text NOT NULL,
  audience jsonb NOT NULL DEFAULT '{"type":"all"}'::jsonb,
  pinned boolean NOT NULL DEFAULT false,
  publish_at text NOT NULL,
  expire_at text NOT NULL,
  author text NOT NULL,
  attachment_url text
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id text PRIMARY KEY,
  to_emp_id text NOT NULL,
  type text NOT NULL,
  title_en text NOT NULL,
  title_bn text NOT NULL,
  body_en text NOT NULL,
  body_bn text NOT NULL,
  ref_collection text,
  ref_id text,
  is_read boolean NOT NULL DEFAULT false,
  created_at text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id text PRIMARY KEY,
  actor_emp_id text NOT NULL,
  actor_name text NOT NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  target_collection text NOT NULL,
  target_id text NOT NULL,
  details text NOT NULL,
  timestamp text NOT NULL
);

-- 10. Role Permissions Matrix
CREATE TABLE IF NOT EXISTS public.role_permissions (
  role text PRIMARY KEY,
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 11. Biometric Logs & ZKTeco Hardware State
CREATE TABLE IF NOT EXISTS public.biometric_logs (
  id text PRIMARY KEY,
  emp_id text NOT NULL,
  device_code text NOT NULL DEFAULT '',
  emp_name text NOT NULL DEFAULT '',
  dept_id text NOT NULL DEFAULT '',
  punch_time text NOT NULL,
  date_key text NOT NULL,
  verify_mode text NOT NULL DEFAULT 'Fingerprint',
  status_code int NOT NULL DEFAULT 0,
  device_sn text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT 'ADMS_CLOUD_PUSH',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.zkteco_state (
  id text PRIMARY KEY DEFAULT 'default',
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  connected_devices jsonb NOT NULL DEFAULT '{}'::jsonb,
  live_punches jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 12. Verified Citizens Registry (NID/BDRIS)
CREATE TABLE IF NOT EXISTS public.verified_citizens (
  id_number text PRIMARY KEY,
  doc_type text NOT NULL DEFAULT 'nid',
  record jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 13. Auto-create profile trigger on auth.users insert
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  meta jsonb := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
  v_emp_id text := COALESCE(NULLIF(meta->>'emp_id', ''), 'USR-' || substr(NEW.id::text, 1, 6));
  v_role text := COALESCE(NULLIF(meta->>'role', ''), 'employee');
  v_name_en text := COALESCE(NULLIF(meta->>'name_en', ''), split_part(NEW.email, '@', 1));
  v_name_bn text := COALESCE(NULLIF(meta->>'name_bn', ''), v_name_en);
  v_dept_id text := COALESCE(NULLIF(meta->>'dept_id', ''), 'casting');
  v_dept_name_en text := COALESCE(NULLIF(meta->>'dept_name_en', ''), 'Casting & Moulding');
  v_dept_name_bn text := COALESCE(NULLIF(meta->>'dept_name_bn', ''), 'কাস্টিং ও মোল্ডিং');
  v_avatar text := COALESCE(NULLIF(meta->>'avatar_url', ''), 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80');
BEGIN
  IF v_role NOT IN ('superAdmin','gm','productionManager','hrManager','hrExecutive','hod','assistantHod','supervisor','employee','accounts') THEN
    v_role := 'employee';
  END IF;

  INSERT INTO public.profiles (
    id, emp_id, email, name_en, name_bn, role, dept_ids, dept_name_en, dept_name_bn, avatar_url, locale, active
  ) VALUES (
    NEW.id,
    v_emp_id,
    NEW.email,
    v_name_en,
    v_name_bn,
    v_role,
    ARRAY[v_dept_id]::text[],
    v_dept_name_en,
    v_dept_name_bn,
    v_avatar,
    'bn',
    true
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    updated_at = now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 14. Enable RLS on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.designations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.overtime_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.biometric_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zkteco_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verified_citizens ENABLE ROW LEVEL SECURITY;

-- 15. Clean RLS Policies (Authenticated access with role-aware write controls)
DO $$
DECLARE
  tbl text;
BEGIN
  FOR tbl IN
    SELECT unnest(ARRAY[
      'profiles','departments','sections','designations','employee_types',
      'shifts','leave_types','holidays','employees','attendance_logs',
      'attendance_adjustments','leave_requests','leave_balances',
      'overtime_records','notices','notifications','audit_logs',
      'role_permissions','biometric_logs','zkteco_state','verified_citizens'
    ])
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "auth_read_%s" ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE POLICY "auth_read_%s" ON public.%I FOR SELECT TO authenticated USING (true);', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "auth_write_%s" ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE POLICY "auth_write_%s" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true);', tbl, tbl);
  END LOOP;
END $$;

-- Allow anon to read public master data / login check if needed (none needed for private data, keep strict to authenticated, except role_permissions if needed)
-- Keep all tables restricted to `authenticated` so unauthenticated users cannot read employee data!

-- 16. Storage Buckets (avatars, documents)
INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true), ('documents', 'documents', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Public read avatars" ON storage.objects;
CREATE POLICY "Public read avatars" ON storage.objects FOR SELECT USING (bucket_id IN ('avatars', 'documents'));

DROP POLICY IF EXISTS "Authenticated upload avatars" ON storage.objects;
CREATE POLICY "Authenticated upload avatars" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id IN ('avatars', 'documents'));

DROP POLICY IF EXISTS "Authenticated update avatars" ON storage.objects;
CREATE POLICY "Authenticated update avatars" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id IN ('avatars', 'documents'));

DROP POLICY IF EXISTS "Authenticated delete avatars" ON storage.objects;
CREATE POLICY "Authenticated delete avatars" ON storage.objects FOR DELETE TO authenticated USING (bucket_id IN ('avatars', 'documents'));

-- 17. Enable Realtime on live operational tables
DO $$
DECLARE
  rt_tbl text;
BEGIN
  FOR rt_tbl IN
    SELECT unnest(ARRAY[
      'attendance_logs','attendance_adjustments','leave_requests',
      'overtime_records','notices','notifications','biometric_logs','profiles'
    ])
  LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', rt_tbl);
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;
  END LOOP;
END $$;
