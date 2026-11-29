-- Expand profiles.role check constraint and handle_new_user() trigger
-- to support all 10 hierarchy roles: superAdmin, gm, productionManager, hrManager,
-- hrExecutive, hod, assistantHod, supervisor, employee, accounts

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN (
    'superAdmin',
    'gm',
    'productionManager',
    'hrManager',
    'hrExecutive',
    'hod',
    'assistantHod',
    'supervisor',
    'employee',
    'accounts'
  ));

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_emp_id text;
  v_role text;
  v_name_en text;
  v_name_bn text;
  v_dept_id text;
  v_dept_name_en text;
  v_dept_name_bn text;
  v_avatar text;
BEGIN
  v_emp_id := COALESCE(NULLIF(NEW.raw_user_meta_data->>'emp_id', ''), 'USR-' || substr(NEW.id::text, 1, 6));
  v_role := COALESCE(NULLIF(NEW.raw_user_meta_data->>'role', ''), 'employee');
  v_name_en := COALESCE(NULLIF(NEW.raw_user_meta_data->>'name_en', ''), split_part(NEW.email, '@', 1));
  v_name_bn := COALESCE(NULLIF(NEW.raw_user_meta_data->>'name_bn', ''), v_name_en);
  v_dept_id := COALESCE(NULLIF(NEW.raw_user_meta_data->>'dept_id', ''), 'casting');
  v_dept_name_en := COALESCE(NULLIF(NEW.raw_user_meta_data->>'dept_name_en', ''), 'Casting & Moulding');
  v_dept_name_bn := COALESCE(NULLIF(NEW.raw_user_meta_data->>'dept_name_bn', ''), 'কাস্টিং ও মোল্ডিং');
  v_avatar := COALESCE(NULLIF(NEW.raw_user_meta_data->>'avatar_url', ''), 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80');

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
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;
