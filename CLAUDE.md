# CLAUDE.md — Vocabulary Mastery Dashboard

> Living plan document for the Vocabulary Mastery Dashboard. Updated after every meaningful change. This is how state survives across chats.

**Last updated:** 2026-05-03
**Current phase:** Phase 6 follow-on #3 complete in code — quiz attempt limits + answer-key gate. Daily quizzes capped at 3 attempts (weekly/phase/final = 1, one-shot per CLAUDE.md Q4). Answer key hidden on the inline submit result and on the attempt-review page until the student is "locked" (max attempts used OR explicitly revealed via "Finish & reveal answers" — forfeits remaining retakes). Progress page averages now use best score per quiz, and "Recent attempts" is grouped one-row-per-quiz. Counsellor can reset any quiz from the per-attempt review page (deletes all attempts for that student×quiz pair). Schema gained `quiz_attempts.revealed`. Counsellor still owes brand-asset/mobile-QA/first-student tasks plus three May 2026 migrations: grade+mobile, tab_switches, revealed.
**Working title:** "Vocabulary Mastery" (real brand name TBD by counsellor)

---

## 1. Project Overview

A web-based vocabulary learning platform for grades 8–12 students preparing for global universities, built around a frozen 150-day "Cluster & Contrast" curriculum (~5,000 words, 5 phases of 30 days each). Students log in to see today's lesson, complete a 5-question daily quiz, and sit weekly tests, monthly phase comprehensives, and a final 200-mark Mastery Exam on Day 150. The counsellor logs in to a separate admin view to enroll students, monitor progress, spot at-risk students, grade open-ended responses (assisted by an LLM), and export reports. Everything is captured — login times, lesson views, quiz scores, individual answers, streaks, struggle words — so the counsellor can see whether students are *actually learning*, not just clicking through.

---

## 2. Product Requirements

### 2.1 Student-facing dashboard

- Login (magic link or password). Public preview of Day 1 available without an account.
- "Today's lesson" page driven by the student's start date and schedule mode:
  - **Roll-forward** (default): next unread day in sequence.
  - **Fixed-calendar** (counsellor opt-in): day-N is the N-th calendar day since their start; missed days appear as gaps.
- Lesson page: theme banner, each cluster rendered as label + word table (word / POS or origin / meaning) + 💡 memory hook + ✍ sample sentence. Antonym contrast group at the bottom.
- Daily quiz (5 MCQs) at the end of the lesson. Score below 4/5 → warning banner urging re-study, but lesson advance is **not blocked**.
- Weekly tests (25 marks, 3 sections) on quiz days (6, 13, 20, 27, ...).
- Phase comprehensives (100 marks, 5 sections) on days 30/60/90/120.
- Final Mastery Exam (200 marks, 6 sections) on day 150.
- Progress page: current streak, longest streak, words mastered (rough metric), average daily-quiz score, average weekly-test score, current phase, days completed.

### 2.2 Counsellor-facing admin view

