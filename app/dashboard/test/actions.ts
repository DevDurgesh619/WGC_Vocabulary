"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { markLessonComplete } from "@/lib/progress";
import {
  gradeMcq,
  gradeReadingCompMcq,
  gradeFillBlank,
  gradeMatch,
  queueForLlm,
} from "@/lib/grade";
import { computeRiskFlags } from "@/lib/risk";
import { getQuizState } from "@/lib/quiz-policy";

export type TestSubmitResult =
  | {
      ok: true;
      auto_score: number;
      max_score: number;
      pending_count: number;
      section_breakdown: {
        name: string;
        auto_score: number;
        max_score: number;
        pending_count: number;
      }[];
    }
  | { ok: false; error: string };

export async function submitTestAction(
  formData: FormData,
): Promise<TestSubmitResult> {
  const quizId = Number(formData.get("quiz_id"));
  const dayId = Number(formData.get("day_id"));
  const tabSwitchesRaw = Number(formData.get("tab_switches"));
  const tabSwitches = Number.isFinite(tabSwitchesRaw) && tabSwitchesRaw >= 0
    ? Math.min(Math.floor(tabSwitchesRaw), 9999)
    : 0;
  if (!Number.isFinite(quizId) || !Number.isFinite(dayId)) {
    return { ok: false, error: "Bad quiz or day id." };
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
  if (profile?.role !== "student") {
    return { ok: false, error: "Only students can take tests." };
  }

  const { data: studentRow } = await supabase
    .from("students")
    .select("status")
    .eq("user_id", user.id)
    .single();
  if (studentRow?.status === "paused") {
    return { ok: false, error: "Your account is paused. Contact your counsellor." };
  }
  if (studentRow?.status === "completed") {
    return { ok: false, error: "You've completed the program. New attempts are disabled." };
  }

  const admin = createAdminClient();

  // Tests are one-shot per CLAUDE.md Q4. Counsellor can reset from admin.
  const { data: quizMeta } = await admin
    .from("quizzes")
    .select("kind")
    .eq("id", quizId)
    .maybeSingle();
  const quizKind = (quizMeta?.kind as string) ?? "weekly";
  const state = await getQuizState(admin, user.id, quizId, quizKind);
  if (state.locked) {
    return {
      ok: false,
      error: `You've already taken this test (one-shot). Ask your counsellor to reset it if needed.`,
    };
  }

  const { data: questions, error: qErr } = await admin
    .from("quiz_questions")
    .select("id, section, question_kind, marks, payload, answer_key, display_order")
    .eq("quiz_id", quizId)
    .order("display_order", { ascending: true });
  if (qErr || !questions || questions.length === 0) {
    return { ok: false, error: `Question lookup failed: ${qErr?.message}` };
  }

  const nowIso = new Date().toISOString();

  // Grade per question.
  type Row = {
    question_id: number;
    section: string;
    marks: number;
    auto_score: number;
    pending: boolean;
    response: Record<string, unknown>;
  };
  const rows: Row[] = [];
  for (const q of questions) {
    const kind = q.question_kind as string;
    const id = q.id as number;
    const marks = q.marks as number;
    const section = (q.section as string) || "—";
    let outcome;

    if (kind === "mcq") {
      const selected = String(formData.get(`q_${id}`) ?? "");
      outcome = gradeMcq(selected, q.answer_key, marks);
    } else if (kind === "reading_comp_mcq") {
      const selected = String(formData.get(`q_${id}`) ?? "");
      outcome = gradeReadingCompMcq(selected, q.answer_key, marks);
    } else if (kind === "fill_blank") {
      const text = String(formData.get(`q_${id}`) ?? "");
      outcome = gradeFillBlank(text, q.answer_key, marks);
    } else if (kind === "match") {
      const pairs =
        ((q.payload as { pairs?: unknown[] }).pairs as unknown[] | undefined) ?? [];
      const submitted: string[] = [];
      for (let i = 0; i < pairs.length; i++) {
        submitted.push(String(formData.get(`q_${id}__${i}`) ?? ""));
      }
      outcome = gradeMatch(submitted, q.answer_key, marks);
    } else if (kind === "sentence_production" || kind === "word_pair") {
      const text = String(formData.get(`q_${id}`) ?? "");
      outcome = queueForLlm(text);
    } else {
      // Unknown kind: store response, leave pending.
      outcome = queueForLlm(String(formData.get(`q_${id}`) ?? ""));
    }

    rows.push({
      question_id: id,
      section,
      marks,
      auto_score: outcome.auto_score,
      pending: outcome.pending,
      response: outcome.response,
    });
  }

  const totalAuto = rows.reduce((s, r) => s + (r.pending ? 0 : r.auto_score), 0);
  const totalMax = rows.reduce((s, r) => s + r.marks, 0);
  const pendingCount = rows.filter((r) => r.pending).length;

  // attempt_number.
  const { data: prev } = await admin
    .from("quiz_attempts")
    .select("attempt_number")
    .eq("student_id", user.id)
    .eq("quiz_id", quizId)
    .order("attempt_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  const attemptNumber = (prev?.attempt_number ?? 0) + 1;

  const status = pendingCount > 0 ? "partially_graded" : "graded";

  const { data: attempt, error: attErr } = await admin
    .from("quiz_attempts")
    .insert({
      student_id: user.id,
      quiz_id: quizId,
      started_at: nowIso,
      submitted_at: nowIso,
      total_score: totalAuto,
      max_score: totalMax,
      status,
      attempt_number: attemptNumber,
      tab_switches: tabSwitches,
    })
    .select("id")
    .single();
  if (attErr || !attempt) {
    return { ok: false, error: `Attempt insert failed: ${attErr?.message}` };
  }

  const answerInserts = rows.map((r) => ({
    attempt_id: attempt.id as number,
    question_id: r.question_id,
    response: r.response,
    auto_score: r.pending ? null : r.auto_score,
    final_score: r.pending ? null : r.auto_score,
    graded_by: r.pending ? "pending" : "auto",
    graded_at: r.pending ? null : nowIso,
  }));
  const { error: ansErr } = await admin.from("quiz_answers").insert(answerInserts);
  if (ansErr) {
    return { ok: false, error: `Answers insert failed: ${ansErr.message}` };
  }

  // Mark lesson complete + streak.
  try {
    await markLessonComplete(admin, user.id, dayId);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }

  // Risk flags — best effort.
  try {
    await computeRiskFlags(admin, user.id);
  } catch {
    // ignore
  }

  // Section breakdown.
  const secMap = new Map<
    string,
    { auto_score: number; max_score: number; pending_count: number }
  >();
  for (const r of rows) {
    const cur = secMap.get(r.section) ?? {
      auto_score: 0,
      max_score: 0,
      pending_count: 0,
    };
    cur.max_score += r.marks;
    if (r.pending) cur.pending_count += 1;
    else cur.auto_score += r.auto_score;
    secMap.set(r.section, cur);
  }
  const section_breakdown = [...secMap.entries()].map(([name, v]) => ({
    name,
    ...v,
  }));

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/progress");

  return {
    ok: true,
    auto_score: round2(totalAuto),
    max_score: totalMax,
    pending_count: pendingCount,
    section_breakdown: section_breakdown.map((s) => ({
      name: s.name,
      auto_score: round2(s.auto_score),
      max_score: s.max_score,
      pending_count: s.pending_count,
    })),
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
