import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { SignOutButton } from "@/components/sign-out-button";
import { SiteHeader } from "@/components/site-header";
import { LessonView } from "@/components/lesson-view";
import { resolveTodayDayNumber } from "@/lib/schedule";
import { fetchLessonByDayNumber } from "@/lib/lessons";
import { getQuizState, maxAttemptsFor } from "@/lib/quiz-policy";
import { MarkCompleteButton } from "./mark-complete-button";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const [{ data: profile }, { data: studentRow }, resolved] = await Promise.all([
    supabase.from("profiles").select("full_name, email").eq("id", user.id).single(),
    supabase
      .from("students")
      .select("status, start_date")
      .eq("user_id", user.id)
      .single(),
    resolveTodayDayNumber(supabase, user.id),
  ]);

  const isPaused = studentRow?.status === "paused";
  const isCompletedStatus = studentRow?.status === "completed";

  const lesson = await fetchLessonByDayNumber(supabase, resolved.day_number);
  if (!lesson) {
    return (
      <main className="min-h-screen px-6 py-10">
        <div className="container max-w-3xl">
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
            Day {resolved.day_number} couldn&rsquo;t be loaded.
          </p>
        </div>
      </main>
    );
  }

  // Has the student already finished this lesson?
  const { data: lvRow } = await supabase
    .from("lesson_views")
    .select("completed")
    .eq("student_id", user.id)
    .eq("day_id", lesson.id)
    .eq("completed", true)
    .maybeSingle();
  const alreadyCompleted = !!lvRow;

  // Find a quiz attached to this day, if any. A handful of days (133, 140)
  // have both a daily and a weekly — surface the bigger test in that case.
  const { data: quizzesForDay } = await supabase
    .from("quizzes")
    .select("id, kind, title, total_marks")
    .eq("day_id", lesson.id);
  const priority: Record<string, number> = {
    final: 0,
    phase: 1,
    weekly: 2,
    daily: 3,
  };
  const quiz =
    (quizzesForDay ?? []).slice().sort(
      (a, b) =>
        (priority[a.kind as string] ?? 9) - (priority[b.kind as string] ?? 9),
    )[0] ?? null;

  const isCurriculumDone = resolved.day_number === 150 && alreadyCompleted;

  // Quiz state for today's quiz (if any) — drives locked vs. retake CTAs.
  const todayState = quiz
    ? await getQuizState(supabase, user.id, quiz.id as number, quiz.kind as string)
    : null;

  // Yesterday's daily quiz, if any, with the student's best attempt — so they
  // can re-practise the previous day's words after the dashboard advances.
  const prevDayNumber = lesson.day_number - 1;
  let prevQuiz: {
    day_number: number;
    title: string;
    best_score: number | null;
    max_score: number;
    locked: boolean;
    attempts_used: number;
    attempts_remaining: number;
    latest_attempt_id: number | null;
  } | null = null;
  if (prevDayNumber >= 1) {
    const { data: prev } = await supabase
      .from("quizzes")
      .select("id, title, total_marks, days!inner(day_number)")
      .eq("kind", "daily")
      .eq("days.day_number", prevDayNumber)
      .maybeSingle();
    if (prev) {
      const prevState = await getQuizState(
        supabase,
        user.id,
        prev.id as number,
        "daily",
      );
      prevQuiz = {
        day_number: (prev.days as unknown as { day_number: number }).day_number,
        title: prev.title as string,
        best_score: prevState.best_score,
        max_score: prev.total_marks as number,
        locked: prevState.locked,
        attempts_used: prevState.attempts_used,
        attempts_remaining: prevState.attempts_remaining,
        latest_attempt_id: prevState.attempts[0]?.id ?? null,
      };
    }
  }

  return (
    <main className="min-h-screen bg-surface-soft">
      <SiteHeader
        rightSlot={
          <>
            <a
              href="/dashboard/library"
              className="text-sm font-medium text-brand hover:underline"
            >
              Word library
            </a>
            <Link
              href="/dashboard/progress"
              className="text-sm font-medium text-brand hover:underline"
            >
              Your progress
            </Link>
            <SignOutButton />
          </>
        }
      />
      <div className="container max-w-3xl py-8">
        <header className="mb-6">
          <p className="text-xs uppercase tracking-widest text-brand">
            Day {lesson.day_number} of 150 · {lesson.kind.replace("_", " ")}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Welcome, {profile?.full_name || profile?.email}
          </p>
        </header>

        <div>
          <LessonView lesson={lesson} />
        </div>

        {isPaused && (
          <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-medium">Your account is paused.</p>
            <p className="mt-1">
              Lessons remain visible but quizzes and tests are disabled. Reach
              out to your counsellor when you&rsquo;re ready to continue.
            </p>
          </div>
        )}
        {isCompletedStatus && (
          <div className="mt-6 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-900">
            <p className="font-medium">You&rsquo;ve completed the program.</p>
            <p className="mt-1">
              Lessons remain available for review.
            </p>
          </div>
        )}

        <section className="mt-12 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          {isPaused || isCompletedStatus ? (
            <p className="text-sm text-slate-600">
              {isPaused
                ? "Quizzes and tests are paused for now."
                : "Your final scores are recorded — head to your progress page to see the summary."}
            </p>
          ) : isCurriculumDone ? (
            <p className="text-sm text-slate-700">
              You&rsquo;ve reached the end of the 150-day curriculum. Great work.
            </p>
          ) : quiz?.kind === "daily" ? (
            <DailyQuizCta
              dayNumber={lesson.day_number}
              alreadyCompleted={alreadyCompleted}
              locked={todayState?.locked ?? false}
              attemptsUsed={todayState?.attempts_used ?? 0}
              attemptsRemaining={todayState?.attempts_remaining ?? maxAttemptsFor("daily")}
              latestAttemptId={todayState?.attempts[0]?.id ?? null}
            />
          ) : quiz ? (
            <TestCta
              kind={quiz.kind}
              title={quiz.title}
              totalMarks={quiz.total_marks}
              dayNumber={lesson.day_number}
              alreadyCompleted={alreadyCompleted}
              locked={todayState?.locked ?? false}
              latestAttemptId={todayState?.attempts[0]?.id ?? null}
            />
          ) : (
            <NoQuizCta dayId={lesson.id} alreadyCompleted={alreadyCompleted} />
          )}
        </section>

        {prevQuiz && <PreviousQuizPanel quiz={prevQuiz} />}
      </div>
    </main>
  );
}

