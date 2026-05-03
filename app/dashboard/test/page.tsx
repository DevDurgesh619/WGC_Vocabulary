import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { TestForm, type ClientQuestion, type ClientSection } from "./test-form";
import { getQuizState } from "@/lib/quiz-policy";

export const dynamic = "force-dynamic";

export default async function TestPage({
  searchParams,
}: {
  searchParams: { day?: string };
}) {
  const dayNumber = Number(searchParams.day);
  if (!Number.isFinite(dayNumber) || dayNumber < 1 || dayNumber > 150) notFound();

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: day } = await supabase
    .from("days")
    .select("id, day_number, theme")
    .eq("day_number", dayNumber)
    .single();
  if (!day) notFound();

  const { data: quiz } = await supabase
    .from("quizzes")
    .select("id, kind, title, total_marks, time_limit_minutes")
    .eq("day_id", day.id)
    .neq("kind", "daily")
    .maybeSingle();

  if (!quiz) {
    return (
      <main className="min-h-screen px-6 py-10">
        <div className="container max-w-3xl">
          <Link href="/dashboard" className="text-sm font-medium text-brand-accent">
            ← Back to today&rsquo;s lesson
          </Link>
          <p className="mt-6 rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
            No test for Day {dayNumber}.
          </p>
        </div>
      </main>
    );
  }

  // Tests are one-shot: if already taken, send to the attempt review.
  const state = await getQuizState(
    supabase,
    user.id,
    quiz.id as number,
    quiz.kind as string,
  );
  if (state.locked && state.attempts.length > 0) {
    redirect(`/dashboard/attempts/${state.attempts[0].id}`);
  }

  const { data: questions } = await supabase
    .from("quiz_questions")
    .select("id, section, question_kind, prompt, marks, payload, passage_text, display_order")
    .eq("quiz_id", quiz.id)
    .order("display_order", { ascending: true });

  // Group by section. answer_key is intentionally not selected — server-only.
  const bySection = new Map<string, ClientQuestion[]>();
  for (const q of questions ?? []) {
    const sec = (q.section as string) || "—";
    if (!bySection.has(sec)) bySection.set(sec, []);
    bySection.get(sec)!.push({
      id: q.id as number,
      kind: q.question_kind as ClientQuestion["kind"],
      prompt: q.prompt as string,
      marks: q.marks as number,
      payload: q.payload as Record<string, unknown>,
      passage_text: (q.passage_text ?? null) as string | null,
    });
  }
  const sections: ClientSection[] = [...bySection.entries()].map(([name, items]) => ({
    name,
    questions: items,
  }));

  return (
    <main className="min-h-screen px-6 py-10">
      <div className="container max-w-3xl">
        <Link href="/dashboard" className="text-sm font-medium text-brand-accent">
          ← Back to today&rsquo;s lesson
        </Link>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-brand">
          {quiz.title}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {quiz.total_marks} marks
          {quiz.time_limit_minutes ? ` · ${quiz.time_limit_minutes} min suggested` : ""}{" "}
          · {sections.length} section{sections.length === 1 ? "" : "s"}
        </p>

        <div className="mt-8">
          <TestForm
            quizId={quiz.id as number}
            quizKind={quiz.kind as "weekly" | "phase" | "final"}
            dayId={day.id as number}
            sections={sections}
          />
        </div>
      </div>
    </main>
  );
}
