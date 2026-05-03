# Vocabulary Mastery

A web app for the 150-day "Cluster & Contrast" vocabulary programme — five phases × 30 days, ~3,000 words, daily lessons + memory hooks, weekly tests, monthly comprehensives, and a 200-mark final mastery exam on day 150. Two surfaces: a **student dashboard** (today's lesson + quiz, progress page) and a **counsellor admin** (roster, per-student drill-down, LLM-assisted grading queue, CSV/PDF exports).

This README is written for the counsellor running the system, not for an engineer. Follow it from top to bottom on a fresh laptop and you should end up with a working live site that you can put real students on.

---

## What's in this folder

```
Vocabulary/
├── app/                   Next.js pages
│   ├── page.tsx           Public landing
│   ├── login/             Sign-in
│   ├── preview/day-1/     Public Day 1 preview
│   ├── dashboard/         Student surface (lesson, quiz, test, progress)
│   ├── admin/             Counsellor surface (roster, students, grading)
│   └── api/               Server endpoints (LLM grader, CSV export)
├── components/            Shared UI (lesson view, sign-out button, etc.)
├── content/
│   ├── curriculum.json    Parsed 150-day curriculum
│   └── assessments.json   Parsed quizzes + tests
├── db/schema.sql          Database tables (apply in Supabase SQL Editor)
├── lib/
│   ├── supabase/          Supabase client helpers
│   ├── content/           Zod schemas
│   ├── docx/              .docx parser
│   ├── schedule.ts        "What day is this student on?" resolver
│   ├── lessons.ts         Lesson fetcher
│   ├── progress.ts        Streak / lesson-completion helpers
│   ├── grade.ts           Auto-graders (mcq / fill-blank / match)
│   ├── llm-grader.ts      Anthropic Haiku 4.5 grader for essays
│   ├── risk.ts            Risk-flag rules
│   └── sessions.ts        Sign-in tracking
├── middleware.ts          Role-based route gating
├── scripts/               One-shot CLI tools (ingest, seed, fix)
├── 5000_Word_Mastery_Program.docx     ← canonical curriculum
├── File1_Daily_Words_…docx … File10_Assessment_Tests_…docx
├── CLAUDE.md              Living plan + progress log (read this first if anything looks off)
├── README.md              You are here
└── .env.example           Template — copy to .env.local and fill in
```

The 11 source `.docx` files stay alongside the code on purpose: they're the canonical curriculum and the parsers read directly from them.

---

## Step 1 — Install Node.js (one-time)

The site needs **Node.js 18.18 or newer**.

1. Go to <https://nodejs.org> and download the **LTS** installer for your OS.
2. Run it with default options.
3. Open a terminal and confirm:
   ```bash
   node --version    # v18.x or v20.x or higher
   npm --version
   ```

---

## Step 2 — Install project dependencies (one-time)

In a terminal, navigate to this folder and run:

```bash
cd "/Users/durgesh/Desktop/Vocabulary"
npm install
```

This downloads the libraries listed in `package.json` into a `node_modules/` folder. Takes 1–3 minutes the first time. The folder is hundreds of MB but ignored by git.

---

## Step 3 — Create your Supabase project (one-time)

Supabase is the database and login provider. The free tier is enough for our scale (10–50 students).

1. Sign up at <https://supabase.com>.
2. **New project**:
   - Name: `vocabulary-mastery`
   - Database password: generate a strong one and save it in your password manager.
   - Region: closest to you (Mumbai/Singapore for India).
   - Plan: Free.
3. Wait ~2 minutes for it to spin up.
4. **Project Settings → API.** Copy three values:
   - **Project URL** (`https://abcdefghi.supabase.co`)
   - **anon public** key (long string starting with `eyJ…`)
   - **service_role** key (a *different* `eyJ…` string, badged "secret") — keep this private; it's like an admin password.

> **Watch out:** both keys start with `eyJ`. Mixing them up is the #1 cause of "row violates row-level security policy" errors. The loader script catches this with a pre-flight check, but double-check before pasting.

---

## Step 3.5 — Enable Google sign-in (one-time)

Students sign up via Google. This needs a Google Cloud OAuth client wired into Supabase.

1. **Google Cloud Console** → <https://console.cloud.google.com> → create a new project (or pick an existing one) → **APIs & Services → Credentials** → **Create credentials → OAuth client ID** → Application type **Web application**.
   - **Authorized JavaScript origins:** `http://localhost:3000` (and your Vercel URL once deployed).
   - **Authorized redirect URIs:** `https://<your-supabase-project>.supabase.co/auth/v1/callback` (find the exact URL on Supabase → Authentication → Providers → Google → "Callback URL (for OAuth)").
   - Copy the **Client ID** and **Client Secret**.
2. **Supabase Dashboard** → **Authentication → Providers → Google** → toggle **Enable** → paste the Client ID + Secret → **Save**.
3. **Supabase Dashboard** → **Authentication → URL Configuration** →
   - **Site URL:** `http://localhost:3000` (dev) or `https://your-project.vercel.app`.
   - **Redirect URLs allowlist:** add `http://localhost:3000/auth/callback` and the production equivalent.

This is the only Google-specific setup. The app already has the OAuth handler wired up.

---

## Step 4 — Wire Supabase into the project

```bash
cp .env.example .env.local
```

Open `.env.local` in any text editor and paste your three values:

```
NEXT_PUBLIC_SUPABASE_URL=https://abcdefghi.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ…
SUPABASE_SERVICE_ROLE_KEY=eyJ…
NEXT_PUBLIC_SITE_URL=http://localhost:3000

# Used by the LLM grader for sentence-production answers.
# Get one at https://console.anthropic.com → API Keys.
# Optional during initial setup; needed before students take phase comprehensives.
ANTHROPIC_API_KEY=
```

Save the file. `.env.local` is in `.gitignore` and never gets pushed to GitHub.

---

## Step 5 — Apply the database schema

In Supabase Dashboard → **SQL Editor → New query** → paste the entire contents of `db/schema.sql` → click **Run**. You should see "Success. No rows returned." That creates the 15 tables, the enums, indexes, the `auth.users → profiles` trigger, the row-level security policies, and seeds the 5 phases.

> **If you set up Supabase before May 2026:** apply all three May 2026 migrations in order:
> 1. `db/migrations/2026-05-add-student-grade-mobile.sql` — adds `students.grade` + `students.mobile`, widens the auth trigger to read Google's `name` metadata field.
> 2. `db/migrations/2026-05-add-attempt-tab-switches.sql` — adds `quiz_attempts.tab_switches` so proctored attempts can record tab-switch counts.
> 3. `db/migrations/2026-05-add-attempt-revealed.sql` — adds `quiz_attempts.revealed` so the answer-key review can be gated until the student is committed to their score.
>
> All three are idempotent — paste each into Supabase SQL Editor and Run.

> **To start fresh later** (only do this if you have no real students yet): scroll to the bottom of `db/schema.sql`, uncomment the "TO REBUILD CLEANLY" block, run it, then re-run the rest of the file. This wipes all student data.

---

## Step 6 — Load the 150-day curriculum

```bash
npm run db:load
```

Expected output:
```
Loading content into Supabase ...
  Read JSON: 150 days, 142 quizzes
Clearing existing curriculum tables ... done.
Loading 150 days ... 150 inserted.
Loading clusters + words ... 339 clusters, 3081 words.
Loading quizzes + questions ... 142 quizzes, 1398 questions.
```

If you ever edit the source `.docx` files and want to re-parse:
```bash
npm run ingest:all     # re-runs both parsers; rewrites the JSON
npm run db:load        # reloads into Supabase
```

There's also a one-shot fixup for 4 reading-comprehension answer keys that the parser couldn't recover from the source files (footer text bled in). Run once after `db:load`:

```bash
npm run fix:rc-keys
```

---

## Step 7 — Create your counsellor account

```bash
npm run seed:counsellor
```

You'll be prompted for your name, email, and a password (8+ chars, hidden as you type). The script creates your auth user with `role=counsellor` so middleware routes you to `/admin` when you sign in.

You only run this once. The script refuses to run a second time once a counsellor exists.

---

## Step 8 — Run the site locally

```bash
npm run dev
```

Open <http://localhost:3000> in your browser. Click **Sign in**, enter your counsellor credentials, and you should land on `/admin`. The Curriculum status panel at the bottom should show 150 days, 339 clusters, 3,081 words, 142 quizzes, 1,398 questions — all in green.

Stop the server with `Ctrl+C`.

---

## Step 9 — Add your first student

You have two ways to onboard a student:

**A) Tell the student to sign up via Google (preferred).** Send them the site URL. They click **Sign in** → **Continue with Google** → choose their account → fill a 3-field form (name pre-filled, grade dropdown, mobile) → land on Day 1. Within ~30 seconds they're a real student in your roster.