function PreviousQuizPanel({
  quiz,
}: {
  quiz: {
    day_number: number;
    title: string;
    best_score: number | null;
    max_score: number;
    locked: boolean;
    attempts_used: number;
    attempts_remaining: number;
    latest_attempt_id: number | null;
  };
}) {
  return (
    <section className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-700">
            Yesterday&rsquo;s quiz
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            {quiz.title}
            {quiz.best_score != null ? (
              <>
                {" "}· Best score:{" "}
                <span className="font-medium text-slate-800">
                  {quiz.best_score}/{quiz.max_score}
                </span>{" "}
                · {quiz.attempts_used} attempt{quiz.attempts_used === 1 ? "" : "s"}
              </>
            ) : (
              " · Not attempted yet"
            )}
          </p>
        </div>
        {quiz.locked && quiz.latest_attempt_id != null ? (
          <a
            href={`/dashboard/attempts/${quiz.latest_attempt_id}`}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-center text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            View answers
          </a>
        ) : (
          <Link
            href={{ pathname: "/dashboard/quiz", query: { day: quiz.day_number } }}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-center text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            {quiz.best_score != null
              ? `Retake (${quiz.attempts_remaining} left)`
              : "Take it"}
          </Link>
        )}
      </div>
    </section>
  );
}

function DailyQuizCta({
  dayNumber,
  alreadyCompleted,
  locked,
  attemptsUsed,
  attemptsRemaining,
  latestAttemptId,
}: {
  dayNumber: number;
  alreadyCompleted: boolean;
  locked: boolean;
  attemptsUsed: number;
  attemptsRemaining: number;
  latestAttemptId: number | null;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h3 className="text-base font-semibold text-brand">Today&rsquo;s quiz</h3>
        <p className="mt-1 text-sm text-slate-500">
          5 questions on yesterday&rsquo;s words. Score 4 out of 5 to pass.
          {attemptsUsed > 0 && (
            <>
              {" "}· {attemptsUsed} attempt{attemptsUsed === 1 ? "" : "s"} used.
            </>
          )}
        </p>
        {alreadyCompleted && !locked && (
          <p className="mt-1 text-xs text-green-700">
            Lesson already marked complete. Retakes are recorded as new attempts.
          </p>
        )}
        {locked && (
          <p className="mt-1 text-xs text-slate-600">
            All attempts used. Ask your counsellor to reset if you need to retry.
          </p>
        )}
      </div>
      {locked && latestAttemptId != null ? (
        <a
          href={`/dashboard/attempts/${latestAttemptId}`}
          className="rounded-md bg-brand px-4 py-2 text-center text-sm font-medium text-white hover:bg-brand/90"
        >
          View answers
        </a>
      ) : (
        <Link
          href={{ pathname: "/dashboard/quiz", query: { day: dayNumber } }}
          className="rounded-md bg-brand px-4 py-2 text-center text-sm font-medium text-white hover:bg-brand/90"
        >
          {attemptsUsed === 0
            ? "Start quiz"
            : `Retake quiz (${attemptsRemaining} left)`}
        </Link>
      )}
    </div>
  );
}

