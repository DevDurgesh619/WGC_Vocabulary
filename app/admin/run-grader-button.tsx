"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

export function RunGraderButton({ pendingCount }: { pendingCount: number }) {
  const router = useRouter();
  const [status, setStatus] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = () =>
    start(async () => {
      setStatus("Running...");
      try {
        const res = await fetch("/api/grade-pending", { method: "POST" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Grader failed.");
        setStatus(
          `Graded ${data.graded ?? 0} answer${data.graded === 1 ? "" : "s"}.${
            data.failed ? ` ${data.failed} failed.` : ""
          }`,
        );
        router.refresh();
      } catch (err) {
        setStatus((err as Error).message);
      }
    });

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={run}
        disabled={pending || pendingCount === 0}
        className="rounded-md border border-brand px-3 py-2 text-sm font-medium text-brand hover:bg-brand/5 disabled:opacity-50"
      >
        {pending
          ? "Running..."
          : pendingCount === 0
            ? "Nothing pending"
            : `Run LLM grader (${pendingCount} pending)`}
      </button>
      {status && <span className="text-xs text-slate-600">{status}</span>}
    </div>
  );
}
