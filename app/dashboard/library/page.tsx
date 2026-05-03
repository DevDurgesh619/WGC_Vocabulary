import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fetchLessonByDayNumber } from "@/lib/lessons";
import { resolveTodayDayNumber } from "@/lib/schedule";
import { LessonView } from "@/components/lesson-view";
import { SiteHeader } from "@/components/site-header";
import { SignOutButton } from "@/components/sign-out-button";
import { JumpToDay } from "./library-controls";

export const dynamic = "force-dynamic";

const KIND_BADGE: Record<string, string> = {
  lesson: "L",
  review: "R",
  phase_comprehensive: "PC",
  final_mastery: "FM",
};

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: { day?: string };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const requested = Number(searchParams?.day ?? 1);
  const dayNumber = Number.isFinite(requested)
    ? Math.max(1, Math.min(150, Math.floor(requested)))
    : 1;

  const admin = createAdminClient();

  const [lesson, { data: daysIndex }, today] = await Promise.all([
    fetchLessonByDayNumber(admin, dayNumber),
    admin
      .from("days")
      .select("day_number, theme, kind")
      .order("day_number", { ascending: true }),
    resolveTodayDayNumber(supabase, user.id),
  ]);

  const days = (daysIndex ?? []) as {
    day_number: number;
    theme: string;
    kind: string;
  }[];

  const prev = dayNumber > 1 ? dayNumber - 1 : null;
  const next = dayNumber < 150 ? dayNumber + 1 : null;

  return (
    <main className="min-h-screen bg-surface-soft">
      <SiteHeader
        rightSlot={
          <>
            <a
              href="/dashboard"
              className="text-sm font-medium text-brand hover:underline"
            >
              Today&rsquo;s lesson
            </a>
            <a
              href="/dashboard/progress"
              className="text-sm font-medium text-brand hover:underline"
            >
              Your progress
            </a>
            <SignOutButton />
          </>
        }
      />

      <div className="container max-w-4xl py-8">
        <header className="mb-6">
          <p className="text-xs uppercase tracking-widest text-brand">
            Word library · browse the full curriculum
          </p>
          <h1 className="mt-1 font-display text-2xl italic text-slate-900">
            All 150 days
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Read ahead, revise past clusters, or jump to any day. Browsing here
            doesn&rsquo;t advance your daily schedule.
          </p>
        </header>

        <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              {prev ? (
                <a
                  href={`/dashboard/library?day=${prev}`}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-brand hover:text-brand"
                >
                  ← Day {prev}
                </a>
              ) : (
                <span className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-400">
                  ← Day —
                </span>
              )}
              <p className="text-sm font-semibold text-slate-800">
                Day {dayNumber} of 150
              </p>
              {next ? (
                <a
                  href={`/dashboard/library?day=${next}`}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-brand hover:text-brand"
                >
                  Day {next} →
                </a>
              ) : (
                <span className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-400">
                  Day — →
                </span>
              )}
            </div>
            <JumpToDay current={dayNumber} />
          </div>

          <details className="mt-4">
            <summary className="cursor-pointer text-xs font-medium uppercase tracking-wider text-slate-500 hover:text-brand">
              Show all 150 days
            </summary>
            <div className="mt-3 grid grid-cols-6 gap-1.5 text-center sm:grid-cols-10 md:grid-cols-12">
              {days.map((d) => {
                const isCurrent = d.day_number === dayNumber;
                const isToday = d.day_number === today.day_number;
                return (
                  <a
                    key={d.day_number}
                    href={`/dashboard/library?day=${d.day_number}`}
                    title={`${d.theme} (${d.kind.replace("_", " ")})`}
                    className={`rounded border px-1 py-1 text-xs font-mono transition ${
                      isCurrent
                        ? "border-brand bg-brand text-white"
                        : isToday
                          ? "border-brand bg-brand-soft text-brand-deep"
                          : "border-slate-200 bg-white text-slate-700 hover:border-brand hover:text-brand"
                    }`}
                  >
                    <span>{d.day_number}</span>
                    <span className="ml-1 text-[10px] opacity-70">
                      {KIND_BADGE[d.kind] ?? "?"}
                    </span>
                  </a>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              L = lesson · R = review · PC = phase comprehensive · FM = final mastery
              {today.day_number ? ` · today is Day ${today.day_number}` : ""}
            </p>
          </details>
        </section>

        <div className="mt-8">
          {!lesson ? (
            <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
              Day {dayNumber} couldn&rsquo;t be loaded. The curriculum may not be
              fully ingested.
            </p>
          ) : (
            <LessonView lesson={lesson} />
          )}
        </div>

        <div className="mt-10 flex items-center justify-between text-sm">
          {prev ? (
            <a
              href={`/dashboard/library?day=${prev}`}
              className="font-medium text-brand hover:underline"
            >
              ← Day {prev}
            </a>
          ) : (
            <span />
          )}
          {next ? (
            <a
              href={`/dashboard/library?day=${next}`}
              className="font-medium text-brand hover:underline"
            >
              Day {next} →
            </a>
          ) : (
            <span />
          )}
        </div>
      </div>
    </main>
  );
}
