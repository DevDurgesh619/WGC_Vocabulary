"use client";

import { useState, useTransition } from "react";
import { revealAnswersAction } from "@/app/dashboard/quiz/actions";

export function RevealAnswersButton({ attemptId }: { attemptId: number }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function go() {
    if (
      !confirm(
        "Reveal the answer key for this quiz? You'll see what was right and wrong, but you won't be able to retake this quiz again.",
      )
    ) {
      return;
    }
    setError(null);
    start(async () => {
      const res = await revealAnswersAction(attemptId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      window.location.reload();
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={go}
        disabled={pending}
        className="rounded-md border border-amber-500 bg-white px-4 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
      >
        {pending ? "Revealing..." : "Reveal answers (forfeits remaining retakes)"}
      </button>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </>
  );
}
