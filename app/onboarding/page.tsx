import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SiteHeader } from "@/components/site-header";
import { SignOutButton } from "@/components/sign-out-button";
import { OnboardingForm } from "./onboarding-form";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, full_name")
    .eq("id", user.id)
    .single();
  if (profile?.role === "counsellor") redirect("/admin");

  const { data: student } = await supabase
    .from("students")
    .select("grade, mobile")
    .eq("user_id", user.id)
    .maybeSingle();

  // Already onboarded — straight to the dashboard.
  if (student?.grade && student?.mobile) redirect("/dashboard");

  // Default name: profiles.full_name → google metadata fallback → empty.
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const defaultName =
    profile?.full_name ||
    (typeof meta.full_name === "string" ? meta.full_name : "") ||
    (typeof meta.name === "string" ? meta.name : "") ||
    "";

  return (
    <main className="min-h-screen bg-surface-soft">
      <SiteHeader rightSlot={<SignOutButton />} />
      <div className="container max-w-md py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <p className="text-xs uppercase tracking-widest text-brand">
            Welcome
          </p>
          <h1 className="mt-1 font-display text-2xl italic text-slate-900">
            Let&rsquo;s set up your account
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Three quick details and you&rsquo;ll be on Day 1 of the programme.
          </p>

          <div className="mt-6">
            <OnboardingForm defaultName={defaultName} />
          </div>
        </div>
      </div>
    </main>
  );
}
