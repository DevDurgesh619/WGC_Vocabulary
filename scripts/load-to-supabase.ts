// =============================================================================
// scripts/load-to-supabase.ts
// =============================================================================
// Reads content/curriculum.json + content/assessments.json and writes the
// parsed curriculum into Supabase. Uses the service-role key, so this is a
// SERVER-SIDE script — never expose to the browser.
//
// Idempotent: deletes-and-reinserts curriculum content. Student data
// (lesson_views, quiz_attempts, etc.) is never touched here.
//
// Run with:
//   npm run db:load
//
// Required env (in .env.local):
//   NEXT_PUBLIC_SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
// =============================================================================

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import {
  CurriculumSchema,
  AssessmentsSchema,
  type Curriculum,
  type Assessments,
  type Day,
  type Quiz,
} from "@/lib/content/schema";

loadEnv({ path: resolve(process.cwd(), ".env.local") });

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error(
    "Missing env vars. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.",
  );
  process.exit(1);
}

// Sanity check the key role. Supabase keys are JWTs whose middle segment
// base64-encodes a JSON payload containing { role: "anon" | "service_role" }.
// We decode it and warn loudly if the user has pasted the anon key into the
// service-role slot — that's the #1 cause of "new row violates row-level
// security policy" errors during db:load.
try {
  const payload = JSON.parse(
    Buffer.from(SERVICE_KEY.split(".")[1], "base64").toString("utf8"),
  );
  if (payload.role !== "service_role") {
    console.error(
      `\nERROR: SUPABASE_SERVICE_ROLE_KEY has role="${payload.role}", expected "service_role".`,
    );
    console.error(
      "You probably pasted the anon key into the service_role slot in .env.local.\n",
    );
    console.error(
      "Fix: open Supabase Dashboard → Project Settings → API → Project API keys.",
    );
    console.error(
      'Reveal the "service_role" key (it has a "secret" badge), copy it,',
    );
    console.error(
      "and replace SUPABASE_SERVICE_ROLE_KEY in .env.local with that value.",
    );
    process.exit(1);
  }
} catch {
  // If decoding fails, fall through; createClient will surface a clearer error.
}

const sb = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function loadJson<T>(path: string, schema: { parse: (x: unknown) => T }): Promise<T> {
  const buf = await readFile(resolve(process.cwd(), path), "utf8");
  return schema.parse(JSON.parse(buf));
}

// ---- helpers ---------------------------------------------------------------

async function ensureClean() {
  // Wipe curriculum + assessment content — student data is unrelated and untouched.
  // Order matters because of FKs.
  process.stdout.write("Clearing existing curriculum tables ... ");
  for (const tbl of [
    "quiz_questions",
    "quizzes",
    "words",
    "clusters",
    "days",
  ]) {
    const { error } = await sb.from(tbl).delete().not("id", "is", null);
    if (error) throw new Error(`delete ${tbl}: ${error.message}`);
  }
  process.stdout.write("done.\n");
}

async function loadDays(curriculum: Curriculum): Promise<Map<number, number>> {
  // Insert days; build a map day_number -> id.
  const rows = curriculum.days.map((d) => ({
    day_number: d.day_number,
    phase_id: d.phase_number,
    theme: d.theme,
    kind: d.kind,
    intro_text: d.intro_text,
    instructions: d.instructions,
    word_count: d.word_count,
  }));
  const { data, error } = await sb
    .from("days")
    .insert(rows)
    .select("id, day_number");
  if (error) throw new Error(`insert days: ${error.message}`);
  const map = new Map<number, number>();
  for (const r of data!) map.set(r.day_number, r.id);
  return map;
}

async function loadClustersAndWords(
  curriculum: Curriculum,
  dayIdByNumber: Map<number, number>,
) {
  // Build cluster rows + capture words per cluster.
  type ClusterRow = {
    day_id: number;
    code: string;
    label: string;
    is_contrast: boolean;
    display_order: number;
    memory_hook: string | null;
    sample_sentence: string | null;
  };
  const clusterRows: ClusterRow[] = [];
  const wordPlans: { day: number; clusterIdx: number; words: Day["clusters"][number]["words"] }[] = [];

  for (const day of curriculum.days) {
    const dayId = dayIdByNumber.get(day.day_number)!;
    day.clusters.forEach((c, i) => {
      clusterRows.push({
        day_id: dayId,
        code: c.code,
        label: c.label,
        is_contrast: c.is_contrast,
        display_order: i,
        memory_hook: c.memory_hook,
        sample_sentence: c.sample_sentence,
      });
      wordPlans.push({ day: day.day_number, clusterIdx: i, words: c.words });
    });
  }

  // Insert in chunks to keep payloads small.
  const insertedClusters: { id: number; day_id: number; code: string }[] = [];
  for (const chunk of chunked(clusterRows, 500)) {
    const { data, error } = await sb
      .from("clusters")
      .insert(chunk)
      .select("id, day_id, code");
    if (error) throw new Error(`insert clusters: ${error.message}`);
    insertedClusters.push(...(data ?? []));
  }

  // Build (day_id, code) -> cluster id map
  const clusterIdByKey = new Map<string, number>();
  for (const c of insertedClusters) {
    clusterIdByKey.set(`${c.day_id}|${c.code}`, c.id);
  }

  // Insert words
  const wordRows: {
    cluster_id: number;
    word: string;
    pos: string | null;
    origin: string | null;
    meaning: string;
    display_order: number;
  }[] = [];
  for (const plan of wordPlans) {
    const dayId = dayIdByNumber.get(plan.day)!;
    const cluster = curriculum.days.find((d) => d.day_number === plan.day)!
      .clusters[plan.clusterIdx];
    const cid = clusterIdByKey.get(`${dayId}|${cluster.code}`);
    if (!cid) continue;
    plan.words.forEach((w, i) => {
      wordRows.push({
        cluster_id: cid,
        word: w.word,
        pos: w.pos,
        origin: w.origin,
        meaning: w.meaning,
        display_order: i,
      });
    });
  }
  for (const chunk of chunked(wordRows, 1000)) {
    const { error } = await sb.from("words").insert(chunk);
    if (error) throw new Error(`insert words: ${error.message}`);
  }
  return { clusters: insertedClusters.length, words: wordRows.length };
}

