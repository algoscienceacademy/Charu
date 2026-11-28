-- Charu HCM Migration: TY Duty Adjustments & Date-Specific Custom Shift Time Overrides
-- Safe & idempotent (can be re-run without errors)

-- 1. Extend attendance_adjustments for Start Date -> End Date (TY Duty range)
ALTER TABLE public.attendance_adjustments
  ADD COLUMN IF NOT EXISTS from_date TEXT,
  ADD COLUMN IF NOT EXISTS to_date TEXT;

-- 2. Extend attendance_logs for TY Duty tag
ALTER TABLE public.attendance_logs
  ADD COLUMN IF NOT EXISTS is_ty_duty BOOLEAN DEFAULT FALSE;

-- 3. Create custom_shift_overrides table for date-specific shift start/end overrides
CREATE TABLE IF NOT EXISTS public.custom_shift_overrides (
  id TEXT PRIMARY KEY,
  emp_id TEXT NOT NULL,
  date_key TEXT NOT NULL,
  shift_start TEXT NOT NULL,
  shift_end TEXT DEFAULT '17:00',
  note TEXT,
  updated_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (emp_id, date_key)
);

CREATE INDEX IF NOT EXISTS idx_custom_shift_overrides_emp_date
  ON public.custom_shift_overrides (emp_id, date_key);

ALTER TABLE public.custom_shift_overrides ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'custom_shift_overrides' AND policyname = 'Allow all for authenticated and anon'
  ) THEN
    CREATE POLICY "Allow all for authenticated and anon"
      ON public.custom_shift_overrides
      FOR ALL
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
