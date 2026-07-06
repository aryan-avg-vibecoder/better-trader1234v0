// Pure journal analytics for the customer dashboard: IST day/week grouping,
// headline stats, equity curve, per-setup P&L and the weekly baseline report.
// Kept dependency-free so it can be unit-tested offline like lib/engine.ts.

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface JournalTrade {
  id: string;
  instrument: string;
  strike: number | null;
  option_type: "CE" | "PE" | "FUT" | null;
  side: "buy" | "sell" | null;
  lots: number | null;
  entry: number | null;
  exit: number | null;
  final_pnl: number | null;
  stated_pnl: number | null;
  computed_pnl: number | null;
  setup: string | null;
  conviction: number | null;
  plan_adherent: boolean | null;
  notes: string | null;
  created_at: string;
}

export function tradePnl(t: JournalTrade): number | null {
  return t.final_pnl ?? t.stated_pnl ?? t.computed_pnl;
}

function istDate(iso: string): Date {
  return new Date(new Date(iso).getTime() + IST_OFFSET_MS);
}

// YYYY-MM-DD of the trade's IST calendar day.
export function istDayKey(iso: string): string {
  return istDate(iso).toISOString().slice(0, 10);
}

// YYYY-MM-DD of the Monday starting the trade's IST week.
export function istWeekKey(iso: string): string {
  const d = istDate(iso);
  const day = d.getUTCDay();
  const diff = day === 0 ? 6 : day - 1;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diff))
    .toISOString()
    .slice(0, 10);
}

function fmtIst(iso: string, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...opts }).format(new Date(iso));
}

export function dayLabel(dayKey: string): string {
  // dayKey is an IST date; render it via a noon-UTC anchor so the label can't
  // slip a day when re-interpreted in Asia/Kolkata.
  return fmtIst(`${dayKey}T06:30:00.000Z`, { weekday: "short", day: "numeric", month: "short" });
}

export function weekLabel(weekKey: string): string {
  const start = new Date(`${weekKey}T06:30:00.000Z`);
  const end = new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000);
  const f = (d: Date) =>
    new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }).format(d);
  return `${f(start)} – ${f(end)}`;
}

export interface GroupStats {
  key: string;
  label: string;
  trades: JournalTrade[];
  netPnl: number;
  wins: number;
  losses: number;
  winRate: number | null;
  adherencePct: number | null;
}

function groupStats(key: string, label: string, trades: JournalTrade[]): GroupStats {
  const withPnl = trades.map(tradePnl).filter((p): p is number => p !== null);
  const wins = withPnl.filter((p) => p > 0).length;
  const losses = withPnl.filter((p) => p < 0).length;
  const judged = trades.filter((t) => t.plan_adherent !== null);
  return {
    key,
    label,
    trades,
    netPnl: withPnl.reduce((a, b) => a + b, 0),
    wins,
    losses,
    winRate: wins + losses > 0 ? Math.round((wins / (wins + losses)) * 100) : null,
    adherencePct: judged.length
      ? Math.round((judged.filter((t) => t.plan_adherent).length / judged.length) * 100)
      : null,
  };
}

function groupBy(trades: JournalTrade[], keyOf: (iso: string) => string, labelOf: (k: string) => string): GroupStats[] {
  const map = new Map<string, JournalTrade[]>();
  for (const t of trades) {
    const k = keyOf(t.created_at);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(t);
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1)) // newest first
    .map(([k, ts]) => groupStats(k, labelOf(k), ts));
}

export interface SetupPnl {
  setup: string;
  pnl: number;
  count: number;
}

export function pnlBySetup(trades: JournalTrade[]): SetupPnl[] {
  const map = new Map<string, { pnl: number; count: number }>();
  for (const t of trades) {
    const pnl = tradePnl(t);
    if (pnl === null) continue;
    const setup = t.setup?.trim() || "No setup logged";
    const cur = map.get(setup) ?? { pnl: 0, count: 0 };
    map.set(setup, { pnl: cur.pnl + pnl, count: cur.count + 1 });
  }
  return [...map.entries()]
    .map(([setup, v]) => ({ setup, ...v }))
    .sort((a, b) => b.pnl - a.pnl);
}

// Consecutive plan-adherent trades counting back from the most recent judged one.
export function disciplineStreak(trades: JournalTrade[]): number {
  let streak = 0;
  for (let i = trades.length - 1; i >= 0; i--) {
    const adherent = trades[i].plan_adherent;
    if (adherent === null) continue;
    if (!adherent) break;
    streak++;
  }
  return streak;
}

export interface WeeklyBaseline {
  weekKey: string;
  label: string;
  netPnl: number;
  trades: number;
  winRate: number | null;
  adherencePct: number | null;
  avgLots: number | null;
  bestSetup: SetupPnl | null;
  worstSetup: SetupPnl | null;
  biggestWin: number | null;
  biggestLoss: number | null;
}

