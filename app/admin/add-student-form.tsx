"use client";

import { useState, useTransition } from "react";
import { addStudent } from "./actions";

export function AddStudentForm() {
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ email: string; password: string } | null>(
    null,
  );
  const [pending, start] = useTransition();
  const today = new Date().toISOString().slice(0, 10);

  return (
    <form
      action={(fd) => {
        setError(null);
        setSuccess(null);
        start(async () => {
          const res = await addStudent(fd);
          if (res.ok) {
            setSuccess({ email: res.email, password: res.password });
            (document.getElementById("add-student-form") as HTMLFormElement)?.reset();
          } else {
            setError(res.error);
          }
        });
      }}
      id="add-student-form"
      className="grid gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-2"
    >
      <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
        Full name
        <input
          type="text"
          name="full_name"
          required
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-accent focus:outline-none focus:ring-1 focus:ring-brand-accent"
        />
      </label>

      <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
        Email
        <input
          type="email"
          name="email"
          required
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-accent focus:outline-none focus:ring-1 focus:ring-brand-accent"
        />
      </label>

      <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
        Temporary password
        <input
          type="text"
          name="password"
          required
          minLength={8}
          placeholder="At least 8 characters"
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm shadow-sm focus:border-brand-accent focus:outline-none focus:ring-1 focus:ring-brand-accent"
        />
        <span className="mt-1 block text-xs text-slate-500">
          Share this with the student. They&rsquo;ll use it to sign in at /login.
        </span>
      </label>

      <label className="block text-sm font-medium text-slate-700">
        Start date
        <input
          type="date"
          name="start_date"
          required
          defaultValue={today}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-accent focus:outline-none focus:ring-1 focus:ring-brand-accent"
        />
      </label>

      <label className="block text-sm font-medium text-slate-700">
        Schedule mode
        <select
          name="schedule_mode"
          defaultValue="roll_forward"
          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-brand-accent focus:outline-none focus:ring-1 focus:ring-brand-accent"
        >
          <option value="roll_forward">Roll-forward</option>
          <option value="fixed">Fixed-calendar</option>
        </select>
      </label>

      <label className="block text-sm font-medium text-slate-700">
        Grade <span className="font-normal text-slate-500">(optional)</span>
        <select
          name="grade"
          defaultValue=""
          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-brand-accent focus:outline-none focus:ring-1 focus:ring-brand-accent"
        >
          <option value="">—</option>
          <option value="8">Grade 8</option>
          <option value="9">Grade 9</option>
          <option value="10">Grade 10</option>
          <option value="11">Grade 11</option>
          <option value="12">Grade 12</option>
        </select>
      </label>

      <label className="block text-sm font-medium text-slate-700">
        Mobile <span className="font-normal text-slate-500">(optional)</span>
        <input
          type="tel"
          name="mobile"
          inputMode="tel"
          placeholder="10-digit number"
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-accent focus:outline-none focus:ring-1 focus:ring-brand-accent"
        />
      </label>

      {error && <p className="text-sm text-red-600 sm:col-span-2">{error}</p>}
      {success && (
        <div className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800 sm:col-span-2">
          <p className="font-medium">Student created.</p>
          <p className="mt-1">
            Email: <span className="font-mono">{success.email}</span>
          </p>
          <p>
            Password: <span className="font-mono">{success.password}</span>
          </p>
          <p className="mt-1 text-xs">
            Share these credentials with the student so they can sign in at /login.
          </p>
        </div>
      )}

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand/90 disabled:opacity-50 sm:col-span-2 sm:justify-self-start"
      >
        {pending ? "Creating..." : "Create student"}
      </button>
    </form>
  );
}
