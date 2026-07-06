import Link from "next/link";
import {
  Activity,
  BellRing,
  CalendarCheck,
  Check,
  ClipboardCheck,
  MessageSquareText,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Logo } from "@/components/site/logo";
import { PhoneMockup } from "@/components/site/phone-mockup";

const STEPS = [
  {
    n: "1",
    title: "Text your trade",
    body: '"shorted 1 lot banknifty fut at 51200, cover 51050"',
    foot: "Plain language — we understand it.",
  },
  {
    n: "2",
    title: "We check & log it",
    body: "P&L computed, sanity-checked vs the live index, confirmed back.",
    foot: "Instant WhatsApp confirmation.",
  },
  {
    n: "3",
    title: "Review the dashboard",
    body: "Win rate, best setups, plan adherence — updated in real time.",
    foot: "Plus pre/post-market nudges.",
  },
];

const FEATURES = [
  {
    icon: MessageSquareText,
    title: "Journals on WhatsApp",
    body: "No app to install, no spreadsheet to maintain. Text a trade the way you'd tell a friend.",
  },
  {
    icon: ShieldCheck,
    title: "Live market sanity checks",
    body: "Strikes and futures levels are checked against the live index before a trade is accepted.",
  },
  {
    icon: BellRing,
    title: "Pre & post-market nudges",
    body: "A plan prompt at 08:45 IST and a review prompt at 15:45 IST, on trading days.",
  },
  {
    icon: ClipboardCheck,
    title: "Plan-adherence tracking",
    body: "Every trade records whether you followed your written setup — discipline becomes a number.",
  },
  {
    icon: Activity,
    title: "Short-trade aware P&L",
    body: "Sold first, covered later? The journal knows the direction and signs the P&L correctly.",
  },
  {
    icon: CalendarCheck,
    title: "Weekly baseline reports",
    body: "Every week measured against the last: P&L, win rate, adherence, best and worst setups.",
  },
];

const PLANS = [
  {
    name: "Starter",
    tag: "Free while in beta",
    price: "₹0",
    cta: { label: "Get started", href: "/signup", variant: "outline" as const, disabled: false },
    popular: false,
    features: [
      "WhatsApp trade logging",
      "Live market sanity checks",
      "Journal dashboard",
      "Daily & weekly journals",
      "Weekly baseline report",
    ],
  },
  {
    name: "Pro",
    tag: "For the daily active trader",
    price: "₹499",
    cta: { label: "Coming soon", href: "#", variant: "default" as const, disabled: true },
    popular: true,
    features: [
      "Everything in Starter, plus",
      "Unlimited trades",
      "Pre & post-market nudges",
      "Setup & plan-adherence analytics",
      "Custom bot persona & nudge times",
    ],
  },
  {
    name: "Elite",
    tag: "Coaching + edge",
    price: "₹999",
    cta: { label: "Coming soon", href: "#", variant: "outline" as const, disabled: true },
    popular: false,
    features: [
      "Everything in Pro, plus",
      "Weekly 1:1 review call",
      "Priority human takeover on chat",
      "Advanced risk & streak alerts",
      "Export to Excel / broker P&L",
    ],
  },
];

