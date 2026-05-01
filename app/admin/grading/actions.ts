"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type AcceptResult = { ok: true } | { ok: false; error: string };

export async function finalizeAnswerAction(formData: FormData): Promise<AcceptResult> {
  const answerId = Number(formData.get("answer_id"));
  const finalScoreRaw = formData.get("final_score");
  if (!Number.isFinite(answerId)) {
    return { ok: false, error: "Bad answer id." };
  }

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (profile?.role !== "counsellor") {
    return { ok: false, error: "Counsellor only." };
  }

  const admin = createAdminClient();

  // Look up the answer to get its max marks + auto_score.
  const { data: ans } = await admin
    .from("quiz_answers")
    .select("id, attempt_id, auto_score, quiz_questions!inner(marks)")
    .eq("id", answerId)
    .single();
  if (!ans) return { ok: false, error: "Answer not found." };

  const maxMarks = (ans.quiz_questions as unknown as { marks: number }).marks;
  let finalScore: number;
  if (finalScoreRaw == null || finalScoreRaw === "") {
    // Accept the LLM score.
    finalScore = (ans.auto_score as number | null) ?? 0;
  } else {
    finalScore = Number(finalScoreRaw);
    if (!Number.isFinite(finalScore)) {
      return { ok: false, error: "Score must be a number." };
    }
    if (finalScore < 0 || finalScore > maxMarks) {
      return { ok: false, error: `Score must be between 0 and ${maxMarks}.` };
    }
  }

  await admin
    .from("quiz_answers")
    .update({
      final_score: finalScore,
      graded_by: "counsellor",
      graded_at: new Date().toISOString(),
    })
    .eq("id", answerId);

  // Recompute attempt total + status.
  const attemptId = ans.attempt_id as number;
  const { data: allAnswers } = await admin
    .from("quiz_answers")
    .select("auto_score, final_score, graded_by")
    .eq("attempt_id", attemptId);
  if (allAnswers) {
    let total = 0;
    let stillPending = false;
    let allCounsellor = true;
    for (const a of allAnswers) {
      if (a.graded_by === "pending") {
        stillPending = true;
        allCounsellor = false;
        continue;
      }
      if (a.graded_by === "llm") allCounsellor = false;
      total +=
        Number(((a.final_score ?? a.auto_score) as number | null) ?? 0) || 0;
    }
    const status =
      stillPending || !allCounsellor ? "partially_graded" : "graded";
    await admin
      .from("quiz_attempts")
      .update({ total_score: total, status })
      .eq("id", attemptId);
  }

  revalidatePath("/admin/grading");
  revalidatePath("/admin");
  return { ok: true };
}
