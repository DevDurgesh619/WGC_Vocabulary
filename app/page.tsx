import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const dynamic = "force-dynamic";

const TILES: Array<{ title: string; body: string }> = [
  {
    title: "Daily lesson",
    body: "Themed clusters, word tables, memory hooks and sample sentences — every day.",
  },
  {
    title: "Daily quiz",
    body: "Five-question MCQ on yesterday's vocabulary. Score 4/5 to pass.",
  },
  {
    title: "Weekly tests",
    body: "25-mark recall + recognition + production tests every 7th day.",
  },
  {
    title: "Phase comprehensives",
    body: "Days 30, 60, 90, 120 — 100-mark assessments across six skill sections.",
  },
  {
    title: "Final mastery exam",
    body: "Day 150 — a 200-mark exam covering all five phases and 3,000+ words.",
  },
  {
    title: "Counsellor dashboard",
    body: "Risk flags, struggle words, grading queue, CSV + printable reports.",
  },
];

const STATS: Array<{ value: string; label: string }> = [
  { value: "150", label: "days" },
  { value: "5", label: "phases" },
  { value: "3,081", label: "words" },
  { value: "1,398", label: "questions" },
];

export default async function HomePage() {
  // Signed-in visitors → straight to their surface.
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    redirect(profile?.role === "counsellor" ? "/admin" : "/dashboard");
  }

  return (
    <div className="min-h-screen bg-surface-soft">
      <SiteHeader
        rightSlot={
          <Link
            href="/login"
            className="rounded-full bg-brand px-4 py-2 text-xs font-medium uppercase tracking-wider text-white shadow-sm transition hover:bg-brand-deep"
          >
            Sign in
          </Link>
        }
      />

      {/* Hero */}
      <section className="bg-surface-soft">
        <div className="container max-w-4xl py-20 text-center">
          <p className="text-xs uppercase tracking-[0.3em] text-brand">
            Wallick Global Consulting
          </p>
          <h1 className="mt-4 font-display text-4xl italic leading-tight text-slate-900 sm:text-5xl md:text-6xl">
            Vocabulary mastery,
            <br />
            one cluster at a time.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-slate-600">
            A 150-day programme for grades 8–12 students preparing for global
            universities. Built on the Cluster &amp; Contrast methodology —
            themed daily lessons, weekly tests, monthly comprehensives, and a
            200-mark final mastery exam on day 150.
          </p>

          <div className="mt-10 flex flex-wrap justify-center gap-4">
            <Link
              href="/preview/day-1"
              className="rounded-full bg-brand px-6 py-3 text-sm font-medium text-white shadow-sm transition hover:bg-brand-deep"
            >
              See a sample lesson
            </Link>
            <Link
              href="/login"
              className="rounded-full border border-brand bg-white px-6 py-3 text-sm font-medium text-brand transition hover:bg-brand-soft"
            >
              Sign in
            </Link>
          </div>
        </div>
      </section>

      {/* What you get */}
      <section className="bg-white">
        <div className="container max-w-5xl py-16">
          <div className="text-center">
            <h2 className="font-display text-3xl italic text-slate-900">
              What the programme provides
            </h2>
            <span className="mx-auto mt-2 block h-0.5 w-24 bg-brand" />
          </div>

          <div className="mt-12 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {TILES.map((t) => (
              <div key={t.title} className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-brand-soft">
                  <Bookmark className="h-6 w-6 text-brand" />
                </div>
                <div>
                  <h3 className="font-medium text-slate-900">{t.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">
                    {t.body}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Stats band */}
      <section className="bg-surface-soft">
        <div className="container max-w-5xl py-16">
          <div className="text-center">
            <h2 className="font-display text-3xl italic text-slate-900">
              The curriculum, in numbers
            </h2>
            <span className="mx-auto mt-2 block h-0.5 w-24 bg-brand" />
          </div>
          <div className="mt-10 grid grid-cols-2 gap-6 sm:grid-cols-4">
            {STATS.map((s) => (
              <div key={s.label} className="text-center">
                <p className="font-display text-5xl text-slate-900">
                  {s.value}
                </p>
                <p className="mt-1 text-xs uppercase tracking-widest text-slate-500">
                  {s.label}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA band */}
      <section className="bg-white">
        <div className="container max-w-3xl py-16 text-center">
          <h2 className="font-display text-3xl italic text-slate-900">
            Ready to begin?
          </h2>
          <p className="mt-3 text-slate-600">
            Sign in with your Google account, fill three quick details, and
            you&rsquo;ll be on Day 1 in under a minute.
          </p>
          <div className="mt-8">
            <Link
              href="/login"
              className="rounded-full bg-brand px-8 py-3 text-sm font-medium text-white shadow-sm transition hover:bg-brand-deep"
            >
              Get started
            </Link>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}

function Bookmark({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z" />
    </svg>
  );
}
