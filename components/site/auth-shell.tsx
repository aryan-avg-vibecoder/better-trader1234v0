import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Logo } from "@/components/site/logo";

function EquityCard() {
  return (
    <Card className="w-full max-w-sm gap-2 py-4">
      <CardHeader className="px-4">
        <span className="flex gap-1.5" aria-hidden>
          <span className="size-2 rounded-full bg-loss/80" />
          <span className="size-2 rounded-full bg-chart-3/80" />
          <span className="size-2 rounded-full bg-primary/80" />
        </span>
        <CardDescription className="pt-2 text-[11px] tracking-[0.2em] uppercase">30-day equity</CardDescription>
        <CardTitle className="font-mono text-2xl text-primary tabular-nums">+₹1,24,600</CardTitle>
      </CardHeader>
      <CardContent className="px-4">
        <svg viewBox="0 0 320 90" className="h-20 w-full" aria-hidden>
          <defs>
            <linearGradient id="authspark" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.3" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M0 78 L36 72 L64 74 L96 60 L128 64 L164 46 L196 52 L232 32 L268 24 L320 8 L320 90 L0 90 Z"
            fill="url(#authspark)"
          />
          <path
            d="M0 78 L36 72 L64 74 L96 60 L128 64 L164 46 L196 52 L232 32 L268 24 L320 8"
            fill="none"
            stroke="var(--primary)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      </CardContent>
    </Card>
  );
}

// Split-screen shell for /signup and /login — brand story left, form right.
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="hidden flex-col justify-between gap-10 border-r border-border/60 bg-card/30 p-10 lg:flex xl:p-14">
        <Logo />
        <div className="flex flex-col gap-6">
          <h1 className="text-4xl font-bold leading-tight tracking-tight xl:text-5xl">
            Discipline,
            <br />
            one text at a time.
          </h1>
          <p className="max-w-md text-lg text-muted-foreground">
            Log in to see every trade you&apos;ve journaled on WhatsApp — win rate, best setups, and P&amp;L.
          </p>
          <EquityCard />
        </div>
        <p className="text-sm text-muted-foreground">
          &ldquo;It&apos;s a journal, not a tips bot.&rdquo; — Never a buy/sell call.
        </p>
      </aside>
      <main className="flex flex-col items-center justify-center gap-8 p-6 py-12 sm:p-12">
        <div className="lg:hidden">
          <Logo />
        </div>
        {children}
      </main>
    </div>
  );
}