function Sparkline() {
  return (
    <svg viewBox="0 0 220 60" className="h-14 w-full" aria-hidden>
      <defs>
        <linearGradient id="spark" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d="M0 48 L28 42 L52 46 L76 34 L100 38 L128 24 L152 28 L180 14 L220 6 L220 60 L0 60 Z"
        fill="url(#spark)"
      />
      <path
        d="M0 48 L28 42 L52 46 L76 34 L100 38 L128 24 L152 28 L180 14 L220 6"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function LandingPage() {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-6">
          <Logo />
          <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex" aria-label="Main">
            <a href="#features" className="transition-colors hover:text-foreground">Features</a>
            <a href="#how" className="transition-colors hover:text-foreground">How it works</a>
            <a href="#pricing" className="transition-colors hover:text-foreground">Pricing</a>
          </nav>
          <div className="flex items-center gap-2.5">
            <Button asChild variant="ghost">
              <Link href="/login">Log in</Link>
            </Button>
            <Button asChild>
              <Link href="/signup">Start free</Link>
            </Button>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto grid w-full max-w-6xl items-center gap-12 px-6 py-16 md:py-24 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="flex flex-col items-start gap-6">
            <Badge variant="outline" className="gap-2 rounded-full border-primary/40 px-3 py-1 text-primary">
              <span className="size-1.5 rounded-full bg-primary" aria-hidden />
              Journals on WhatsApp · No app to install
            </Badge>
            <h1 className="text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
              Every trade, journaled right where you already <span className="text-primary">text.</span>
            </h1>
            <p className="max-w-lg text-lg text-muted-foreground">
              Text a trade in plain language on WhatsApp. We parse it, sanity-check it against the live
              market, and log it. See every trade on your dashboard.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button asChild size="lg">
                <Link href="/signup">Start free →</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <a href="#how">See how it works</a>
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              It&apos;s a journal, not a tips bot — never a buy/sell call.
            </p>
          </div>

          <div className="relative mx-auto flex justify-center lg:justify-end">
            <Card className="absolute -left-2 top-2 z-10 hidden w-56 gap-2 py-4 sm:flex lg:-left-24">
              <CardHeader className="px-4">
                <CardDescription className="text-[11px] tracking-[0.2em] uppercase">
                  Today&apos;s P&L
                </CardDescription>
                <CardTitle className="font-mono text-2xl text-primary tabular-nums">+₹12,400</CardTitle>
              </CardHeader>
              <CardContent className="px-4">
                <Sparkline />
              </CardContent>
            </Card>
            <PhoneMockup
              className="mt-16 sm:mt-24"
              messages={[
                { from: "user", lines: ["bought 2 lots NIFTY 24500 CE at 118, sold 146. BO retest."] },
                {
                  from: "bot",
                  lines: [
                    <span key="t" className="font-medium">Logged ✅ NIFTY 24500 CE</span>,
                    <span key="d" className="text-muted-foreground">2 lots · 118 → 146</span>,
                    <span key="p" className="font-mono font-semibold text-primary tabular-nums">
                      +₹4,200 <span className="font-sans font-normal text-muted-foreground">· Setup: BO retest</span>
                    </span>,
                    <span key="a" className="text-muted-foreground">Plan-adherent · conviction 4/5</span>,
                  ],
                },
                { from: "bot", lines: ["Nice discipline. That's 3 green BO-retests in a row."] },
              ]}
            />
          </div>
        </section>

        {/* Parse strip */}
        <section className="border-y border-border/60 bg-card/40">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-6 py-5 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="text-muted-foreground">
              <span className="mr-3 text-[11px] font-semibold tracking-[0.2em] text-muted-foreground/70 uppercase">Parses</span>
              NIFTY · BANKNIFTY · FINNIFTY · SENSEX · Stock options &amp; futures
            </p>
            <p className="text-muted-foreground">
              <span className="mr-3 text-[11px] font-semibold tracking-[0.2em] text-muted-foreground/70 uppercase">Powered by</span>
              WhatsApp Cloud API · Live market checks · Weekly scorecards
            </p>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="mx-auto w-full max-w-6xl scroll-mt-20 px-6 py-20">
          <div className="mb-12 flex flex-col items-center gap-3 text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Three texts to a full journal</h2>
            <p className="text-lg text-muted-foreground">No spreadsheets. No screenshots. No new app.</p>
          </div>
          <div className="grid gap-5 md:grid-cols-3">
            {STEPS.map((s) => (
              <Card key={s.n}>
                <CardHeader>
                  <span className="flex size-8 items-center justify-center rounded-full bg-primary/15 font-mono text-sm font-bold text-primary">
                    {s.n}
                  </span>
                  <CardTitle className="pt-2">{s.title}</CardTitle>
                  <CardDescription className="text-base">{s.body}</CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground/80">{s.foot}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Features */}
        <section id="features" className="border-t border-border/60 bg-card/30">
          <div className="mx-auto w-full max-w-6xl scroll-mt-20 px-6 py-20">
            <div className="mb-12 flex flex-col items-center gap-3 text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">A coach in your chats</h2>
              <p className="text-lg text-muted-foreground">
                Built for Indian options &amp; futures traders — lot sizes, IST market hours, ₹ P&amp;L.
              </p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f) => (
                <Card key={f.title} className="gap-3">
                  <CardHeader>
                    <f.icon className="size-5 text-primary" aria-hidden />
                    <CardTitle className="pt-2 text-base">{f.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-muted-foreground">{f.body}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="mx-auto w-full max-w-6xl scroll-mt-20 px-6 py-20">
          <div className="mb-12 flex flex-col items-center gap-3 text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Simple pricing</h2>
            <p className="text-lg text-muted-foreground">
              Everything is <span className="font-semibold text-primary">free right now</span> — paid plans
              arrive once the beta ends.
            </p>
          </div>
          <div className="grid items-start gap-5 md:grid-cols-3">
            {PLANS.map((p) => (
              <Card
                key={p.name}
                className={p.popular ? "relative border-primary shadow-lg shadow-primary/10" : undefined}
              >
                {p.popular && (
                  <Badge className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full">Most popular</Badge>
                )}
                <CardHeader>
                  <CardTitle className="text-xl">{p.name}</CardTitle>
                  <CardDescription>{p.tag}</CardDescription>
                  <p className="flex items-baseline gap-1.5 pt-3">
                    <span className="font-mono text-4xl font-bold tabular-nums">{p.price}</span>
                    <span className="text-sm text-muted-foreground">/month</span>
                  </p>
                </CardHeader>
                <CardContent className="flex flex-col gap-5">
                  {p.cta.disabled ? (
                    <Button variant={p.cta.variant} disabled className="w-full">
                      {p.cta.label}
                    </Button>
                  ) : (
                    <Button asChild variant={p.cta.variant} className="w-full">
                      <Link href={p.cta.href}>{p.cta.label}</Link>
                    </Button>
                  )}
                  <ul className="flex flex-col gap-2.5">
                    {p.features.map((f) => (
                      <li key={f} className="flex items-start gap-2.5 text-sm">
                        <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                        <span className="text-muted-foreground">{f}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-start justify-between gap-4 px-6 py-10 sm:flex-row sm:items-center">
          <div className="flex flex-col gap-1.5">
            <Logo />
            <p className="text-sm text-muted-foreground">Journal coach for Indian options &amp; futures traders.</p>
          </div>
          <p className="text-sm text-muted-foreground">© 2026 Better Trader</p>
        </div>
      </footer>
    </div>
  );
}
