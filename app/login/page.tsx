import { SiteHeader } from "@/components/site-header";
import { LoginForms } from "./login-forms";

export default function LoginPage({
  searchParams,
}: {
  searchParams: { next?: string };
}) {
  return (
    <main className="min-h-screen bg-surface-soft">
      <SiteHeader />
      <div className="container max-w-md py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <p className="text-xs uppercase tracking-widest text-brand">
            Sign in
          </p>
          <h1 className="mt-1 font-display text-2xl italic text-slate-900">
            Vocabulary Mastery
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Students sign in with Google. Counsellors use email and password.
          </p>

          <div className="mt-6">
            <LoginForms next={searchParams.next} />
          </div>
        </div>
      </div>
    </main>
  );
}