**B) Add them manually with email + password (fallback).** Use this for students who can't or don't want to use Google.

From the `/admin` page:

1. Scroll to **"Add a student"**.
2. Enter their full name, email, a temporary 8+ char password, start date, schedule mode. Optionally fill grade + mobile.
3. Click **Create student**. The form echoes the email + password back — copy them and share with the student over WhatsApp / email / in person.
4. Tell the student to go to your site, click Sign in, and use the email + password form (the right side of the sign-in card).

In both flows, the student lands on `/dashboard`, which shows today's lesson based on their start date and schedule mode.

**Branding.** The included `public/wgc-logo.svg` is a placeholder building+laurel mark in the brand maroon. To swap in your actual logo, drop a file at `public/wgc-logo.svg` (preferred for crispness) or `public/wgc-logo.png` and the header + footer will pick it up immediately.

---

## Step 10 — How the system flows day-to-day

### Counsellor (you)

- **`/admin`** — your home base. Shows the roster (Day, last sign-in, last test score, risk flags), the grading queue, and add-student form.
- **`/admin/students/[id]`** — drill-down per student. Set day overrides, switch schedule modes, mark risk flags resolved, reset passwords, view attempt history with section breakdowns, see struggle words, download CSV, generate a printable report.
- **`/admin/students/[id]/attempts/[attemptId]`** — open any past attempt to see every question with the student's answer, the correct answer, marks awarded, and any LLM/counsellor feedback. A "tab switches" badge at the top shows how many times the student left the tab during the test (green = clean, amber = 1-2, red = 3+).
- **`/admin/grading`** — queue of LLM-graded essay answers awaiting your confirmation. Accept the LLM score or override. Once you confirm, the student's `total_score` is finalized and reflected in their progress view.

