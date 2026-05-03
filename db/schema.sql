-- =============================================================================
-- Vocabulary Mastery — database schema
-- =============================================================================
-- This schema models the 150-day Cluster & Contrast curriculum plus everything
-- needed to track student progress, captured in CLAUDE.md §4.
--
-- HOW TO APPLY THIS FILE
-- ----------------------
-- Open your Supabase project → SQL Editor → "New query" → paste this whole
-- file → click "Run". It is idempotent for tables (uses IF NOT EXISTS) but
-- creates the policies / triggers fresh, so to re-run cleanly drop the schema
-- first (see bottom of file).
--
-- ORDER OF DEFINITIONS
--   1. enums
--   2. core tables (profiles, students)
--   3. curriculum tables (phases, days, clusters, words)
--   4. assessment tables (quizzes, quiz_questions)
--   5. attempt + tracking tables (quiz_attempts, quiz_answers, lesson_views,
--      sessions_log, streaks, word_mastery, risk_flags)
--   6. indexes
--   7. trigger: keep `profiles` in sync with `auth.users`
--   8. row-level security policies
--   9. seed data for the 5 phases
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ENUMS
-- -----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('student', 'counsellor');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE schedule_mode AS ENUM ('roll_forward', 'fixed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE student_status AS ENUM ('active', 'paused', 'completed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE day_kind AS ENUM ('lesson', 'review', 'phase_comprehensive', 'final_mastery');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE quiz_kind AS ENUM ('daily', 'weekly', 'phase', 'final');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE question_kind AS ENUM (
    'mcq',
    'fill_blank',
    'match',
    'sentence_production',
    'reading_comp_mcq',
    'word_pair'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE attempt_status AS ENUM (
    'in_progress',
    'submitted',
    'partially_graded',
    'graded'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE grader AS ENUM ('auto', 'llm', 'counsellor', 'pending');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE risk_kind AS ENUM (
    'overwhelmed',
    'discipline_drop',
    'method_mismatch',
    'cant_use'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- -----------------------------------------------------------------------------
-- 2. CORE TABLES
-- -----------------------------------------------------------------------------

-- profiles: one row per Supabase auth user, mirrored from auth.users
CREATE TABLE IF NOT EXISTS public.profiles (
  id           uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email        text NOT NULL,
  full_name    text,
  role         user_role NOT NULL DEFAULT 'student',
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- students: student-specific fields layered on top of profiles
CREATE TABLE IF NOT EXISTS public.students (
  user_id        uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  start_date     date NOT NULL DEFAULT CURRENT_DATE,
  schedule_mode  schedule_mode NOT NULL DEFAULT 'roll_forward',
  day_override   integer,                       -- counsellor-set "today is day N" override
  status         student_status NOT NULL DEFAULT 'active',
  enrolled_by    uuid REFERENCES public.profiles(id),
  enrolled_at    timestamptz NOT NULL DEFAULT now(),
  notes          text,
  grade          text,                          -- "8" / "9" / "10" / "11" / "12"
  mobile         text                           -- digits-only string
);

-- -----------------------------------------------------------------------------
-- 3. CURRICULUM TABLES (immutable once seeded)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.phases (
  id              integer PRIMARY KEY,
  number          integer NOT NULL UNIQUE CHECK (number BETWEEN 1 AND 5),
  title           text NOT NULL,
  theme_summary   text,
  day_start       integer NOT NULL,
  day_end         integer NOT NULL,
  CHECK (day_end >= day_start)
);

CREATE TABLE IF NOT EXISTS public.days (
  id              bigserial PRIMARY KEY,
  day_number      integer NOT NULL UNIQUE CHECK (day_number BETWEEN 1 AND 150),
  phase_id        integer NOT NULL REFERENCES public.phases(id),
  theme           text NOT NULL,
  kind            day_kind NOT NULL DEFAULT 'lesson',
  intro_text      text,
  instructions    text,
  word_count      integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.clusters (
  id                bigserial PRIMARY KEY,
  day_id            bigint NOT NULL REFERENCES public.days(id) ON DELETE CASCADE,
  code              text NOT NULL,                 -- "1A", "1B", "Contrast"
  label             text NOT NULL,                 -- "Words for 'Talks A Lot'"
  is_contrast       boolean NOT NULL DEFAULT false,
  display_order     integer NOT NULL,
  memory_hook       text,
  sample_sentence   text,
  UNIQUE (day_id, code)
);

CREATE TABLE IF NOT EXISTS public.words (
  id              bigserial PRIMARY KEY,
  cluster_id      bigint NOT NULL REFERENCES public.clusters(id) ON DELETE CASCADE,
  word            text NOT NULL,
  pos             text,                            -- "n.", "v.", "adj." for phases 1-4
  origin          text,                            -- "French", "Latin" for phase 5
  meaning         text NOT NULL,
  display_order   integer NOT NULL
);

-- -----------------------------------------------------------------------------
-- 4. ASSESSMENT TABLES
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.quizzes (
  id                  bigserial PRIMARY KEY,
  day_id              bigint NOT NULL REFERENCES public.days(id) ON DELETE CASCADE,
  kind                quiz_kind NOT NULL,
  title               text NOT NULL,
  total_marks         integer NOT NULL,
  time_limit_minutes  integer,
  pass_mark           integer,
  UNIQUE (day_id, kind)
);

CREATE TABLE IF NOT EXISTS public.quiz_questions (
  id              bigserial PRIMARY KEY,
  quiz_id         bigint NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  section         text,                          -- 'A', 'B', ...; null for daily
  question_kind   question_kind NOT NULL,
  prompt          text NOT NULL,
  marks           integer NOT NULL DEFAULT 1,
  display_order   integer NOT NULL,
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,  -- options, candidates, etc.
  answer_key      jsonb,                              -- correct answer(s); null for sentence_production
  passage_text    text                                -- for reading_comp questions
);

-- -----------------------------------------------------------------------------
-- 5. ATTEMPT + TRACKING TABLES
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.quiz_attempts (
  id              bigserial PRIMARY KEY,
  student_id      uuid NOT NULL REFERENCES public.students(user_id) ON DELETE CASCADE,
  quiz_id         bigint NOT NULL REFERENCES public.quizzes(id),
  started_at      timestamptz NOT NULL DEFAULT now(),
  submitted_at    timestamptz,
  total_score     numeric,                       -- null until graded
  max_score       integer NOT NULL,
  status          attempt_status NOT NULL DEFAULT 'in_progress',
  attempt_number  integer NOT NULL DEFAULT 1,
  tab_switches    integer NOT NULL DEFAULT 0,  -- proctored: count of visibility losses
  revealed        boolean NOT NULL DEFAULT false  -- student has chosen to see the answer key
);

CREATE TABLE IF NOT EXISTS public.quiz_answers (
  id              bigserial PRIMARY KEY,
  attempt_id      bigint NOT NULL REFERENCES public.quiz_attempts(id) ON DELETE CASCADE,
  question_id     bigint NOT NULL REFERENCES public.quiz_questions(id),
  response        jsonb NOT NULL,                -- student's submission, kind-shaped
  auto_score      numeric,
  auto_feedback   text,
  final_score     numeric,
  graded_by       grader NOT NULL DEFAULT 'pending',
  graded_at       timestamptz,
  UNIQUE (attempt_id, question_id)
);

CREATE TABLE IF NOT EXISTS public.lesson_views (
  id                   bigserial PRIMARY KEY,
  student_id           uuid NOT NULL REFERENCES public.students(user_id) ON DELETE CASCADE,
  day_id               bigint NOT NULL REFERENCES public.days(id),
  viewed_at            timestamptz NOT NULL DEFAULT now(),
  time_spent_seconds   integer NOT NULL DEFAULT 0,
  completed            boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.sessions_log (
  id              bigserial PRIMARY KEY,
  student_id      uuid NOT NULL REFERENCES public.students(user_id) ON DELETE CASCADE,
  signed_in_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.streaks (
  student_id          uuid PRIMARY KEY REFERENCES public.students(user_id) ON DELETE CASCADE,
  current_streak      integer NOT NULL DEFAULT 0,
  longest_streak      integer NOT NULL DEFAULT 0,
  last_activity_date  date
);

CREATE TABLE IF NOT EXISTS public.word_mastery (
  student_id        uuid NOT NULL REFERENCES public.students(user_id) ON DELETE CASCADE,
  word_id           bigint NOT NULL REFERENCES public.words(id) ON DELETE CASCADE,
  attempts          integer NOT NULL DEFAULT 0,
  correct           integer NOT NULL DEFAULT 0,
  last_attempt_at   timestamptz,
  mastery_level     integer NOT NULL DEFAULT 0 CHECK (mastery_level BETWEEN 0 AND 4),
  PRIMARY KEY (student_id, word_id)
);

CREATE TABLE IF NOT EXISTS public.risk_flags (
  id              bigserial PRIMARY KEY,
  student_id      uuid NOT NULL REFERENCES public.students(user_id) ON DELETE CASCADE,
  kind            risk_kind NOT NULL,
  triggered_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at     timestamptz,
  note            text
);

-- -----------------------------------------------------------------------------
-- 6. INDEXES (anything we expect to filter/join by often)
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_clusters_day_id           ON public.clusters(day_id);
CREATE INDEX IF NOT EXISTS idx_words_cluster_id          ON public.words(cluster_id);
CREATE INDEX IF NOT EXISTS idx_quizzes_day_id            ON public.quizzes(day_id);
CREATE INDEX IF NOT EXISTS idx_questions_quiz_id         ON public.quiz_questions(quiz_id);
CREATE INDEX IF NOT EXISTS idx_attempts_student_id       ON public.quiz_attempts(student_id);
CREATE INDEX IF NOT EXISTS idx_attempts_quiz_id          ON public.quiz_attempts(quiz_id);
CREATE INDEX IF NOT EXISTS idx_answers_attempt_id        ON public.quiz_answers(attempt_id);
CREATE INDEX IF NOT EXISTS idx_answers_pending_grader    ON public.quiz_answers(graded_by) WHERE graded_by IN ('pending','llm');
CREATE INDEX IF NOT EXISTS idx_lesson_views_student      ON public.lesson_views(student_id);
CREATE INDEX IF NOT EXISTS idx_lesson_views_student_day  ON public.lesson_views(student_id, day_id);
CREATE INDEX IF NOT EXISTS idx_word_mastery_student      ON public.word_mastery(student_id);
CREATE INDEX IF NOT EXISTS idx_risk_flags_open           ON public.risk_flags(student_id) WHERE resolved_at IS NULL;

-- -----------------------------------------------------------------------------
-- 7. TRIGGER: mirror auth.users -> profiles
-- -----------------------------------------------------------------------------
-- Whenever Supabase Auth creates a user, we insert a matching profile row.
-- The new user's role defaults to 'student'; the counsellor role is set
-- explicitly during the seed step (see scripts/seed-counsellor.ts in Phase 2).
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
    -- Google's OAuth metadata uses `name`; password signup uses `full_name`.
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

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- -----------------------------------------------------------------------------
-- 8. ROW-LEVEL SECURITY
-- -----------------------------------------------------------------------------
-- Rules:
--   - Curriculum tables (phases, days, clusters, words, quizzes, quiz_questions)
--     are readable by ANY authenticated user.
--   - Public Day 1 preview is served via service-role queries from the server,
--     so RLS on public anonymous reads is closed by default.
--   - Student-owned tables are readable only by the owning student or by any
--     counsellor.
--   - Writes always go through server-side (service-role) inserts/updates.
-- -----------------------------------------------------------------------------

ALTER TABLE public.profiles        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.phases          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.days            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clusters        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.words           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quizzes         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_questions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempts   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_answers    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_views    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions_log    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.streaks         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.word_mastery    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.risk_flags      ENABLE ROW LEVEL SECURITY;

-- Helper: is the requesting auth user a counsellor?
CREATE OR REPLACE FUNCTION public.is_counsellor()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'counsellor'
  );
$$;

-- profiles: a user can read their own profile; counsellors see everything.
DROP POLICY IF EXISTS profiles_self_read ON public.profiles;
CREATE POLICY profiles_self_read ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id OR public.is_counsellor());

-- students: counsellor sees all; student sees only their own row.
DROP POLICY IF EXISTS students_self_read ON public.students;
CREATE POLICY students_self_read ON public.students
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_counsellor());

-- Curriculum tables: any authenticated user can read.
DROP POLICY IF EXISTS curriculum_read_all ON public.phases;
CREATE POLICY curriculum_read_all ON public.phases
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS curriculum_read_all ON public.days;
CREATE POLICY curriculum_read_all ON public.days
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS curriculum_read_all ON public.clusters;
CREATE POLICY curriculum_read_all ON public.clusters
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS curriculum_read_all ON public.words;
CREATE POLICY curriculum_read_all ON public.words
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS quizzes_read_all ON public.quizzes;
CREATE POLICY quizzes_read_all ON public.quizzes
  FOR SELECT TO authenticated USING (true);

-- quiz_questions: students see them; the answer_key column should be filtered
-- out at the application layer when serving an in-progress attempt.
DROP POLICY IF EXISTS questions_read_all ON public.quiz_questions;
CREATE POLICY questions_read_all ON public.quiz_questions
  FOR SELECT TO authenticated USING (true);

-- Student-owned tables.
DROP POLICY IF EXISTS attempts_self_read ON public.quiz_attempts;
CREATE POLICY attempts_self_read ON public.quiz_attempts
  FOR SELECT TO authenticated
  USING (auth.uid() = student_id OR public.is_counsellor());

DROP POLICY IF EXISTS answers_self_read ON public.quiz_answers;
CREATE POLICY answers_self_read ON public.quiz_answers
  FOR SELECT TO authenticated
  USING (
    public.is_counsellor()
    OR EXISTS (
      SELECT 1 FROM public.quiz_attempts qa
      WHERE qa.id = quiz_answers.attempt_id AND qa.student_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS lesson_views_self_read ON public.lesson_views;
CREATE POLICY lesson_views_self_read ON public.lesson_views
  FOR SELECT TO authenticated
  USING (auth.uid() = student_id OR public.is_counsellor());

DROP POLICY IF EXISTS sessions_self_read ON public.sessions_log;
CREATE POLICY sessions_self_read ON public.sessions_log
  FOR SELECT TO authenticated
  USING (auth.uid() = student_id OR public.is_counsellor());

DROP POLICY IF EXISTS streaks_self_read ON public.streaks;
CREATE POLICY streaks_self_read ON public.streaks
  FOR SELECT TO authenticated
  USING (auth.uid() = student_id OR public.is_counsellor());

DROP POLICY IF EXISTS mastery_self_read ON public.word_mastery;
CREATE POLICY mastery_self_read ON public.word_mastery
  FOR SELECT TO authenticated
  USING (auth.uid() = student_id OR public.is_counsellor());

DROP POLICY IF EXISTS risk_flags_self_read ON public.risk_flags;
CREATE POLICY risk_flags_self_read ON public.risk_flags
  FOR SELECT TO authenticated
  USING (auth.uid() = student_id OR public.is_counsellor());

-- All writes go through the service-role on the server. We don't grant write
-- policies on these tables to the `authenticated` role on purpose; that way a
-- compromised browser session can't insert junk.

-- -----------------------------------------------------------------------------
-- 9. SEED — the 5 phases
-- -----------------------------------------------------------------------------
INSERT INTO public.phases (id, number, title, theme_summary, day_start, day_end) VALUES
  (1, 1, 'Foundation — Universal Themes',
       'Emotions, character, virtues and vices that recur across grades 8-12.',
       1, 30),
  (2, 2, 'Domains of Life',
       'Government, religion, law, war, money, family, body, and mind.',
       31, 60),
  (3, 3, 'Specialized Vocabulary',
       'Science, literature, arts, architecture, geography, astronomy.',
       61, 90),
  (4, 4, 'Action & Sense Words',
       'Movement, action, speech, effort, and the senses.',
       91, 120),
  (5, 5, 'Mastery & Integration',
       'Foreign words, roots, idioms, advanced and SAT/GRE vocabulary.',
       121, 150)
ON CONFLICT (id) DO UPDATE SET
  number = EXCLUDED.number,
  title = EXCLUDED.title,
  theme_summary = EXCLUDED.theme_summary,
  day_start = EXCLUDED.day_start,
  day_end = EXCLUDED.day_end;

-- =============================================================================
-- TO REBUILD CLEANLY (NUKE & REPAVE)
-- =============================================================================
-- Run the block below in Supabase SQL Editor to drop everything before
-- re-running this file. Comment it out for normal upgrades.
--
--   DROP TABLE IF EXISTS public.risk_flags     CASCADE;
--   DROP TABLE IF EXISTS public.word_mastery   CASCADE;
--   DROP TABLE IF EXISTS public.streaks        CASCADE;
--   DROP TABLE IF EXISTS public.sessions_log   CASCADE;
--   DROP TABLE IF EXISTS public.lesson_views   CASCADE;
--   DROP TABLE IF EXISTS public.quiz_answers   CASCADE;
--   DROP TABLE IF EXISTS public.quiz_attempts  CASCADE;
--   DROP TABLE IF EXISTS public.quiz_questions CASCADE;
--   DROP TABLE IF EXISTS public.quizzes        CASCADE;
--   DROP TABLE IF EXISTS public.words          CASCADE;
--   DROP TABLE IF EXISTS public.clusters       CASCADE;
--   DROP TABLE IF EXISTS public.days           CASCADE;
--   DROP TABLE IF EXISTS public.phases         CASCADE;
--   DROP TABLE IF EXISTS public.students       CASCADE;
--   DROP TABLE IF EXISTS public.profiles       CASCADE;
--   DROP TYPE  IF EXISTS user_role, schedule_mode, student_status, day_kind,
--                       quiz_kind, question_kind, attempt_status, grader,
--                       risk_kind CASCADE;
--   DROP FUNCTION IF EXISTS public.handle_new_auth_user CASCADE;
--   DROP FUNCTION IF EXISTS public.is_counsellor CASCADE;
-- =============================================================================
