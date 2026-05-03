import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { SiteHeader } from "@/components/site-header";
import { SignOutButton } from "@/components/sign-out-button";
import {
  AttemptReview,
  type ReviewAttempt,
  type ReviewQuestion,
  type ReviewAnswer,
} from "@/components/attempt-review";
import { getQuizState, maxAttemptsFor } from "@/lib/quiz-policy";
import { RevealAnswersButton } from "./reveal-button";

export const dynamic = "force-dynamic";

export default async function StudentAttemptReviewPage({
  params,
}: {
  params: { id: string };
}) {
  const attemptId = Number(params.id);
  if (!Number.isFinite(attemptId)) notFound();

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const admin = createAdminClient();

  const { data: attempt } = await admin
    .from("quiz_attempts")
    .select(
      "id, student_id, attempt_number, submitted_at, total_score, max_score, status, tab_switches, quiz_id, quizzes!inner(title, kind, total_marks)",
    )
    .eq("id", attemptId)
    .maybeSingle();

  if (!attempt) notFound();
  if (attempt.student_id !== user.id) notFound();

  const quiz = attempt.quizzes as unknown as {
    title: string;
    kind: ReviewAttempt["quiz"]["kind"];
    total_marks: number;
  };

  // Lock state: until the student has used all attempts (or revealed early),
  // hide the answer key so retakes can't be elimination-attacked.
  const state = await getQuizState(
    admin,
    user.id,
    attempt.quiz_id as number,
    quiz.kind,
  );

  const [{ data: questions }, { data: answers }] = await Promise.all([
    admin
      .from("quiz_questions")
      .select(
        "id, section, question_kind, prompt, marks, payload, answer_key, passage_text, display_order",
      )
      .eq("quiz_id", attempt.quiz_id as number)
      .order("section", { ascending: true })
      .order("display_order", { ascending: true }),
    admin
      .from("quiz_answers")
      .select("question_id, response, auto_score, final_score, auto_feedback, graded_by")
      .eq("attempt_id", attemptId),
  ]);

  const reviewAttempt: ReviewAttempt = {
    id: attempt.id as number,
    attempt_number: attempt.attempt_number as number,
    submitted_at: attempt.submitted_at as string | null,
    total_score: attempt.total_score as number | null,
    max_score: attempt.max_score as number,
    status: attempt.status as ReviewAttempt["status"],
    tab_switches: (attempt.tab_switches as number | null) ?? 0,
    quiz,
  };

  return (
    <main className="min-h-screen bg-surface-soft">
      <SiteHeader
        rightSlot={
          <>
            <Link
              href="/dashboard/progress"
              className="text-sm font-medium text-brand hover:underline"
            >
              Your progress
            </Link>
            <SignOutButton />
          </>
        }
        homeHref="/dashboard"
      />
      <div className="container max-w-3xl py-8">
        <Link
          href="/dashboard/progress"
          className="text-sm font-medium text-brand hover:underline"
        >
          ← Back to progress
        </Link>

        <div className="mt-6">
          {state.locked ? (
            <AttemptReview
              attempt={reviewAttempt}
              questions={(questions ?? []) as unknown as ReviewQuestion[]}
              answers={(answers ?? []) as unknown as ReviewAnswer[]}
            />
          ) : (
            <LockedReviewStub
              attemptId={attempt.id as number}
              attemptsRemaining={state.attempts_remaining}
              maxAttempts={maxAttemptsFor(quiz.kind)}
              bestScore={state.best_score}
              maxScore={reviewAttempt.max_score}
            />
          )}
        </div>
      </div>
    </main>
  );
}

function LockedReviewStub({
  attemptId,
  attemptsRemaining,
  maxAttempts,
  bestScore,
  maxScore,
}: {
  attemptId: number;
  attemptsRemaining: number;
  maxAttempts: number;
  bestScore: number | null;
  maxScore: number;
}) {
  const used = maxAttempts - attemptsRemaining;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-amber-900">
      <p className="text-xs uppercase tracking-widest">Answer key hidden</p>
      <h2 className="mt-1 font-display text-xl italic">
        Finish your attempts to see what was right
      </h2>
      <p className="mt-3 text-sm">
        You&rsquo;ve used {used} of {maxAttempts} attempts on this quiz
        {bestScore != null ? (
          <>
            {" "}(best score so far: <strong>{bestScore}/{maxScore}</strong>)
          </>
        ) : null}
        . Correct answers stay hidden until you&rsquo;ve either used all
        attempts or chosen to reveal them.
      </p>
      <p className="mt-3 text-sm">
        You have <strong>{attemptsRemaining} retake{attemptsRemaining === 1 ? "" : "s"}</strong>{" "}
        left.
      </p>

      <div className="mt-4 flex flex-wrap gap-3">
        <RevealAnswersButton attemptId={attemptId} />
      </div>
    </div>
  );
}
