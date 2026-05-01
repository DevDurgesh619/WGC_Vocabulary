import Image from "next/image";

/**
 * Maroon footer band echoing the Wallick Global Consulting site footer.
 * Hidden on print so the printable report stays clean.
 */
export function SiteFooter() {
  return (
    <footer className="mt-16 bg-brand-deep text-white print:hidden">
      <div className="container grid gap-8 py-10 sm:grid-cols-3">
        <div className="flex items-start gap-3">
          <div className="rounded-md bg-white p-2">
            <Image
              src="/wgc-logo.svg"
              alt="Wallick Global Consulting"
              width={48}
              height={48}
              className="h-12 w-12"
            />
          </div>
          <div>
            <p className="font-display text-lg italic">
              Wallick Global Consulting
            </p>
            <p className="mt-1 text-xs uppercase tracking-widest text-white/70">
              Vocabulary Mastery
            </p>
          </div>
        </div>

        <div className="text-sm">
          <p className="text-xs uppercase tracking-widest text-white/70">
            Programme
          </p>
          <ul className="mt-2 space-y-1">
            <li>150-day curriculum</li>
            <li>~3,000 SAT/GRE-tier words</li>
            <li>Daily quizzes, weekly tests, phase comprehensives</li>
          </ul>
        </div>

        <div className="text-sm">
          <p className="text-xs uppercase tracking-widest text-white/70">
            Contact
          </p>
          <ul className="mt-2 space-y-1">
            <li>+91 88511 19559</li>
            <li>info@wallickglobalconsulting.com</li>
            <li>108, Vishal Chambers, Sector 18, Noida</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="container py-4 text-xs text-white/70">
          © {new Date().getFullYear()} Wallick Global Consulting. All rights
          reserved.
        </div>
      </div>
    </footer>
  );
}
