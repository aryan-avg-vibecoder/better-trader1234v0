"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Download, Flame, LogOut, MessageSquareText } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Logo } from "@/components/site/logo";
import { istDayKey, tradePnl, type JournalSummary, type JournalTrade } from "@/lib/journal";

interface JournalResponse {
  user: { name: string; phone: string; broker: string; plan: string; botLinked: boolean };
  trades: JournalTrade[];
  summary: JournalSummary;
}

const inr = (n: number) =>
  `${n < 0 ? "-" : "+"}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;

function pnlClass(n: number | null): string {
  if (n === null) return "text-muted-foreground";
  return n < 0 ? "text-loss" : "text-primary";
}

function istGreeting(): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(new Date())
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function tradeTime(iso: string): string {
  const todayKey = istDayKey(new Date().toISOString());
  const time = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
  if (istDayKey(iso) === todayKey) return `Today ${time}`;
  const day = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }).format(
    new Date(iso)
  );
  return `${day} ${time}`;
}

function instrumentLabel(t: JournalTrade): string {
  const parts = [t.instrument?.toUpperCase()];
  if (t.strike) parts.push(String(t.strike));
  if (t.option_type) parts.push(t.option_type);
  return parts.filter(Boolean).join(" ");
}

function TradesTable({ trades }: { trades: JournalTrade[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Time</TableHead>
          <TableHead>Instrument</TableHead>
          <TableHead>Side</TableHead>
          <TableHead>Entry → Exit</TableHead>
          <TableHead>Setup</TableHead>
          <TableHead>Plan</TableHead>
          <TableHead className="text-right">P&amp;L</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {trades.map((t) => {
          const pnl = tradePnl(t);
          return (
            <TableRow key={t.id}>
              <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground tabular-nums">
                {tradeTime(t.created_at)}
              </TableCell>
              <TableCell className="font-mono text-sm font-medium">{instrumentLabel(t)}</TableCell>
              <TableCell>
                {t.side ? (
                  <Badge
                    variant="outline"
                    className={t.side === "sell" ? "border-loss/50 text-loss" : "border-primary/50 text-primary"}
                  >
                    {t.side === "sell" ? "SHORT" : "BUY"}
                  </Badge>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell className="font-mono text-sm tabular-nums">
                {t.entry ?? "—"} → {t.exit ?? "—"}
              </TableCell>
              <TableCell className="max-w-32 truncate text-sm text-muted-foreground">{t.setup ?? "—"}</TableCell>
              <TableCell>
                {t.plan_adherent === null ? (
                  <span className="text-muted-foreground">—</span>
                ) : (
                  <span className={`flex items-center gap-1.5 text-sm ${t.plan_adherent ? "text-primary" : "text-loss"}`}>
                    <span className="size-1.5 rounded-full bg-current" aria-hidden />
                    {t.plan_adherent ? "Yes" : "No"}
                  </span>
                )}
              </TableCell>
              <TableCell className={`text-right font-mono text-sm font-semibold tabular-nums ${pnlClass(pnl)}`}>
                {pnl !== null ? (
                  inr(pnl)
                ) : t.exit === null && t.entry !== null ? (
                  <Badge variant="outline" className="border-chart-3/50 font-sans text-chart-3">
                    OPEN
                  </Badge>
                ) : (
                  "—"
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function StatHeading({ children }: { children: React.ReactNode }) {
  return (
    <CardDescription className="text-[11px] font-semibold tracking-[0.18em] uppercase">{children}</CardDescription>
  );
}

const chartConfig = {
  cum: { label: "Cumulative P&L", color: "var(--primary)" },
} satisfies ChartConfig;

function BaselineRow({ label, current, previous }: { label: string; current: string; previous: string | null }) {
  return (
    <TableRow>
      <TableCell className="text-muted-foreground">{label}</TableCell>
      <TableCell className="font-mono font-medium tabular-nums">{current}</TableCell>
      <TableCell className="font-mono text-muted-foreground tabular-nums">{previous ?? "—"}</TableCell>
    </TableRow>
  );
}

export default function CustomerDashboard() {
  const router = useRouter();
  const [data, setData] = useState<JournalResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const res = await fetch("/api/me/journal");
      if (cancelled) return;
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        setFailed(true);
        return;
      }
      const json = await res.json();
      if (!cancelled) setData(json);
    };
    load();
    const id = setInterval(load, 15000); // journal fills in live as they text the bot
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [router, reloadKey]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/");
  }

  const csvHref = useMemo(() => {
    if (!data?.trades.length) return null;
    // RFC-4180 quoting + formula-injection guard: a cell starting with = + - @
    // or a control char would run as a formula if the CSV is opened in Excel /
    // Sheets, so prefix it with a single quote. setup/notes are free text the
    // trader typed, so they get the full treatment.
    const cell = (v: unknown): string => {
      let s = v == null ? "" : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    };
    const head = "time_ist,instrument,strike,type,side,lots,entry,exit,pnl,setup,plan_adherent,notes";
    const rows = data.trades.map((t) =>
      [
        tradeTime(t.created_at),
        t.instrument,
        t.strike ?? "",
        t.option_type ?? "",
        t.side ?? "",
        t.lots ?? "",
        t.entry ?? "",
        t.exit ?? "",
        tradePnl(t) ?? "",
        t.setup ?? "",
        t.plan_adherent ?? "",
        t.notes ?? "",
      ]
        .map(cell)
        .join(",")
    );
    return `data:text/csv;charset=utf-8,${encodeURIComponent([head, ...rows].join("\n"))}`;
  }, [data]);

  if (failed) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6">
        <p className="text-lg">Couldn&apos;t load your journal.</p>
        <Button onClick={() => { setFailed(false); setReloadKey((k) => k + 1); }}>Retry</Button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6" aria-busy="true" aria-label="Loading journal">
        <Skeleton className="h-16 w-full" />
        <div className="grid gap-5 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 w-full" />
          ))}
        </div>
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  const { user, trades, summary } = data;
  const { stats } = summary;
  const first = user.name?.split(/\s+/)[0] || "trader";
  const initials = (user.name || "T")
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const report = summary.weeklyReport;
  const maxSetupAbs = Math.max(1, ...summary.bySetup.map((s) => Math.abs(s.pnl)));

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-8">
            <Logo href="/dashboard" />
            <span className="hidden border-b-2 border-primary pb-0.5 text-sm font-medium sm:block">My journal</span>
          </div>
          <div className="flex items-center gap-3">
            <Badge
              variant="outline"
              className={user.botLinked ? "gap-2 rounded-full border-primary/40 text-primary" : "gap-2 rounded-full"}
            >
              <span className={`size-1.5 rounded-full ${user.botLinked ? "bg-primary" : "bg-chart-3"}`} aria-hidden />
              {user.botLinked ? "Bot: active" : "Bot: waiting for your first text"}
            </Badge>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="gap-2.5 px-2">
                  <Avatar className="size-8">
                    <AvatarFallback className="bg-primary/15 text-xs font-semibold text-primary">
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden text-sm sm:block">{first}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel className="flex flex-col">
                  <span>{user.name}</span>
                  <span className="font-mono text-xs font-normal text-muted-foreground tabular-nums">
                    +{user.phone} · {user.broker}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem onClick={handleLogout} variant="destructive">
                    <LogOut data-icon="inline-start" />
                    Log out
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {istGreeting()}, {first}
            </h1>
            <p className="pt-1 text-sm text-muted-foreground">
              {stats.count} trade{stats.count === 1 ? "" : "s"} journaled · plan{" "}
              <span className="uppercase">{user.plan}</span> (free while in beta)
            </p>
          </div>
          {csvHref && (
            <Button asChild variant="outline">
              <a href={csvHref} download="better-trader-journal.csv">
                <Download data-icon="inline-start" />
                Export CSV
              </a>
            </Button>
          )}
        </div>

        {trades.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-4 py-14 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-primary/15">
                <MessageSquareText className="size-6 text-primary" aria-hidden />
              </span>
              <div>
                <p className="text-lg font-semibold">No trades journaled yet</p>
                <p className="mx-auto max-w-md pt-1 text-sm text-muted-foreground">
                  {user.botLinked
                    ? "Text your next trade to the bot on WhatsApp and it will appear here within seconds."
                    : "The bot will text you on WhatsApp — reply with your first trade and it will appear here. This page refreshes on its own."}
                </p>
              </div>
              <p className="rounded-lg bg-muted/60 px-4 py-2.5 font-mono text-sm">
                bought 2 lots nifty 24500 CE at 118, sold at 146
              </p>
              <Button asChild variant="outline">
                <Link href="/welcome">See setup steps</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* Stat cards */}
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="gap-2">
                <CardHeader>
                  <StatHeading>Net P&amp;L</StatHeading>
                  <CardTitle className={`font-mono text-3xl tabular-nums ${pnlClass(stats.netPnl)}`}>
                    {inr(stats.netPnl)}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xs text-muted-foreground">across {stats.count} journaled trades</p>
                </CardContent>
              </Card>
              <Card className="gap-2">
                <CardHeader>
                  <StatHeading>Win rate</StatHeading>
                  <CardTitle className="font-mono text-3xl tabular-nums">
                    {stats.winRate === null ? "—" : `${stats.winRate}%`}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  <Progress value={stats.winRate ?? 0} aria-label="Win rate" />
                  <p className="text-xs text-muted-foreground">
                    {stats.wins} wins · {stats.losses} losses
                  </p>
                </CardContent>
              </Card>
              <Card className="gap-2">
                <CardHeader>
                  <StatHeading>Trades</StatHeading>
                  <CardTitle className="font-mono text-3xl tabular-nums">{stats.count}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xs text-muted-foreground">
                    {summary.weeklyReport.thisWeek.trades} this week
                  </p>
                </CardContent>
              </Card>
              <Card className="gap-2">
                <CardHeader>
                  <StatHeading>Plan adherence</StatHeading>
                  <CardTitle className="font-mono text-3xl tabular-nums">
                    {stats.adherencePct === null ? "—" : `${stats.adherencePct}%`}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="truncate text-xs text-chart-3">
                    {stats.bestSetup ? `Best setup: ${stats.bestSetup}` : "Log setups to see your edge"}
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* Equity curve + setup P&L + streak */}
            <div className="grid items-start gap-5 lg:grid-cols-[1.6fr_1fr]">
              <Card>
                <CardHeader>
                  <CardTitle>Equity curve</CardTitle>
                  <CardDescription>Cumulative realized P&amp;L, all journaled trades</CardDescription>
                </CardHeader>
                <CardContent>
                  <ChartContainer config={chartConfig} className="h-64 w-full">
                    <AreaChart data={summary.equity} margin={{ left: 4, right: 8, top: 8 }}>
                      <defs>
                        <linearGradient id="eq" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.3} />
                          <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} strokeOpacity={0.35} />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={56}
                        tickFormatter={(v: number) => `${v < 0 ? "-" : ""}₹${Math.abs(v / 1000)}k`}
                      />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Area dataKey="cum" type="monotone" fill="url(#eq)" stroke="var(--primary)" strokeWidth={2.5} />
                    </AreaChart>
                  </ChartContainer>
                </CardContent>
              </Card>

              <div className="flex flex-col gap-5">
                <Card>
                  <CardHeader>
                    <CardTitle>P&amp;L by setup</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3.5">
                    {summary.bySetup.slice(0, 5).map((s) => (
                      <div key={s.setup} className="flex flex-col gap-1.5">
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="truncate">{s.setup}</span>
                          <span className={`font-mono font-semibold tabular-nums ${pnlClass(s.pnl)}`}>{inr(s.pnl)}</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className={`h-full rounded-full ${s.pnl < 0 ? "bg-loss" : "bg-primary"}`}
                            style={{ width: `${Math.max(6, (Math.abs(s.pnl) / maxSetupAbs) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                <Card className="border-primary/30 bg-primary/5">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Flame className="size-5 text-primary" aria-hidden />
                      Discipline streak
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    <p className="font-mono text-4xl font-bold text-primary tabular-nums">
                      {stats.streak} {stats.streak === 1 ? "trade" : "trades"}
                    </p>
                    <p className="text-sm text-muted-foreground">plan-adherent trades in a row</p>
                  </CardContent>
                </Card>
              </div>
            </div>

            {/* Journals */}
            <Tabs defaultValue="recent">
              <TabsList>
                <TabsTrigger value="recent">Recent trades</TabsTrigger>
                <TabsTrigger value="daily">Daily journal</TabsTrigger>
                <TabsTrigger value="weekly">Weekly journal</TabsTrigger>
                <TabsTrigger value="report">Weekly report</TabsTrigger>
              </TabsList>

              <TabsContent value="recent">
                <Card>
                  <CardContent>
                    <TradesTable trades={[...trades].reverse().slice(0, 15)} />
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="daily" className="flex flex-col gap-5">
                {summary.daily.map((d) => (
                  <Card key={d.key}>
                    <CardHeader className="flex-row items-baseline justify-between">
                      <CardTitle className="text-base">{d.label}</CardTitle>
                      <p className="text-sm text-muted-foreground">
                        <span className={`font-mono font-semibold tabular-nums ${pnlClass(d.netPnl)}`}>{inr(d.netPnl)}</span>
                        {d.winRate !== null && <span> · {d.winRate}% wins</span>} · {d.trades.length} trade
                        {d.trades.length === 1 ? "" : "s"}
                      </p>
                    </CardHeader>
                    <CardContent>
                      <TradesTable trades={[...d.trades].reverse()} />
                    </CardContent>
                  </Card>
                ))}
              </TabsContent>

              <TabsContent value="weekly" className="flex flex-col gap-5">
                {summary.weekly.map((w) => (
                  <Card key={w.key}>
                    <CardHeader className="flex-row items-baseline justify-between">
                      <CardTitle className="text-base">Week of {w.label}</CardTitle>
                      <p className="text-sm text-muted-foreground">
                        <span className={`font-mono font-semibold tabular-nums ${pnlClass(w.netPnl)}`}>{inr(w.netPnl)}</span>
                        {w.winRate !== null && <span> · {w.winRate}% wins</span>}
                        {w.adherencePct !== null && <span> · {w.adherencePct}% on-plan</span>} · {w.trades.length} trade
                        {w.trades.length === 1 ? "" : "s"}
                      </p>
                    </CardHeader>
                    <CardContent>
                      <TradesTable trades={[...w.trades].reverse()} />
                    </CardContent>
                  </Card>
                ))}
              </TabsContent>

              <TabsContent value="report">
                <div className="grid items-start gap-5 lg:grid-cols-[1.2fr_1fr]">
                  <Card>
                    <CardHeader>
                      <CardTitle>Weekly baseline</CardTitle>
                      <CardDescription>
                        {report.thisWeek.label}
                        {report.lastWeek ? ` vs ${report.lastWeek.label}` : " (no prior week to compare yet)"}
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <Table>
                        <TableHeader>
                          <TableRow className="hover:bg-transparent">
                            <TableHead>Metric</TableHead>
                            <TableHead>This week</TableHead>
                            <TableHead>Last week</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          <BaselineRow
                            label="Net P&L"
                            current={inr(report.thisWeek.netPnl)}
                            previous={report.lastWeek ? inr(report.lastWeek.netPnl) : null}
                          />
                          <BaselineRow
                            label="Trades"
                            current={String(report.thisWeek.trades)}
                            previous={report.lastWeek ? String(report.lastWeek.trades) : null}
                          />
                          <BaselineRow
                            label="Win rate"
                            current={report.thisWeek.winRate === null ? "—" : `${report.thisWeek.winRate}%`}
                            previous={
                              report.lastWeek ? (report.lastWeek.winRate === null ? "—" : `${report.lastWeek.winRate}%`) : null
                            }
                          />
                          <BaselineRow
                            label="Plan adherence"
                            current={report.thisWeek.adherencePct === null ? "—" : `${report.thisWeek.adherencePct}%`}
                            previous={
                              report.lastWeek
                                ? report.lastWeek.adherencePct === null
                                  ? "—"
                                  : `${report.lastWeek.adherencePct}%`
                                : null
                            }
                          />
                          <BaselineRow
                            label="Avg lots"
                            current={report.thisWeek.avgLots === null ? "—" : String(report.thisWeek.avgLots)}
                            previous={report.lastWeek ? String(report.lastWeek.avgLots ?? "—") : null}
                          />
                          <BaselineRow
                            label="Biggest win"
                            current={report.thisWeek.biggestWin ? inr(report.thisWeek.biggestWin) : "—"}
                            previous={report.lastWeek?.biggestWin ? inr(report.lastWeek.biggestWin) : null}
                          />
                          <BaselineRow
                            label="Biggest loss"
                            current={report.thisWeek.biggestLoss ? inr(report.thisWeek.biggestLoss) : "—"}
                            previous={report.lastWeek?.biggestLoss ? inr(report.lastWeek.biggestLoss) : null}
                          />
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>Coach&apos;s notes</CardTitle>
                      <CardDescription>Generated from this week&apos;s journal</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <ul className="flex flex-col gap-3">
                        {report.notes.map((n, i) => (
                          <li key={i} className="flex items-start gap-2.5 text-sm">
                            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                            <span className="text-muted-foreground">{n}</span>
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>
            </Tabs>
          </>
        )}
      </main>
    </div>
  );
}
