-- =============================================================================
-- 2026-05 — Track tab-switch violations during proctored quiz/test attempts.
-- =============================================================================
-- Apply once via Supabase SQL Editor → New query → paste → Run. Idempotent.
-- =============================================================================

ALTER TABLE public.quiz_attempts
  ADD COLUMN IF NOT EXISTS tab_switches integer NOT NULL DEFAULT 0;
