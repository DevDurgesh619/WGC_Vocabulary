import Image from "next/image";

/**
 * Site header used across landing, login, onboarding, dashboard, and admin.
 * Logo + italic-serif "Wallick Global Consulting" wordmark, with a smaller
 * "Vocabulary Mastery" subtitle. Right slot is for sign-out / progress / etc.
 *
 * Uses a plain anchor tag instead of next/link because typedRoutes refuses
 * to accept a string variable that came from a default-prop assignment
 * (even with `Route` casts) at build time. Internal anchor links work
 * without typed-route checking and the SPA stays fast enough.
 */
export function SiteHeader({
  rightSlot,
  homeHref = "/",
}: {
  rightSlot?: React.ReactNode;
  homeHref?: string;
}) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="container flex items-center justify-between gap-4 py-4">
        <a href={homeHref} className="flex items-center gap-3">
          <Image
            src="/wgc-logo.svg"
            alt="Wallick Global Consulting"
            width={44}
            height={44}
            className="h-10 w-10 sm:h-11 sm:w-11"
            priority
          />
          <div className="leading-tight">
            <p className="font-display text-lg italic text-slate-900 sm:text-xl">
              Wallick Global Consulting
            </p>
            <p className="text-xs uppercase tracking-widest text-brand">
              Vocabulary Mastery
            </p>
          </div>
        </a>
        {rightSlot && (
          <div className="flex items-center gap-3 text-sm">{rightSlot}</div>
        )}
      </div>
    </header>
  );
}
