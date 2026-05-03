"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { submitTestAction, type TestSubmitResult } from "./actions";
import { ProctoredForm } from "@/components/proctored-form";

export type ClientQuestion = {
  id: number;
  kind:
    | "mcq"
    | "fill_blank"
    | "match"
    | "sentence_production"
    | "reading_comp_mcq"
    | "word_pair";
  prompt: string;
  marks: number;
  payload: Record<string, unknown>;
  passage_text: string | null;
};

export type ClientSection = {
  name: string;
  questions: ClientQuestion[];
};

export function TestForm({
  quizId,
  quizKind,
  dayId,
  sections,
}: {
  quizId: number;
  quizKind: "weekly" | "phase" | "final";
  dayId: number;
  sections: ClientSection[];
}) {
  const [result, setResult] = useState<TestSubmitResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (result?.ok) return <ResultView result={result} />;

  return (
    <form
      action={(fd) => {
        setError(null);
        start(async () => {
          const res = await submitTestAction(fd);
          if (res.ok) setResult(res);
          else setError(res.error);
        });
      }}
      className="space-y-10"
    >
      <ProctoredForm>
      <input type="hidden" name="quiz_id" value={quizId} />
      <input type="hidden" name="day_id" value={dayId} />
      <input type="hidden" name="quiz_kind" value={quizKind} />

      {sections.map((s) => (
        <SectionBlock key={s.name} section={s} />
      ))}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="sticky bottom-4 rounded-md bg-white/80 p-2 backdrop-blur">
        <button
          type="submit"
          disabled={pending}
          className="w-full rounded-md bg-brand px-4 py-3 text-sm font-medium text-white hover:bg-brand/90 disabled:opacity-50"
        >
          {pending ? "Submitting..." : "Submit test"}
        </button>
      </div>
      </ProctoredForm>
    </form>
  );
}

function SectionBlock({ section }: { section: ClientSection }) {
  // Reading comp shares one passage across all questions in the section.
  const sharedPassage = section.questions.find((q) => q.passage_text)?.passage_text;

  return (
    <section>
      <h2 className="text-lg font-semibold text-brand">Section {section.name}</h2>

      {sharedPassage && (
        <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
          <p className="whitespace-pre-wrap">{sharedPassage}</p>
        </div>
      )}

      <ol className="mt-4 space-y-5">
        {section.questions.map((q, i) => (
          <QuestionItem key={q.id} index={i + 1} q={q} />
        ))}
      </ol>
    </section>
  );
}

function QuestionItem({ index, q }: { index: number; q: ClientQuestion }) {
  return (
    <li className="rounded-md border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-slate-900">
          {index}. {q.prompt}
        </p>
        <span className="shrink-0 text-xs text-slate-500">
          {q.marks} mark{q.marks === 1 ? "" : "s"}
        </span>
      </div>

      <div className="mt-3">
        {q.kind === "mcq" || q.kind === "reading_comp_mcq" ? (
          <McqInput q={q} />
        ) : q.kind === "fill_blank" ? (
          <FillBlankInput q={q} />
        ) : q.kind === "match" ? (
          <MatchInput q={q} />
        ) : q.kind === "sentence_production" ? (
          <TextareaInput q={q} placeholder="Write a sentence using this word." />
        ) : q.kind === "word_pair" ? (
          <TextareaInput
            q={q}
            placeholder="Explain the difference between the two words."
          />
        ) : null}
      </div>
    </li>
  );
}

function McqInput({ q }: { q: ClientQuestion }) {
  const options =
    (q.payload.options as { key: string; text: string }[] | undefined) ?? [];
  return (
    <div className="space-y-2">
      {options.map((o) => (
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
            <span className="mr-2 font-mono text-slate-500">{o.key.toUpperCase()}.</span>
            {o.text}
          </span>
        </label>
      ))}
    </div>
  );
}

function FillBlankInput({ q }: { q: ClientQuestion }) {
  const wordBank = q.payload.word_bank as string[] | undefined;
  return (
    <div>
      {wordBank && wordBank.length > 0 && (
        <p className="mb-2 text-xs text-slate-500">
          Word bank: <span className="font-mono">{wordBank.join(" · ")}</span>
        </p>
      )}
      <input
        type="text"
        name={`q_${q.id}`}
        required
        autoComplete="off"
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-accent focus:outline-none focus:ring-1 focus:ring-brand-accent"
      />
    </div>
  );
}

function MatchInput({ q }: { q: ClientQuestion }) {
  const pairs = (q.payload.pairs as { left: string; right: string }[] | undefined) ?? [];
  const allRights = [...new Set(pairs.map((p) => p.right))].sort();
  return (
    <div className="space-y-2">
      {pairs.map((p, i) => (
        <div key={i} className="flex items-center gap-3">
          <span className="w-1/3 shrink-0 text-sm font-medium text-slate-800">
            {p.left}
          </span>
          <select
            name={`q_${q.id}__${i}`}
            required
            defaultValue=""
            className="flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm shadow-sm"
          >
            <option value="" disabled>
              Choose...
            </option>
            {allRights.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
      ))}
    </div>
  );
}

function TextareaInput({ q, placeholder }: { q: ClientQuestion; placeholder: string }) {
  return (
    <textarea
      name={`q_${q.id}`}
      required
      rows={3}
      placeholder={placeholder}
      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-accent focus:outline-none focus:ring-1 focus:ring-brand-accent"
    />
  );
}

function ResultView({
  result,
}: {
  result: Extract<TestSubmitResult, { ok: true }>;
}) {
  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-sm uppercase tracking-wider text-brand-accent">Submitted</p>
        <p className="mt-1 text-3xl font-semibold text-brand">
          {result.auto_score} / {result.max_score}
          <span className="ml-2 text-base font-normal text-slate-500">
            auto-graded
          </span>
        </p>
        {result.pending_count > 0 && (
          <p className="mt-2 text-sm text-amber-700">
            {result.pending_count} answer{result.pending_count === 1 ? "" : "s"} queued
            for grading. Your final score updates after the LLM and your counsellor have
            reviewed them.
          </p>
        )}
      </div>

      <div className="rounded-md border border-slate-200 bg-white p-4 text-sm">
        <p className="font-medium text-slate-700">Section breakdown</p>
        <ul className="mt-2 space-y-1 text-slate-600">
          {result.section_breakdown.map((s) => (
            <li key={s.name} className="flex justify-between">
              <span>Section {s.name}</span>
              <span>
                {s.auto_score}/{s.max_score}
                {s.pending_count > 0 && (
                  <span className="ml-2 text-amber-700">
                    +{s.pending_count} pending
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex gap-3">
        <Link
          href="/dashboard"
          className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand/90"
        >
          Back to dashboard
        </Link>
        <Link
          href="/dashboard/progress"
          className="rounded-md border border-brand px-4 py-2 text-sm font-medium text-brand hover:bg-brand/5"
        >
          View progress
        </Link>
      </div>
    </div>
  );
}