async function loadQuizzesAndQuestions(
  assessments: Assessments,
  dayIdByNumber: Map<number, number>,
) {
  type QuizRow = {
    day_id: number;
    kind: Quiz["kind"];
    title: string;
    total_marks: number;
    time_limit_minutes: number | null;
    pass_mark: number | null;
  };
  const quizRows: QuizRow[] = [];
  const quizPlanIdx: { quiz: Quiz }[] = [];

  for (const q of assessments.quizzes) {
    const dayId = dayIdByNumber.get(q.for_day_number);
    if (!dayId) {
      console.warn(`  skipping quiz for day ${q.for_day_number} (no day row)`);
      continue;
    }
    quizRows.push({
      day_id: dayId,
      kind: q.kind,
      title: q.title,
      total_marks: q.total_marks,
      time_limit_minutes: q.time_limit_minutes,
      pass_mark: q.pass_mark,
    });
    quizPlanIdx.push({ quiz: q });
  }

  // Some days may have multiple weekly tests historically. Schema enforces
  // UNIQUE (day_id, kind), so deduplicate by (day, kind) keeping the LAST
  // occurrence (most recent in source-file order).
  const dedup = new Map<string, number>(); // key -> latest plan idx
  quizRows.forEach((row, idx) => {
    dedup.set(`${row.day_id}|${row.kind}`, idx);
  });
  const finalQuizRows: QuizRow[] = [];
  const finalPlans: typeof quizPlanIdx = [];
  for (const idx of dedup.values()) {
    finalQuizRows.push(quizRows[idx]);
    finalPlans.push(quizPlanIdx[idx]);
  }

  const insertedQuizzes: { id: number; day_id: number; kind: string }[] = [];
  for (const chunk of chunked(finalQuizRows, 200)) {
    const { data, error } = await sb
      .from("quizzes")
      .insert(chunk)
      .select("id, day_id, kind");
    if (error) throw new Error(`insert quizzes: ${error.message}`);
    insertedQuizzes.push(...(data ?? []));
  }

  // Map (day_id, kind) -> quiz_id
  const quizIdBy = new Map<string, number>();
  for (const q of insertedQuizzes) {
    quizIdBy.set(`${q.day_id}|${q.kind}`, q.id);
  }

  // Build question rows
  const qRows: {
    quiz_id: number;
    section: string | null;
    question_kind: string;
    prompt: string;
    marks: number;
    display_order: number;
    payload: unknown;
    answer_key: unknown;
    passage_text: string | null;
  }[] = [];
  for (let i = 0; i < finalPlans.length; i++) {
    const quiz = finalPlans[i].quiz;
    const dayId = dayIdByNumber.get(quiz.for_day_number)!;
    const quizId = quizIdBy.get(`${dayId}|${quiz.kind}`);
    if (!quizId) continue;
    quiz.questions.forEach((qq, j) => {
      qRows.push({
        quiz_id: quizId,
        section: qq.section,
        question_kind: qq.question_kind,
        prompt: qq.prompt,
        marks: qq.marks,
        display_order: j,
        payload: qq.payload,
        answer_key: qq.answer_key,
        passage_text: qq.passage_text,
      });
    });
  }
  for (const chunk of chunked(qRows, 500)) {
    const { error } = await sb.from("quiz_questions").insert(chunk);
    if (error) throw new Error(`insert quiz_questions: ${error.message}`);
  }
  return { quizzes: finalQuizRows.length, questions: qRows.length };
}

function* chunked<T>(arr: T[], size: number): Generator<T[]> {
  for (let i = 0; i < arr.length; i += size) yield arr.slice(i, i + size);
}

// ---- main ------------------------------------------------------------------

async function main() {
  console.log("Loading content into Supabase ...");
  const curriculum = await loadJson("content/curriculum.json", CurriculumSchema);
  const assessments = await loadJson("content/assessments.json", AssessmentsSchema);
  console.log(
    `  Read JSON: ${curriculum.days.length} days, ${assessments.quizzes.length} quizzes`,
  );

  await ensureClean();

  process.stdout.write("Loading 150 days ... ");
  const dayIdByNumber = await loadDays(curriculum);
  process.stdout.write(`${dayIdByNumber.size} inserted.\n`);

  process.stdout.write("Loading clusters + words ... ");
  const { clusters, words } = await loadClustersAndWords(curriculum, dayIdByNumber);
  process.stdout.write(`${clusters} clusters, ${words} words.\n`);

  process.stdout.write("Loading quizzes + questions ... ");
  const { quizzes, questions } = await loadQuizzesAndQuestions(
    assessments,
    dayIdByNumber,
  );
  process.stdout.write(`${quizzes} quizzes, ${questions} questions.\n`);

  console.log("");
  console.log("Done. Spot-check with:");
  console.log("  SELECT day_number, theme FROM days WHERE day_number = 5;");
  console.log("  SELECT count(*) FROM words;");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
