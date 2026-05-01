import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Recomputes a student's risk flags. Called after every quiz/test submit.
 * Idempotent — inserts a new flag only if no open (resolved_at IS NULL) flag
 * of the same kind already exists.
 *
 * Rules (from CLAUDE.md §2.2):
 *   - overwhelmed:      daily quiz < 3/5 for 3 consecutive completed days
 *   - method_mismatch:  any weekly test < 12/25
 *   - cant_use:         sentence-production section avg < 50% on a phase comp
 *   - discipline_drop:  computed elsewhere (needs daily date stream); skipped here
 */
export async function computeRiskFlags(
  admin: SupabaseClient,
  studentId: string,
): Promise<void> {
  await Promise.all([
    flagOverwhelmed(admin, studentId),
    flagMethodMismatch(admin, studentId),
    flagCantUse(admin, studentId),
  ]);
}

async function flagOverwhelmed(admin: SupabaseClient, studentId: string) {
  const { data: rows } = await admin
    .from("quiz_attempts")
    .select("total_score, max_score, submitted_at, quizzes!inner(kind)")
    .eq("student_id", studentId)
    .eq("quizzes.kind", "daily")
    .order("submitted_at", { ascending: false })
    .limit(3);
  if (!rows || rows.length < 3) return;

  const allLow = rows.every((r) => {
    const score = (r.total_score as number | null) ?? 0;
    return score < 3;
  });
  if (allLow) await openFlag(admin, studentId, "overwhelmed");
}

async function flagMethodMismatch(admin: SupabaseClient, studentId: string) {
  const { data: rows } = await admin
    .from("quiz_attempts")
    .select("total_score, max_score, quizzes!inner(kind)")
    .eq("student_id", studentId)
    .eq("quizzes.kind", "weekly")
    .order("submitted_at", { ascending: false })
    .limit(1);
  if (!rows || rows.length === 0) return;

  const score = (rows[0].total_score as number | null) ?? 0;
  if (score < 12) await openFlag(admin, studentId, "method_mismatch");
}

async function flagCantUse(admin: SupabaseClient, studentId: string) {
  // Pull latest phase-comp attempt's section breakdown via quiz_answers.
  const { data: attempts } = await admin
    .from("quiz_attempts")
    .select("id, quizzes!inner(kind)")
    .eq("student_id", studentId)
    .eq("quizzes.kind", "phase")
    .order("submitted_at", { ascending: false })
    .limit(1);
  if (!attempts || attempts.length === 0) return;
  const attemptId = attempts[0].id as number;

  const { data: answers } = await admin
    .from("quiz_answers")
    .select("final_score, auto_score, quiz_questions!inner(question_kind, marks)")
    .eq("attempt_id", attemptId);
  if (!answers) return;

  const prod = answers.filter(
    (a) =>
      (a.quiz_questions as unknown as { question_kind: string }).question_kind ===
      "sentence_production",
  );
  if (prod.length === 0) return;

  let earned = 0;
  let max = 0;
  for (const a of prod) {
    const marks = (a.quiz_questions as unknown as { marks: number }).marks;
    max += marks;
    earned += (a.final_score as number | null) ?? (a.auto_score as number | null) ?? 0;
  }
  if (max === 0) return;
  if (earned / max < 0.5) await openFlag(admin, studentId, "cant_use");
}

async function openFlag(
  admin: SupabaseClient,
  studentId: string,
  kind: "overwhelmed" | "method_mismatch" | "cant_use" | "discipline_drop",
) {
  const { data: open } = await admin
    .from("risk_flags")
    .select("id")
    .eq("student_id", studentId)
    .eq("kind", kind)
    .is("resolved_at", null)
    .maybeSingle();
  if (open) return;
  await admin.from("risk_flags").insert({ student_id: studentId, kind });
}