### Student

- **`/dashboard`** — today's lesson (clusters, word tables, memory hooks, sample sentences) plus a CTA to take the quiz or test for that day. A "Yesterday's quiz" panel lets them re-practise the previous day's words.
- **`/dashboard/library`** — browse every day in the 150-day curriculum. Pagination + jump-to-day input + an expandable grid of all 150 days. Read-only; doesn't advance the student's schedule.
- **`/dashboard/progress`** — their stats: streak, words mastered, average scores by quiz kind, recent attempts. Each attempt row links to a per-question review showing what was right, wrong, and why.

### Quiz attempts and the answer-key gate

Daily quizzes allow up to **3 attempts** per quiz. Weekly tests, phase comprehensives, and the final mastery exam are **one-shot** (per the curriculum's tone) — once submitted, the student can't retake without your reset.

Critically, the answer key is **hidden** from the student until they're committed:

- After submitting a daily quiz, the result page shows the score and ✓/✗ per question — but **not** which option was correct. This stops elimination-attacks on retake #2 and #3.
- The student can either (a) keep retaking, or (b) click **Finish & reveal answers** on the inline result or attempt-review page. Revealing forfeits any remaining retakes.
- After the 3rd attempt (or after a reveal), the per-question review shows the full answer key, with green / red rings on each option and feedback for essay questions.

Tests (weekly / phase / final) are one-shot, so the review is unlocked immediately after submission.

Progress page averages use **the best attempt per quiz**, not all attempts — so a student who scores 4/5 then 3/5 on retake doesn't see their average drop. The counsellor drill-down still shows every attempt (audit trail).

If a student needs to retake a locked quiz (or a test), open `/admin/students/[id]/attempts/[attemptId]` and click **Reset (delete N attempts)**. That deletes every attempt for that quiz so the student can start fresh.

### Proctoring (anti-cheat on tests)

While a student is taking a quiz or test, switching tabs, minimising the browser, or losing focus is **detected** (Page Visibility API + window blur). Each event:

1. Pops up a full-screen "You left the test" overlay that pauses interaction until they click **Resume**.
2. Increments a counter that's posted with the submitted attempt.
3. Shows up on the counsellor's view of that attempt as a colour-coded badge (green / amber / red).

The counsellor sees the count on `/admin/students/[id]` (inline in the attempt history) and on the per-attempt review page. There's no auto-fail; the policy is *deterrence + audit log*.

Caveats worth knowing:
- The Page Visibility API does **not** fire when the student opens browser DevTools (the tab is still considered "visible"). Answer keys are not in the client bundle, so DevTools shows nothing useful anyway.
- iOS Safari fires visibility-loss aggressively (notification banners, control center). Weight tab-switch counts more heavily for desktop attempts than mobile.
- A student can close the tab outright; the browser shows its native "Leave site?" dialog but doesn't block the close. The submitted-attempt count is the audit trail.

### Risk flags (counsellor visibility, invisible to students)

| Flag | Trigger | Implication |
|---|---|---|
| `method_mismatch` | weekly test < 12/25 | Study method isn't landing |
| `overwhelmed` | 3 consecutive daily quizzes < 3/5 | Pace too fast |
| `cant_use` | phase comp Section D < 50% | Knows words, can't use them |
| `discipline_drop` | < 5/7 days for 2 weeks | Slipping on consistency *(rule defined, not yet wired in code)* |

Click **Mark resolved** after you've talked to the student. If the underlying issue persists, the flag will fire again on the next test submit.

### Schedule modes

- **Roll-forward** *(default)*: today's day = next unfinished one. Take a day off, no problem — student picks up where they left off.
- **Fixed-calendar**: today's day = days_since(start_date) + 1. Missed days appear as gaps and don't get made up. Best for cohort-style coaching.

### LLM grader

When a student submits a phase comprehensive, the sentence-production answers in Section D get queued (`graded_by='pending'`). On `/admin`, click **Run LLM grader** to batch-grade up to 20 at a time using Claude Haiku 4.5. Each answer comes back with a suggested score and feedback note. Open the **Grading queue** to accept the LLM's suggestion or override.

The grader rubric lives in `lib/llm-grader.ts` (the `RUBRIC` constant). Edit it freely if you want to change how the LLM grades — no code knowledge needed, it's plain English.

Cost on Haiku 4.5: roughly $0.001 per essay. A phase comp section D × 50 students ≈ $0.50 total.

---

## Step 11 — Push to GitHub and deploy to Vercel

When you're ready to put the site on the public internet so students can access it from anywhere:

1. Sign up at <https://github.com>. Create a **private** repo named `vocabulary-mastery` (no README, no .gitignore, no license).
2. From this folder:
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin git@github.com:<your-username>/vocabulary-mastery.git
   git push -u origin main
   ```
3. Sign up at <https://vercel.com> with your GitHub account. **Add New → Project** → pick the repo. Accept Next.js defaults.
4. Under **Environment Variables**, paste the same five values from your `.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SITE_URL`, `ANTHROPIC_API_KEY`). For `NEXT_PUBLIC_SITE_URL`, use your final URL — `https://your-project.vercel.app` initially, or a custom domain.
5. **Deploy**. After ~2 minutes, you have a live URL.

To attach a custom domain (e.g. `vocabulary.yourdomain.com`): Vercel project → **Settings → Domains** → add the domain → follow the DNS instructions Vercel gives you.

---

## Day-to-day commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the local server on http://localhost:3000 |
| `npm run build` | Builds the production bundle (Vercel runs this; useful to spot errors before pushing) |
| `npm run typecheck` | Fast TypeScript sanity check |
| `npm run lint` | Lints the code |
| `npm run db:load` | Reloads curriculum into Supabase (only re-run if you've edited the source files) |
| `npm run seed:counsellor` | One-time counsellor account setup |
| `npm run fix:rc-keys` | Repairs 4 reading-comp answer keys (one-time, after first `db:load`) |
| `npm run ingest:curriculum` / `ingest:assessments` / `ingest:all` | Re-parse the source `.docx` files |

---

## Where to look if something is wrong

- **`CLAUDE.md`** — the living plan. Always reflects current state and known limitations. Read this first.
- **Terminal** (where `npm run dev` is running) — server-side errors show up here. The LLM grader logs per-answer outcomes here too.
- **Browser console** (F12) — client-side JavaScript errors.
- **Supabase Dashboard** → **Logs** → API / Database / Auth — look here when actions silently fail.
- **Supabase Dashboard** → **Table Editor** — when you want to inspect a specific row directly. Useful for verifying that `lesson_views.completed=true` and `streaks` updated after a quiz submission.

---

## Hand-off to-do list (Phase 6 polish)

These items are not yet done; pick them up as you onboard real students:

- [ ] **Brand pass.** Decide on a real product name, two or three brand colours, and a logo. Update `tailwind.config.ts` (the `brand` and `brand-accent` palette tokens) and the page headers across `app/`. The site uses placeholder colours today.
- [ ] **Mobile QA.** Spend 15 minutes on iPhone Safari and Android Chrome going through: sign-in → land on dashboard → take a quiz → submit → check progress page. Layout is responsive but real-device testing always finds small issues.
- [ ] **Onboard the first real student.** End-to-end run with a real Indian inbox to confirm the password-share flow works for them.
- [ ] **(Optional) Custom domain.** Add it in Vercel → Settings → Domains.
- [ ] **(Optional) Re-introduce magic-link sign-in.** v1 deliberately uses email + password to dodge Gmail's link-prefetch invalidation. If you want passwordless sign-in later, the `token_hash` flow + an `/auth/confirm` route is the modern path; CLAUDE.md has notes.

---

## Roadmap status

- **Phase 0** — Scaffold ✅
- **Phase 1** — Curriculum ingestion ✅
- **Phase 2** — Auth + roles ✅ (magic-link removed in favour of email + password)
- **Phase 3** — Student lesson + daily quiz ✅
- **Phase 4** — Tests + LLM grader + progress + risk flags ✅
- **Phase 5** — Counsellor admin drill-down ✅
- **Phase 6** — Polish, deploy, onboard real students ← in progress

Full detail on every decision and limitation lives in `CLAUDE.md`.
