import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { SignOutButton } from "@/components/sign-out-button";
import { SiteHeader } from "@/components/site-header";
import { AddStudentForm } from "./add-student-form";
import { RunGraderButton } from "./run-grader-button";
import { resolveTodayDayNumber } from "@/lib/schedule";

export const dynamic = "force-dynamic";

type StudentRow = {
  user_id: string;
  start_date: string;
  schedule_mode: "roll_forward" | "fixed";
  status: string;
  email: string;
  full_name: string | null;
};

export default async function AdminPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, email")
    .eq("id", user.id)
    .single();

  const admin = createAdminClient();

  // Roster + auxiliary data, in parallel.
  const [
    studentsRes,
    sessionsRes,
    attemptsRes,
    risksRes,
    daysCount,
    clustersCount,
    wordsCount,
    quizzesCount,
    questionsCount,
    pendingCount,
    queueCount,
  ] = await Promise.all([
    admin
      .from("students")
      .select("user_id, start_date, schedule_mode, status, enrolled_at")
      .order("enrolled_at", { ascending: false }),
    admin
      .from("sessions_log")
      .select("student_id, last_seen_at")
      .order("last_seen_at", { ascending: false }),
    admin
      .from("quiz_attempts")
      .select(
        "student_id, total_score, max_score, submitted_at, status, quizzes!inner(kind, title)",
      )
      .order("submitted_at", { ascending: false }),
    admin
      .from("risk_flags")
      .select("student_id, kind")
      .is("resolved_at", null),
    admin.from("days").select("*", { count: "exact", head: true }),
    admin.from("clusters").select("*", { count: "exact", head: true }),
    admin.from("words").select("*", { count: "exact", head: true }),
    admin.from("quizzes").select("*", { count: "exact", head: true }),
    admin.from("quiz_questions").select("*", { count: "exact", head: true }),
    admin
      .from("quiz_answers")
      .select("*", { count: "exact", head: true })
      .eq("graded_by", "pending"),
    admin
      .from("quiz_answers")
      .select("*", { count: "exact", head: true })
      .eq("graded_by", "llm"),
  ]);

  const rawStudents = (studentsRes.data ?? []) as unknown as Array<{
    user_id: string;
    start_date: string;
    schedule_mode: "roll_forward" | "fixed";
    status: string;
    enrolled_at: string;
  }>;

  // Fetch profile names/emails in a follow-up query — PostgREST's auto-detected
  // FK between students.user_id and profiles.id doesn't always resolve, so we
  // do this in two round-trips instead of an embedded join.
  const profilesByUserId = new Map<string, { email: string; full_name: string | null }>();
  if (rawStudents.length > 0) {
    const { data: profiles } = await admin
      .from("profiles")
      .select("id, email, full_name")
      .in(
        "id",
        rawStudents.map((s) => s.user_id),
      );
    for (const p of profiles ?? []) {
      profilesByUserId.set(p.id as string, {
        email: p.email as string,
        full_name: (p.full_name as string | null) ?? null,
      });
    }
  }
  const students: StudentRow[] = rawStudents.map((s) => ({
    user_id: s.user_id,
    start_date: s.start_date,
    schedule_mode: s.schedule_mode,
    status: s.status,
    email: profilesByUserId.get(s.user_id)?.email ?? "—",
    full_name: profilesByUserId.get(s.user_id)?.full_name ?? null,
  }));

  // Last sign-in per student (sessions sorted desc, take first hit).
  const lastSeenByStudent = new Map<string, string>();
  for (const s of sessionsRes.data ?? []) {
    const id = s.student_id as string;
    if (!lastSeenByStudent.has(id))
      lastSeenByStudent.set(id, s.last_seen_at as string);
  }

  // Latest attempt per student.
  type LastAttempt = {
    title: string;
    kind: string;
    total_score: number | null;
    max_score: number;
    submitted_at: string;
    status: string;
  };
  const lastAttemptByStudent = new Map<string, LastAttempt>();
  for (const a of attemptsRes.data ?? []) {
    const id = a.student_id as string;
    if (lastAttemptByStudent.has(id)) continue;
    const q = a.quizzes as unknown as { kind: string; title: string };
    lastAttemptByStudent.set(id, {
      title: q.title,
      kind: q.kind,
      total_score: a.total_score as number | null,
      max_score: a.max_score as number,
      submitted_at: a.submitted_at as string,
      status: a.status as string,
    });
  }

  // Open risk flags grouped by student.
  const risksByStudent = new Map<string, string[]>();
  for (const r of risksRes.data ?? []) {
    const id = r.student_id as string;
    if (!risksByStudent.has(id)) risksByStudent.set(id, []);
    risksByStudent.get(id)!.push(r.kind as string);
  }

  // Resolve today's day per student (parallel).
  const todayByStudent = new Map<string, number>();
  await Promise.all(
    students.map(async (s) => {
      try {
        const r = await resolveTodayDayNumber(admin, s.user_id);
        todayByStudent.set(s.user_id, r.day_number);
      } catch {
        todayByStudent.set(s.user_id, 1);
      }
    }),
  );

  return (
    <main className="min-h-screen bg-surface-soft">
      <SiteHeader rightSlot={<SignOutButton />} homeHref="/admin" />
      <div className="container max-w-5xl py-8">
        <header className="mb-6">
          <p className="text-xs uppercase tracking-widest text-brand">
            Counsellor admin
          </p>
          <h1 className="mt-1 font-display text-3xl italic text-slate-900">
            Welcome, {profile?.full_name || profile?.email}
          </h1>
        </header>

        {/* Grading queue */}
        <section className="mt-8 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-brand">Grading queue</h2>
              <p className="mt-1 text-sm text-slate-500">
                {queueCount.count ?? 0} answer{queueCount.count === 1 ? "" : "s"}{" "}
                awaiting your confirmation. {pendingCount.count ?? 0} more
                haven&rsquo;t been graded by the LLM yet.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <RunGraderButton pendingCount={pendingCount.count ?? 0} />
              <Link
                href="/admin/grading"
                className="rounded-md bg-brand px-3 py-2 text-sm font-medium text-white hover:bg-brand/90"
              >
                Open queue
              </Link>
            </div>
          </div>
        </section>

        {/* Roster */}
        <section className="mt-10">
          <h2 className="text-xl font-semibold text-brand">
            Roster ({students.length})
          </h2>
          {students.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">
              No students yet. Add one below.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Student</th>
                    <th className="px-4 py-2">Day</th>
                    <th className="px-4 py-2">Last sign-in</th>
                    <th className="px-4 py-2">Last score</th>
                    <th className="px-4 py-2">Risk</th>
                    <th className="px-4 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {students.map((s) => {
                    const lastSeen = lastSeenByStudent.get(s.user_id);
                    const lastAttempt = lastAttemptByStudent.get(s.user_id);
                    const risks = risksByStudent.get(s.user_id) ?? [];
                    const today = todayByStudent.get(s.user_id) ?? 1;
                    return (
                      <tr key={s.user_id}>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">
                            {s.full_name || s.email}
                          </p>
                          <p className="text-xs text-slate-500">{s.email}</p>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {today}
                          <span className="ml-1 text-xs text-slate-500">
                            / 150
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {lastSeen ? formatRelative(lastSeen) : "—"}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {lastAttempt ? (
                            <>
                              <span className="font-medium text-slate-800">
                                {lastAttempt.total_score?.toFixed(1) ?? "—"}/
                                {lastAttempt.max_score}
                              </span>
                              <span className="ml-1 text-xs capitalize text-slate-500">
                                · {lastAttempt.kind}
                              </span>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {risks.length === 0 ? (
                            <span className="text-xs text-slate-400">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {risks.map((k) => (
                                <RiskBadge key={k} kind={k} />
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/admin/students/${s.user_id}`}
                            className="text-sm font-medium text-brand-accent hover:underline"
                          >
                            View →
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Add student */}
        <section className="mt-10">
          <h2 className="text-xl font-semibold text-brand">Add a student</h2>
          <p className="mt-1 text-sm text-slate-500">
            Set a temporary password and share it with the student so they can
            sign in.
          </p>
          <div className="mt-4">
            <AddStudentForm />
          </div>
        </section>

        {/* Curriculum status */}
        <section className="mt-12">
          <h2 className="text-xl font-semibold text-brand">Curriculum status</h2>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
            <StatTile label="Days" value={daysCount.count ?? 0} expected={150} />
            <StatTile label="Clusters" value={clustersCount.count ?? 0} />
            <StatTile label="Words" value={wordsCount.count ?? 0} />
            <StatTile label="Quizzes" value={quizzesCount.count ?? 0} expected={142} />
            <StatTile
              label="Questions"
              value={questionsCount.count ?? 0}
              expected={1398}
            />
          </div>
        </section>
      </div>
    </main>
  );
}

function RiskBadge({ kind }: { kind: string }) {
  const palette: Record<string, string> = {
    overwhelmed: "bg-red-100 text-red-800",
    method_mismatch: "bg-amber-100 text-amber-800",
    cant_use: "bg-orange-100 text-orange-800",
    discipline_drop: "bg-yellow-100 text-yellow-800",
  };
  const label = kind.replace("_", " ");
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${
        palette[kind] ?? "bg-slate-100 text-slate-700"
      }`}
    >
      {label}
    </span>
  );
}

function StatTile({
  label,
  value,
  expected,
}: {
  label: string;
  value: number;
  expected?: number;
}) {
  const ok = expected == null || value === expected;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold text-brand">
        {value.toLocaleString()}
        {expected != null && (
          <span className={`ml-1 text-xs ${ok ? "text-green-700" : "text-red-700"}`}>
            / {expected.toLocaleString()}
          </span>
        )}
      </p>
    </div>
  );
}

function formatRelative(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.round(diffMs / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const d = Math.round(hr / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}
