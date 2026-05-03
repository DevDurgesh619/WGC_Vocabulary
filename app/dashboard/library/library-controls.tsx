"use client";

import { useState, useTransition } from "react";

export function JumpToDay({ current }: { current: number }) {
  const [value, setValue] = useState(String(current));
  const [pending, start] = useTransition();

  function go(n: number) {
    const clamped = Math.max(1, Math.min(150, Math.floor(n)));
    start(() => {
      window.location.href = `/dashboard/library?day=${clamped}`;
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const n = Number(value);
        if (Number.isFinite(n)) go(n);
      }}
      className="flex items-center gap-2"
    >
      <label className="text-xs uppercase tracking-wider text-slate-500">
        Jump to day
      </label>
      <input
        type="number"
        min={1}
        max={150}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm shadow-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
      />
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-brand px-3 py-1 text-xs font-medium text-white hover:bg-brand-deep disabled:opacity-50"
      >
        Go
      </button>
    </form>
  );
}
