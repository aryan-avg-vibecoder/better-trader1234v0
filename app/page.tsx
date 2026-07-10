import Link from "next/link";
import {
  ArrowDownUp,
  ArrowRight,
  BellRing,
  CalendarCheck,
  Check,
  ClipboardCheck,
  MessageSquareText,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/site/logo";
import { SiteNav } from "@/components/site/nav";
import { Marquee } from "@/components/site/marquee";
import { PhoneLive } from "@/components/site/phone-live";
import { Aurora } from "@/components/site/fx/aurora";
import { NoiseToSignal } from "@/components/site/fx/noise-to-signal";
import { Reveal } from "@/components/site/fx/reveal";
import { Magnetic } from "@/components/site/fx/magnetic";
import { Tilt } from "@/components/site/fx/tilt";
import { CountUp } from "@/components/site/fx/count-up";
import { SpotlightGroup } from "@/components/site/fx/spotlight";

/* ————————————————————————— data ————————————————————————— */

const TICKER = [
  "NIFTY",
  "BANKNIFTY",
  "FINNIFTY",
  "SENSEX",
  "MIDCPNIFTY",
  "STOCK OPTIONS",
  "STOCK FUTURES",
];

const PLANS = [
  {
    name: "Starter",
    tag: "Free while in beta",
    price: "₹0",
    cta: { label: "Start free", href: "/signup", disabled: false },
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
    cta: { label: "Coming soon", href: "#", disabled: true },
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
    cta: { label: "Coming soon", href: "#", disabled: true },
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

const HERO_CHAT = [
  {
    from: "user" as const,
    time: "13:04",
    body: (
      <span>shorted 1 lot banknifty fut at 51200, covered 51050. vwap fade, followed plan</span>
    ),
  },
  {
    from: "bot" as const,
    time: "13:04",
    body: (
      <span className="flex flex-col gap-0.5">
        <span className="font-semibold">Logged ✅ BANKNIFTY FUT · short</span>
        <span className="text-muted-foreground">1 lot · 51,200 → 51,050</span>
        <span className="font-mono font-semibold text-primary tabular-nums">
          +₹2,250{" "}
          <span className="font-sans font-normal text-muted-foreground">· Setup: VWAP fade</span>
        </span>
        <span className="text-muted-foreground">Plan-adherent · conviction 4/5</span>
      </span>
    ),
  },
  {
    from: "bot" as const,
    time: "13:05",
    body: <span>That&apos;s 4 plan-adherent trades in a row this week. Quiet hands, green ledger. 📗</span>,
  },
];

/* ————————————————————— tiny inline art ————————————————————— */

function MiniSpark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 36" className={className} aria-hidden>
      <path
        d="M2 28 L18 24 L32 26 L46 17 L60 20 L76 11 L92 14 L118 4"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="118" cy="4" r="2.6" fill="var(--gold)" />
    </svg>
  );
}

function AdherenceRing() {
  return (
    <div className="relative size-36">
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r="42" fill="none" stroke="var(--border)" strokeWidth="7" />
        <circle
          className="ring-path"
          cx="50"
          cy="50"
          r="42"
          fill="none"
          stroke="var(--primary)"
          strokeWidth="7"
          strokeLinecap="round"
          pathLength={100}
          style={{ "--ring-target": 8 } as React.CSSProperties}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-3xl font-semibold tabular-nums">
          <CountUp to={92} suffix="%" />
        </span>
        <span className="text-[11px] tracking-[0.18em] text-muted-foreground uppercase">adherent</span>
      </div>
    </div>
  );
}

function WeekBars() {
  const bars = [34, 58, 42, 70, 52, 84, 96];
  return (
    <div className="flex h-24 items-end gap-2.5" aria-hidden>
      {bars.map((h, i) => (
        <span
          key={i}
          className="bar w-5 rounded-t-md bg-gradient-to-t from-primary/25 to-primary/75 sm:w-6"
          style={{ height: `${h}%`, "--bar-delay": `${i * 90}ms` } as React.CSSProperties}
        />
      ))}
      <span
        className="bar w-5 rounded-t-md bg-gradient-to-t from-gold/30 to-gold/85 sm:w-6"
        style={{ height: "100%", "--bar-delay": `${7 * 90}ms` } as React.CSSProperties}
      />
    </div>
  );
}

/* ————————————————————————— page ————————————————————————— */

export default function LandingPage() {
  return (
    <div className="grain min-h-dvh overflow-x-clip">
      <SiteNav />

      <main>
        {/* ——— HERO ——— */}
        <section className="relative flex min-h-[100svh] flex-col overflow-hidden">
          <Aurora intensity={1.15} />
          <div
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-b from-transparent to-background"
          />

          <div className="relative mx-auto grid w-full max-w-6xl flex-1 items-center gap-14 px-6 pt-32 pb-16 lg:grid-cols-[1.05fr_0.95fr] lg:gap-8">
            <div className="flex max-w-2xl flex-col items-start gap-7">
              <p className="line-mask font-mono text-[11px] font-medium tracking-[0.32em] text-gold uppercase">
                <span style={{ "--line-delay": "80ms" } as React.CSSProperties}>
                  The WhatsApp trading journal<span className="hidden sm:inline"> · India</span>
                </span>
              </p>

              <h1 className="font-display text-[clamp(2.8rem,6.4vw,5rem)] leading-[1.04] tracking-[-0.02em] text-balance">
                <span className="line-mask">
                  <span style={{ "--line-delay": "180ms" } as React.CSSProperties}>
                    A trading journal
                  </span>
                </span>
                <span className="line-mask">
                  <span style={{ "--line-delay": "300ms" } as React.CSSProperties}>
                    that <em className="text-gold">texts back.</em>
                  </span>
                </span>
              </h1>

              <p
                className="fade-rise max-w-lg text-lg leading-relaxed text-muted-foreground"
                style={{ "--fade-delay": "550ms" } as React.CSSProperties}
              >
                Message a trade the way you&apos;d tell a friend. Better Trader parses it, checks it
                against the live market, and files it in a journal that shows you your edge — win
                rate, best setups, plan adherence.
              </p>

              <div
                className="fade-rise flex flex-wrap items-center gap-4"
                style={{ "--fade-delay": "700ms" } as React.CSSProperties}
              >
                <Magnetic>
                  <Button
                    asChild
                    size="lg"
                    className="sheen h-12 px-6 text-[15px] shadow-[0_0_44px_-8px] shadow-primary/60"
                  >
                    <Link href="/signup">
                      Start free
                      <ArrowRight data-icon="inline-end" />
                    </Link>
                  </Button>
                </Magnetic>
                <Button asChild size="lg" variant="ghost" className="h-12 px-5 text-[15px] text-muted-foreground hover:text-foreground">
                  <a href="#noise">Watch the noise settle ↓</a>
                </Button>
              </div>

              <p
                className="fade-rise font-mono text-[12px] tracking-wide text-muted-foreground/80"
                style={{ "--fade-delay": "850ms" } as React.CSSProperties}
              >
                A journal, never a tips bot · No app to install · Free while in beta
              </p>
            </div>

            {/* phone stage — chips are anchored to the phone itself */}
            <div className="flex justify-center lg:justify-end">
              <div className="fade-rise relative" style={{ "--fade-delay": "350ms" } as React.CSSProperties}>
                <Tilt className="relative z-10">
                  <PhoneLive items={HERO_CHAT} />
                </Tilt>

                <div className="float-y absolute top-14 -left-24 z-20 hidden -rotate-2 rounded-2xl border border-border bg-card/65 px-4 py-3 shadow-2xl shadow-black/40 backdrop-blur-md lg:block">
                  <p className="font-mono text-[10px] tracking-[0.22em] text-muted-foreground uppercase">
                    Today&apos;s P&L
                  </p>
                  <p className="font-mono text-xl font-semibold text-primary tabular-nums">+₹12,400</p>
                  <MiniSpark className="mt-1 h-8 w-28" />
                </div>

                <div
                  className="float-y absolute -right-12 bottom-20 z-20 hidden rotate-2 rounded-2xl border border-gold/25 bg-card/65 px-4 py-3 shadow-2xl shadow-black/40 backdrop-blur-md lg:block"
                  style={{ animationDelay: "-3.2s" }}
                >
                  <p className="font-mono text-[10px] tracking-[0.22em] text-muted-foreground uppercase">
                    Plan adherence
                  </p>
                  <p className="font-mono text-xl font-semibold text-gold tabular-nums">92%</p>
                  <p className="text-[11px] text-muted-foreground">4 green setups running</p>
                </div>
              </div>
            </div>
          </div>

          {/* instrument ticker */}
          <div className="relative border-t border-border/60 py-4">
            <Marquee
              speed={40}
              items={TICKER.map((t) => (
                <span key={t} className="flex items-center gap-3 font-mono text-[12px] tracking-[0.3em] text-muted-foreground/90">
                  {t} <span className="text-gold/70">✦</span>
                </span>
              ))}
            />
          </div>
        </section>

        {/* ——— NOISE → SIGNAL (scroll-scrubbed particle morph) ——— */}
        <div id="noise">
          <NoiseToSignal />
        </div>

        {/* ——— HOW IT WORKS ——— */}
        <section id="how" className="relative mx-auto w-full max-w-6xl scroll-mt-24 px-6 py-28">
          <Reveal className="mb-16 flex flex-col items-center gap-4 text-center">
            <p className="font-mono text-[11px] font-medium tracking-[0.3em] text-gold uppercase">
              How it works
            </p>
            <h2 className="font-display text-4xl text-balance sm:text-5xl">
              Three texts to a <em>full journal.</em>
            </h2>
            <p className="max-w-md text-lg text-muted-foreground">
              No spreadsheets. No screenshots. No new app to remember.
            </p>
          </Reveal>

          <div className="grid gap-6 md:grid-cols-3">
            {[
              {
                n: "01",
                title: "Text the trade",
                body: "Plain language, mid-session, thumbs only. Shorthand, typos, slang — it reads trader.",
                chat: (
                  <div className="ml-auto w-fit max-w-full rounded-2xl rounded-br-md bg-[oklch(0.36_0.075_152)] px-3.5 py-2.5 text-[12.5px] leading-snug text-[oklch(0.97_0.01_120)]">
                    bought 2 lots nifty 24500 CE at 118, sold 146. BO retest
                  </div>
                ),
              },
              {
                n: "02",
                title: "We check & log it",
                body: "Parsed, priced against the live index, P&L signed correctly — then confirmed back in seconds.",
                chat: (
                  <div className="w-fit max-w-full rounded-2xl rounded-bl-md bg-card px-3.5 py-2.5 text-[12.5px] leading-snug">
                    <span className="font-semibold">Logged ✅</span>{" "}
                    <span className="font-mono font-semibold text-primary tabular-nums">+₹4,200</span>
                    <span className="text-muted-foreground"> · BO retest · adherent</span>
                  </div>
                ),
              },
              {
                n: "03",
                title: "Watch discipline compound",
                body: "Win rate, adherence and your best setups build into a story on the dashboard — nudged at 08:45 and 15:45 IST.",
                chat: <MiniSpark className="h-9 w-full max-w-[190px]" />,
              },
            ].map((s, i) => (
              <Reveal key={s.n} delay={i * 130} className="group relative">
                <div className="relative h-full overflow-hidden rounded-2xl border border-border bg-card/50 p-7 pt-16 transition-colors duration-300 hover:border-primary/25">
                  <span className="ghost-numeral pointer-events-none absolute -top-7 right-3 text-[7.5rem] leading-none">
                    {s.n}
                  </span>
                  <div className="mb-6 min-h-[3.4rem]">{s.chat}</div>
                  <h3 className="mb-2 text-lg font-semibold">{s.title}</h3>
                  <p className="text-[15px] leading-relaxed text-muted-foreground">{s.body}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ——— FEATURES (bento) ——— */}
        <section id="features" className="relative scroll-mt-24 border-y border-border/60 bg-card/20">
          <div className="mx-auto w-full max-w-6xl px-6 py-28">
            <Reveal className="mb-16 flex flex-col items-center gap-4 text-center">
              <p className="font-mono text-[11px] font-medium tracking-[0.3em] text-gold uppercase">
                The coach
              </p>
              <h2 className="font-display text-4xl text-balance sm:text-5xl">
                A coach that lives <em>in your chats.</em>
              </h2>
              <p className="max-w-lg text-lg text-muted-foreground">
                Built for Indian options &amp; futures traders — lot sizes, IST market hours,{" "}
                <span className="whitespace-nowrap">₹ P&amp;L</span>.
              </p>
            </Reveal>

            <SpotlightGroup className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {/* A — big: WhatsApp journaling */}
              <Reveal className="lg:col-span-2">
                <div className="spotlight flex h-full flex-col justify-between gap-8 rounded-2xl p-8">
                  <div className="max-w-md">
                    <MessageSquareText className="mb-5 size-6 text-primary" aria-hidden />
                    <h3 className="mb-2 text-xl font-semibold">Journals itself on WhatsApp</h3>
                    <p className="leading-relaxed text-muted-foreground">
                      No app to install, no spreadsheet to maintain. Text the trade the way you&apos;d
                      tell a friend — short trades, multi-leg exits and all — and the journal writes
                      itself, with P&amp;L signed correctly.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 text-[12.5px]">
                    <div className="ml-auto w-fit rounded-2xl rounded-br-md bg-[oklch(0.36_0.075_152)] px-3.5 py-2 text-[oklch(0.97_0.01_120)]">
                      sold the 24600 straddle, bought back 40% cheaper
                    </div>
                    <div className="w-fit rounded-2xl rounded-bl-md bg-background/70 px-3.5 py-2">
                      Logged ✅ <span className="font-mono text-primary">+₹6,180</span>
                      <span className="text-muted-foreground"> · 2-leg short straddle</span>
                    </div>
                  </div>
                </div>
              </Reveal>

              {/* B — adherence ring */}
              <Reveal delay={120}>
                <div className="spotlight flex h-full flex-col items-center justify-between gap-6 rounded-2xl p-8 text-center">
                  <div>
                    <ClipboardCheck className="mx-auto mb-5 size-6 text-primary" aria-hidden />
                    <h3 className="mb-2 text-xl font-semibold">Discipline, as a number</h3>
                    <p className="leading-relaxed text-muted-foreground">
                      Every trade records whether you followed your written setup.
                    </p>
                  </div>
                  <AdherenceRing />
                </div>
              </Reveal>

              {/* C — sanity checks */}
              <Reveal>
                <div className="spotlight h-full rounded-2xl p-8">
                  <ShieldCheck className="mb-5 size-6 text-primary" aria-hidden />
                  <h3 className="mb-2 text-xl font-semibold">Live market sanity checks</h3>
                  <p className="leading-relaxed text-muted-foreground">
                    Strikes and futures levels are verified against the live index before a trade is
                    accepted. Fat fingers get caught, not journaled.
                  </p>
                </div>
              </Reveal>

              {/* D — nudges */}
              <Reveal delay={120}>
                <div className="spotlight h-full rounded-2xl p-8">
                  <BellRing className="mb-5 size-6 text-primary" aria-hidden />
                  <h3 className="mb-2 text-xl font-semibold">Pre &amp; post-market nudges</h3>
                  <p className="mb-5 leading-relaxed text-muted-foreground">
                    A plan prompt before the bell, a review prompt after it — only on trading days.
                  </p>
                  <div className="flex gap-2.5 font-mono text-[12px] tabular-nums">
                    <span className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-primary">
                      08:45 IST · plan
                    </span>
                    <span className="rounded-full border border-gold/30 bg-gold/10 px-3 py-1.5 text-gold">
                      15:45 IST · review
                    </span>
                  </div>
                </div>
              </Reveal>

              {/* E — short-aware */}
              <Reveal delay={240}>
                <div className="spotlight h-full rounded-2xl p-8">
                  <ArrowDownUp className="mb-5 size-6 text-primary" aria-hidden />
                  <h3 className="mb-2 text-xl font-semibold">Short-trade aware P&amp;L</h3>
                  <p className="leading-relaxed text-muted-foreground">
                    Sold first, covered later? The journal knows the direction and signs the P&amp;L
                    correctly — every time.
                  </p>
                </div>
              </Reveal>

              {/* F — weekly baseline (wide) */}
              <Reveal className="lg:col-span-3">
                <div className="spotlight flex flex-col items-start justify-between gap-8 rounded-2xl p-8 sm:flex-row sm:items-center">
                  <div className="max-w-lg">
                    <CalendarCheck className="mb-5 size-6 text-primary" aria-hidden />
                    <h3 className="mb-2 text-xl font-semibold">Weekly baseline reports</h3>
                    <p className="leading-relaxed text-muted-foreground">
                      Every week measured against the last — P&amp;L, win rate, adherence, best and
                      worst setups. Progress you can actually see.
                    </p>
                  </div>
                  <WeekBars />
                </div>
              </Reveal>
            </SpotlightGroup>
          </div>
        </section>

        {/* ——— PROOF STRIP ——— */}
        <section className="mx-auto w-full max-w-6xl px-6 py-20">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                stat: <CountUp to={100} suffix="%" className="font-mono text-4xl font-semibold tabular-nums" />,
                label: "of trades sanity-checked against the live index",
              },
              {
                stat: <CountUp to={6} className="font-mono text-4xl font-semibold tabular-nums" />,
                label: "instrument families parsed, indices to stock futures",
              },
              {
                stat: <CountUp to={2} className="font-mono text-4xl font-semibold tabular-nums" />,
                label: "daily nudges, timed to the IST bell",
              },
              {
                stat: <span className="font-mono text-4xl font-semibold text-primary tabular-nums">₹0</span>,
                label: "to journal, for as long as the beta runs",
              },
            ].map((s, i) => (
              <Reveal key={i} delay={i * 100} className="flex flex-col gap-2 border-l border-border pl-5">
                {s.stat}
                <p className="text-sm leading-relaxed text-muted-foreground">{s.label}</p>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ——— PRICING ——— */}
        <section id="pricing" className="mx-auto w-full max-w-6xl scroll-mt-24 px-6 py-28">
          <Reveal className="mb-16 flex flex-col items-center gap-4 text-center">
            <p className="font-mono text-[11px] font-medium tracking-[0.3em] text-gold uppercase">
              Pricing
            </p>
            <h2 className="font-display text-4xl text-balance sm:text-5xl">
              Priced like a habit, <em>not a tool.</em>
            </h2>
            <p className="max-w-md text-lg text-muted-foreground">
              Everything is <span className="font-semibold text-primary">free right now</span> — paid
              plans arrive once the beta ends.
            </p>
          </Reveal>

          <div className="grid items-stretch gap-6 md:grid-cols-3">
            {PLANS.map((p, i) => (
              <Reveal key={p.name} delay={i * 120} className="h-full">
                <div
                  className={`relative flex h-full flex-col rounded-2xl border p-8 transition-all duration-300 ${
                    p.popular
                      ? "border-primary/40 bg-[linear-gradient(170deg,oklch(0.24_0.03_155/0.7),var(--card))] shadow-[0_24px_80px_-32px] shadow-primary/25 lg:scale-[1.04]"
                      : "border-border bg-card/50 hover:border-border/90"
                  }`}
                >
                  {p.popular && (
                    <span className="font-display absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full border border-gold/40 bg-background px-4 py-1 text-[13px] italic text-gold">
                      Most popular
                    </span>
                  )}
                  <h3 className="text-lg font-semibold">{p.name}</h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">{p.tag}</p>
                  <p className="mt-6 flex items-baseline gap-1.5">
                    <span className="font-mono text-5xl font-semibold tracking-tight tabular-nums">
                      {p.price}
                    </span>
                    <span className="text-sm text-muted-foreground">/month</span>
                  </p>
                  <ul className="mt-7 mb-8 flex flex-col gap-3">
                    {p.features.map((f) => (
                      <li key={f} className="flex items-start gap-2.5 text-sm">
                        <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                        <span className="text-muted-foreground">{f}</span>
                      </li>
                    ))}
                  </ul>
                  {p.cta.disabled ? (
                    <Button variant="outline" disabled className="mt-auto w-full">
                      {p.cta.label}
                    </Button>
                  ) : (
                    <Button asChild className="sheen mt-auto w-full shadow-[0_0_30px_-8px] shadow-primary/50">
                      <Link href={p.cta.href}>{p.cta.label}</Link>
                    </Button>
                  )}
                </div>
              </Reveal>
            ))}
          </div>

          <Reveal delay={200}>
            <p className="mt-10 text-center font-mono text-[12px] tracking-wide text-muted-foreground">
              During the beta, every account gets Pro features at ₹0.
            </p>
          </Reveal>
        </section>

        {/* ——— FINAL CTA ——— */}
        <section className="relative overflow-hidden border-t border-border/60">
          <div
            aria-hidden
            className="absolute inset-0 bg-[radial-gradient(60%_80%_at_50%_110%,oklch(0.30_0.06_155/0.5),transparent_70%)]"
          />
          <div className="relative mx-auto flex w-full max-w-4xl flex-col items-center gap-8 px-6 py-32 text-center">
            <Reveal>
              <h2 className="font-display text-[clamp(2.6rem,5.6vw,4.4rem)] leading-[1.06] text-balance">
                Discipline is a habit.
                <br />
                <em className="text-gold">Start it with a text.</em>
              </h2>
            </Reveal>
            <Reveal delay={150} className="flex flex-col items-center gap-5">
              <Magnetic>
                <Button
                  asChild
                  size="lg"
                  className="sheen h-13 px-8 text-base shadow-[0_0_60px_-10px] shadow-primary/60"
                >
                  <Link href="/signup">
                    Start your journal — free
                    <ArrowRight data-icon="inline-end" />
                  </Link>
                </Button>
              </Magnetic>
              <p className="font-mono text-[12px] tracking-wide text-muted-foreground">
                Two minutes to set up · No app · No spreadsheet · Just WhatsApp
              </p>
            </Reveal>
          </div>
        </section>
      </main>

      {/* ——— FOOTER ——— */}
      <footer className="border-t border-border/60">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-12 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-2.5">
            <Logo />
            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
              The journal coach for Indian options &amp; futures traders. Never a buy/sell call.
            </p>
          </div>
          <div className="flex flex-col items-start gap-3 sm:items-end">
            <nav className="flex gap-6 text-sm text-muted-foreground" aria-label="Footer">
              <Link href="/login" className="transition-colors hover:text-foreground">
                Log in
              </Link>
              <Link href="/signup" className="transition-colors hover:text-foreground">
                Create account
              </Link>
              <a href="#pricing" className="transition-colors hover:text-foreground">
                Pricing
              </a>
              <Link href="/privacy" className="transition-colors hover:text-foreground">
                Privacy
              </Link>
              <Link href="/terms" className="transition-colors hover:text-foreground">
                Terms
              </Link>
            </nav>
            <p className="font-mono text-[12px] text-muted-foreground/70">
              © 2026 Better Trader · Made in India 🇮🇳
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