function NoQuizCta({
  dayId,
  alreadyCompleted,
}: {
  dayId: number;
  alreadyCompleted: boolean;
}) {
  if (alreadyCompleted) {
    return (
      <p className="text-sm text-slate-700">
        Lesson complete. Tomorrow&rsquo;s lesson unlocks on your next visit.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h3 className="text-base font-semibold text-brand">Finish for today</h3>
        <p className="mt-1 text-sm text-slate-500">
          No quiz today. Mark the lesson complete when you&rsquo;re ready to move on.
        </p>
      </div>
      <MarkCompleteButton dayId={dayId} />
    </div>
  );
}

function TestCta({
  kind,
  title,
  totalMarks,
  dayNumber,
  alreadyCompleted: _alreadyCompleted,
  locked,
  latestAttemptId,
}: {
  kind: string;
  title: string;
  totalMarks: number;
  dayNumber: number;
  alreadyCompleted: boolean;
  locked: boolean;
  latestAttemptId: number | null;
}) {
  const label =
    kind === "weekly"
      ? "Weekly test"
      : kind === "phase"
        ? "Phase comprehensive"
        : "Final mastery exam";
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h3 className="text-base font-semibold text-brand">{title}</h3>
        <p className="mt-1 text-sm text-slate-500">
          {label} · {totalMarks} marks. One-shot — open-ended answers are
          graded by your counsellor (with LLM assistance) after submission.
        </p>
        {locked && (
          <p className="mt-1 text-xs text-slate-600">
            Already submitted. Ask your counsellor to reset if you need to retake.
          </p>
        )}
      </div>
      {locked && latestAttemptId != null ? (
        <a
          href={`/dashboard/attempts/${latestAttemptId}`}
          className="rounded-md bg-brand px-4 py-2 text-center text-sm font-medium text-white hover:bg-brand/90"
        >
          View results
        </a>
      ) : (
        <Link
          href={{ pathname: "/dashboard/test", query: { day: dayNumber } }}
          className="rounded-md bg-brand px-4 py-2 text-center text-sm font-medium text-white hover:bg-brand/90"
        >
          Start test
        </Link>
      )}
    </div>
  );
}
