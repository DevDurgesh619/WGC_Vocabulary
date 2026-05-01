import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchLessonByDayNumber } from "@/lib/lessons";
import { LessonView } from "@/components/lesson-view";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const dynamic = "force-dynamic";

export default async function Day1PreviewPage() {
  const admin = createAdminClient();
  const lesson = await fetchLessonByDayNumber(admin, 1);

  return (
    <main className="min-h-screen bg-surface-soft">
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
      <div className="container max-w-3xl py-10">
        <Link
          href="/"
          className="text-sm font-medium text-brand hover:underline"
        >
          ← Back to home
        </Link>

        <p className="mt-6 text-xs uppercase tracking-widest text-brand">
          Day 1 preview · public sample
        </p>

        {!lesson ? (
          <p className="mt-10 rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
            Curriculum hasn&rsquo;t been loaded yet. Run{" "}
            <code className="rounded bg-slate-100 px-1 py-0.5">npm run db:load</code>{" "}
            to populate the database.
          </p>
        ) : (
          <LessonView lesson={lesson} />
        )}
      </div>
      <SiteFooter />
    </main>
  );
}
