import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { SiteHeader } from "@/components/site-header";
import { SignOutButton } from "@/components/sign-out-button";
import {
  AttemptReview,
  type ReviewAttempt,
  type ReviewQuestion,
  type ReviewAnswer,
} from "@/components/attempt-review";
import { ResetQuizButton } from "./reset-button";

export const dynamic = "force-dynamic";

export default async function CounsellorAttemptReviewPage({
  params,
}: {
  params: { id: string; attemptId: string };
}) {
  const studentId = params.id;
  const attemptId = Number(params.attemptId);
  if (!Number.isFinite(attemptId)) notFound();

  const admin = createAdminClient();

  const { data: attempt } = await admin
    .from("quiz_attempts")
    .select(
      "id, student_id, attempt_number, submitted_at, total_score, max_score, status, tab_switches, quiz_id, quizzes!inner(title, kind, total_marks)",
    )
    .eq("id", attemptId)
    .maybeSingle();
  if (!attempt) notFound();
  if (attempt.student_id !== studentId) notFound();

  const quiz = attempt.quizzes as unknown as {
    title: string;
    kind: ReviewAttempt["quiz"]["kind"];
    total_marks: number;
  };

  const { count: attemptsForQuiz } = await admin
    .from("quiz_attempts")
    .select("id", { count: "exact", head: true })
    .eq("student_id", studentId)
    .eq("quiz_id", attempt.quiz_id as number);

  const [{ data: profile }, { data: questions }, { data: answers }] =
    await Promise.all([
      admin
        .from("profiles")
        .select("full_name, email")
        .eq("id", studentId)
        .maybeSingle(),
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
        .select(
          "question_id, response, auto_score, final_score, auto_feedback, graded_by",
        )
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

  const switches = reviewAttempt.tab_switches;
  const switchTone =
    switches === 0
      ? "bg-green-100 text-green-800"
      : switches <= 2
        ? "bg-amber-100 text-amber-800"
        : "bg-red-100 text-red-800";

  return (
    <main className="min-h-screen bg-surface-soft">
      <SiteHeader rightSlot={<SignOutButton />} homeHref="/admin" />
      <div className="container max-w-3xl py-8">
        <Link
          href={`/admin/students/${studentId}`}
          className="text-sm font-medium text-brand hover:underline"
        >
          ← Back to student
        </Link>

        <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-widest text-slate-500">
                Reviewing attempt for
              </p>
              <p className="mt-0.5 text-base font-semibold text-slate-900">
                {profile?.full_name || profile?.email || studentId}
              </p>
              {profile?.email && profile?.full_name && (
                <p className="text-xs text-slate-500">{profile.email}</p>
              )}
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-medium ${switchTone}`}
              title="Tab-switch / focus-loss events recorded during this attempt"
            >
              {switches === 0
                ? "Clean — no tab switches"
                : `${switches} tab switch${switches === 1 ? "" : "es"}`}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <span>
              {attemptsForQuiz ?? 0} attempt
              {(attemptsForQuiz ?? 0) === 1 ? "" : "s"} on this quiz.
            </span>
            <ResetQuizButton
              studentId={studentId}
              quizId={attempt.quiz_id as number}
              attemptsCount={attemptsForQuiz ?? 0}
            />
          </div>
        </div>

        <div className="mt-6">
          <AttemptReview
            attempt={reviewAttempt}
            questions={(questions ?? []) as unknown as ReviewQuestion[]}
            answers={(answers ?? []) as unknown as ReviewAnswer[]}
          />
        </div>
      </div>
    </main>
  );
}
