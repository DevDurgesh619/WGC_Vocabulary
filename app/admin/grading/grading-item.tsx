"use client";

import { useState, useTransition } from "react";
import { finalizeAnswerAction } from "./actions";

export type QueueRow = {
  id: number;
  kind: string;
  prompt: string;
  marks: number;
  response_text: string;
  auto_score: number;
  auto_feedback: string;
  student_name: string;
  quiz_title: string;
};

export function GradingItem({ row }: { row: QueueRow }) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const [override, setOverride] = useState<string>("");

  if (done) return null;

  const submit = (mode: "accept" | "override") => {
    const fd = new FormData();
    fd.set("answer_id", String(row.id));
    if (mode === "override") fd.set("final_score", override);
    setError(null);
    start(async () => {
      const res = await finalizeAnswerAction(fd);
      if (res.ok) setDone(true);
      else setError(res.error);
    });
  };

  return (
    <li className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-xs uppercase tracking-wider text-slate-500">
          {row.student_name} · {row.quiz_title}
        </div>
        <div className="text-xs text-slate-500">
          {row.kind.replace("_", " ")} · {row.marks} mark{row.marks === 1 ? "" : "s"}
        </div>
      </div>

      <p className="mt-2 text-sm font-medium text-slate-900">
        Prompt: <span className="font-normal">{row.prompt}</span>
      </p>

      <div className="mt-3 rounded-md bg-slate-50 p-3 text-sm text-slate-700">
        <p className="text-xs uppercase tracking-wider text-slate-500">
          Student response
        </p>
        <p className="mt-1 whitespace-pre-wrap">{row.response_text || "(empty)"}</p>
      </div>

      <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
        <p className="text-xs uppercase tracking-wider text-amber-700">
          LLM suggestion
        </p>
        <p className="mt-1 font-semibold text-amber-900">
          {row.auto_score} / {row.marks}
        </p>
        <p className="mt-1 text-amber-900">{row.auto_feedback}</p>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => submit("accept")}
          className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand/90 disabled:opacity-50"
        >
          {pending ? "Saving..." : "Accept LLM score"}
        </button>
        <div className="flex items-end gap-2">
          <label className="text-xs text-slate-500">
            Override
            <input
              type="number"
              step="0.5"
              min="0"
              max={row.marks}
              value={override}
              onChange={(e) => setOverride(e.target.value)}
              className="mt-1 w-24 rounded-md border border-slate-300 px-2 py-1.5 text-sm shadow-sm"
            />
          </label>
          <button
            type="button"
            disabled={pending || override === ""}
            onClick={() => submit("override")}
            className="rounded-md border border-brand px-3 py-2 text-sm font-medium text-brand hover:bg-brand/5 disabled:opacity-50"
          >
            Save override
          </button>
        </div>
      </div>

      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </li>
  );
}
