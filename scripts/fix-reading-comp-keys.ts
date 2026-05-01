// =============================================================================
// scripts/fix-reading-comp-keys.ts
// =============================================================================
// One-shot repair for 4 reading_comp_mcq questions whose answer_keys were
// corrupted by parser footer-bleed (CLAUDE.md R7-adjacent). Confirmed against
// the source .docx files — all four answers are "b".
//
// What this does:
//   1. Patch content/assessments.json so db:load picks up the fix on rebuild.
//   2. Update the 4 affected quiz_questions rows in Supabase.
//   3. Re-grade any quiz_answers rows currently stuck in 'pending' for those
//      questions: score 1 if student selected 'b', else 0; graded_by='auto'.
//      Recomputes the parent quiz_attempts.total_score.
//
// Run with:
//   npm run fix:rc-keys
// =============================================================================

import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { createClient } from "@supabase/supabase-js";

loadEnv({ path: resolve(process.cwd(), ".env.local") });

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error(
    "Missing env. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.",
  );
  process.exit(1);
}

// JWT pre-flight: refuse to run with the anon key.
try {
  const payload = JSON.parse(
    Buffer.from(SERVICE_KEY.split(".")[1], "base64").toString("utf8"),
  );
  if (payload.role !== "service_role") {
    console.error(
      `\nERROR: SUPABASE_SERVICE_ROLE_KEY has role="${payload.role}", expected "service_role".\n`,
    );
    process.exit(1);
  }
} catch {
  /* fall through */
}

const sb = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// The four target prompts. Matched on substring + day_number (via the quiz
// they belong to) so we don't accidentally update any other row.
const FIXES: Array<{ for_day: number; promptIncludes: string; correct: "b" }> = [
  { for_day: 30, promptIncludes: "'sanctimonious' in the passage", correct: "b" },
  { for_day: 60, promptIncludes: "'his pious manner deceived everyone'", correct: "b" },
  { for_day: 90, promptIncludes: "'odyssey of learning'", correct: "b" },
  { for_day: 120, promptIncludes: "What had the fugitive done before fleeing", correct: "b" },
];

async function main() {
  // ---------- 1. Patch content/assessments.json ----------
  const path = resolve(process.cwd(), "content/assessments.json");
  const raw = await readFile(path, "utf8");
  const json = JSON.parse(raw) as {
    quizzes: Array<{
      for_day_number: number;
      kind: string;
      questions: Array<{
        question_kind: string;
        prompt: string;
        answer_key: unknown;
      }>;
    }>;
  };

  let jsonPatches = 0;
  for (const fix of FIXES) {
    const quiz = json.quizzes.find(
      (q) => q.for_day_number === fix.for_day && q.kind !== "daily",
    );
    if (!quiz) continue;
    for (const q of quiz.questions) {
      if (
        q.question_kind === "reading_comp_mcq" &&
        q.prompt.includes(fix.promptIncludes)
      ) {
        if (q.answer_key !== fix.correct) {
          q.answer_key = fix.correct;
          jsonPatches++;
        }
      }
    }
  }
  await writeFile(path, JSON.stringify(json, null, 2) + "\n", "utf8");
  console.log(`Patched ${jsonPatches} entries in content/assessments.json.`);

  // ---------- 2. Update quiz_questions rows in Supabase ----------
  const fixedQuestionIds: number[] = [];
  for (const fix of FIXES) {
    // Find the day_id for this for_day_number.
    const { data: day } = await sb
      .from("days")
      .select("id")
      .eq("day_number", fix.for_day)
      .single();
    if (!day) {
      console.warn(`Day ${fix.for_day} not found in DB; skipping.`);
      continue;
    }
    const { data: quiz } = await sb
      .from("quizzes")
      .select("id")
      .eq("day_id", day.id)
      .neq("kind", "daily")
      .maybeSingle();
    if (!quiz) {
      console.warn(`No non-daily quiz for day ${fix.for_day}; skipping.`);
      continue;
    }
    const { data: candidates } = await sb
      .from("quiz_questions")
      .select("id, prompt, answer_key")
      .eq("quiz_id", quiz.id)
      .eq("question_kind", "reading_comp_mcq");
    const target = (candidates ?? []).find((c) =>
      String(c.prompt).includes(fix.promptIncludes),
    );
    if (!target) {
      console.warn(
        `Day ${fix.for_day}: couldn't match prompt "${fix.promptIncludes}"; skipping.`,
      );
      continue;
    }
    const { error } = await sb
      .from("quiz_questions")
      .update({ answer_key: fix.correct })
      .eq("id", target.id);
    if (error) {
      console.error(`Failed to update q ${target.id}: ${error.message}`);
      continue;
    }
    fixedQuestionIds.push(target.id as number);
    console.log(`  Day ${fix.for_day} → quiz_questions.${target.id} = "${fix.correct}"`);
  }

  if (fixedQuestionIds.length === 0) {
    console.log("No DB rows updated. Done.");
    return;
  }

  // ---------- 3. Re-grade stuck quiz_answers ----------
  const { data: stuck } = await sb
    .from("quiz_answers")
    .select("id, attempt_id, response, question_id")
    .eq("graded_by", "pending")
    .in("question_id", fixedQuestionIds);

  if (!stuck || stuck.length === 0) {
    console.log("No pending quiz_answers to re-grade.");
    return;
  }
  console.log(`Re-grading ${stuck.length} stuck answer(s)...`);

  const touchedAttemptIds = new Set<number>();
  const nowIso = new Date().toISOString();
  for (const a of stuck) {
    const fix = FIXES.find((f) =>
      // Map back via question_id → we need the correct answer; safest: re-read it.
      true,
    );
    void fix;
    // Read the now-correct answer key from DB.
    const { data: q } = await sb
      .from("quiz_questions")
      .select("answer_key, marks")
      .eq("id", a.question_id)
      .single();
    if (!q) continue;
    const correctKey = String(q.answer_key ?? "").toLowerCase();
    const selected = String(
      (a.response as { selected?: unknown })?.selected ?? "",
    ).toLowerCase();
    const score = selected && selected === correctKey ? (q.marks as number) : 0;
    await sb
      .from("quiz_answers")
      .update({
        auto_score: score,
        final_score: score,
        graded_by: "auto",
        graded_at: nowIso,
      })
      .eq("id", a.id);
    touchedAttemptIds.add(a.attempt_id as number);
    console.log(
      `  answer ${a.id}: selected="${selected}" correct="${correctKey}" → ${score}`,
    );
  }

  // Recompute attempt totals + status.
  for (const attemptId of touchedAttemptIds) {
    const { data: rows } = await sb
      .from("quiz_answers")
      .select("auto_score, final_score, graded_by")
      .eq("attempt_id", attemptId);
    if (!rows) continue;
    let total = 0;
    let stillPending = false;
    let allCounsellor = true;
    for (const r of rows) {
      if (r.graded_by === "pending") {
        stillPending = true;
        allCounsellor = false;
        continue;
      }
      if (r.graded_by !== "counsellor") allCounsellor = false;
      total += Number((r.final_score ?? r.auto_score) as number | null) || 0;
    }
    const status =
      stillPending || !allCounsellor ? "partially_graded" : "graded";
    await sb
      .from("quiz_attempts")
      .update({ total_score: total, status })
      .eq("id", attemptId);
  }
  console.log(`Recomputed totals on ${touchedAttemptIds.size} attempt(s). Done.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
