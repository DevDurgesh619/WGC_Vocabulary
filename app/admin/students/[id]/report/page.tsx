import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveTodayDayNumber } from "@/lib/schedule";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";

export default async function StudentReportPage({
  params,
}: {
  params: { id: string };
}) {
  const studentId = params.id;
  const admin = createAdminClient();

  const { data: profile } = await admin
    .from("profiles")
    .select("email, full_name, role")
    .eq("id", studentId)
    .maybeSingle();
  if (!profile || profile.role !== "student") notFound();

  const { data: student } = await admin
    .from("students")
    .select("start_date, schedule_mode, status, grade, mobile")
    .eq("user_id", studentId)
    .single();
  if (!student) notFound();

  const [
    resolved,
    streakRes,
    masteryRes,
    attemptsRes,
    risksRes,
    completedDaysRes,
  ] = await Promise.all([
    resolveTodayDayNumber(admin, studentId),
    admin
      .from("streaks")
      .select("current_streak, longest_streak")
      .eq("student_id", studentId)
      .maybeSingle(),
    admin
      .from("word_mastery")
      .select("mastery_level")
      .eq("student_id", studentId),
    admin
      .from("quiz_attempts")
      .select(
        "id, total_score, max_score, status, submitted_at, attempt_number, quizzes!inner(kind, title)",
      )
      .eq("student_id", studentId)
      .order("submitted_at", { ascending: false }),
    admin
      .from("risk_flags")
      .select("kind, triggered_at, resolved_at")
      .eq("student_id", studentId),
    admin
      .from("lesson_views")
      .select("day_id", { count: "exact", head: true })
      .eq("student_id", studentId)
      .eq("completed", true),
  ]);

  const masteryByLevel = [0, 0, 0, 0, 0];
  for (const m of masteryRes.data ?? []) {
    const lvl = (m.mastery_level as number) ?? 0;
    if (lvl >= 0 && lvl <= 4) masteryByLevel[lvl]++;
  }

  const avgByKind = new Map<string, { sum: number; max: number; n: number }>();
  for (const a of attemptsRes.data ?? []) {
    const kind = (a.quizzes as unknown as { kind: string }).kind;
    if (!avgByKind.has(kind)) avgByKind.set(kind, { sum: 0, max: 0, n: 0 });
    const c = avgByKind.get(kind)!;
    c.sum += (a.total_score as number | null) ?? 0;
    c.max += a.max_score as number;
    c.n += 1;
  }

  const openRisks = (risksRes.data ?? []).filter((r) => !r.resolved_at);

  return (
    <main className="min-h-screen bg-white px-8 py-10 print:p-0 print:bg-white">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center justify-between print:hidden">
          <Link
            href={`/admin/students/${studentId}`}
            className="text-sm font-medium text-brand-accent hover:underline"
          >
            ← Back
          </Link>
          <PrintButton />
        </div>

        <div className="mt-6">
          <p className="text-xs uppercase tracking-widest text-brand">
            Wallick Global Consulting · Vocabulary Mastery · Progress Report
          </p>
          <h1 className="mt-1 font-display text-3xl italic text-slate-900">
            {profile.full_name || profile.email}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {profile.email} · started {student.start_date} · status{" "}
            <span className="capitalize">{student.status}</span>
            {student.grade && (
              <>
                {" "}· grade <span>{student.grade}</span>
              </>
            )}
            {student.mobile && (
              <>
                {" "}· mobile <span>{student.mobile}</span>
              </>
            )}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Generated {new Date().toLocaleString()}
          </p>
        </div>

        <hr className="my-6 border-slate-200" />

        <section>
          <h2 className="text-base font-semibold text-brand">Summary</h2>
          <dl className="mt-3 grid grid-cols-2 gap-y-2 text-sm sm:grid-cols-4">
            <Row label="Day" value={`${resolved.day_number} / 150`} />
            <Row label="Days completed" value={`${completedDaysRes.count ?? 0}`} />
            <Row
              label="Streak"
              value={`${streakRes.data?.current_streak ?? 0} (best ${
                streakRes.data?.longest_streak ?? 0
              })`}
            />
            <Row
              label="Words mastered"
              value={`${masteryByLevel[3] + masteryByLevel[4]}`}
            />
            <Row
              label="Schedule mode"
              value={student.schedule_mode.replace("_", "-")}
            />
            <Row label="Open risk flags" value={`${openRisks.length}`} />
          </dl>
        </section>

        {avgByKind.size > 0 && (
          <section className="mt-6">
            <h2 className="text-base font-semibold text-brand">
              Average score by quiz kind
            </h2>
            <table className="mt-2 w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="pb-1">Kind</th>
                  <th className="pb-1">Attempts</th>
                  <th className="pb-1">Total</th>
                  <th className="pb-1">Average</th>
                </tr>
              </thead>
              <tbody>
                {[...avgByKind.entries()].map(([kind, v]) => (
                  <tr key={kind} className="border-t border-slate-100">
                    <td className="py-1 capitalize text-slate-700">{kind}</td>
                    <td className="py-1 text-slate-700">{v.n}</td>
                    <td className="py-1 text-slate-700">
                      {v.sum.toFixed(1)} / {v.max}
                    </td>
                    <td className="py-1 text-slate-900">
                      {v.max > 0 ? `${Math.round((v.sum / v.max) * 100)}%` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <section className="mt-6">
          <h2 className="text-base font-semibold text-brand">Attempt history</h2>
          {(attemptsRes.data ?? []).length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No attempts yet.</p>
          ) : (
            <table className="mt-2 w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="pb-1">Date</th>
                  <th className="pb-1">Quiz</th>
                  <th className="pb-1">Score</th>
                </tr>
              </thead>
              <tbody>
                {(attemptsRes.data ?? []).map((a) => {
                  const q = a.quizzes as unknown as {
                    kind: string;
                    title: string;
                  };
                  return (
                    <tr key={a.id} className="border-t border-slate-100">
                      <td className="py-1 text-slate-600">
                        {new Date(
                          a.submitted_at as string,
                        ).toLocaleDateString()}
                      </td>
                      <td className="py-1 text-slate-700">
                        {q.title}
                        <span className="ml-1 text-xs text-slate-500">
                          (#{a.attempt_number})
                        </span>
                      </td>
                      <td className="py-1 text-slate-900">
                        {(a.total_score as number | null)?.toFixed(1) ?? "—"} /{" "}
                        {a.max_score}
                        {a.status !== "graded" && (
                          <span className="ml-1 text-xs capitalize text-amber-700">
                            ({(a.status as string).replace("_", " ")})
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        {openRisks.length > 0 && (
          <section className="mt-6">
            <h2 className="text-base font-semibold text-brand">Open risk flags</h2>
            <ul className="mt-2 list-disc pl-5 text-sm text-slate-700">
              {openRisks.map((r, i) => (
                <li key={i} className="capitalize">
                  {(r.kind as string).replace("_", " ")} — triggered{" "}
                  {new Date(r.triggered_at as string).toLocaleDateString()}
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="mt-10 text-xs text-slate-400 print:mt-6">
          Mastery levels — L0:{masteryByLevel[0]} · L1:{masteryByLevel[1]} · L2:
          {masteryByLevel[2]} · L3:{masteryByLevel[3]} · L4:{masteryByLevel[4]}.
        </p>
      </div>
    </main>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-xs uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className="text-slate-900">{value}</dd>
    </>
  );
}
