import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveTodayDayNumber } from "@/lib/schedule";
import { SiteHeader } from "@/components/site-header";
import { SignOutButton } from "@/components/sign-out-button";

export const dynamic = "force-dynamic";

export default async function ProgressPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const admin = createAdminClient();

  const [{ data: profile }, resolved, { data: streak }, { data: phases }] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("full_name, email")
        .eq("id", user.id)
        .single(),
      resolveTodayDayNumber(supabase, user.id),
      admin
        .from("streaks")
        .select("current_streak, longest_streak, last_activity_date")
        .eq("student_id", user.id)
        .maybeSingle(),
      admin.from("phases").select("id, number, title, day_start, day_end"),
    ]);

  const currentPhase =
    phases?.find(
      (p) =>
        resolved.day_number >= (p.day_start as number) &&
        resolved.day_number <= (p.day_end as number),
    ) ?? null;

  const { count: completedDays } = await admin
    .from("lesson_views")
    .select("day_id", { count: "exact", head: true })
    .eq("student_id", user.id)
    .eq("completed", true);

  const { count: wordsMastered } = await admin
    .from("word_mastery")
    .select("*", { count: "exact", head: true })
    .eq("student_id", user.id)
    .gte("mastery_level", 3);

  // Average score by quiz kind.
  const { data: attempts } = await admin
    .from("quiz_attempts")
    .select(
      "id, quiz_id, total_score, max_score, status, submitted_at, quizzes!inner(kind, title)",
    )
    .eq("student_id", user.id)
    .order("submitted_at", { ascending: false });

  type Att = {
    id: number;
    quiz_id: number;
    total_score: number | null;
    max_score: number;
    status: string;
    submitted_at: string;
    quizzes: { kind: string; title: string };
  };
  const all = ((attempts ?? []) as unknown as Att[]).map((a) => ({
    ...a,
    quizzes: a.quizzes as { kind: string; title: string },
  }));

  // Group by quiz_id, keep the best attempt per quiz (highest total_score),
  // count how many attempts there are. The Recent Attempts list shows one
  // row per quiz; averages use best score per quiz so retakes don't
  // dilute a strong first attempt.
  type QuizRow = {
    quiz_id: number;
    title: string;
    kind: string;
    best_score: number;
    max_score: number;
    attempts_count: number;
    best_attempt_id: number;
    latest_submitted_at: string;
    latest_status: string;
  };
  const byQuiz = new Map<number, QuizRow>();
  for (const a of all) {
    const cur = byQuiz.get(a.quiz_id);
    const score = a.total_score ?? 0;
    if (!cur) {
      byQuiz.set(a.quiz_id, {
        quiz_id: a.quiz_id,
        title: a.quizzes.title,
        kind: a.quizzes.kind,
        best_score: score,
        max_score: a.max_score,
        attempts_count: 1,
        best_attempt_id: a.id,
        latest_submitted_at: a.submitted_at,
        latest_status: a.status,
      });
    } else {
      cur.attempts_count += 1;
      if (score > cur.best_score) {
        cur.best_score = score;
        cur.best_attempt_id = a.id;
      }
    }
  }
  const quizRows = [...byQuiz.values()].sort(
    (a, b) =>
      new Date(b.latest_submitted_at).getTime() -
      new Date(a.latest_submitted_at).getTime(),
  );

  const avgByKind = new Map<string, { sum: number; max: number; n: number }>();
  for (const r of quizRows) {
    if (!avgByKind.has(r.kind)) avgByKind.set(r.kind, { sum: 0, max: 0, n: 0 });
    const cur = avgByKind.get(r.kind)!;
    cur.sum += r.best_score;
    cur.max += r.max_score;
    cur.n += 1;
  }

  return (
    <main className="min-h-screen bg-surface-soft">
      <SiteHeader rightSlot={<SignOutButton />} homeHref="/dashboard" />
      <div className="container max-w-3xl py-8">
        <Link href="/dashboard" className="text-sm font-medium text-brand">
          ← Back to today&rsquo;s lesson
        </Link>
        <h1 className="mt-4 font-display text-2xl italic text-slate-900">
          Your progress
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {profile?.full_name || profile?.email}
        </p>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label="Day" value={`${resolved.day_number} / 150`} />
          <Tile
            label="Phase"
            value={currentPhase ? `${currentPhase.number}` : "—"}
            sub={currentPhase ? (currentPhase.title as string) : undefined}
          />
          <Tile label="Days completed" value={`${completedDays ?? 0}`} />
          <Tile
            label="Words mastered"
            value={`${wordsMastered ?? 0}`}
            sub="level 3+"
          />
          <Tile
            label="Current streak"
            value={`${streak?.current_streak ?? 0}`}
            sub="days"
          />
          <Tile
            label="Longest streak"
            value={`${streak?.longest_streak ?? 0}`}
            sub="days"
          />
        </div>

        <section className="mt-10 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-brand">Average score</h2>
          {avgByKind.size === 0 ? (
            <p className="mt-2 text-sm text-slate-500">
              You haven&rsquo;t taken any quizzes yet.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {[...avgByKind.entries()].map(([kind, v]) => (
                <li key={kind} className="flex items-center justify-between py-2">
                  <span className="capitalize text-slate-700">{kind}</span>
                  <span className="text-slate-900">
                    {v.max > 0
                      ? `${Math.round((v.sum / v.max) * 100)}%`
                      : "—"}{" "}
                    <span className="ml-1 text-xs text-slate-500">
                      (best of {v.n} quiz{v.n === 1 ? "" : "zes"} — {v.sum.toFixed(1)}/{v.max})
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-brand">Recent quizzes</h2>
          <p className="mt-1 text-xs text-slate-500">
            One row per quiz — the best score is shown. Click a row for the
            per-question breakdown.
          </p>
          {quizRows.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No attempts yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {quizRows.slice(0, 10).map((r) => (
                <li key={r.quiz_id}>
                  <a
                    href={`/dashboard/attempts/${r.best_attempt_id}`}
                    className="-mx-2 flex items-center justify-between rounded px-2 py-2 hover:bg-slate-50"
                  >
                    <div>
                      <p className="text-slate-900">{r.title}</p>
                      <p className="text-xs text-slate-500">
                        {new Date(r.latest_submitted_at).toLocaleDateString()}
                        {" · "}
                        {r.attempts_count} attempt
                        {r.attempts_count === 1 ? "" : "s"}
                        {r.latest_status !== "graded" && (
                          <span className="ml-2 text-amber-700">
                            {r.latest_status.replace("_", " ")}
                          </span>
                        )}
                      </p>
                    </div>
                    <p className="text-slate-700">
                      <span className="font-medium">
                        {r.best_score.toFixed(1)}
                      </span>
                      /{r.max_score}
                      <span className="ml-1 text-xs text-slate-500">best</span>
                    </p>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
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