function baseline(weekKey: string, trades: JournalTrade[]): WeeklyBaseline {
  const g = groupStats(weekKey, weekLabel(weekKey), trades);
  const setups = pnlBySetup(trades);
  const pnls = trades.map(tradePnl).filter((p): p is number => p !== null);
  const lots = trades.map((t) => t.lots).filter((l): l is number => l !== null && l > 0);
  return {
    weekKey,
    label: g.label,
    netPnl: g.netPnl,
    trades: trades.length,
    winRate: g.winRate,
    adherencePct: g.adherencePct,
    avgLots: lots.length ? Math.round((lots.reduce((a, b) => a + b, 0) / lots.length) * 10) / 10 : null,
    bestSetup: setups[0] ?? null,
    worstSetup: setups.length > 1 ? setups[setups.length - 1] : null,
    biggestWin: pnls.length ? Math.max(...pnls, 0) || null : null,
    biggestLoss: pnls.some((p) => p < 0) ? Math.min(...pnls) : null,
  };
}

export interface WeeklyReport {
  thisWeek: WeeklyBaseline;
  lastWeek: WeeklyBaseline | null;
  notes: string[];
}

// Deterministic coach notes — no model call, same spirit as the WhatsApp bot.
function reportNotes(cur: WeeklyBaseline, prev: WeeklyBaseline | null): string[] {
  const notes: string[] = [];
  const inr = (n: number) => `₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;
  if (cur.trades === 0) {
    notes.push("No trades journaled this week yet — text the bot after your next trade to keep the baseline honest.");
    return notes;
  }
  if (prev && prev.trades > 0) {
    const d = cur.netPnl - prev.netPnl;
    notes.push(
      d >= 0
        ? `Net P&L improved by ${inr(d)} vs last week (${weekTrend(cur.netPnl)} this week, ${weekTrend(prev.netPnl)} last week).`
        : `Net P&L is down ${inr(d)} vs last week — check the worst-setup line before sizing up again.`
    );
    if (cur.winRate !== null && prev.winRate !== null && cur.winRate !== prev.winRate) {
      notes.push(`Win rate moved ${prev.winRate}% → ${cur.winRate}%.`);
    }
  }
  if (cur.adherencePct !== null) {
    notes.push(
      cur.adherencePct >= 75
        ? `Plan adherence at ${cur.adherencePct}% — discipline is holding.`
        : `Plan adherence at ${cur.adherencePct}% — under 75%. The off-plan trades are where the account leaks.`
    );
  }
  if (cur.bestSetup && cur.bestSetup.pnl > 0) {
    notes.push(`${cur.bestSetup.setup} is carrying the week: ${inr(cur.bestSetup.pnl)} across ${cur.bestSetup.count} trade${cur.bestSetup.count === 1 ? "" : "s"}.`);
  }
  if (cur.worstSetup && cur.worstSetup.pnl < 0) {
    notes.push(`${cur.worstSetup.setup} cost ${inr(cur.worstSetup.pnl)} — consider paper-trading it until it earns size again.`);
  }
  return notes;
}

function weekTrend(pnl: number): string {
  const inr = `₹${Math.abs(Math.round(pnl)).toLocaleString("en-IN")}`;
  return pnl >= 0 ? `+${inr}` : `-${inr}`;
}

export interface JournalSummary {
  stats: {
    count: number;
    netPnl: number;
    wins: number;
    losses: number;
    winRate: number | null;
    adherencePct: number | null;
    bestSetup: string | null;
    streak: number;
  };
  equity: { label: string; cum: number }[];
  bySetup: SetupPnl[];
  daily: GroupStats[];
  weekly: GroupStats[];
  weeklyReport: WeeklyReport;
}

// `trades` must be ascending by created_at.
export function summarizeJournal(trades: JournalTrade[], now: Date = new Date()): JournalSummary {
  const all = groupStats("all", "all", trades);
  const setups = pnlBySetup(trades);

  let cum = 0;
  const equity = trades
    .filter((t) => tradePnl(t) !== null)
    .map((t) => {
      cum += tradePnl(t)!;
      return { label: fmtIst(t.created_at, { day: "numeric", month: "short" }), cum: Math.round(cum) };
    });

  const nowIso = now.toISOString();
  const thisWeekKey = istWeekKey(nowIso);
  const lastWeekKey = istWeekKey(new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString());
  const thisWeekTrades = trades.filter((t) => istWeekKey(t.created_at) === thisWeekKey);
  const lastWeekTrades = trades.filter((t) => istWeekKey(t.created_at) === lastWeekKey);
  const thisWeek = baseline(thisWeekKey, thisWeekTrades);
  const lastWeek = lastWeekTrades.length ? baseline(lastWeekKey, lastWeekTrades) : null;

  return {
    stats: {
      count: trades.length,
      netPnl: Math.round(all.netPnl),
      wins: all.wins,
      losses: all.losses,
      winRate: all.winRate,
      adherencePct: all.adherencePct,
      bestSetup: setups.find((s) => s.pnl > 0)?.setup ?? null,
      streak: disciplineStreak(trades),
    },
    equity,
    bySetup: setups,
    daily: groupBy(trades, istDayKey, dayLabel),
    weekly: groupBy(trades, istWeekKey, weekLabel),
    weeklyReport: { thisWeek, lastWeek, notes: reportNotes(thisWeek, lastWeek) },
  };
}
