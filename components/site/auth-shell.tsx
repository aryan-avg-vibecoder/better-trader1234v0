import { Logo } from "@/components/site/logo";
import { Aurora } from "@/components/site/fx/aurora";
import { Reveal } from "@/components/site/fx/reveal";

function EquityCard() {
  return (
    <Reveal
      bare
      className="is-in w-full max-w-sm rounded-2xl border border-border bg-card/55 p-5 shadow-2xl shadow-black/40 backdrop-blur-md"
    >
      <p className="font-mono text-[10px] tracking-[0.25em] text-muted-foreground uppercase">
        30-day equity
      </p>
      <p className="mt-1 font-mono text-2xl font-semibold text-primary tabular-nums">+₹1,24,600</p>
      <svg viewBox="0 0 320 90" className="mt-3 h-20 w-full" aria-hidden>
        <defs>
          <linearGradient id="authspark" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.3" />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="authline" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--primary)" />
            <stop offset="100%" stopColor="var(--gold)" />
          </linearGradient>
        </defs>
        <path
          d="M0 78 L36 72 L64 74 L96 60 L128 64 L164 46 L196 52 L232 32 L268 24 L320 8 L320 90 L0 90 Z"
          fill="url(#authspark)"
        />
        <path
          className="draw-path"
          pathLength={1}
          style={{ "--path-len": 1 } as React.CSSProperties}
          d="M0 78 L36 72 L64 74 L96 60 L128 64 L164 46 L196 52 L232 32 L268 24 L320 8"
          fill="none"
          stroke="url(#authline)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle cx="320" cy="8" r="3.5" fill="var(--gold)" />
      </svg>
      <p className="mt-2 font-mono text-[11px] text-muted-foreground">win rate 61% · adherence 84%</p>
    </Reveal>
  );
}

/** Split-screen shell for /signup and /login — aurora + story left, form right. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden flex-col justify-between gap-10 overflow-hidden p-10 lg:flex xl:p-14">
        <Aurora intensity={1.2} />
        <div
          aria-hidden
          className="absolute inset-y-0 right-0 w-24 bg-gradient-to-r from-transparent to-background/80"
        />
        <div className="relative">
          <Logo intro />
        </div>
        <div className="relative flex flex-col gap-7">
          <h1 className="font-display text-4xl leading-[1.08] tracking-[-0.015em] xl:text-5xl">
            Discipline,
            <br />
            one text <em className="text-gold">at a time.</em>
          </h1>
          <p className="max-w-md text-lg leading-relaxed text-muted-foreground">
            Every trade you text on WhatsApp — parsed, checked against the live market, and journaled
            into the story of your edge.
          </p>
          <EquityCard />
        </div>
        <p className="relative font-mono text-[12px] tracking-wide text-muted-foreground">
          A journal, never a tips bot — never a buy/sell call.
        </p>
      </aside>

      <main className="relative flex flex-col items-center justify-center gap-8 p-6 py-12 sm:p-12">
        <div className="lg:hidden">
          <Logo intro />
        </div>
        {children}
      </main>
    </div>
  );
}
