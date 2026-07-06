// Journal analytics suite — pure functions, no network, no keys.
import { test } from "node:test";
import assert from "node:assert/strict";

const journal = await import("../lib/journal.ts");

function trade(overrides = {}) {
  return {
    id: Math.random().toString(36).slice(2),
    instrument: "NIFTY",
    strike: 24500,
    option_type: "CE",
    side: "buy",
    lots: 2,
    entry: 118,
    exit: 146,
    final_pnl: 4200,
    stated_pnl: null,
    computed_pnl: 4200,
    setup: "BO retest",
    conviction: 4,
    plan_adherent: true,
    notes: null,
    created_at: "2026-07-06T05:12:00.000Z", // 10:42 IST Monday
    ...overrides,
  };
}

test("tradePnl prefers final over stated over computed", () => {
  assert.equal(journal.tradePnl(trade({ final_pnl: 100, stated_pnl: 200, computed_pnl: 300 })), 100);
  assert.equal(journal.tradePnl(trade({ final_pnl: null, stated_pnl: 200, computed_pnl: 300 })), 200);
  assert.equal(journal.tradePnl(trade({ final_pnl: null, stated_pnl: null, computed_pnl: 300 })), 300);
});

test("istDayKey rolls a late-evening UTC timestamp into the next IST day", () => {
  // 20:00 UTC = 01:30 IST next day
  assert.equal(journal.istDayKey("2026-07-05T20:00:00.000Z"), "2026-07-06");
  assert.equal(journal.istDayKey("2026-07-06T05:12:00.000Z"), "2026-07-06");
});

test("istWeekKey anchors to the IST Monday", () => {
  // Sunday 6pm IST belongs to the week starting Monday 2026-06-29
  assert.equal(journal.istWeekKey("2026-07-05T12:30:00.000Z"), "2026-06-29");
  // Monday morning IST starts the new week
  assert.equal(journal.istWeekKey("2026-07-06T05:12:00.000Z"), "2026-07-06");
});

test("disciplineStreak counts back from the latest judged trade", () => {
  const trades = [
    trade({ plan_adherent: false }),
    trade({ plan_adherent: true }),
    trade({ plan_adherent: null }), // unjudged trades don't break the streak
    trade({ plan_adherent: true }),
  ];
  assert.equal(journal.disciplineStreak(trades), 2);
});

test("summarizeJournal computes stats, groups and the weekly baseline", () => {
  const now = new Date("2026-07-06T06:00:00.000Z"); // Monday 11:30 IST
  const trades = [
    // last week: one loss
    trade({ created_at: "2026-07-01T05:00:00.000Z", final_pnl: -2000, plan_adherent: false, setup: "Reversal" }),
    // this week: two wins
    trade({ created_at: "2026-07-06T04:00:00.000Z", final_pnl: 4200 }),
    trade({ created_at: "2026-07-06T05:30:00.000Z", final_pnl: 3750, setup: "VWAP bounce" }),
  ];
  const s = journal.summarizeJournal(trades, now);

  assert.equal(s.stats.count, 3);
  assert.equal(s.stats.netPnl, 5950);
  assert.equal(s.stats.winRate, 67);
  assert.equal(s.stats.streak, 2);

  assert.equal(s.daily.length, 2);
  assert.equal(s.daily[0].trades.length, 2); // newest day first
  assert.equal(s.weekly.length, 2);

  assert.equal(s.weeklyReport.thisWeek.trades, 2);
  assert.equal(s.weeklyReport.thisWeek.netPnl, 7950);
  assert.equal(s.weeklyReport.lastWeek.trades, 1);
  assert.ok(s.weeklyReport.notes.length > 0);
  assert.match(s.weeklyReport.notes[0], /improved/);

  // equity curve is cumulative and ascending in time
  assert.deepEqual(
    s.equity.map((p) => p.cum),
    [-2000, 2200, 5950]
  );
});
