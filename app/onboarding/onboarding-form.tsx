"use client";

import { useState, useTransition } from "react";
import { completeOnboardingAction } from "./actions";

export function OnboardingForm({
  defaultName,
}: {
  defaultName: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      action={(fd) => {
        setError(null);
        start(async () => {
          const res = await completeOnboardingAction(fd);
          if (res && !res.ok) setError(res.error);
        });
      }}
      className="space-y-5"
    >
      <label className="block text-sm font-medium text-slate-700">
        Full name
        <input
          type="text"
          name="full_name"
          required
          defaultValue={defaultName}
          autoComplete="name"
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </label>

      <label className="block text-sm font-medium text-slate-700">
        Grade / class
        <select
          name="grade"
          required
          defaultValue=""
          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        >
          <option value="" disabled>
            Choose your grade
          </option>
          <option value="8">Grade 8</option>
          <option value="9">Grade 9</option>
          <option value="10">Grade 10</option>
          <option value="11">Grade 11</option>
          <option value="12">Grade 12</option>
        </select>
      </label>

      <label className="block text-sm font-medium text-slate-700">
        Mobile number
        <input
          type="tel"
          name="mobile"
          required
          autoComplete="tel"
          inputMode="tel"
          placeholder="10-digit number"
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
        <span className="mt-1 block text-xs text-slate-500">
          We use this only so your counsellor can reach you. Digits only — country
          code is optional.
        </span>
      </label>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-full bg-brand px-5 py-3 text-sm font-medium text-white shadow-sm transition hover:bg-brand-deep disabled:opacity-50"
      >
        {pending ? "Saving..." : "Save and start Day 1"}
      </button>
    </form>
  );
}
