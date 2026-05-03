"use client";

import { useState, useTransition } from "react";
import { resetQuizForStudentAction } from "@/app/admin/students/[id]/actions";

export function ResetQuizButton({
  studentId,
  quizId,
  attemptsCount,
}: {
  studentId: string;
  quizId: number;
  attemptsCount: number;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function go() {
    if (
      !confirm(
        `Delete all ${attemptsCount} attempt${attemptsCount === 1 ? "" : "s"} this student has on this quiz? They'll be able to retake it from scratch. This cannot be undone.`,
      )
    ) {
      return;
    }
    setError(null);
    start(async () => {
      const fd = new FormData();
      fd.set("student_id", studentId);
      fd.set("quiz_id", String(quizId));
      const res = await resetQuizForStudentAction(fd);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      window.location.href = `/admin/students/${studentId}`;
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={go}
        disabled={pending}
        className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
      >
        {pending ? "Resetting..." : `Reset (delete ${attemptsCount} attempt${attemptsCount === 1 ? "" : "s"})`}
      </button>
      {error && <span className="text-xs text-red-700">{error}</span>}
    </>
  );
}
