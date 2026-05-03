-- =============================================================================
-- 2026-05 — Track when a student "reveals" the answer key for a daily quiz.
-- =============================================================================
-- Once revealed (or once max attempts is reached), the quiz is locked and
-- the answer-key review surfaces. Until then, the student only sees ✓/✗
-- without the correct option, so they can't elimination-attack on retake.
-- =============================================================================
-- Apply once via Supabase SQL Editor → New query → paste → Run. Idempotent.
-- =============================================================================

ALTER TABLE public.quiz_attempts
  ADD COLUMN IF NOT EXISTS revealed boolean NOT NULL DEFAULT false;
