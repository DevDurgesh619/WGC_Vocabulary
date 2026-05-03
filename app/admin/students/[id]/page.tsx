import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveTodayDayNumber } from "@/lib/schedule";
import { SiteHeader } from "@/components/site-header";
import {
  ScheduleControls,
  ResolveRiskButton,
  ResetPasswordForm,
} from "./controls";

export const dynamic = "force-dynamic";

export default async function StudentDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const studentId = params.id;
  const admin = createAdminClient();

  // Profile + students row.
  const { data: profile } = await admin
    .from("profiles")
    .select("email, full_name, role")
    .eq("id", studentId)
    .maybeSingle();
  if (!profile || profile.role !== "student") notFound();

  const { data: student } = await admin
    .from("students")
    .select(
      "user_id, start_date, schedule_mode, day_override, status, enrolled_at, grade, mobile",
    )
    .eq("user_id", studentId)
    .single();
  if (!student) notFound();

  const [
    resolved,
    streakRes,
    masteryRes,
    attemptsRes,
    answersRes,
    risksRes,
    sessionsRes,
    completedDaysRes,
    strugglesRes,
  ] = await Promise.all([
    resolveTodayDayNumber(admin, studentId),
    admin
      .from("streaks")
      .select("current_streak, longest_streak, last_activity_date")
      .eq("student_id", studentId)
      .maybeSingle(),
    admin
      .from("word_mastery")
      .select("mastery_level")
      .eq("student_id", studentId),
    admin
      .from("quiz_attempts")
      .select(
        "id, total_score, max_score, status, submitted_at, attempt_number, tab_switches, quizzes!inner(kind, title)",
      )
      .eq("student_id", studentId)
      .order("submitted_at", { ascending: false }),
    admin
      .from("quiz_answers")
      .select(
        "attempt_id, auto_score, final_score, graded_by, " +
          "quiz_questions!inner(section, marks, prompt)",
      )
      .in("attempt_id", []) // filled by a sub-query below
      .limit(0),
    admin
      .from("risk_flags")
      .select("id, kind, triggered_at, resolved_at, note")
      .eq("student_id", studentId)
      .order("triggered_at", { ascending: false }),
    admin
      .from("sessions_log")
      .select("signed_in_at, last_seen_at")
      .eq("student_id", studentId)
      .order("last_seen_at", { ascending: false })
      .limit(10),
    admin
      .from("lesson_views")
      .select("day_id", { count: "exact", head: true })
      .eq("student_id", studentId)
      .eq("completed", true),
    admin
      .from("word_mastery")
      .select(
        "attempts, correct, mastery_level, last_attempt_at, words!inner(word, meaning)",
      )
      .eq("student_id", studentId)
      .gte("attempts", 2),
  ]);

  // Re-fetch answers now that we know the attempt IDs.
  type AnswerRow = {
    attempt_id: number;
    auto_score: number | null;
    final_score: number | null;
    graded_by: string;
    quiz_questions: { section: string | null; marks: number; prompt: string };
  };
  let answers: AnswerRow[] = [];
  const attemptIds = (attemptsRes.data ?? []).map((a) => a.id as number);
  if (attemptIds.length > 0) {
    const res = await admin
      .from("quiz_answers")
      .select(
        "attempt_id, auto_score, final_score, graded_by, " +
          "quiz_questions!inner(section, marks, prompt)",
      )
      .in("attempt_id", attemptIds);
    answers = (res.data ?? []) as unknown as AnswerRow[];
  }
  void answersRes; // silence unused

  // Section breakdown per attempt.
  type Sec = { score: number; max: number; pending: number };
  const sectionByAttempt = new Map<number, Map<string, Sec>>();
  for (const a of answers) {
    const aid = a.attempt_id;
    const sec = a.quiz_questions.section ?? "—";
    if (!sectionByAttempt.has(aid))
      sectionByAttempt.set(aid, new Map<string, Sec>());
    const m = sectionByAttempt.get(aid)!;
    if (!m.has(sec)) m.set(sec, { score: 0, max: 0, pending: 0 });
    const cur = m.get(sec)!;
    cur.max += a.quiz_questions.marks;
    if (a.graded_by === "pending") cur.pending += 1;
    else cur.score += Number(a.final_score ?? a.auto_score) || 0;
  }

  // Mastery counts.
  const masteryByLevel = [0, 0, 0, 0, 0]; // index 0..4
  for (const m of masteryRes.data ?? []) {
    const lvl = (m.mastery_level as number) ?? 0;
    if (lvl >= 0 && lvl <= 4) masteryByLevel[lvl]++;
  }

  // Average score by quiz kind.
  const avgByKind = new Map<string, { sum: number; max: number; n: number }>();
  for (const a of attemptsRes.data ?? []) {
    const kind = (a.quizzes as unknown as { kind: string }).kind;
    if (!avgByKind.has(kind)) avgByKind.set(kind, { sum: 0, max: 0, n: 0 });
    const c = avgByKind.get(kind)!;
    c.sum += (a.total_score as number | null) ?? 0;
    c.max += a.max_score as number;
    c.n += 1;
  }

  // Struggle words: 2+ attempts with <50% accuracy.
  type Struggle = {
    word: string;
    meaning: string;
    attempts: number;
    correct: number;
    last: string | null;
  };
  const struggles: Struggle[] = (strugglesRes.data ?? [])
    .filter(
      (m) =>
        ((m.correct as number) ?? 0) /
          Math.max(1, (m.attempts as number) ?? 1) <
        0.5,
    )
    .map((m) => ({
      word: (m.words as unknown as { word: string }).word,
      meaning: (m.words as unknown as { meaning: string }).meaning,
      attempts: (m.attempts as number) ?? 0,
      correct: (m.correct as number) ?? 0,
      last: (m.last_attempt_at as string | null) ?? null,
    }))
    .sort((a, b) => b.attempts - a.attempts)
    .slice(0, 25);

  const openRisks = (risksRes.data ?? []).filter((r) => !r.resolved_at);
  const resolvedRisks = (risksRes.data ?? []).filter((r) => r.resolved_at);

  return (
    <main className="min-h-screen bg-surface-soft">
      <SiteHeader homeHref="/admin" />
      <div className="container max-w-4xl py-8">
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/admin"
            className="text-sm font-medium text-brand hover:underline"
          >
            ← Back to roster
          </Link>
          <div className="flex gap-2 print:hidden">
            <a
              href={`/admin/students/${studentId}/report`}
              className="rounded-md border border-brand px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand/5"
            >
              Printable report
            </a>
            <a
              href={`/api/students/${studentId}/export.csv`}
              className="rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand/90"
            >
              Download CSV
            </a>
          </div>
        </div>

        <header className="mt-4">
          <h1 className="text-3xl font-semibold tracking-tight text-brand">
            {profile.full_name || profile.email}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {profile.email} · started {student.start_date} · status{" "}
            <span className="font-medium capitalize text-slate-700">
              {student.status}
            </span>
            {student.grade && (
              <>
                {" "}· grade{" "}
                <span className="font-medium text-slate-700">
                  {student.grade}
                </span>
              </>
            )}
            {student.mobile && (
              <>
                {" "}· mobile{" "}
                <span className="font-medium text-slate-700">
                  {student.mobile}
                </span>
              </>
            )}
          </p>
        </header>

        {/* Stat tiles */}
        <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label="Day" value={`${resolved.day_number} / 150`} />
          <Tile
            label="Days completed"
            value={`${completedDaysRes.count ?? 0}`}
          />
          <Tile
            label="Current streak"
            value={`${streakRes.data?.current_streak ?? 0}`}
            sub={`longest ${streakRes.data?.longest_streak ?? 0}`}
          />
          <Tile
            label="Words mastered"
            value={`${masteryByLevel[3] + masteryByLevel[4]}`}
            sub="level 3+"
          />
        </section>

        {/* Risk flags */}
        <section className="mt-8 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-brand">Risk flags</h2>
          {openRisks.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No open risk flags.</p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm">
              {openRisks.map((r) => (
                <li
                  key={r.id}
                  className="flex items-center justify-between rounded-md border border-red-200 bg-red-50 px-3 py-2"
                >
                  <div>
                    <p className="font-medium capitalize text-red-900">
                      {(r.kind as string).replace("_", " ")}
                    </p>
                    <p className="text-xs text-red-800">
                      Triggered{" "}
                      {new Date(r.triggered_at as string).toLocaleDateString()}
                    </p>
                  </div>
                  <ResolveRiskButton flagId={r.id as number} />
                </li>
              ))}
            </ul>
          )}
          {resolvedRisks.length > 0 && (
            <details className="mt-3 text-xs text-slate-600">
              <summary className="cursor-pointer hover:underline">
                {resolvedRisks.length} resolved
              </summary>
              <ul className="mt-2 space-y-1">
                {resolvedRisks.map((r) => (
                  <li key={r.id} className="capitalize">
                    {(r.kind as string).replace("_", " ")} — resolved{" "}
                    {new Date(r.resolved_at as string).toLocaleDateString()}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        {/* Schedule controls */}
        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm print:hidden">
          <h2 className="text-base font-semibold text-brand">Schedule</h2>
          <p className="mt-1 text-xs text-slate-500">
            Currently:{" "}
            <span className="font-medium capitalize">
              {student.schedule_mode.replace("_", "-")}
            </span>
            {student.day_override != null && (
              <>
                {" "}· override day{" "}
                <span className="font-medium">{student.day_override}</span>
              </>
            )}
          </p>
          <div className="mt-4">
            <ScheduleControls
              student={{
                user_id: student.user_id,
                schedule_mode: student.schedule_mode as
                  | "roll_forward"
                  | "fixed",
                day_override: (student.day_override as number | null) ?? null,
                status: student.status as "active" | "paused" | "completed",
              }}
            />
          </div>
          <div className="mt-6 border-t border-slate-100 pt-4">
            <ResetPasswordForm studentId={student.user_id} />
          </div>
        </section>

        {/* Average score */}
        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-brand">Average score</h2>
          {avgByKind.size === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No quizzes taken yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {[...avgByKind.entries()].map(([kind, v]) => (
                <li
                  key={kind}
                  className="flex items-center justify-between py-2"
                >
                  <span className="capitalize text-slate-700">{kind}</span>
                  <span className="text-slate-900">
                    {v.max > 0
                      ? `${Math.round((v.sum / v.max) * 100)}%`
                      : "—"}{" "}
                    <span className="ml-1 text-xs text-slate-500">
                      ({v.sum.toFixed(1)}/{v.max} across {v.n} attempt
                      {v.n === 1 ? "" : "s"})
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Attempts */}
        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-brand">Attempt history</h2>
          {(attemptsRes.data ?? []).length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No attempts yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {(attemptsRes.data ?? []).map((a) => {
                const q = a.quizzes as unknown as { kind: string; title: string };
                const secs = sectionByAttempt.get(a.id as number);
                const switches = (a.tab_switches as number | null) ?? 0;
                return (
                  <li key={a.id} className="py-3">
                    <a
                      href={`/admin/students/${studentId}/attempts/${a.id}`}
                      className="-mx-2 block rounded px-2 py-1 hover:bg-slate-50"
                    >
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <p className="font-medium text-slate-900">{q.title}</p>
                        <p className="text-xs text-slate-500">
                          {new Date(
                            a.submitted_at as string,
                          ).toLocaleString()}{" "}
                          · attempt #{a.attempt_number} · {q.kind}
                          {a.status !== "graded" && (
                            <span className="ml-2 capitalize text-amber-700">
                              {(a.status as string).replace("_", " ")}
                            </span>
                          )}
                          {switches > 0 && (
                            <span
                              className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                switches <= 2
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-red-100 text-red-800"
                              }`}
                            >
                              {switches} leave{switches === 1 ? "" : "s"}
                            </span>
                          )}
                        </p>
                      </div>
                      <p className="text-base text-slate-900">
                        {(a.total_score as number | null)?.toFixed(1) ?? "—"}/
                        {a.max_score}
                      </p>
                    </div>
                    </a>
                    {secs && secs.size > 1 && (
                      <ul className="mt-2 flex flex-wrap gap-2 text-xs text-slate-600">
                        {[...secs.entries()].map(([sec, v]) => (
                          <li
                            key={sec}
                            className="rounded bg-slate-100 px-2 py-0.5"
                          >
                            {sec}: {v.score.toFixed(1)}/{v.max}
                            {v.pending > 0 && (
                              <span className="ml-1 text-amber-700">
                                +{v.pending}p
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Struggle words */}
        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-brand">Struggle words</h2>
          <p className="mt-1 text-xs text-slate-500">
            Words attempted at least twice with under 50% accuracy.
          </p>
          {struggles.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">
              None yet — either too few attempts, or accuracy is above the
              threshold.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {struggles.map((s) => (
                <li
                  key={s.word}
                  className="flex items-baseline justify-between gap-2 py-2"
                >
                  <div>
                    <p className="font-medium text-slate-900">{s.word}</p>
                    <p className="text-xs text-slate-500">{s.meaning}</p>
                  </div>
                  <p className="text-xs text-slate-600">
                    {s.correct}/{s.attempts} correct
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Sessions */}
        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm print:hidden">
          <h2 className="text-base font-semibold text-brand">Recent sessions</h2>
          {(sessionsRes.data ?? []).length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No sign-ins yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {(sessionsRes.data ?? []).map((s, i) => (
                <li key={i} className="py-2 text-slate-700">
                  {new Date(s.last_seen_at as string).toLocaleString()}
                </li>
              ))}
            </ul>
          )}
        </section>

        <p className="mt-10 text-xs text-slate-500">
          Mastery levels — 0: not yet attempted, 1: 1 attempt, 2: 2 attempts ≥60%,
          3: 3 attempts ≥75%, 4: 4 attempts ≥90%. Counts:{" "}
          {masteryByLevel.map((c, i) => `L${i}:${c}`).join(" · ")}.
        </p>
      </div>
    </main>
  );
}

function Tile({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-brand">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}
