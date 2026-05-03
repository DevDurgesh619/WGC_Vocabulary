import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { QuizForm, type ClientQuestion } from "./quiz-form";
import { getQuizState, maxAttemptsFor } from "@/lib/quiz-policy";

export const dynamic = "force-dynamic";

export default async function QuizPage({
  searchParams,
}: {
  searchParams: { day?: string };
}) {
  const dayNumber = Number(searchParams.day);
  if (!Number.isFinite(dayNumber) || dayNumber < 1 || dayNumber > 150) {
    notFound();
  }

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
    .select("id, title, total_marks, time_limit_minutes")
    .eq("day_id", day.id)
    .eq("kind", "daily")
    .maybeSingle();

  if (!quiz) {
    return (
      <main className="min-h-screen px-6 py-10">
        <div className="container max-w-2xl">
          <Link href="/dashboard" className="text-sm font-medium text-brand-accent">
            ← Back to today&rsquo;s lesson
          </Link>
          <p className="mt-6 rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
            No daily quiz exists for Day {dayNumber}.
          </p>
        </div>
      </main>
    );
  }

  // If the student has used all attempts (or revealed early), bounce them
  // to the latest attempt's review — no point re-rendering an unsubmittable form.
  const state = await getQuizState(supabase, user.id, quiz.id as number, "daily");
  if (state.locked && state.attempts.length > 0) {
    redirect(`/dashboard/attempts/${state.attempts[0].id}`);
  }

  const { data: questions } = await supabase
    .from("quiz_questions")
    .select("id, prompt, marks, payload, display_order")
    .eq("quiz_id", quiz.id)
    .order("display_order", { ascending: true });

  // Strip nothing extra — `answer_key` is selected server-side only on submit.
  const clientQuestions: ClientQuestion[] = (questions ?? []).map((q) => {
    const options =
      ((q.payload as { options?: { key: string; text: string }[] }).options) ?? [];
    return {
      id: q.id as number,
      prompt: q.prompt as string,
      marks: q.marks as number,
      options,
    };
  });

  return (
    <main className="min-h-screen px-6 py-10">
      <div className="container max-w-2xl">
        <Link href="/dashboard" className="text-sm font-medium text-brand-accent">
          ← Back to today&rsquo;s lesson
        </Link>

        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-brand">
          {quiz.title}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {quiz.total_marks} marks
          {quiz.time_limit_minutes ? ` · ${quiz.time_limit_minutes} min suggested` : ""}
          {" · "}
          Attempt {state.attempts_used + 1} of {maxAttemptsFor("daily")}
        </p>

        <div className="mt-8">
          <QuizForm
            quizId={quiz.id as number}
            dayId={day.id as number}
            questions={clientQuestions}
          />
        </div>
      </div>
    </main>
  );
}
