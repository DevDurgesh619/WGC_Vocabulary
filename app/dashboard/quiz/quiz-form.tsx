"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { submitQuizAction, revealAnswersAction, type SubmitResult } from "./actions";
import { ProctoredForm } from "@/components/proctored-form";

export type ClientQuestion = {
  id: number;
  prompt: string;
  marks: number;
  options: { key: string; text: string }[];
};

export function QuizForm({
  quizId,
  dayId,
  questions,
}: {
  quizId: number;
  dayId: number;
  questions: ClientQuestion[];
}) {
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (result?.ok) return <Result result={result} dayId={dayId} />;

  return (
    <form
      action={(fd) => {
        setError(null);
        start(async () => {
          const res = await submitQuizAction(fd);
          if (res.ok) setResult(res);
          else setError(res.error);
        });
      }}
      className="space-y-6"
    >
      <ProctoredForm>
      <input type="hidden" name="quiz_id" value={quizId} />
      <input type="hidden" name="day_id" value={dayId} />

      {questions.map((q, idx) => (
        <fieldset
          key={q.id}
          className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
        >
          <legend className="px-2 text-sm font-medium text-slate-500">
            Question {idx + 1} · {q.marks} mark{q.marks === 1 ? "" : "s"}
          </legend>
          <p className="mt-1 text-base font-medium text-slate-900">{q.prompt}</p>

          <div className="mt-4 space-y-2">
            {q.options.map((o) => (
              <label
                key={o.key}
                className="flex cursor-pointer items-start gap-3 rounded-md border border-slate-200 px-3 py-2 hover:bg-slate-50"
              >
                <input
                  type="radio"
                  name={`q_${q.id}`}
                  value={o.key}
                  required
                  className="mt-1 h-4 w-4 text-brand-accent"
                />
                <span className="text-sm text-slate-800">
                  <span className="mr-2 font-mono text-slate-500">
                    {o.key.toUpperCase()}.
                  </span>
                  {o.text}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand/90 disabled:opacity-50"
      >
        {pending ? "Submitting..." : "Submit answers"}
      </button>
      </ProctoredForm>
    </form>
  );
}

function Result({
  result,
  dayId: _dayId,
}: {
  result: Extract<SubmitResult, { ok: true }>;
  dayId: number;
}) {
  const { score, total, breakdown, attempts_remaining, locked, attempt_id } = result;
  const pass = score >= 4;
  const [revealing, startReveal] = useTransition();
  const [revealError, setRevealError] = useState<string | null>(null);

  function reveal() {
    setRevealError(null);
    startReveal(async () => {
      const res = await revealAnswersAction(attempt_id);
      if (!res.ok) {
        setRevealError(res.error);
        return;
      }
      window.location.href = `/dashboard/attempts/${attempt_id}`;
    });
  }

  return (
    <div className="space-y-6">
      <div
        className={`rounded-lg border p-6 ${
          pass
            ? "border-green-200 bg-green-50 text-green-900"
            : "border-amber-200 bg-amber-50 text-amber-900"
        }`}
      >
        <p className="text-sm uppercase tracking-wider">
          {pass ? "Nicely done" : "Below pass mark"}
        </p>
        <p className="mt-1 text-3xl font-semibold">
          {score} / {total}
        </p>
        {!pass && (
          <p className="mt-2 text-sm">
            You scored under 4 out of 5. Re-read the lesson before tomorrow&rsquo;s
            day.
          </p>
        )}
      </div>

      <ul className="space-y-3">
        {breakdown.map((b, i) => (
          <li
            key={b.question_id}
            className={`rounded-md border p-3 text-sm ${
              b.correct
                ? "border-green-200 bg-white"
                : "border-red-200 bg-red-50"
            }`}
          >
            <p className="font-medium text-slate-900">
              Q{i + 1}. {b.prompt}
            </p>
            <p className="mt-1 text-slate-600">
              {b.correct ? (
                <span className="font-medium text-green-700">✓ Correct</span>
              ) : (
                <span className="font-medium text-red-700">✗ Incorrect</span>
              )}
            </p>
          </li>
        ))}
      </ul>

      {locked ? (
        <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          You&rsquo;ve used all attempts for this quiz. The answer key is now
          unlocked on the review page.
        </div>
      ) : (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          Correct answers are hidden so retakes stay fair. You have{" "}
          <span className="font-semibold">
            {attempts_remaining} retake{attempts_remaining === 1 ? "" : "s"}
          </span>{" "}
          left. Click <strong>Reveal answers</strong> any time to see them — this
          ends your attempts on this quiz.
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <Link
          href="/dashboard"
          className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand/90"
        >
          Back to dashboard
        </Link>
        {!locked && attempts_remaining > 0 && (
          <Link
            href={{ pathname: "/dashboard/quiz", query: { day: result.day_number } }}
            className="rounded-md border border-brand px-4 py-2 text-sm font-medium text-brand hover:bg-brand/5"
          >
            Retake quiz ({attempts_remaining} left)
          </Link>
        )}
        {locked ? (
          <a
            href={`/dashboard/attempts/${attempt_id}`}
            className="rounded-md border border-brand px-4 py-2 text-sm font-medium text-brand hover:bg-brand/5"
          >
            View detailed answers
          </a>
        ) : (
          <button
            type="button"
            onClick={reveal}
            disabled={revealing}
            className="rounded-md border border-amber-400 px-4 py-2 text-sm font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-50"
          >
            {revealing ? "Revealing..." : "Finish & reveal answers"}
          </button>
        )}
      </div>
      {revealError && <p className="text-sm text-red-600">{revealError}</p>}
    </div>
  );
}
