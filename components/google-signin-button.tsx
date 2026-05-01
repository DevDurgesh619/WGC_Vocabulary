"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Kicks off the Google OAuth flow client-side.
 * `next` is appended to the /auth/callback URL so the user lands at
 * /onboarding (or wherever) after the code exchange.
 */
export function GoogleSignInButton({ next = "/onboarding" }: { next?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const onClick = async () => {
    setError(null);
    setPending(true);
    try {
      const supabase = createClient();
      const origin = window.location.origin;
      const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent(next)}`;
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
      });
      if (oauthError) {
        setError(oauthError.message);
        setPending(false);
      }
      // On success, the browser navigates to Google — nothing else to do.
    } catch (err) {
      setError((err as Error).message);
      setPending(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="flex w-full items-center justify-center gap-3 rounded-full bg-brand px-5 py-3 text-sm font-medium text-white shadow-sm transition hover:bg-brand-deep disabled:opacity-50"
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 18 18"
          className="shrink-0"
        >
          <path
            fill="#FFFFFF"
            d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.874 2.684-6.615z"
          />
          <path
            fill="#FFFFFF"
            d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"
            opacity="0.9"
          />
          <path
            fill="#FFFFFF"
            d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.997 8.997 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z"
            opacity="0.7"
          />
          <path
            fill="#FFFFFF"
            d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"
            opacity="0.5"
          />
        </svg>
        {pending ? "Redirecting to Google..." : "Continue with Google"}
      </button>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}
