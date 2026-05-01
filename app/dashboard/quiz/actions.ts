"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { markLessonComplete } from "@/lib/progress";

export type SubmitResult =
  | {
      ok: true;
      score: number;
      total: number;
      day_number: number;
      breakdown: {
        question_id: number;
        prompt: string;
        your_answer: string;
        correct_answer: string;
        correct: boolean;
      }[];
    }
  | { ok: false; error: string };

export async function submitQuizAction(formData: FormData): Promise<SubmitResult> {
  const quizId = Number(formData.get("quiz_id"));
  const dayId = Number(formData.get("day_id"));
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
    return { ok: false, error: "Only students can take quizzes." };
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

  // Load the quiz + questions (with answer_key — server-side only).
  const { data: quiz, error: quizErr } = await admin
    .from("quizzes")
    .select("id, day_id, kind, total_marks, days!inner(day_number)")
    .eq("id", quizId)
    .single();
  if (quizErr || !quiz) {
    return { ok: false, error: `Quiz lookup failed: ${quizErr?.message}` };
  }
  const dayNumber = (quiz.days as unknown as { day_number: number }).day_number;

  const { data: questions, error: qErr } = await admin
    .from("quiz_questions")
    .select("id, prompt, marks, answer_key, display_order")
    .eq("quiz_id", quizId)
    .order("display_order", { ascending: true });
  if (qErr || !questions) {
    return { ok: false, error: `Question lookup failed: ${qErr?.message}` };
  }

  // Score.
  let score = 0;
  const total = questions.reduce((s, q) => s + (q.marks as number), 0);
  const breakdown: Extract<SubmitResult, { ok: true }>["breakdown"] = [];
  const responses: { question_id: number; response: string; correct: boolean }[] = [];

  for (const q of questions) {
    const submitted = String(formData.get(`q_${q.id}`) ?? "").toLowerCase();
    const correctKey = normalizeAnswer(q.answer_key);
    const correct = !!submitted && submitted === correctKey;
    if (correct) score += q.marks as number;
    breakdown.push({
      question_id: q.id as number,
      prompt: q.prompt as string,
      your_answer: submitted,
      correct_answer: correctKey,
      correct,
    });
    responses.push({ question_id: q.id as number, response: submitted, correct });
  }

  // Determine attempt_number.
  const { data: prev } = await admin
    .from("quiz_attempts")
    .select("attempt_number")
    .eq("student_id", user.id)
    .eq("quiz_id", quizId)
    .order("attempt_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  const attemptNumber = (prev?.attempt_number ?? 0) + 1;

  const nowIso = new Date().toISOString();

  const { data: attempt, error: attErr } = await admin
    .from("quiz_attempts")
    .insert({
      student_id: user.id,
      quiz_id: quizId,
      started_at: nowIso,
      submitted_at: nowIso,
      total_score: score,
      max_score: total,
      status: "graded",
      attempt_number: attemptNumber,
    })
    .select("id")
    .single();
  if (attErr || !attempt) {
    return { ok: false, error: `Attempt insert failed: ${attErr?.message}` };
  }

  const answerRows = responses.map((r) => ({
    attempt_id: attempt.id as number,
    question_id: r.question_id,
    response: { selected: r.response },
    auto_score: r.correct ? 1 : 0,
    final_score: r.correct ? 1 : 0,
    graded_by: "auto" as const,
    graded_at: nowIso,
  }));
  const { error: ansErr } = await admin.from("quiz_answers").insert(answerRows);
  if (ansErr) {
    return { ok: false, error: `Answers insert failed: ${ansErr.message}` };
  }

  // Word mastery: daily quiz on Day N tests Day N-1's vocab. For each question,
  // pull the first single-quoted word from the prompt and match it against
  // that day's words. Best-effort; missing matches are skipped silently.
  await updateWordMastery(admin, user.id, dayNumber - 1, breakdown);

  // Mark lesson complete + streak.
  try {
    await markLessonComplete(admin, user.id, dayId);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }

  revalidatePath("/dashboard");
  return { ok: true, score, total, day_number: dayNumber, breakdown };
}

function normalizeAnswer(answerKey: unknown): string {
  if (typeof answerKey === "string") return answerKey.toLowerCase();
  if (answerKey && typeof answerKey === "object" && "key" in answerKey) {
    return String((answerKey as { key: unknown }).key).toLowerCase();
  }
  return "";
}

async function updateWordMastery(
  admin: ReturnType<typeof createAdminClient>,
  studentId: string,
  testedDayNumber: number,
  breakdown: Extract<SubmitResult, { ok: true }>["breakdown"],
): Promise<void> {
  if (testedDayNumber < 1) return;

  const { data: tested } = await admin
    .from("days")
    .select("id, words:clusters(words(id, word))")
    .eq("day_number", testedDayNumber)
    .maybeSingle();
  if (!tested) return;

  // Flatten clusters → words.
  type RawWord = { id: number; word: string };
  const clusters = (tested.words ?? []) as unknown as { words: RawWord[] }[];
  const wordsByLower = new Map<string, number>();
  for (const c of clusters) {
    for (const w of c.words ?? []) {
      wordsByLower.set(w.word.toLowerCase(), w.id);
    }
  }
  if (wordsByLower.size === 0) return;

  const rows: {
    student_id: string;
    word_id: number;
    correct: boolean;
  }[] = [];

  for (const b of breakdown) {
    const target = extractQuotedWord(b.prompt);
    if (!target) continue;
    const wordId = wordsByLower.get(target.toLowerCase());
    if (!wordId) continue;
    rows.push({ student_id: studentId, word_id: wordId, correct: b.correct });
  }
  if (rows.length === 0) return;

  // Read existing rows in one shot, then upsert.
  const wordIds = rows.map((r) => r.word_id);
  const { data: existing } = await admin
    .from("word_mastery")
    .select("word_id, attempts, correct, mastery_level")
    .eq("student_id", studentId)
    .in("word_id", wordIds);

  const existingByWord = new Map(
    (existing ?? []).map((e) => [e.word_id as number, e]),
  );

  const nowIso = new Date().toISOString();
  const upserts = rows.map((r) => {
    const prev = existingByWord.get(r.word_id);
    const attempts = (prev?.attempts ?? 0) + 1;
    const correct = (prev?.correct ?? 0) + (r.correct ? 1 : 0);
    return {
      student_id: r.student_id,
      word_id: r.word_id,
      attempts,
      correct,
      last_attempt_at: nowIso,
      mastery_level: deriveLevel(attempts, correct),
    };
  });

  await admin.from("word_mastery").upsert(upserts, {
    onConflict: "student_id,word_id",
  });
}

function deriveLevel(attempts: number, correct: number): number {
  if (attempts === 0) return 0;
  const accuracy = correct / attempts;
  if (attempts >= 4 && accuracy >= 0.9) return 4;
  if (attempts >= 3 && accuracy >= 0.75) return 3;
  if (attempts >= 2 && accuracy >= 0.6) return 2;
  return 1;
}

function extractQuotedWord(prompt: string): string | null {
  // Matches: 'Genesis', "harbinger", or curly-quoted variants.
  const m = prompt.match(/[‘'"“]([A-Za-z][A-Za-z\- ]*?)[’'"”]/);
  return m ? m[1].trim() : null;
}
