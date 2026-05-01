"use client";

import { useState, useTransition } from "react";
import {
  updateScheduleAction,
  setDayOverrideAction,
  updateStudentStatusAction,
  resolveRiskFlagAction,
  resetPasswordAction,
} from "./actions";

type Student = {
  user_id: string;
  schedule_mode: "roll_forward" | "fixed";
  day_override: number | null;
  status: "active" | "paused" | "completed";
};

export function ScheduleControls({ student }: { student: Student }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [mode, setMode] = useState(student.schedule_mode);
  const [override, setOverride] = useState(
    student.day_override == null ? "" : String(student.day_override),
  );
  const [status, setStatus] = useState(student.status);

  const submitMode = (next: "roll_forward" | "fixed") => {
    if (next === mode) return;
    const desc =
      next === "fixed"
        ? "Switch to fixed-calendar? Day-N becomes the N-th calendar day after start; missed days appear as gaps."
        : "Switch to roll-forward? The student's day advances when they complete a lesson, regardless of date.";
    if (!confirm(desc)) return;
    const fd = new FormData();
    fd.set("student_id", student.user_id);
    fd.set("schedule_mode", next);
    setError(null);
    start(async () => {
      const res = await updateScheduleAction(fd);
      if (res.ok) setMode(next);
      else setError(res.error);
    });
  };

  const submitOverride = () => {
    const fd = new FormData();
    fd.set("student_id", student.user_id);
    fd.set("day_override", override);
    setError(null);
    start(async () => {
      const res = await setDayOverrideAction(fd);
      if (!res.ok) setError(res.error);
    });
  };

  const submitStatus = (next: "active" | "paused" | "completed") => {
    if (next === status) return;
    if (next === "paused" && !confirm("Pause this student? They will keep access but the dashboard advancement won't push past their current day.")) return;
    const fd = new FormData();
    fd.set("student_id", student.user_id);
    fd.set("status", next);
    setError(null);
    start(async () => {
      const res = await updateStudentStatusAction(fd);
      if (res.ok) setStatus(next);
      else setError(res.error);
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs uppercase tracking-wider text-slate-500">
          Schedule mode
        </p>
        <div className="mt-2 inline-flex rounded-md border border-slate-200">
          <button
            type="button"
            disabled={pending}
            onClick={() => submitMode("roll_forward")}
            className={`px-3 py-1.5 text-sm ${
              mode === "roll_forward"
                ? "bg-brand text-white"
                : "bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            Roll-forward
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => submitMode("fixed")}
            className={`border-l border-slate-200 px-3 py-1.5 text-sm ${
              mode === "fixed"
                ? "bg-brand text-white"
                : "bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            Fixed-calendar
          </button>
        </div>
      </div>

      <div>
        <p className="text-xs uppercase tracking-wider text-slate-500">
          Day override
        </p>
        <p className="text-xs text-slate-500">
          Force the dashboard to a specific day. Leave blank to use the schedule.
        </p>
        <div className="mt-2 flex items-center gap-2">
          <input
            type="number"
            min={1}
            max={150}
            value={override}
            onChange={(e) => setOverride(e.target.value)}
            placeholder="—"
            className="w-24 rounded-md border border-slate-300 px-2 py-1.5 text-sm shadow-sm"
          />
          <button
            type="button"
            disabled={pending}
            onClick={submitOverride}
            className="rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand/90 disabled:opacity-50"
          >
            Save
          </button>
          {override !== "" && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setOverride("");
                const fd = new FormData();
                fd.set("student_id", student.user_id);
                fd.set("day_override", "");
                start(async () => {
                  await setDayOverrideAction(fd);
                });
              }}
              className="text-xs text-slate-500 hover:underline"
            >
              clear
            </button>
          )}
        </div>
      </div>

      <div>
        <p className="text-xs uppercase tracking-wider text-slate-500">Status</p>
        <select
          value={status}
          disabled={pending}
          onChange={(e) =>
            submitStatus(e.target.value as "active" | "paused" | "completed")
          }
          className="mt-2 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm shadow-sm"
        >
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="completed">Completed</option>
        </select>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

export function ResetPasswordForm({ studentId }: { studentId: string }) {
  const [password, setPassword] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = () => {
    if (!confirm("Reset this student's password? Their old password will stop working immediately.")) return;
    const fd = new FormData();
    fd.set("student_id", studentId);
    fd.set("password", password);
    setError(null);
    setDone(null);
    start(async () => {
      const res = await resetPasswordAction(fd);
      if (res.ok) {
        setDone(res.password);
        setPassword("");
      } else {
        setError(res.error);
      }
    });
  };

  return (
    <div>
      <p className="text-xs uppercase tracking-wider text-slate-500">
        Reset password
      </p>
      <p className="text-xs text-slate-500">
        Set a new temporary password and share it with the student. Their old
        password stops working as soon as you save.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <input
          type="text"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={8}
          placeholder="New password (8+ chars)"
          className="w-56 rounded-md border border-slate-300 px-2 py-1.5 font-mono text-sm shadow-sm"
        />
        <button
          type="button"
          disabled={pending || password.length < 8}
          onClick={submit}
          className="rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand/90 disabled:opacity-50"
        >
          Save
        </button>
      </div>
      {done && (
        <p className="mt-2 rounded-md border border-green-200 bg-green-50 p-2 text-xs text-green-900">
          Password reset. Share with the student:{" "}
          <span className="font-mono">{done}</span>
        </p>
      )}
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function ResolveRiskButton({ flagId }: { flagId: number }) {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (done) return <span className="text-xs text-green-700">Resolved.</span>;

  const submit = () => {
    if (!confirm("Mark this risk flag as resolved? Use after talking to the student.")) return;
    const fd = new FormData();
    fd.set("flag_id", String(flagId));
    setError(null);
    start(async () => {
      const res = await resolveRiskFlagAction(fd);
      if (res.ok) setDone(true);
      else setError(res.error);
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={submit}
        disabled={pending}
        className="text-xs font-medium text-brand-accent hover:underline disabled:opacity-50"
      >
        Mark resolved
      </button>
      {error && <span className="ml-2 text-xs text-red-600">{error}</span>}
    </>
  );
}
