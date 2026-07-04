"use client";

import type { JournalStats, TradeRow } from "./types";

function fmtINR(amount: number | null): string {
  if (amount === null) return "—";
  const sign = amount < 0 ? "-" : "";
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString("en-IN")}`;
}

export default function JournalPanel({ trades, stats }: { trades: TradeRow[]; stats: JournalStats }) {
  return (
    <aside className="flex h-full w-full max-w-md shrink-0 flex-col border-l border-zinc-800 bg-black font-mono text-emerald-400">
      <div className="border-b border-zinc-800 px-4 py-4">
        <p className="text-xs uppercase tracking-widest text-zinc-500">Journal</p>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          <div>
            <p className={`text-lg font-semibold ${stats.netPnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>
              {fmtINR(stats.netPnl)}
            </p>
            <p className="text-[10px] uppercase tracking-wide text-zinc-500">Net P&amp;L</p>
          </div>
          <div>
            <p className="text-lg font-semibold text-zinc-100">{stats.count}</p>
            <p className="text-[10px] uppercase tracking-wide text-zinc-500">Trades</p>
          </div>
          <div>
            <p className="text-lg font-semibold text-zinc-100">{stats.winRate}%</p>
            <p className="text-[10px] uppercase tracking-wide text-zinc-500">Win rate</p>
          </div>
        </div>
        {(stats.bestSetup || stats.planAdherentPct !== null) && (
          <div className="mt-3 space-y-0.5 text-[10px] text-zinc-500">
            {stats.bestSetup && (
              <p>
                Best setup: <span className="text-emerald-400">{stats.bestSetup}</span>
              </p>
            )}
            {stats.planAdherentPct !== null && <p>Plan adherence: {stats.planAdherentPct}%</p>}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto text-xs">
        <table className="w-full border-collapse">
          <thead className="sticky top-0 bg-black">
            <tr className="border-b border-zinc-800 text-left text-zinc-500">
              <th className="px-3 py-2 font-normal">Time</th>
              <th className="px-3 py-2 font-normal">Trade</th>
              <th className="px-3 py-2 text-right font-normal">P&amp;L</th>
            </tr>
          </thead>
          <tbody>
            {trades.map((t) => (
              <tr key={t.id} className="border-b border-zinc-900">
                <td className="whitespace-nowrap px-3 py-2 align-top text-zinc-500">
                  {new Date(t.created_at).toLocaleString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "Asia/Kolkata",
                  })}
                </td>
                <td className="px-3 py-2 align-top text-zinc-200">
                  <div>
                    {t.side?.toUpperCase()} {t.lots} {t.instrument}
                    {t.strike ? ` ${t.strike}` : ""}
                    {t.option_type ? ` ${t.option_type}` : ""}
                  </div>
                  <div className="text-zinc-500">
                    {t.entry} → {t.exit ?? "—"}
                    {t.setup ? ` · ${t.setup}` : ""}
                  </div>
                </td>
                <td
                  className={`px-3 py-2 text-right align-top ${
                    (t.final_pnl ?? 0) >= 0 ? "text-emerald-400" : "text-red-400"
                  }`}
                >
                  {fmtINR(t.final_pnl)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {trades.length === 0 && <p className="px-3 py-6 text-center text-zinc-600">No trades logged yet.</p>}
      </div>
    </aside>
  );
}
