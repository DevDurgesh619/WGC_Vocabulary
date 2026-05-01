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
      "total_score, max_score, status, submitted_at, quizzes!inner(kind, title)",
    )
    .eq("student_id", user.id)
    .order("submitted_at", { ascending: false });

  type Att = {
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

  const avgByKind = new Map<string, { sum: number; max: number; n: number }>();
  for (const a of all) {
    const kind = a.quizzes.kind;
    if (!avgByKind.has(kind)) avgByKind.set(kind, { sum: 0, max: 0, n: 0 });
    const cur = avgByKind.get(kind)!;
    cur.sum += a.total_score ?? 0;
    cur.max += a.max_score;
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
                      ({v.sum.toFixed(1)}/{v.max} across {v.n} attempt
                      {v.n === 1 ? "" : "s"})
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-brand">Recent attempts</h2>
          {all.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No attempts yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {all.slice(0, 10).map((a, i) => (
                <li key={i} className="flex items-center justify-between py-2">
                  <div>
                    <p className="text-slate-900">{a.quizzes.title}</p>
                    <p className="text-xs text-slate-500">
                      {new Date(a.submitted_at).toLocaleDateString()}
                      {a.status !== "graded" && (
                        <span className="ml-2 text-amber-700">
                          {a.status.replace("_", " ")}
                        </span>
                      )}
                    </p>
                  </div>
                  <p className="text-slate-700">
                    {a.total_score?.toFixed(1) ?? "—"}/{a.max_score}
                  </p>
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
