"use client";

import { useState, useTransition } from "react";
import { markCompleteAction } from "./actions";

export function MarkCompleteButton({ dayId }: { dayId: number }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      action={(fd) => {
        setError(null);
        start(async () => {
          const res = await markCompleteAction(fd);
          if (!res.ok) setError(res.error);
        });
      }}
    >
      <input type="hidden" name="day_id" value={dayId} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand/90 disabled:opacity-50"
      >
        {pending ? "Saving..." : "Mark lesson complete"}
      </button>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </form>
  );
}
