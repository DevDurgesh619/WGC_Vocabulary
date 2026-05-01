-- =============================================================================
-- 2026-05 — Add grade + mobile to students; widen profiles trigger to also
-- accept Google's `name` metadata field.
-- =============================================================================
-- Apply once via Supabase SQL Editor → New query → paste → Run. Idempotent.
-- =============================================================================

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS grade  text,
  ADD COLUMN IF NOT EXISTS mobile text;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'name',
      ''
    ),
    COALESCE((NEW.raw_user_meta_data->>'role')::user_role, 'student')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;
