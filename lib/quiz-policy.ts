import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Per-quiz attempt limits. Daily quizzes are practice — small allowance.
 * Tests (weekly / phase / final) are one-shot per CLAUDE.md decision Q4;
 * counsellor can reset from `/admin/students/{id}/attempts/{id}`.
 */
export const MAX_ATTEMPTS: Record<string, number> = {
  daily: 3,
  weekly: 1,
  phase: 1,
  final: 1,
};

export function maxAttemptsFor(kind: string): number {
  return MAX_ATTEMPTS[kind] ?? 1;
}

export type AttemptRow = {
  id: number;
  total_score: number | null;
  max_score: number;
  status: string;
  attempt_number: number;
  submitted_at: string | null;
  revealed: boolean;
};

export type QuizState = {
  kind: string;
  max_attempts: number;
  attempts: AttemptRow[]; // newest first
  attempts_used: number;
  attempts_remaining: number;
  locked: boolean; // answer-key review is allowed
  best_attempt: AttemptRow | null;
  best_score: number | null;
};

/**
 * Computes the per-(student, quiz) policy state. Used by:
 *   - submit actions, to refuse over-limit submits.
 *   - dashboard CTA, to render "Retake (N left)" / "Locked".
 *   - attempt-review page, to gate the answer key.
 */
export async function getQuizState(
  supabase: SupabaseClient,
  studentId: string,
  quizId: number,
  kind: string,
): Promise<QuizState> {
  const max = maxAttemptsFor(kind);

  const { data } = await supabase
    .from("quiz_attempts")
    .select(
      "id, total_score, max_score, status, attempt_number, submitted_at, revealed",
    )
    .eq("student_id", studentId)
    .eq("quiz_id", quizId)
    .order("attempt_number", { ascending: false });

  const attempts = (data ?? []) as AttemptRow[];
  const used = attempts.length;
  const remaining = Math.max(0, max - used);
  const anyRevealed = attempts.some((a) => a.revealed);
  const locked = used >= max || anyRevealed;

  let best: AttemptRow | null = null;
  for (const a of attempts) {
    if (a.total_score == null) continue;
    if (best == null || (a.total_score as number) > (best.total_score ?? -1)) {
      best = a;
    }
  }

  return {
    kind,
    max_attempts: max,
    attempts,
    attempts_used: used,
    attempts_remaining: remaining,
    locked,
    best_attempt: best,
    best_score: best?.total_score ?? null,
  };
}