- Student roster with at-a-glance health (last login, current day, recent score trend, at-risk flag).
- Add-student flow: enter name + email → system sends magic-link invite → seeded with start date and schedule mode.
- Per-student drill-down: full history of lesson views, quiz attempts, test attempts (section-by-section), missed days, streak history, struggle words (words consistently answered wrong).
- At-risk flag rules (from the curriculum's "Red Flags" section):
  - Daily quiz <3/5 for 3 consecutive days → "overwhelmed"
  - <5 of 7 days completed for 2 weeks running → "discipline drop"
  - Weekly test <12/25 → "method mismatch"
  - Production-section <50% → "knows but can't use"
- Open-ended grading queue: LLM grades sentence-production / reading-comp answers and proposes a score; counsellor reviews, overrides if needed, and finalizes.
- Per-student schedule lock toggle (roll-forward ↔ fixed-calendar).
- Export student progress as PDF + CSV.

### 2.3 Data captured (the whole point)

- **Sessions:** every sign-in timestamp, every sign-out (best-effort).
- **Lesson views:** student × day × viewed_at × time_spent_seconds × completed.
- **Quiz attempts:** date, score, individual answers, time taken, retry count, graded-by.
- **Test attempts:** full per-section breakdown (Section A score, B, C, ... and per-question detail).
- **Streaks:** consecutive days with at least one completed lesson.
- **Word mastery:** per word per student — attempts, correct, last attempt, derived mastery level (1–4 from the curriculum's L1/L2/L3/L4 framework).

---

## 3. Technical Architecture

### 3.1 Stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | Next.js 14 (App Router) + TypeScript | One framework for UI + API; zero-config deploy on Vercel |
| Styling | Tailwind CSS + shadcn/ui | Fast to build clean UIs, easy theming once brand arrives |
| Backend | Next.js API routes (server actions where natural) | No separate backend service to host |
| Database | Postgres (Supabase) | Free tier suits 10–50 students; relational fits curriculum cleanly |
| Auth | Supabase Auth (magic link primary, password optional) | Counsellor-friendly; no DevOps overhead |
| Charts | Recharts | Simple line/bar charts for the progress page |
| Email | Supabase built-in transactional emails (v1); Resend later if we need branded templates | Avoid an extra dependency in v1 |
| LLM grader | Anthropic API (Claude Haiku for cost; Sonnet for review) | Counsellor sets the API key; per-grade cost is negligible at this scale |
| Hosting | Vercel (Hobby) + Supabase (Free) for v1 | Free up to ~50 active users; bump to Pro tiers when needed |

### 3.2 Topology

```
                  +-------------------------+
  Student web  -->|   Vercel (Next.js)      |--> Supabase Auth (sign-in)
  Counsellor   -->|   pages + API routes    |--> Supabase Postgres (data)
                  |                         |--> Anthropic API (LLM grader)
                  +-------------------------+
                           |
                           +--> Resend / Supabase email (magic link)
```

### 3.3 Auth flow

1. Counsellor signs in with email + password (seeded once during setup).
2. Counsellor → Admin → Add student → enter name, email, start date, schedule mode.
3. System creates a Supabase auth user with `role = student` in their JWT custom claim and inserts a `students` row.
4. Supabase sends a magic-link invite email. Student clicks → sets password (optional) → lands on `/dashboard`.
5. Middleware reads the JWT role and routes: `student` → `/dashboard`, `counsellor` → `/admin`. Direct hits to the wrong area redirect.

### 3.4 Schedule resolution (the "today's lesson" logic)

```
def resolve_today(student):
    if student.schedule_mode == 'fixed':
        return min(150, days_since(student.start_date) + 1)
    # roll_forward
    last = SELECT max(day_number)
           FROM lesson_views
           WHERE student_id = student.id AND completed = true
    return min(150, (last or 0) + 1)
```

The counsellor can override the result for a single day via a `day_override` field on the student row (used rarely — e.g. "skip review day this week").

### 3.5 LLM grading flow

1. Student submits a test with sentence-production / reading-comp answers.
2. API stores each answer with `graded_by = 'pending'`.
3. A serverless background route picks up pending answers in batches, calls Anthropic API with the rubric and the answer, stores `auto_score` + `auto_feedback`, sets `graded_by = 'llm'`.
4. The counsellor's grading queue shows answers `WHERE graded_by != 'counsellor'`. They click → see the LLM score + feedback → accept (mark `graded_by = 'counsellor'` and copy LLM score to `final_score`) or override (set their own `final_score`).
5. `final_score` is what feeds into student progress totals.

---

## 4. Database Schema (first cut)

Tables and key columns. Foreign keys italicized in prose. Final SQL lives in `db/schema.sql` (created in Phase 0).

**`profiles`** — one row per Supabase auth user
- `id` (uuid, PK, = auth.users.id), `role` ('student' | 'counsellor'), `full_name`, `created_at`

**`students`** — student-specific fields
- `user_id` (uuid, PK, → profiles.id), `start_date` (date), `schedule_mode` ('roll_forward' | 'fixed', default 'roll_forward'), `day_override` (int nullable), `status` ('active' | 'paused' | 'completed'), `enrolled_by` (uuid → profiles.id), `enrolled_at`

**`phases`** — 5 rows, immutable once seeded
- `id` (PK), `number` (1–5), `title`, `theme_summary`, `day_start`, `day_end`

**`days`** — 150 rows, immutable
- `id` (PK), `day_number` (1–150, unique), `phase_id` (→ phases.id), `theme`, `kind` ('lesson' | 'review' | 'phase_comprehensive' | 'final_mastery'), `intro_text`, `instructions` (e.g. paragraph titled "The Whistleblower"), `word_count`

**`clusters`** — synonym/contrast groups within a day
- `id` (PK), `day_id` (→ days.id), `code` ("1A", "1B", "Contrast"), `label` ("Words for 'Talks A Lot'"), `is_contrast` (bool), `display_order`, `memory_hook` (nullable), `sample_sentence` (nullable)

**`words`** — leaf vocabulary
- `id` (PK), `cluster_id` (→ clusters.id), `word` (text), `pos` (text nullable), `origin` (text nullable, used in Phase 5), `meaning` (text), `display_order`

**`quizzes`** — daily, weekly, phase, final
- `id` (PK), `day_id` (→ days.id), `kind` ('daily' | 'weekly' | 'phase' | 'final'), `title`, `total_marks`, `time_limit_minutes`, `pass_mark`

**`quiz_questions`**
- `id` (PK), `quiz_id` (→ quizzes.id), `section` (text, 'A'|'B'|...), `question_kind` ('mcq' | 'fill_blank' | 'match' | 'sentence_production' | 'reading_comp_mcq' | 'word_pair'), `prompt` (text), `marks` (int), `display_order`, `payload` (jsonb — options for MCQ, candidates for matching, etc.), `answer_key` (jsonb), `passage_text` (nullable, for reading comp)

**`quiz_attempts`**
- `id` (PK), `student_id` (→ students.user_id), `quiz_id` (→ quizzes.id), `started_at`, `submitted_at`, `total_score` (nullable until graded), `max_score`, `status` ('in_progress' | 'submitted' | 'partially_graded' | 'graded'), `attempt_number`

**`quiz_answers`**
- `id` (PK), `attempt_id` (→ quiz_attempts.id), `question_id` (→ quiz_questions.id), `response` (jsonb), `auto_score` (nullable), `auto_feedback` (text nullable), `final_score` (nullable), `graded_by` ('auto' | 'llm' | 'counsellor' | 'pending'), `graded_at`

**`lesson_views`**
- `id` (PK), `student_id`, `day_id`, `viewed_at`, `time_spent_seconds`, `completed` (bool)

**`sessions_log`**
- `id` (PK), `student_id`, `signed_in_at`, `last_seen_at`

**`streaks`** — denormalized for fast read
- `student_id` (PK), `current_streak`, `longest_streak`, `last_activity_date`

**`word_mastery`** — per word per student
- `student_id`, `word_id`, `attempts`, `correct`, `last_attempt_at`, `mastery_level` (1–4) — composite PK (student_id, word_id)

**`risk_flags`** — counsellor's at-a-glance worry list
- `id` (PK), `student_id`, `kind` ('overwhelmed' | 'discipline_drop' | 'method_mismatch' | 'cant_use'), `triggered_at`, `resolved_at` (nullable), `note`

Row-level security: students can only read their own rows; counsellors can read everything.

---

## 5. Phased Implementation Plan

### Phase 0 — Project setup *(1 chat)*

**Goal:** Empty but deployed scaffold; both Vercel and Supabase reachable from the codebase.

**Deliverables**
- `git init`, `package.json`, Next.js 14 app router scaffold, TS strict, Tailwind, shadcn/ui base components.
- Supabase project created; URL + anon key + service role key in `.env.local` and `.env.example`.
- Folder structure: `app/`, `components/`, `lib/supabase/`, `db/`, `content/`, `scripts/`.
- Empty `db/schema.sql`, empty `content/curriculum.json`.
- Vercel deploy with `Hello, Vocabulary Mastery` placeholder + the Day 1 public preview slot.
- README.md skeleton with setup steps.

**Exit criteria**
- A live Vercel URL renders the placeholder page.
- `supabase` client connects from a server route without error.
- Repo pushed to GitHub.

### Phase 1 — Content ingestion *(1–2 chats)*

**Goal:** All 150 days of curriculum live in Postgres, queryable as structured rows.

**Deliverables**
- TS ingestion script (`scripts/ingest-curriculum.ts`) using `mammoth`/`docx` to parse the 5 Daily Words files into JSON.
- Companion script for the 5 Assessment Tests files (parses daily quizzes, weekly tests, phase comprehensives, the final exam, and the answer keys).
- Validates output against zod schemas.
- Writes `content/curriculum.json` (curriculum content) and `content/assessments.json` (tests).
- `db/schema.sql` migration creating all tables in §4.
- Loader that reads JSON + writes to Supabase.
- Spot-check report: "150 days inserted, X clusters, Y words, Z quiz questions."

**Exit criteria**
- `SELECT * FROM days WHERE day_number = 5` returns Day 5 with the right theme.
- `SELECT count(*) FROM words` ≈ 5,000.
- A randomly-picked daily quiz round-trips: prompt, 4 options, correct answer all match the docx.
- Final Mastery Exam (Day 150) has 6 sections with the expected mark totals.

### Phase 2 — Auth + roles *(1 chat)*

**Goal:** Counsellor can log in, add students, students get magic-link invites and reach a placeholder dashboard.

**Deliverables**
- Supabase Auth wired up; counsellor seed script (one row).
- Sign-in page, sign-out, password reset.
- JWT custom-claim trigger sets `role` on signup.
- Middleware routing `/admin/*` and `/dashboard/*` by role.
- "Add student" admin form → creates auth user + students row + sends magic-link.
- Public preview route `/preview/day-1` reads from DB but requires no auth.
- RLS policies: students read own rows only; counsellor reads everything.

**Exit criteria**
- Counsellor signs in, adds a fake student.
- Student receives the email, accepts, lands on `/dashboard` placeholder.
- Direct `/admin` hit by a student is rejected.
- Public `/preview/day-1` renders without a session.

### Phase 3 — Student lesson view + daily quiz *(1–2 chats)*

**Goal:** A student can complete Day N — read the lesson, take the quiz, see their score, and have it logged.

**Deliverables**
- `/dashboard` resolves today's day via the §3.4 algorithm.
- Lesson view: clusters, word tables, hooks, sample sentences. Mobile-responsive.
- Daily quiz UI (5 MCQs, single page, timer optional).
- Submit endpoint: scores against `answer_key`, writes `quiz_attempt` + 5 `quiz_answers`, updates `word_mastery`, updates `lesson_views` (completed=true), updates `streaks`.
- "Below 4/5" warning banner; quiz can be retried but `attempt_number` is recorded.
- Sessions logging on every signed-in page view.

**Exit criteria**
- Student takes Day 1 quiz, score persisted.
- Streak increments on a second day's completion (mockable via overriding `start_date`).
- Word-mastery rows updated: words answered correctly bump `correct`.

### Phase 4 — Weekly + phase + final tests, plus student progress page *(2 chats)*

**Goal:** All 4 test types render and grade; LLM grader runs on open-ended answers; student sees their own progress.

**Deliverables**
- Multi-section test renderer (handles Section A MCQ, Section B word recall, Section C blanks, Section D sentences, Section E reading comp passage, Section F word-pair).
- Auto-graded sections post immediate scores; sentence-production and reading-comp essays write `quiz_answers` with `graded_by = 'pending'`.
- Background LLM grader (Vercel Cron or on-demand admin button): batches pending answers, calls Anthropic API, fills `auto_score` + `auto_feedback`, sets `graded_by = 'llm'`.
- Student progress page: streak card, words-mastered tile, average score by quiz kind, current phase + day, history chart.
- Risk-flag computation runs on submit; rows inserted into `risk_flags`.

**Exit criteria**
- Student completes Weekly Test 1, Section A/B/C scores appear; Section D-equivalent (if any) is queued.
- Student completes Phase 1 Comprehensive — section-level marks visible; LLM has scored Section D within a minute.
- Student progress page reflects all of the above.

### Phase 5 — Counsellor admin view *(2 chats)*

**Goal:** Counsellor can do their job end-to-end without my help.

**Deliverables**
- `/admin` roster: name, email, current day, last login, last quiz score, risk flags (badge).
- `/admin/students/[id]`: full timeline, per-quiz drill-down, per-section breakdowns, struggle-words list, streak chart.
- Open-ended grading queue: list of pending answers, side-by-side student response + LLM suggestion + override field + accept button.
- Schedule lock toggle (roll-forward ↔ fixed-calendar) with confirmation dialog.
- Export per-student PDF report (rendered server-side from a React component) and CSV.
- Ingestion-status panel (one-shot — confirms 150/150 days loaded, etc.) for re-imports if curriculum ever changes.

**Exit criteria**
- Counsellor opens admin, can identify 1 at-risk student in under 30 seconds.
- Counsellor grades 5 LLM-suggested answers in the queue, overrides 2.
- Counsellor exports PDF for one student; the file opens cleanly.

### Phase 6 — Polish, deploy, docs *(1 chat)*

**Goal:** Ready to put real students on it.

**Deliverables**
- Brand pass: real product name, colour palette, logo placement (counsellor supplies).
- Mobile QA pass on lesson + quiz flows.
- Empty/edge states: student before Day 1 starts, student after Day 150, paused students, counsellor with zero students.
- README written for a non-engineer counsellor: how to set up Supabase, how to deploy to Vercel, how to add the first student, how to read reports.
- Final security review: RLS policies, environment variables, password reset, magic-link expiry.
- Optional: custom domain hookup if counsellor has one.

**Exit criteria**
- Counsellor follows the README on a fresh laptop and stands the system up themselves (or with one screen-share).
- All flows pass on iPhone Safari + Android Chrome.
- No console errors or RLS leaks on a brute test (student trying to read another student's rows).

---

## 6. Risks & Open Questions

| # | Risk / Question | Mitigation / Note |
|---|---|---|
| R1 | The 11th file in the project knowledge is a 584 KB PDF (`vocabulary 1.pdf`) — likely the original alphabetical 5000-word source. Not used by the dashboard, but worth confirming. | Will ignore unless counsellor flags it. |
| R2 | Cluster/contrast tables in Phase 5 (Days 121–150) use `ORIGIN` instead of `POS` and `SECTION` instead of `CLUSTER`. | Ingestion script will normalize: `pos` for Phases 1–4, `origin` for Phase 5; both stored as nullable text. |
| R3 | Sentence-production grading via LLM has accuracy risk. | Always show LLM score + feedback to counsellor; counsellor override is the source of truth for final_score. |
| R4 | Anthropic API cost in v1. | At ~50 students × ~50 essays each over 5 months, even Sonnet is ≪ $20/month. Use Haiku as default. |
| R5 | Email deliverability of magic links into Indian inboxes via Supabase default SMTP. | Watch deliverability in Phase 2; if iffy, switch to Resend in Phase 6. |
| R6 | The 5 assessment .docx files use two slightly different layouts ("old" Files 2/4/6 vs "new" Files 8/10). | Parser handles both. If the counsellor ever rewrites a phase in a third format, update `styleFor()` in `scripts/ingest-assessments.ts`. |
| R7 | Many daily quizzes in Files 8/10 appear to have answer-key entries defaulted to "B" (e.g., 19/24 days in Phase 4 have all answers = B). The parser is faithful to what's in the docx. | Worth flagging to the counsellor — they may want to revise these answer keys before students take Phase 4/5 quizzes. |
| Q1 | What's the real product/brand name and any colour preferences? | Counsellor to share before Phase 6. |
| Q2 | Should the counsellor's at-risk thresholds be configurable per cohort, or hard-coded from the curriculum's defaults? | Default: hard-coded in v1 (matches curriculum). Configurable can be a Phase 6+ enhancement. |
| Q3 | Time tracking — should "time spent" on a lesson cap at, say, 3× the recommended 35–45 min to avoid bogus 12-hour values from a left-open tab? | Yes — cap and rely on visibility-API heartbeats; will spec in Phase 3. |
| Q4 | Re-takes of phase comprehensives — allowed or one-shot? | Default: one-shot (matches the curriculum's tone), counsellor can manually reset via admin. |

---

## 7. Progress Log

> Append a dated entry here every time something meaningful changes. Newest at the top.

**2026-05-03 (Phase 6 follow-on #3 — attempt limits + answer-key gate)** — Counsellor flagged two cheating vectors: (a) unlimited retakes let a student grind a 5-MCQ quiz to 5/5; (b) the new attempt-review page (and the existing inline submit result) showed the correct answer right after submit, so a student could submit, peek, and retake with all answers known. Built:

- **Schema** — `db/migrations/2026-05-add-attempt-revealed.sql` adds `quiz_attempts.revealed boolean NOT NULL DEFAULT false`. Idempotent. `db/schema.sql` mirrors it.
- **Central policy helper** — new `lib/quiz-policy.ts` with `MAX_ATTEMPTS = { daily: 3, weekly: 1, phase: 1, final: 1 }` and `getQuizState(supabase, studentId, quizId, kind)` returning `{ attempts, attempts_used, attempts_remaining, locked, best_attempt, best_score }`. `locked = attempts_used >= max OR any attempt.revealed`. Used by submit actions, dashboard CTA, quiz/test pages, and the attempt review page so all five surfaces agree on the same lock state.
- **Submit gates** — `submitQuizAction` and `submitTestAction` call `getQuizState` before insert and refuse with friendly messages if the quiz is locked. `submitQuizAction` also returns `{ attempt_id, attempts_remaining, locked }` so the result UI can render the right CTAs.
- **Inline result UI** (`quiz-form.tsx`) — no longer shows `Correct: X` for wrong answers (the `correct_answer` field was dropped from `SubmitResult["breakdown"]`). Per-question card now shows just ✓ Correct / ✗ Incorrect. Below the breakdown: amber callout explaining the answer key is hidden + retakes-remaining count + "Finish & reveal answers" button (calls new `revealAnswersAction`). When the attempt is locked (max used), the callout becomes "answer key now unlocked on the review page" with a **View detailed answers** link.
- **Reveal action** — new `revealAnswersAction(attemptId)` in `app/dashboard/quiz/actions.ts`. Sets `revealed=true` on the most recent attempt (verified by `student_id == auth.uid()`) and revalidates `/dashboard` + `/dashboard/attempts/{id}`.
- **Attempt-review page** (`app/dashboard/attempts/[id]/page.tsx`) — wraps the existing `<AttemptReview>` in a lock check. If the quiz is still open (daily quiz with retakes left, no reveal), shows a `<LockedReviewStub>` panel: "Answer key hidden — finish your attempts to see what was right" with the best-score-so-far + a `<RevealAnswersButton>` (client component, confirms before flipping `revealed`). Tests are always locked-by-default (one-shot), so review unlocks immediately.
- **Quiz/test pages** — `app/dashboard/quiz/page.tsx` and `app/dashboard/test/page.tsx` now redirect to `/dashboard/attempts/{latestId}` when the student opens a locked quiz/test, and the quiz page shows "Attempt N of 3" in the header. Prevents a confusing "the form is here but the submit button errors" experience.
- **Dashboard CTAs** (`app/dashboard/page.tsx`) — the today's-quiz CTA is now `<DailyQuizCta>` with locked/unlocked variants: "Start quiz" → "Retake quiz (N left)" → "View answers" once locked. Same for `<TestCta>` (one-shot wording: "Already submitted. Ask your counsellor to reset if you need to retake."). The yesterday's-quiz panel also flips to "View answers" when locked. All driven by a single `getQuizState` lookup performed during the dashboard render.
- **Progress page** (`app/dashboard/progress/page.tsx`) — major rewrite of the bottom half:
  - "Recent attempts" → "Recent quizzes". Grouped by `quiz_id`. Shows the best score per quiz with `(N attempts)` annotation. Clicking opens the *best* attempt's review page.
  - "Average score" now uses `best_score / max_score` per quiz, summed by kind. Annotation reads "best of N quizzes" instead of "across N attempts". Eliminates the dilution of a strong first attempt by a weak retake.
- **Counsellor reset** — new `resetQuizForStudentAction` in `app/admin/students/[id]/actions.ts`. Counsellor-only. Deletes all `quiz_attempts` for a (student_id, quiz_id) pair (FK cascades through `quiz_answers`). Word-mastery rows are NOT reverted — that's accumulated practice signal and the reset is rare enough that the noise is acceptable. UI: new `<ResetQuizButton>` client component on `/admin/students/[id]/attempts/[attemptId]`, gated by `confirm()`. Also surfaces "N attempts on this quiz" so the counsellor knows what they're deleting.
- **Docs** — README §5 now lists three May 2026 migrations. README §10 has a new "Quiz attempts and the answer-key gate" subsection explaining the 3-attempt cap, the locked/reveal flow, the best-score averaging, and the counsellor reset path.

**Why warn-don't-block still holds:** CLAUDE.md §2.1 says daily quizzes warn but don't block lesson advance. We don't change that — `markLessonComplete` still fires on the first submit. The cap is on *retakes*, not on whether the student moves to the next day.

**Why word_mastery isn't reverted on reset:** the metric tracks "how often did this student get this word right across all encounters." Even after a reset, those encounters happened; the student did or didn't know the word. The mastery signal stays valid.

**Verification deferred to counsellor:**
1. Run the new migration in Supabase SQL Editor.
2. As a student, take the same daily quiz 3 times. After attempt 3 the form auto-redirects to the attempt review with the answer key visible. Inline result on attempts 1 and 2 should show ✓/✗ but no correct option.
3. Try the "Finish & reveal answers" button after attempt 1. It should jump to the review page with the answer key visible, and the dashboard should now show "View answers" instead of "Retake".
4. As counsellor, open a student's attempt review → click **Reset (delete N attempts)** → confirm → student can retake from scratch.
5. Progress page should show one row per quiz with the best score. Average for "daily" should reflect best-per-quiz, not all attempts.

**Risks/caveats:**
- A student who scores 5/5 on attempt 1 and clicks "Finish & reveal" gets the answer key, but the inline result already told them they got 5/5. Not a leak — they already knew.
- A student who refreshes the result page mid-attempt loses the inline result (it's component state, not server-rendered). They have to revisit `/dashboard/attempts/{id}`. If still open, they'll see the locked stub. Acceptable.
- `quiz_answers` rows cascade-delete on attempt delete (FK is `ON DELETE CASCADE`, verified in `db/schema.sql`). Reset is fully transactional.
- One existing daily quiz attempt grandfathered in the DB will still count toward the 3-attempt cap once the migration runs (existing rows have `revealed=false` by default → not locked unless user already had ≥3 attempts, in which case they're now locked retroactively). Counsellor can reset any that are unfairly locked.

---

**2026-05-03 (Phase 6 follow-on #2 — Word Library + proctoring + attempt review)** — Counsellor wanted three things in one pass: (1) a "Library" tab so students can browse the full 150-day curriculum (not just today's lesson), with pagination and jump-to-page; (2) anti-tab-switch enforcement on quizzes and tests (browsers can't truly block this — chose warn+log: full-screen pause overlay + violation count posted with the attempt + counsellor-visible badge); (3) reviewable past attempts so both the student and the counsellor can click any submitted attempt and see every question with the student's answer, the correct answer, the marks awarded, and any LLM/counsellor feedback. Built:

- **Schema** — `db/migrations/2026-05-add-attempt-tab-switches.sql` adds `quiz_attempts.tab_switches integer NOT NULL DEFAULT 0`. Idempotent. `db/schema.sql` mirrors it for fresh-DB rebuilds.
- **Word library** — new `app/dashboard/library/page.tsx` (server component, `?day=N` clamped to 1–150) reuses `fetchLessonByDayNumber` from `lib/lessons.ts` and the existing `<LessonView>`. Header has prev/next + a "Jump to day" form (`library-controls.tsx`, client) + a collapsible `<details>` grid of all 150 days, each tagged with kind (L / R / PC / FM); current day highlighted in maroon, today (per `resolveTodayDayNumber`) highlighted in `bg-brand-soft`. Read-only — browsing here does **not** mark days complete or touch `lesson_views`. New "Word library" link added to the dashboard `<SiteHeader rightSlot>`.
- **Proctoring** — new `components/proctored-form.tsx` (client) wraps any quiz/test form. Listens to `document.visibilitychange` and `window.blur` (only counts blur if also hidden, to avoid spurious select-dropdown false positives). On detection: increments a state counter, mounts a full-screen modal overlay that pauses interaction until "Resume" is clicked. Also installs a `beforeunload` listener so closing the tab triggers the browser's native "Leave site?" dialog. Posts the running count as a hidden `tab_switches` field on submit. Wrapped both `app/dashboard/quiz/quiz-form.tsx` and `app/dashboard/test/test-form.tsx`. Both server actions (`submitQuizAction`, `submitTestAction`) read `formData.get("tab_switches")`, parse + clamp to `[0, 9999]`, and write to `quiz_attempts.tab_switches`.
- **Attempt review (shared component)** — new `components/attempt-review.tsx`. Pure presentational; takes `{ attempt, questions, answers }`. Renders header (title, kind, attempt number, score, status), then per-section blocks. Per question kind:
  - **MCQ / reading_comp_mcq:** all options shown; student's pick gets a green ring (correct) or red ring (wrong); correct option always tagged "✓ correct". Reading-comp passages render once at the top of the section. If the answer key is a parser artifact (not a/b/c/d), shows a soft "graded by your counsellor" note instead of pretending to know the right answer.
  - **fill_blank:** side-by-side "Your answer" (red/green tinted) vs "Correct".
  - **match:** 3-column table with item / your match / correct match.
  - **sentence_production / word_pair:** student's text in a quoted block; LLM/counsellor feedback in an amber panel below; "Pending grading" callout if `graded_by='pending'`.
  Marks badge per question (`X / Y`) green if full marks, amber if partial, red if zero, amber "Pending" if not yet graded.
- **Student route** — `app/dashboard/attempts/[id]/page.tsx`. Server component. Looks up the attempt; `notFound()` if `student_id !== auth.uid()` (so a student can't peek at another student's attempt by guessing the ID). Renders `<AttemptReview>` plus a back link to progress.
- **Counsellor route** — `app/admin/students/[id]/attempts/[attemptId]/page.tsx`. Server component. Same `<AttemptReview>` plus a header strip with the student's name + email + a colour-coded tab-switch badge (green = clean, amber = 1-2, red = 3+). Auth: middleware already restricts `/admin/*` to counsellors; sanity-checks that `attempt.student_id === params.id`.
- **Wiring** — `app/dashboard/progress/page.tsx`'s "Recent attempts" rows are now `<Link>`s to the student review route. `app/admin/students/[id]/page.tsx`'s attempt history rows are `<Link>`s to the counsellor review route, with an inline tab-switch badge when count > 0. Selected `quiz_attempts.tab_switches` in both queries.
- **Docs** — README §5 (schema step) now lists both May 2026 migrations in order. README §10 documents `/dashboard/library`, the per-attempt review on both sides, and a new "Proctoring (anti-cheat on tests)" subsection that explains the warn+log policy and three caveats (DevTools doesn't trigger visibility loss; iOS Safari fires it aggressively; close-tab can't be blocked, only logged).

**Verification deferred to counsellor:**
1. Run `db/migrations/2026-05-add-attempt-tab-switches.sql` in Supabase SQL Editor.
2. As a student, click **Word library** in the header. See pagination, "Jump to day" input, and the expandable 150-day grid. Try `?day=999` — clamps to 150.
3. Start a daily quiz → switch tabs → see the "You left the test" overlay. Submit. Check Supabase `quiz_attempts.tab_switches` for the new row.
4. From `/dashboard/progress`, click any attempt → land on the per-question review with green/red highlighting.
5. As counsellor, open `/admin/students/{id}` → attempt rows are now clickable, with red "N leaves" badges where applicable. Click one → land on the same review with the student-name strip + colour-coded violation badge.

**Risks/caveats** (also in README):
- Page Visibility API doesn't fire when DevTools opens — but answer keys aren't in the client bundle anyway, so this is largely moot. Test-form page payload still strips `answer_key`. The *review* page does send the `answer_key` to the client, intentionally — the attempt is already submitted.
- iOS Safari fires `visibilitychange` aggressively; counsellor should weight desktop counts more heavily.
- `beforeunload` is unreliable on mobile; the count is the source of truth, the dialog is the deterrent.
- `visibilitychange` doesn't fire on focus loss alone in some multi-monitor setups; the `blur` listener catches most cases (gated on `document.visibilityState === "hidden"` to suppress noise from form selects).

**Open hand-off list (cumulative):**
- ⏳ Real WGC logo asset → swap into `public/wgc-logo.svg`.
- ⏳ Mobile QA on iPhone Safari + Android Chrome (now also covering `/dashboard/library`, the proctored test overlay, and the attempt-review pages).
- ⏳ Google OAuth setup in Supabase per README §3.5.
- ⏳ Migration #1 — `db/migrations/2026-05-add-student-grade-mobile.sql`.
- ⏳ Migration #2 — `db/migrations/2026-05-add-attempt-tab-switches.sql` (NEW).
- ⏳ First real student onboarded end-to-end through the Google flow.

---

**2026-05-01 (Phase 6 follow-on — Google sign-in + WGC brand)** — Counsellor decided to ship Google sign-in for students and replace the placeholder slate/blue palette with the Wallick Global Consulting brand (maroon, cream, italic-serif Playfair). Plan saved at `~/.claude/plans/i-want-google-sign-in-jaunty-scott.md`. Built:

**Auth — Google sign-in for students (open self-signup, Google-only):**
- New `components/google-signin-button.tsx` — client component that calls `supabase.auth.signInWithOAuth({ provider: 'google' })` from the browser, with `redirectTo = ${origin}/auth/callback?next=/onboarding`. Reuses the existing `app/auth/callback/route.ts` (built way back in Phase 2 for the abandoned magic-link flow — finally has a use).
- `app/login/login-forms.tsx` restructured: Google button on top (primary, maroon pill, full width), divider with "Counsellor sign-in" label, then the existing email+password form below. Counsellors keep email+password; students use Google.
- `app/login/page.tsx` rewritten with the new card + brand chrome.
- New `app/onboarding/page.tsx` + `onboarding-form.tsx` + `actions.ts`. Form has full_name (pre-filled from `user.user_metadata.full_name ?? .name`), grade dropdown (8/9/10/11/12), and mobile (10–15 digits, sanitized to digits-only on submit). The action verifies the caller is a student, updates `profiles.full_name`, then upserts `students` (handles both first-time signup and counsellor-pre-created rows).
- `app/dashboard/layout.tsx` is the gate: looks up `students.grade` and `students.mobile`; if either is missing → `redirect("/onboarding")`. The middleware doesn't change — keeping the gate in the layout avoids extra middleware DB calls and reuses the supabase client we already have for session logging.

**Schema — `db/migrations/2026-05-add-student-grade-mobile.sql`** (idempotent, paste-in-SQL-Editor): adds nullable `grade text` + `mobile text` to `students`, and widens the `handle_new_auth_user` trigger to read `raw_user_meta_data->>'name'` as a fallback for `full_name` (Google passes `name`; password signup passes `full_name`). `db/schema.sql` is also updated so a fresh-DB rebuild matches.

**Counsellor's `addStudent` flow** kept intact, with optional `grade` + `mobile` inputs added to `add-student-form.tsx`. If they're left blank when the counsellor creates the student, the dashboard layout's gate will route the student through `/onboarding` on first sign-in.

**Brand pass — Wallick Global Consulting visual identity:**
- `tailwind.config.ts`: replaced placeholder palette with maroon (`brand` `#A52933` / `brand-deep` `#7A1F25` / `brand-soft` `#F2D9DB`) and a cream `surface-soft` `#FAF7F1`. Kept `brand.accent` as an alias of `brand` so existing markup using `text-brand-accent` keeps rendering.
- `tailwind.config.ts` + `app/layout.tsx`: loaded **Inter** (sans, body) and **Playfair Display** (serif, italic — for the WGC wordmark and section headlines) via `next/font/google`. CSS variables `--font-inter` and `--font-playfair` plumbed into Tailwind's `sans`, `display`, and `serif` font-family stacks.
- `app/globals.css`: body now uses `bg-surface-soft` (cream) with `--font-inter` as the default font. Added `.font-display` / `.font-serif` utility binding.
- New `public/wgc-logo.svg`: a placeholder building+laurel mark in the brand maroon (so the layout works out of the box). Counsellor swaps in the real logo by overwriting this file.
- New `components/site-header.tsx`: shared logo + "Wallick Global Consulting" wordmark (italic Playfair) + "Vocabulary Mastery" subtitle (sans, uppercase, brand maroon). Right slot for sign-out / progress link / sign-in CTA. Used by every public-facing surface.
- New `components/site-footer.tsx`: full-bleed maroon (`bg-brand-deep`) band with WGC logo (white-card backed), three-column layout (programme blurb, contact info copied verbatim from `wallickglobalconsulting.com`: `+91 88511 19559`, `info@wallickglobalconsulting.com`, `108, Vishal Chambers, Sector 18, Noida`), and copyright. `print:hidden` so the printable report stays clean.
- `app/page.tsx` — full landing-page rewrite mirroring the WGC site structure: hero (cream, italic-serif headline, two pill CTAs), "What the programme provides" 6-tile grid (echoing "WGC Provides"), stats band ("150 / 5 / 3,081 / 1,398" — large display-serif numerals echoing "785+ / 118+ / 288+ / $7M+"), final CTA, footer.
- `app/login/page.tsx`, `app/onboarding/page.tsx`, `app/admin/page.tsx`, `app/admin/students/[id]/page.tsx`, `app/admin/grading/page.tsx`, `app/dashboard/page.tsx`, `app/dashboard/progress/page.tsx`, `app/preview/day-1/page.tsx`: all wear the new `<SiteHeader>`. Page-specific subheads switch from semibold sans to italic Playfair where they read as titles.
- `components/sign-out-button.tsx`: pill shape (`rounded-full`), maroon-on-hover.

**Admin polish for the new fields:**
- `app/admin/students/[id]/page.tsx`: header now shows `· grade {N}` and `· mobile {…}` next to start date / status when present.
- `app/admin/students/[id]/report/page.tsx`: same in the printable report header. Header eyebrow updated to "Wallick Global Consulting · Vocabulary Mastery · Progress Report".
- `app/api/students/[id]/export.csv/route.ts`: CSV gains 4 columns at the start (`student_name`, `student_email`, `grade`, `mobile`) so a single exported file is sortable across the whole roster.

**Verification:**
- `npm run typecheck` clean. `npm run build` clean — all 15 routes compile (1 new: `/onboarding`). `/login` is heavier (~157 KB First Load JS) because it now includes the full `@supabase/ssr` browser client for OAuth; acceptable, only paid on the sign-in page.
- During the build I had to drop `next/link` from `<SiteHeader>` for the home-link anchor: typedRoutes refused to type-check a string variable that came from a default-prop assignment, even with `as Route` casts. Switched to a plain `<a>` — internal link, the SPA-ness lost is negligible since the user lands on a fresh page anyway.

**Hand-off list updates** (Phase 6):
- ✅ **Brand pass** — palette, fonts, logo placeholder, header/footer all in. *Optional:* counsellor swaps `public/wgc-logo.svg` with their real logo file (any SVG/PNG named `wgc-logo.svg` will be picked up automatically).
- ⏳ **Real WGC logo asset** — counsellor drops the actual logo file at `public/wgc-logo.svg`.
- ⏳ **Mobile QA** — counsellor 15-min pass on iPhone Safari + Android Chrome including the new `/onboarding` route.
- ⏳ **Google OAuth setup in Supabase** — counsellor follows the new `README.md` Step 3.5 (Google Cloud OAuth client + Supabase provider toggle + URL allowlist).
- ⏳ **Migration** — counsellor pastes `db/migrations/2026-05-add-student-grade-mobile.sql` into Supabase SQL Editor (one click).
- ⏳ **First real student onboarded end-to-end** — Google flow + onboarding form + Day 1 lesson.

**Counsellor walkthrough checklist:**
1. Run the May 2026 migration in Supabase SQL Editor.
2. Configure Google OAuth per README §3.5.
3. (Optional) Replace `public/wgc-logo.svg` with the real WGC logo file.
4. `npm run dev`, open `/` in incognito — verify maroon palette, italic wordmark, hero, "What the programme provides" grid, stats band, footer.
5. Click **Sign in** → see "Continue with Google" button + counsellor email/password form.
6. Sign in with Google (use a personal Google account) → onboarding form → fill name/grade/mobile → land on Day 1.
7. Verify in Supabase `auth.users`, `profiles`, `students` (provider=google, grade, mobile populated).
8. Sign out, sign back in as counsellor → `/admin` → roster shows the new student with grade in drill-down. CSV export now has `student_name`, `student_email`, `grade`, `mobile` columns.
9. Visit `/onboarding` again as the now-onboarded student → instant redirect to `/dashboard` (gate works).
10. Manually pause the student → sign back in as them → dashboard shows paused banner (status enforcement still in place).

**Risks / things to watch:**
- **OAuth redirect mismatch** is the most likely first-time failure — Supabase URL Configuration must include the exact origin. Symptom: Google completes auth but `/auth/callback` returns "requested url is not allowed". Fix: paste the URL into Supabase's Redirect URLs list.
- **A user signs up via Google but abandons onboarding.** They're stuck in a `/dashboard ↔ /onboarding` redirect loop. This is intentional (they can't do lessons without grade/mobile). They can sign out from `/onboarding`. Counsellor can purge orphans from Supabase Auth → Users.
- **Same email signs up twice** (counsellor adds via password, student then signs in via Google with the same email). Supabase merges by email — the existing students row is preserved (we use upsert in onboarding). No data loss.
- **Login page bundle size:** ~157 KB First Load. Acceptable for a single auth surface.

---

**2026-05-01 (Phase 6)** — Phase 6 (polish, security, hand-off prep) complete in code. Brand pass / mobile QA / first-real-student onboarding remain as the counsellor's work items but the platform is otherwise ready to put real students on. Built:

**Mid-Phase 5 detour (data-fix script):** during Phase 5 verification the counsellor noticed 1 answer stuck in `pending` after running the LLM grader twice. Root cause: 4 of 55 `reading_comp_mcq` questions across the 4 phase comprehensives have `answer_key` values that are footer-bleed parser artifacts (`"end of month 1 assessments"`, etc.). My grader filter only picks up `sentence_production` and `word_pair`, so the corrupted reading-comp answer sat there forever. Verified the correct answers against the source `.docx` files (Files 2/4/6/8) — all four are `"b"`. Built `scripts/fix-reading-comp-keys.ts` (npm run `fix:rc-keys`) which:
1. Patches `content/assessments.json` so re-running `db:load` doesn't undo the fix.
2. Updates the 4 affected `quiz_questions` rows in Supabase.
3. Re-grades any `quiz_answers` rows stuck in `pending` for those questions (1 mark if `selected='b'`, else 0; flips to `graded_by='auto'`) and recomputes the parent `quiz_attempts.total_score` + status.
Script also added to `package.json` as `npm run fix:rc-keys`. Documented as Step 6 follow-up in the new README.

Built for Phase 6:

- **Edge states.**
  - `app/page.tsx` — landing page now redirects signed-in users to `/admin` (counsellor) or `/dashboard` (student) so they're not stuck on the marketing page. Anonymous visitors see a real intro instead of the "Phase 0 placeholder" copy.
  - `app/dashboard/page.tsx` — added `paused` and `completed` student-status banners. When a student is paused, lesson view stays visible (so they can review) but quiz/test CTAs are replaced with a paused notice. When `status='completed'`, similar pattern with a "you've completed the program" panel.
  - **Server-side enforcement** of paused/completed: `submitQuizAction`, `submitTestAction`, and `markCompleteAction` each look up the student's `students.status` after the role check and refuse with a friendly error if the student is paused or completed. So even if a student bookmarked `/dashboard/quiz?day=N`, they can't submit while paused.
- **Counsellor password-reset for students.** New `resetPasswordAction` in `app/admin/students/[id]/actions.ts` calls `auth.admin.updateUserById(id, { password })`. New `ResetPasswordForm` client component on the drill-down page, under the schedule controls. Counsellor types a new 8+ char password, confirms (browser `confirm()` dialog warning about immediate invalidation of the old password), and the form echoes the new password back so it can be copied + shared with the student. Replaces the previous workflow of editing the user in Supabase Dashboard.
- **Security audit (clean).**
  - `answer_key` is only selected in server-side action files (`app/dashboard/{quiz,test}/actions.ts`). Page components never select it; `lib/content/schema.ts` is just a type definition. No client component imports the admin client. Verified via grep.
  - `SUPABASE_SERVICE_ROLE_KEY` is only ever read by `lib/supabase/admin.ts`, which throws if called from a place that doesn't have it. The admin client is imported only by server components / actions / route handlers (16 files, all server-side).
  - `ANTHROPIC_API_KEY` is read only in `lib/llm-grader.ts`, which is imported only by `app/api/grade-pending/route.ts`. Not in the `NEXT_PUBLIC_*` namespace; never reaches the browser bundle.
  - Every server action and API route that touches the admin client first verifies `profiles.role` from the SSR client — including the CSV export route. The student-side actions also re-check `students.status` for paused/completed.
  - Student `/dashboard/*` queries always scope by `eq("student_id", user.id)` — verified via grep — so even though the admin client bypasses RLS, cross-student data can't leak.
  - The middleware matcher is tight (`/admin/:path*` and `/dashboard/:path*`); unauthenticated visitors hit the landing page or the public Day 1 preview, both of which work fine without a session.
- **README rewrite.** Replaced the Phase-0-era README with a counsellor-friendly hand-off doc. New structure: 11 ordered steps from "install Node" through "deploy to Vercel" via creating Supabase, applying the schema, loading curriculum, fixing reading-comp keys, seeding the counsellor, adding the first student. Includes a "How the system flows day-to-day" section that explains: counsellor surfaces (`/admin`, `/admin/students/[id]`, `/admin/grading`), student surfaces (`/dashboard`, `/dashboard/progress`), the four risk flag rules, the two schedule modes, and how the LLM grader works (cost ≈ $0.001/essay, rubric is plain English in `lib/llm-grader.ts`). New table of day-to-day npm commands. New "Where to look if something is wrong" section with concrete pointers (terminal, browser console, Supabase Logs, Table Editor). Hand-off to-do list calls out the four remaining counsellor items (brand pass, mobile QA, first-real-student onboarding, optional custom domain).

**Verification:**
- `npm run typecheck` clean across all new files.
- Manual security walkthrough — every action / route checks role; no service-role imports in client components; no answer_key leaks to client payloads.
- Edge-state walkthrough — paused student sees lesson view + paused banner, no quiz CTAs; submit actions refuse paused submissions server-side.

**Phase 6 exit criteria status:**
- ✅ Empty/edge states wired (paused, completed, no-data)
- ✅ Final security review clean
- ✅ README written for non-engineer counsellor (Steps 1–11)
- ✅ Counsellor password-reset for students (replaces "edit user in Supabase Dashboard")
- ⏳ **Brand pass** — counsellor to choose product name + 2-3 brand colours + logo, then update `tailwind.config.ts` (`brand`, `brand-accent`) and page headers
- ⏳ **Mobile QA** — counsellor 15-min pass on iPhone Safari + Android Chrome
- ⏳ **First real student onboarded end-to-end** — uses a real Indian inbox the counsellor controls to confirm the password-share flow works
- ⏳ **(Optional) Custom domain** — Vercel → Settings → Domains
- ⏳ **(Optional) Magic-link sign-in re-introduction** — token_hash flow + `/auth/confirm` route, deferred from Phase 2 because Gmail's link prefetcher kept burning the OTP

**Project status:** all six phases of code work are done. The four open items above are operational, not engineering — they need the counsellor's brand decisions, real-device testing, real-inbox onboarding, and optional infra polish.

---

**2026-05-01 (Phase 5)** — Phase 5 (counsellor admin drill-down) complete in code. Counsellor verified Phase 4's auto-graded weekly-test path end-to-end before this work began (queue correctly empty because Weekly Test 1 has no `sentence_production` / `word_pair` questions — those start in phase comprehensives). Built:

- **Beefed-up `/admin` roster** — replaced the minimal "name / start_date / mode / status" list with a real table: name + email, today's day (computed via `resolveTodayDayNumber` in parallel for every student), last sign-in (from `sessions_log`, formatted relative — "5 min ago", "3h ago", "2d ago", date), last attempt (score / kind), risk-flag badges (color-coded by kind: red for `overwhelmed`, amber for `method_mismatch`, orange for `cant_use`, yellow for `discipline_drop`), and a "View →" link to the drill-down. Roster pulled in one query; auxiliary data (sessions, attempts, flags) in three more parallel queries grouped client-side. Total: ~5 round-trips for the page regardless of roster size.
- **Curriculum status panel** — new section at the bottom of `/admin` showing five stat tiles (Days, Clusters, Words, Quizzes, Questions) with green/red highlighting against expected counts (150 / 142 / 1398 — the rest don't have a "expected" since they were derived from parser output). Lets the counsellor confirm the curriculum is fully loaded if anything looks off.
- **`/admin/students/[id]` drill-down** — single rich page with:
  - Header (name, email, status, start date, today's day)
  - Four stat tiles (Day, Days completed, Streak, Words mastered level 3+)
  - Open risk flags as red banner cards with a "Mark resolved" button (`risk_flags.resolved_at = now()`); resolved flags collapsed in a `<details>` element
  - Schedule controls: roll-forward ↔ fixed-calendar toggle (with confirm dialog explaining the difference), day-override numeric input + clear button, status dropdown (active / paused / completed). All three call dedicated server actions and revalidate the page.
  - Average score by quiz kind (sum / max / count, percentage)
  - Attempt history with per-attempt section breakdowns inline (small chips: "A: 8/10  B: 6/10  C: 4/5  D: 12/20  +5p" — `+Np` indicating pending answers)
  - Struggle words list — words with ≥2 attempts and <50% accuracy, top 25 sorted by attempts
  - Recent sessions (last 10 sign-ins)
  - Footer line showing per-level mastery counts for diagnostic context
- **`/admin/students/[id]/actions.ts`** — four server actions, each verifying counsellor role via the SSR client before touching the DB: `updateScheduleAction`, `setDayOverrideAction`, `updateStudentStatusAction`, `resolveRiskFlagAction`. Each revalidates `/admin/students/{id}` + `/admin`.
- **`/admin/students/[id]/controls.tsx`** — single client component bundling the schedule mode toggle, day-override input, status dropdown, and a separate `ResolveRiskButton`. Uses `confirm()` dialogs for non-trivial transitions (mode flip, pause status, flag resolution).
- **CSV export** at `/api/students/[id]/export.csv` — server route that returns `text/csv` with Content-Disposition. Columns: submitted_at, quiz_title, kind, attempt_number, total_score, max_score, percent, status, section_breakdown (single string like "A:8.0/10 B:6.0/10 C:4.0/5"). Filename slugified from student's name. Counsellor link is a plain `<a>` tag — browser handles the download.
- **Printable report** at `/admin/students/[id]/report` — server-rendered page laid out for paper (no nav chrome on print, `print:hidden` utility on interactive bits). Print button is a tiny client component that calls `window.print()`. Counsellor uses Cmd-P / Ctrl-P → "Save as PDF" — gives a real PDF without adding a 30MB Puppeteer/Chromium dep that's painful on Vercel Hobby. Trade-off: one extra browser dialog vs. a one-click button. Page contains: header, summary dl-grid, average-score table, full attempt list, open-risks list, mastery levels footnote.

**Verification:**
- `npm run typecheck` clean across all new files. Fixed several PostgREST `GenericStringError` issues by typing query results via `unknown` cast, and a Next.js typed-routes problem on `/admin/students/${id}/report` by using a plain `<a>` (typed routes don't yet handle dynamic segments interpolated into a template literal).
- Walkthrough: every Phase 5 deliverable from CLAUDE.md §5 has corresponding code.

**Deferred to counsellor (manual verification):**
1. Reload `/admin`. The roster should show the new columns (Day / Last sign-in / Last score / Risk). The curriculum-status panel at the bottom should show all five values matching expectations (Days 150/150 in green, Quizzes 142/142 in green, Questions 1398/1398 in green, Clusters 339, Words 3081).
2. Click "View →" on a student. The drill-down loads with stat tiles, schedule controls, attempt history with section chips, struggle words (probably empty until a few attempts have happened), recent sessions.
3. Toggle the schedule mode (confirm dialog appears) → reload, the badge shifts. Set a day override (e.g. 30), save → "View" the student again, the Day tile should read "30 / 150". Clear the override.
4. If any open risk flags exist, click "Mark resolved" → it disappears from the open list and shows under the resolved `<details>`.
5. Click "Download CSV" → file downloads as `<name>_progress.csv`, opens cleanly in Excel/Numbers/Google Sheets.
6. Click "Printable report" → opens the report page → click "Print / Save as PDF" → choose "Save as PDF" in the OS print dialog → PDF saves, opens cleanly.
7. (Optional, when phase comps eventually get taken) After the LLM grades a phase-comp essay, refresh the drill-down: the attempt's section row should now show "D: 12/20" with no `+p` suffix (or with it, if the counsellor hasn't confirmed yet).

**Phase 5 exit criteria status:**
- ✅ Roster identifies at-risk students at a glance
- ✅ Per-student timeline + section breakdowns + struggle words
- ✅ Schedule lock toggle + day override
- ✅ Open-ended grading queue (Phase 4)
- ✅ CSV export
- ✅ PDF export (via print-to-PDF)
- ✅ Ingestion-status panel
- ⏳ End-to-end counsellor walkthrough — pending

**Known limitations / things deferred to Phase 6:**
- The drill-down loads everything in one page. For a student with 100+ attempts, this gets heavy. Pagination / lazy-load can come if real usage shows it. For 50 students × 5 months × ~30 attempts each, it's fine.
- Per-question student-answer drill-down (showing the actual sentence the student wrote, with LLM feedback) is reachable from the grading queue but not from the drill-down's attempt history. That deeper view would be a next iteration.
- Print stylesheet is light-touch — no header/footer page numbers, no logo, no brand chrome. Phase 6 (brand pass) can polish.
- "Resolve" on a risk flag clears the flag without re-checking the underlying condition, so a flag can re-fire on the next test submit if the issue persists. That's the desired behavior — the flag means "tell me when this is happening", and resolving it means "I've handled it for now."
- Roster row computation does N parallel `resolveTodayDayNumber` queries. Fine for the project's scale (10-50 students) but would need a single batched query for a much larger cohort.
- Schedule-mode toggle uses native `confirm()` dialogs. Phase 6 can swap in a proper modal if desired.

**Next:** Phase 6 — polish, deploy, docs. Brand pass once the counsellor lands on a name + palette + logo. Mobile QA. Empty/edge-state pass (student before Day 1 starts, after Day 150, paused students, counsellor with zero students). README rewrite for a non-engineer counsellor: how to set up Supabase from scratch, deploy to Vercel, add the first student, read reports. Final security review (RLS, env var exposure, password reset). Optional custom domain.

---

**2026-05-01 (Phase 4)** — Phase 4 complete in code (multi-section tests, LLM grader, counsellor queue, student progress, risk flags). Phases 1–3 verified end-to-end by counsellor before this work began. Built:

- **Test renderer** (`app/dashboard/test/page.tsx` + `test-form.tsx`) — generic multi-section page that handles the 6 question kinds: `mcq`, `reading_comp_mcq` (radio groups, with shared passage rendered once at the top of the section), `fill_blank` (text input + optional word-bank hint), `match` (one dropdown per pair, choices = unique rights for that question), `sentence_production` (textarea with target word as prompt), `word_pair` (textarea explaining distinction). `answer_key` is never sent to the client. Sticky "Submit" button at the bottom for long tests.
- **Submit action** (`app/dashboard/test/actions.ts`) — auto-grades what it can:
  - `mcq` → key match (case-insensitive)
  - `reading_comp_mcq` → key match if `answer_key` matches `/^[a-d]$/i`, else queue for LLM (4 of 55 reading-comp keys are parser artifacts like "end of month 1 assessments" — those queue)
  - `fill_blank` → trim + lowercase equality
  - `match` → per-pair partial credit (`marks / pairs.length` per correct row, rounded to 0.01)
  - `sentence_production`, `word_pair` → `graded_by='pending'`
  Writes `quiz_attempts` (status = `partially_graded` if any pending, else `graded`), 6 to ~150 `quiz_answers` rows depending on test, and calls `markLessonComplete` (shared with daily-quiz path) so the test counts toward streak + advances the schedule.
- **Auto-grading library** (`lib/grade.ts`) — pure functions per kind, factored out of the action so they're easy to unit-test later. Returns `{auto_score, pending, response}`.
- **LLM grader** (`lib/llm-grader.ts`) — uses `@anthropic-ai/sdk` with `claude-haiku-4-5`. ~3K-token rubric in the system prompt with `cache_control: {type: "ephemeral"}` for prompt caching. Output via `output_config.format: json_schema` so the model returns `{score, feedback}` directly. Score is clamped to `[0, maxMarks]` defensively. Throws if `ANTHROPIC_API_KEY` is missing — the route catches it. (Caveat: Haiku 4.5's minimum cacheable prefix is 4096 tokens. Our rubric is ~3K, so the cache marker is currently a no-op. Correctness doesn't depend on it; cost does. If grading volume gets meaningful, pad the rubric with more examples to clear the threshold.)
- **Grader API route** (`app/api/grade-pending/route.ts`) — counsellor-triggered batch endpoint at `POST /api/grade-pending`. Pulls up to 20 pending answers (`question_kind in (sentence_production, word_pair)`), grades each, writes `auto_score`, `auto_feedback`, `graded_by='llm'`, `graded_at`, `final_score=null` (waiting for counsellor accept). Empty-string responses get `0` + "No answer submitted." without an LLM call. Recomputes `quiz_attempts.total_score` for each affected attempt; status stays `partially_graded` until the counsellor confirms (final_score != null on every row).
- **Counsellor grading queue** (`app/admin/grading/page.tsx` + `grading-item.tsx` + `actions.ts`) — lists up to 50 LLM-graded answers awaiting counsellor confirmation. Each item shows student name, quiz title, prompt, student response, LLM score + feedback in an amber panel, and two actions: "Accept LLM score" (sets `final_score = auto_score`, `graded_by='counsellor'`) or override with a number input (validated against `[0, marks]`). On confirm, recomputes attempt total and flips status to `graded` once every row has `graded_by='counsellor'`. Profile names are fetched separately because `quiz_attempts.student_id` references `students(user_id)`, not `profiles(id)` directly — PostgREST can't auto-resolve that join without an FK constraint name.
- **Run-grader button** (`app/admin/run-grader-button.tsx`) — client-side fetch button on the admin page. Shows pending count, disables when count is 0, displays "Graded N answers" feedback after a run, calls `router.refresh()` so the queue + roster update without a hard reload.
- **Admin shell update** — added a "Grading queue" panel near the top with the run-grader button + a link to `/admin/grading`. Surfaces the pending and queue counts at a glance.
- **Student progress page** (`app/dashboard/progress/page.tsx`) — six tiles (Day, Phase, Days completed, Words mastered (level ≥3), Current streak, Longest streak), an "Average score" section (per quiz kind: percentage + raw / max + attempt count), and a "Recent attempts" list (last 10 with title, date, score, partial-graded badge). Linked from the dashboard header.
- **Risk-flag computation** (`lib/risk.ts`) — runs at the end of every test submit (best-effort, swallows errors). Three rules from CLAUDE.md §2.2:
  - `overwhelmed` → 3 most recent daily quiz attempts all < 3/5
  - `method_mismatch` → most recent weekly < 12/25
  - `cant_use` → most recent phase comp's `sentence_production` section averages < 50%
  - `discipline_drop` deferred (needs a daily date stream to count "<5 of 7 days for 2 weeks")
  Each rule inserts a flag only if no open flag of that kind already exists, so re-submits don't pile up duplicates.
- **Dashboard quiz selection** — fixed for days 133 and 140, the only two days that have both a daily and a weekly quiz. Switched from `.maybeSingle()` to a list query + priority sort (`final > phase > weekly > daily`) so the bigger test wins.
- **Day-N test CTA** — replaced the Phase 3 "test-day flow goes live in Phase 4" placeholder with a real CTA linking to `/dashboard/test?day=N`. Says "Retake test" if the lesson is already marked complete.
- Added `@anthropic-ai/sdk` ^0.92 dependency.

**Verification:**
- `npm run typecheck` clean across all new files. Fixed two issues during the build: PostgREST returning `GenericStringError` on a complex nested join (resolved by typing the result via `unknown` cast), and `quiz_attempts → profiles` not being auto-joinable because `student_id` FK targets `students(user_id)` (resolved with a separate profile fetch by ID list).
- Walkthrough check: every Phase 4 deliverable from CLAUDE.md §5 has corresponding code.

**Deferred to counsellor (manual verification):**
1. Set `ANTHROPIC_API_KEY` in `.env.local` and restart the dev server. (Haiku 4.5 grading: ~$0.001 per question, so a phase-comp Section D — 10 questions × 50 students — costs ~$0.50 total for the cohort.)
2. As your test student, set `students.day_override = 6` in Supabase, refresh `/dashboard`. You should see "Weekly Test 1 — Day 6" with a "Start test" CTA.
3. Take the weekly test (Section A: 10 fill-blanks; Section B: 1 match question with 10 pairs; Section C: 5 fill-blanks with word bank). Submit. The result page shows auto_score / 25 + a section breakdown.
4. Set `day_override = 30`, take the Phase 1 Comprehensive (Section A 25 MCQs, B 25 fill-blanks, C 2 match, **D 10 sentence_production**, E 5 reading_comp_mcq). Submit. The result shows the auto-graded portion + a "10 answers queued for grading" notice.
5. Sign out as student, sign in as counsellor → `/admin`. The Grading queue panel should show "10 answers haven't been graded by the LLM yet". Click "Run LLM grader". Wait ~20-30 seconds. Pending should drop to 0 and queue (LLM-graded, awaiting confirmation) should rise to 10.
6. Click "Open queue". For each item: read the student's sentence + the LLM's score and feedback. Click "Accept LLM score" or type a different score and click "Save override". The item disappears from the queue.
7. Sign back in as student → `/dashboard/progress`. Tiles should reflect the day, streak, and words mastered. Average-score section shows percentages by kind. Recent attempts list shows the weekly + phase-comp with their scores; the phase-comp may briefly say "partially graded" until you finished step 6.
8. Risk-flag spot check (optional): in Supabase Table Editor, browse `risk_flags`. If the student got <12 on the weekly test or <50% on Section D, you should see the corresponding flag.

**Phase 4 exit criteria status:**
- ✅ Multi-section test renderer + auto-grading
- ✅ LLM grader background route + admin trigger
- ✅ Counsellor grading queue (accept / override)
- ✅ Student progress page (streak / words mastered / averages / phase / day)
- ✅ Risk-flag computation on submit
- ⏳ End-to-end verification with a real ANTHROPIC_API_KEY — pending

**Known limitations / things deferred to Phase 5+:**
- 4 of 55 reading-comp MCQs have parser-corrupted answer keys (e.g. "end of month 1 assessments"). They auto-queue for LLM grading on submit, which is wasted spend — better fix is to repair those rows in the curriculum data. Flagged for the counsellor; not blocking.
- Prompt cache currently a no-op on Haiku 4.5 (rubric ~3K tokens, threshold 4096). Pad the rubric with more worked examples if/when grading volume justifies it.
- `discipline_drop` risk flag (5 of 7 days for 2 weeks) skipped — needs a daily date stream computation. Other 3 rules in place.
- Admin progress drill-down per student (full attempt history, struggle words, section-level breakdowns) is Phase 5 territory. The current `/admin/grading` page sees individual answers but not per-student rollups.
- LLM grader runs synchronously when the counsellor clicks the button. For a cohort of 50 students × 10 essays per phase comp = 500 answers, batched at 20 per click means 25 clicks. Vercel Cron / a queue is the eventual fix; v1 punts.

**Next:** Phase 5 — counsellor admin view. Per-student drill-down (`/admin/students/[id]`) showing timeline, per-quiz section breakdowns, struggle words (low mastery_level), streak chart, schedule lock toggle (roll-forward ↔ fixed-calendar), and PDF/CSV export.

---

**2026-05-01 (Phase 3)** — Phase 3 (student lesson view + daily quiz) complete in code; pending counsellor walkthrough.

**Mid-Phase 2 detour:** counsellor verified sign-in + role redirects worked, but the magic-link invite hit `otp_expired` on first click — almost certainly Gmail's link prefetcher burning the single-use OTP. Rather than build the full token_hash/verifyOtp dance, the counsellor opted to drop magic-link entirely for v1 and sign students in with email + password. Changes:
- Removed `signInCounsellor` / `sendStudentMagicLink` server actions; replaced with one generic `signIn` that role-routes after sign-in (`counsellor` → `/admin`, anyone else → `/dashboard`).
- `/login` reduced to a single email+password form.
- "Add student" admin form now takes a temporary password field (≥ 8 chars). The action calls `auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { role: 'student', full_name } })` — no email is sent. Success state echoes the email + password back so the counsellor can copy and share.
- `app/auth/callback/route.ts` is left in place (harmless; future re-introduction of magic links won't have to re-add it) but isn't used.
- R5 in §6 (magic-link deliverability into Indian inboxes) is no longer relevant for v1; if/when we re-introduce magic links it'll need the token_hash flow + a non-Gmail-friendly intermediate "click to continue" page.

Built for Phase 3:
- `lib/schedule.ts` — `resolveTodayDayNumber(supabase, studentUserId)` per CLAUDE.md §3.4: `day_override` first, else fixed-calendar (`days_since(start_date) + 1`), else roll-forward (max `day_number` of completed `lesson_views` + 1). Capped at [1, 150]. Returns `{ day_number, source }` so future code can tell which branch fired.
- `lib/lessons.ts` — `fetchLessonByDayNumber(supabase, dayNumber)` returns a fully-shaped `LessonDay` (day + clusters + words, all sorted by `display_order`). Used by both `/dashboard` and `/preview/day-1` so they stay in sync.
- `components/lesson-view.tsx` — pure presentational component for the lesson body (theme, intro, instructions, cluster cards with word tables + 💡 + ✍️). Mobile-friendly (overflow-x-auto on the table, single-column flow).
- `app/preview/day-1/page.tsx` — refactored to use `fetchLessonByDayNumber` + `LessonView`; behaviour unchanged.
- `app/dashboard/page.tsx` — resolves today, renders the lesson, then conditionally shows one of three CTAs:
  - **Daily quiz CTA** if a `quizzes(kind='daily')` row exists for this day → links to `/dashboard/quiz?day=N`. Indicates "retake quiz" if the lesson was already completed.
  - **Test placeholder** for `weekly` / `phase` / `final` quizzes → "test-day flow goes live in Phase 4" so the dashboard never crashes when a student lands on Day 6, 30, etc.
  - **Mark-complete button** for days with no quiz at all (Day 1, review days) → server action that writes a `lesson_views` row with `completed=true`.
- `app/dashboard/actions.ts` — `markCompleteAction` (non-quiz days) verifies caller is a student, then calls `markLessonComplete` from `lib/progress.ts`.
- `app/dashboard/mark-complete-button.tsx` — small client wrapper around the action.
- `app/dashboard/quiz/page.tsx` + `quiz-form.tsx` — daily quiz route. Server-component page loads quiz + questions (the `answer_key` column is omitted from the client payload — only the prompt + options reach the browser). Client form renders 5 MCQs as radio fieldsets, single page, native-required validation. After submit, the result view shows pass/fail (4/5 threshold), per-question breakdown (your-answer + correct-answer when wrong), "back to dashboard" + "retake quiz" buttons.
- `app/dashboard/quiz/actions.ts` — `submitQuizAction` is the heaviest piece in this phase. It:
  1. Re-checks the caller is a student.
  2. Loads the quiz + questions with `answer_key` server-side.
  3. Scores each MCQ against the normalized answer key (handles both `"b"` strings and `{ key: "b" }` objects, lowercase-insensitive).
  4. Computes `attempt_number = (max prior attempts for this student × quiz) + 1`.
  5. Inserts `quiz_attempts` (status='graded', total_score, max_score) and 5 `quiz_answers` rows (`graded_by='auto'`, `auto_score=final_score=1|0`, response shape `{ selected: 'b' }`).
  6. **Word mastery update:** the daily quiz on Day N tests Day N-1's vocab, so the action loads the words on Day N-1 (one round-trip through `clusters → words`), extracts the first single-quoted word from each prompt with `extractQuotedWord` (handles `'`, `"`, `‘’`, `“”`), matches it case-insensitively against that day's `words.word`, then upserts `word_mastery` rows with new `attempts` / `correct` / `last_attempt_at`. `mastery_level` is derived by a small helper:
     - 4 attempts ≥ 90% accuracy → level 4
     - 3 attempts ≥ 75% → level 3
     - 2 attempts ≥ 60% → level 2
     - else level 1
     This is a heuristic — fragile for prompts where the target word isn't quoted (a few exist in later phases). Best-effort by design; misses are silent.
  7. Calls `markLessonComplete` (shared with the mark-complete action) which inserts a `lesson_views(completed=true)` row and updates the streak.
- `lib/progress.ts` — `markLessonComplete` + `updateStreak`. Streak rule: same calendar day → no change; yesterday's date → `current_streak += 1`, bump `longest_streak`; otherwise → reset `current_streak` to 1.
- `lib/sessions.ts` + `app/dashboard/layout.tsx` — sessions logging. The dashboard layout is a server component that, on every request, runs `recordStudentSession`: looks up the student's most recent `sessions_log.last_seen_at`; if < 30 min ago, just bumps `last_seen_at` on the existing row; otherwise inserts a new session row. Wrapped in try/catch so a logging failure never breaks the dashboard render.

**Verification done in this chat:**
- `npm run typecheck` clean across all new files. Fixed two type errors caused by Next 14's typedRoutes rejecting template-literal hrefs with query strings — switched to `{ pathname, query }` object form.
- Walkthrough check: every Phase 3 deliverable from §5 has corresponding code.

**Deferred to counsellor (manual verification):**
1. As the test student you created (or a fresh one), sign in and land on `/dashboard`. You should see Day 1's theme + clusters + word tables, and at the bottom a "Mark lesson complete" button (Day 1 has no quiz).
2. Click "Mark lesson complete". The CTA should change to "Lesson complete. Tomorrow's lesson unlocks on your next visit."
3. Refresh the page (or sign out + back in). You should now be on Day 2 with a "Today's quiz" CTA.
4. Click "Start quiz". 5 MCQs render. Pick answers and submit. The result view shows your score with a per-question breakdown.
5. Test the warning: deliberately answer 2+ wrong → result shows the "Below pass mark" amber banner. Result also shows correct answers for wrong ones.
6. Check Supabase Table Editor:
   - `quiz_attempts` has the row with `total_score` / `max_score` / `attempt_number`.
   - `quiz_answers` has 5 rows linked to that attempt, with `graded_by='auto'`.
   - `lesson_views` has `completed=true` rows for Day 1 and Day 2.
   - `streaks` has `current_streak >= 1`, `last_activity_date = today`.
   - `word_mastery` has rows for the words quoted in Day 2's quiz prompts (likely 4-5 entries — a few prompts may not have a quotable target word).
   - `sessions_log` has at least one row for the student.
7. Hit "Retake quiz" — score updates, a second `quiz_attempts` row appears with `attempt_number=2`.
8. Try landing on a weekly-test day to confirm the placeholder shows. Easiest way: in Supabase, set the student's `day_override` to 6, 30, 90, or 150, refresh `/dashboard`. You should see "Weekly test / Phase comprehensive / Final mastery exam · X marks. Test-day flow goes live in Phase 4." Reset `day_override` to null when done.

**Phase 3 exit criteria status:**
- ✅ All code written, typecheck clean
- ⏳ Day 1 quiz score persisted — pending walkthrough
- ⏳ Streak increments on second day's completion — pending walkthrough
- ⏳ Word-mastery rows updated — pending walkthrough

**Known limitations / things deferred:**
- Time tracking on `lesson_views.time_spent_seconds` is hardcoded to 0 — proper visibility-API heartbeat capping at ~3× the recommended duration (Q3 in §6) is a Phase 6 polish item.
- Weekly / phase / final test rendering is a placeholder; full multi-section UI + LLM grading queue is Phase 4.
- Word-mastery extraction relies on the target word being quoted in the prompt. Some quiz styles in Phase 5 use unquoted target words (e.g. "Origin of *quotidian*:") — those mastery updates will silently miss. Acceptable for v1; fixable later by storing `target_word_id` on `quiz_questions` during ingestion.
- Risk-flag computation (`overwhelmed`, `discipline_drop`, etc.) is not yet wired — that's Phase 4.

**Next:** once steps 1-8 above check out, move to Phase 4 — weekly + phase + final tests with section-aware UI, the LLM-grader background route, the student progress page (streak / words-mastered / averages / phase progress), and risk-flag computation.

---

**2026-05-01 (still later)** — `db:load` confirmed green against the counsellor's real Supabase project: 150 days / 339 clusters / 3081 words / 142 quizzes / 1398 questions inserted. Root cause of the earlier RLS failure was the anon key pasted into `SUPABASE_SERVICE_ROLE_KEY`; the loader's JWT pre-flight catches this now.

Phase 2 (auth + roles) code complete; pending counsellor running `seed:counsellor` and manually walking through sign-in + invite-a-fake-student to verify deliverability. Built:

- `scripts/seed-counsellor.ts` + `npm run seed:counsellor` — one-time script that prompts for name/email/password (password hidden), refuses to run if a counsellor already exists, creates the auth user via the admin API with `user_metadata.role='counsellor'` (which the existing `on_auth_user_created` trigger picks up), and defensively upserts the profile row.
- `middleware.ts` + `lib/supabase/middleware.ts` — Edge-runtime SSR client and role-aware routing. Matcher is `/admin/:path*` and `/dashboard/:path*` (everything else stays public). Unauthed → `/login?next=…`; student hitting `/admin/*` → `/dashboard`; counsellor hitting `/dashboard/*` → `/admin`.
- `app/login/page.tsx` + `app/login/login-forms.tsx` + `app/login/actions.ts` — replaces the placeholder. Two stacked forms on one page: counsellor (email + password, verifies `profiles.role === 'counsellor'` post-sign-in or signs back out), student (magic-link request, `shouldCreateUser: false` so unenrolled emails get a clear error). Server action `signOut` exposed for the shared sign-out button.
- `app/auth/callback/route.ts` — handles the magic-link `?code=…` exchange (`exchangeCodeForSession`) and forwards to `next` (default `/dashboard`).
- `app/admin/page.tsx` + `app/admin/add-student-form.tsx` + `app/admin/actions.ts` — counsellor shell. Header shows their name + sign-out; "Add a student" form (name, email, start date, schedule mode) calls `inviteUserByEmail` with `data.role='student'`, defensively upserts the profile row, then inserts the `students` row with `enrolled_by = auth.uid()`. Below the form: a roster pulled via the admin client (joins `students` + `profiles`) showing name, email, start date, schedule mode, status. Server action also re-checks `caller.role === 'counsellor'` as defense in depth.
- `app/dashboard/page.tsx` — student placeholder: "Welcome, {name}. Your start date is {date}. Today's lesson view comes online in Phase 3." Sign-out button.
- `app/preview/day-1/page.tsx` — replaces the static stub with a real DB read using the service-role client (so it works without a session, matching the schema comment about anonymous reads being closed at the RLS layer). Renders day theme + intro text + each cluster (label, code, contrast styling) with a word table (word / POS-or-origin / meaning) plus 💡 memory hook and ✍️ sample sentence. Falls back to a "run db:load" hint if Day 1 is missing.
- `components/sign-out-button.tsx` — small server-component button that posts to the `signOut` server action.

**Verification done in this chat:**
- `npm run typecheck` clean across all new files.
- File-level walkthrough — every Phase 2 deliverable from CLAUDE.md §5 has a corresponding file.

**Deferred to counsellor (manual steps, can't be done from here):**
1. `npm run seed:counsellor` — enter your name, email, password.
2. `npm run dev`, open `http://localhost:3000/login`, sign in as counsellor → land on `/admin`.
3. Verify hitting `/dashboard` redirects you back to `/admin`.
4. Add a fake student using a real inbox you control. Confirm the magic-link email arrives.
5. Click the link in the email → land on `/dashboard` placeholder showing the start date.
6. From the student session, hit `/admin` and confirm the redirect to `/dashboard`.
7. In an incognito window, open `http://localhost:3000/preview/day-1` — should render Day 1 cluster tables with no auth.

**Phase 2 exit criteria status:**
- ✅ All code written
- ✅ Typecheck clean
- ⏳ Counsellor seed run — pending
- ⏳ End-to-end sign-in / invite / role-routing test — pending
- ⏳ Public preview page rendered against real DB — pending

**Open question surfaced this phase:** magic-link email deliverability into Indian inboxes via Supabase's default SMTP (R5 in §6). Worth watching when the first real student is added — if iffy, swap in Resend ahead of Phase 6.

**Next:** once the counsellor confirms steps 1–7, move to Phase 3 — student lesson view + daily quiz. Wire the schedule resolver from §3.4, build the lesson page with cluster word tables, the 5-MCQ daily quiz UI, the submit endpoint that writes `quiz_attempt`/`quiz_answers`/`lesson_views`/`streaks`/`word_mastery`, and the warn-don't-block "below 4/5" banner.

---

**2026-05-01 (later)** — Phase 1 (content ingestion) complete in code; pending the counsellor running `npm run db:load` against a real Supabase to populate the database. Built:

- `db/schema.sql` (~270 lines) — full Postgres schema for all 15 tables (profiles, students, phases, days, clusters, words, quizzes, quiz_questions, quiz_attempts, quiz_answers, lesson_views, sessions_log, streaks, word_mastery, risk_flags), enums, indexes, the `auth.users → profiles` trigger, RLS policies, the `is_counsellor()` helper, and a seed for the 5 phases.
- `lib/docx/parse.ts` — shared docx walker (jszip + fast-xml-parser) that yields paragraphs and tables in document order, preserving table row/cell structure.
- `lib/content/schema.ts` — zod schemas for `curriculum.json` and `assessments.json`, used by both the parsers and the loader.
- `scripts/ingest-curriculum.ts` — parses the 5 daily-words .docx files into `content/curriculum.json`. Handles the Phase 5 docx variant (uses `SECTION` instead of `CLUSTER`, `ORIGIN` instead of `POS`).
- `scripts/ingest-assessments.ts` — parses the 5 assessment .docx files into `content/assessments.json`. Handles BOTH layout styles in the source files: the "old" style (Files 2/4/6) uses `PART 1 • DAILY RECOGNITION QUIZZES`, `DAY N QUIZ • Tests Day M:`, weekly tests with section A=definition→word/B=synonym match/C=fill-blank, and a 4-column daily answer-key table; the "new" style (Files 8/10) uses `SECTION 1 • DAILY QUIZZES`, `DAILY QUIZ — DAY N` followed by a separate `Tests Day M:` line, weekly tests with section A=MCQ/B=fill/C=sentence-prod, Phase 4 comp with A/B/C/D/E and word-pair section, and per-day inline answer rows like `Day 92: Q1: B  Q2: A …`.
- `scripts/load-to-supabase.ts` — service-role admin client that wipes and reloads curriculum tables (idempotent for content; never touches student data). Chunked inserts; uses natural keys for cluster/quiz dedup.
- `package.json` — added deps `jszip`, `fast-xml-parser`, `dotenv`; added scripts `ingest:curriculum`, `ingest:assessments`, `ingest:all`, `db:load`.
- README.md — added the "Run the parsers" + "Load into Supabase" steps after the local-dev section.

**Numbers (verified end-to-end in sandbox):**

- 150 days parsed (122 lessons, 23 review/quiz days, 4 phase comprehensives, 1 final mastery)
- 339 clusters, 3,081 words extracted from the source tables (the curriculum's "~5000 words" headline is aspirational — the actual structured tables in the .docx files contain 3,081 entries; we capture every one)
- 142 quizzes parsed: 117 daily, 20 weekly, 4 phase comprehensives, 1 final mastery
- 1,398 questions, **100% with answer keys (or correctly null for sentence-production / match)**
- All 4 exit-criteria checks pass:
  1. Day 5 theme = "SPEECH — TALKATIVE & SILENT" ✓
  2. Total words queried = 3,081 ✓
  3. Day 2 daily quiz Q1 "'Genesis' means" → 'b' (origin) ✓
  4. Final mastery exam: 200 marks across 6 sections (A 50, B 30, C 40, D 40, E 20, F 20) ✓

**Risks discovered during ingestion (added to §6):**

- R6: Two layout styles in the source files (per-phase variations the curriculum author shifted between). The parser handles both, but if the counsellor ever rewrites a phase's .docx with a third style, the parser may need an update — the file-index → style mapping is in `scripts/ingest-assessments.ts:styleFor()`.
- R7: Many daily quizzes in Files 8/10 have answer-key entries that look suspiciously like the curriculum author defaulted to "B" everywhere (e.g., 19 of 24 days in Phase 4 have all answers = "B"). The parser captures faithfully whatever the docx says — this is a curriculum-content concern, not a parser bug, but worth flagging to the counsellor before students take those quizzes.

**Deferred to counsellor (manual steps):**
- In Supabase SQL Editor: paste `db/schema.sql` and click Run.
- Locally: `npm install` (re-installs the new deps), then `npm run db:load`. Should print "150 inserted / 339 clusters / 3081 words / 142 quizzes / 1398 questions".

**Gotcha encountered on first attempt:** `npm run db:load` failed with `new row violates row-level security policy for table "days"`. Root cause: the `SUPABASE_SERVICE_ROLE_KEY` value in `.env.local` was actually the anon key (the two keys look nearly identical — both are `eyJ…` JWTs). The service-role key bypasses RLS; the anon key doesn't. Fix: in Supabase Dashboard → Project Settings → API, reveal the `service_role` key (badged "secret") and paste it into `.env.local` under `SUPABASE_SERVICE_ROLE_KEY`. The loader now decodes the JWT and refuses to proceed if `role !== "service_role"`, with a friendly diagnostic message.

**Phase 1 exit criteria status:**
- ✅ All 150 days inserted
- ✅ ~3,081 words inserted (lower than aspirational 5,000 because the docx tables themselves are smaller — confirmed via raw extraction)
- ✅ Daily quiz round-trips correctly
- ✅ Final mastery has the right 6-section structure & marks
- ⏳ Loader run against a real Supabase — pending counsellor

**Next:** Phase 2 — auth + roles. Wire Supabase Auth, build the counsellor sign-in page, the `Add student` admin form (creates auth user + profiles row + students row + sends magic-link), the JWT-claim trigger that sets `role`, the middleware that routes by role, the public `/preview/day-1` page, and the RLS sanity tests.

---

**2026-05-01** — Phase 0 scaffold complete. Created Next.js 14 (App Router) + TypeScript (strict) + Tailwind CSS + shadcn/ui-ready project in repo root. Files created:

- Config: `package.json` (Next 14.2.15, React 18, Supabase SSR, zod, Tailwind), `tsconfig.json` (strict, `@/*` path alias), `next.config.mjs` (typedRoutes), `tailwind.config.ts` (placeholder brand palette), `postcss.config.js`, `.eslintrc.json`, `components.json` (shadcn config), `.gitignore`, `.env.example`.
- App routes: `app/layout.tsx`, `app/page.tsx` (Phase 0 placeholder landing), `app/preview/day-1/page.tsx` (public preview stub), `app/login/page.tsx` (auth placeholder for Phase 2), `app/globals.css`.
- Supabase client helpers: `lib/supabase/client.ts` (browser), `lib/supabase/server.ts` (RSC/Server Action with cookie handling), `lib/supabase/admin.ts` (service-role, server-only).
- `lib/utils.ts` with the standard shadcn `cn()` helper.
- Folder placeholders: `db/schema.sql` (header comment, populated Phase 1), `content/curriculum.json` & `content/assessments.json` (empty stubs), `components/.gitkeep`, `scripts/.gitkeep`.
- `README.md` written for a non-engineer counsellor: install Node, `npm install`, create Supabase project, copy env keys, run `npm run dev`, push to GitHub, deploy to Vercel.

**Verification:** Copied scaffold to a sandbox dir, ran `npm install` (407 packages, no errors), `npx tsc --noEmit` (clean), and `npx next lint` (clean). The full `next build` compiled webpack successfully on the first try; only ESLint flagged two unescaped apostrophes in `app/preview/day-1/page.tsx`, which are now fixed (`Day 1's` → `Day 1&rsquo;s`, `it's` → `it&rsquo;s`).

**Deferred to counsellor (manual steps, not codeable):**
- Create the Supabase project and copy URL + anon key + service-role key into `.env.local`
- `npm install` + `npm run dev` locally to confirm the placeholder page renders at http://localhost:3000
- Create GitHub repo and connect Vercel when ready (full instructions in README.md §6–7)

**Phase 0 exit criteria status:**
- ✅ Next.js scaffold compiles cleanly (verified in sandbox)
- ✅ Supabase client modules import correctly (verified by tsc)
- ⏳ Live Vercel URL renders the placeholder — pending counsellor's deploy
- ⏳ Repo pushed to GitHub — pending counsellor

**Next:** Phase 1 — content ingestion. Will write `scripts/ingest-curriculum.ts` and `scripts/ingest-assessments.ts` to parse the 10 .docx files into `content/curriculum.json` and `content/assessments.json`, then a loader that writes them to Supabase. Also: `db/schema.sql` migration creating all the tables in §4 of this document.

**2026-04-29** — Initial planning complete. Curriculum explored across all 11 source files; structure confirmed (clusters + contrast + tables + hooks + sentences). User answered all 7 clarifying questions: 10–50 students, hybrid scheduling, counsellor-only registration, LLM-graded open-ended sections, warn-don't-block on failed quizzes, brand name TBD, public Day 1 preview yes. CLAUDE.md drafted; awaiting user approval to start Phase 0.
