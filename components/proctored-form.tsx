"use client";

import { useEffect, useState } from "react";

/**
 * Wraps a quiz/test form with proctoring:
 *   - Counts visibilitychange + blur events as tab-switch violations.
 *   - Shows a full-screen overlay that blocks interaction until the student
 *     clicks "Resume" — the count keeps climbing while they're away.
 *   - Adds beforeunload so closing/navigating shows the browser's native dialog.
 *   - Posts the running count as a hidden `tab_switches` field on submit.
 *
 * Browsers cannot truly *prevent* tab switches; this is a deterrent + audit log.
 * The counsellor sees the final count on the attempt review page.
 */
export function ProctoredForm({ children }: { children: React.ReactNode }) {
  const [violations, setViolations] = useState(0);
  const [showOverlay, setShowOverlay] = useState(false);

  useEffect(() => {
    function bump() {
      setViolations((n) => n + 1);
      setShowOverlay(true);
    }

    function onVisibility() {
      if (document.visibilityState === "hidden") bump();
    }

    function onBlur() {
      // Only count blur if the page is also hidden — otherwise typing into a
      // form field, opening a select dropdown, etc. spuriously fires blur.
      if (document.visibilityState === "hidden") bump();
    }

    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = "";
    }

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  return (
    <>
      <input type="hidden" name="tab_switches" value={violations} />
      {children}
      {showOverlay && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/85 p-6">
          <div className="max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center shadow-xl">
            <p className="text-xs uppercase tracking-widest text-brand">
              Stay on this page
            </p>
            <h2 className="mt-2 font-display text-xl italic text-slate-900">
              You left the test
            </h2>
            <p className="mt-3 text-sm text-slate-600">
              Switching tabs, opening another window, or minimising during a
              quiz is recorded for your counsellor to review.
            </p>
            <p className="mt-4 text-sm font-semibold text-brand-deep">
              {violations} {violations === 1 ? "time" : "times"} so far.
            </p>
            <button
              type="button"
              onClick={() => setShowOverlay(false)}
              className="mt-5 inline-flex items-center justify-center rounded-full bg-brand px-5 py-2 text-xs font-medium uppercase tracking-wider text-white shadow-sm transition hover:bg-brand-deep"
            >
              Resume test
            </button>
          </div>
        </div>
      )}
    </>
  );
}
