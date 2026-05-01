import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { gradeAnswer } from "@/lib/llm-grader";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BATCH_SIZE = 20;

/**
 * Grades up to BATCH_SIZE pending sentence_production / word_pair answers.
 * Counsellor-only — verified via the SSR client. Updates auto_score, auto_feedback,
 * graded_by='llm'. Recomputes attempt status (graded vs partially_graded) when
 * an attempt's pending count drops to zero.
 */
export async function POST() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (profile?.role !== "counsellor") {
    return NextResponse.json(
      { error: "Counsellor only" },
      { status: 403 },
    );
  }

  const admin = createAdminClient();

  // Diagnostic: how many pending answers exist, broken down by question kind?
  const { data: allPending } = await admin
    .from("quiz_answers")
    .select("id, quiz_questions!inner(question_kind)")
    .eq("graded_by", "pending");
  const pendingByKind = new Map<string, number>();
  for (const row of allPending ?? []) {
    const k =
      (row.quiz_questions as unknown as { question_kind: string })
        .question_kind ?? "unknown";
    pendingByKind.set(k, (pendingByKind.get(k) ?? 0) + 1);
  }
  console.log(
    "[grader] pending answers by kind:",
    Object.fromEntries(pendingByKind),
  );

  // Pull a batch of pending answers along with the question metadata.
  const { data: pending, error } = await admin
    .from("quiz_answers")
    .select(
      "id, attempt_id, response, quiz_questions!inner(question_kind, prompt, marks)",
    )
    .eq("graded_by", "pending")
    .in("quiz_questions.question_kind", ["sentence_production", "word_pair"])
    .limit(BATCH_SIZE);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!pending || pending.length === 0) {
    return NextResponse.json({ ok: true, graded: 0, remaining: 0 });
  }

  let graded = 0;
  let failed = 0;
  const touchedAttemptIds = new Set<number>();

  for (const row of pending) {
    const q = row.quiz_questions as unknown as {
      question_kind: "sentence_production" | "word_pair";
      prompt: string;
      marks: number;
    };
    const studentText = String(
      (row.response as { text?: unknown })?.text ?? "",
    );
    if (!studentText.trim()) {
      // Empty answer — score 0 without calling the LLM.
      await admin
        .from("quiz_answers")
        .update({
          auto_score: 0,
          auto_feedback: "No answer submitted.",
          final_score: null,
          graded_by: "llm",
          graded_at: new Date().toISOString(),
        })
        .eq("id", row.id);
      graded++;
      touchedAttemptIds.add(row.attempt_id as number);
      continue;
    }

    try {
      const result = await gradeAnswer({
        kind: q.question_kind,
        prompt: q.prompt,
        studentResponse: studentText,
        maxMarks: q.marks,
      });
      await admin
        .from("quiz_answers")
        .update({
          auto_score: result.score,
          auto_feedback: result.feedback,
          // final_score stays null until the counsellor accepts/overrides.
          final_score: null,
          graded_by: "llm",
          graded_at: new Date().toISOString(),
        })
        .eq("id", row.id);
      graded++;
      touchedAttemptIds.add(row.attempt_id as number);
    } catch (err) {
      failed++;
      console.error(`Grader failed for answer ${row.id}:`, err);
    }
  }

  // For each affected attempt, if no answers remain pending, leave status as
  // partially_graded — counsellor still needs to confirm. We only flip to
  // 'graded' once final_score is set on every answer (handled in the queue).
  // Refresh total_score = sum(final_score where set, else auto_score for
  // auto-graded rows). We update total_score when LLM provides a score so
  // students see a tentative total in their progress view.
  for (const attemptId of touchedAttemptIds) {
    const { data: answers } = await admin
      .from("quiz_answers")
      .select("auto_score, final_score, graded_by")
      .eq("attempt_id", attemptId);
    if (!answers) continue;
    let total = 0;
    let stillPending = false;
    for (const a of answers) {
      if (a.graded_by === "pending") {
        stillPending = true;
        continue;
      }
      const score =
        ((a.final_score ?? a.auto_score) as number | null | undefined) ?? 0;
      total += Number(score);
    }
    await admin
      .from("quiz_attempts")
      .update({
        total_score: total,
        status: stillPending ? "partially_graded" : "partially_graded",
      })
      .eq("id", attemptId);
  }

  return NextResponse.json({ ok: true, graded, failed, batch: pending.length });
}
