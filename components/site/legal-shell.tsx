import Link from "next/link";
import { Logo } from "@/components/site/logo";

// Shared frame for the long-form legal pages (/privacy, /terms). Server-safe:
// no state, no effects. Typography for the page body is handled here with
// descendant selectors so the pages themselves stay plain semantic HTML.
export function LegalShell({
  title,
  updated,
  children,
}: {
  title: React.ReactNode;
  updated: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="border-b border-border/60">
        <div className="mx-auto flex h-16 w-full max-w-3xl items-center justify-between px-6">
          <Logo />
          <nav className="flex items-center gap-6 text-sm text-muted-foreground" aria-label="Legal">
            <Link href="/" className="transition-colors hover:text-foreground">
              ← Home
            </Link>
            <Link href="/signup" className="transition-colors hover:text-foreground">
              Create account
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl px-6 py-14">
        <h1 className="font-display text-4xl font-normal leading-tight sm:text-5xl">{title}</h1>
        <p className="mt-3 font-mono text-[12px] tracking-wide text-muted-foreground">
          Last updated: {updated}
        </p>
        <div
          className="mt-10 space-y-4 text-[15px] leading-relaxed text-muted-foreground
            [&_h2]:font-display [&_h2]:mt-10 [&_h2]:text-2xl [&_h2]:font-normal [&_h2]:text-foreground
            [&_h3]:mt-6 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-foreground
            [&_strong]:text-foreground
            [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6
            [&_a]:underline [&_a]:underline-offset-2 hover:[&_a]:text-foreground"
        >
          {children}
        </div>
      </main>
      <footer className="border-t border-border/60">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-6 py-8 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-[12px] text-muted-foreground/70">
            © 2026 Better Trader · Made in India 🇮🇳
          </p>
          <nav className="flex gap-6 text-sm text-muted-foreground" aria-label="Footer">
            <Link href="/privacy" className="transition-colors hover:text-foreground">
              Privacy
            </Link>
            <Link href="/terms" className="transition-colors hover:text-foreground">
              Terms
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

// One place to change the public contact address when a branded inbox exists.
export const SUPPORT_EMAIL = "f20241236@pilani.bits-pilani.ac.in";
