// Phase 1 items 3/4/5 — media handling, open-trade lifecycle, journal command.
// Runs offline: keys are stripped so the engine uses the localParse fallback,
// exactly like the rest of the suite.
import { test } from "node:test";
import assert from "node:assert/strict";

delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENROUTER_API_KEY;

const engine = await import("../lib/engine.ts");
const media = await import("../lib/media.ts");

const BASE_CTX = { memory: { onboarded: true }, pendingTrade: null, lastTrade: null };

function openRow(overrides = {}) {
  return {
    instrument: "NIFTY",
    strike: 24500,
    option_type: "CE",
    side: "buy",
    lots: 2,
    entry: 118,
    exit: null,
    stated_pnl: null,
    computed_pnl: null,
    final_pnl: null,
    setup: "BO retest",
    conviction: 4,
    plan_adherent: true,
    notes: null,
    signature: "SIG",
    validated_against_market: false,
    ...overrides,
  };
}

// --- 1. media handling -------------------------------------------------------

test("media: image without caption gets the screenshot reply, text gets null", () => {
  const img = media.describeMedia("image");
  assert.ok(img);
  assert.match(img.reply, /screenshot/i);
  assert.equal(img.caption, null);
  assert.match(img.storedContent, /image/);
  assert.equal(media.describeMedia("text"), null);
});

test("media: caption is preserved and prefixed for parsing", () => {
  const img = media.describeMedia("image", "bought 2 lots nifty 24500 ce at 118, sold 146");
  assert.equal(img.caption, "bought 2 lots nifty 24500 ce at 118, sold 146");
  assert.match(img.storedContent, /\[📷 image\] bought/);
  assert.match(img.captionPrefix, /caption/i);
});

test("media: voice notes and stickers get their own friendly replies", () => {
  assert.match(media.describeMedia("audio").reply, /voice/i);
  assert.match(media.describeMedia("sticker").reply, /sticker/i);
  assert.match(media.describeMedia("location").reply, /trade/i);
  assert.equal(media.describeMedia("unsupported").kind, "other");
});

// --- 2. open-trade lifecycle -------------------------------------------------

test("open: entry-only trade triggers the open? question, logs nothing", async () => {
  const res = await engine.handleMessage("bought 2 lots nifty 24500 ce at 118", { ...BASE_CTX });
  assert.match(res.reply, /open/i);
  assert.match(res.reply, /yes/i);
  assert.equal(res.tradeToLog, undefined);
  assert.ok(res.memoryPatch.openOffer);
  assert.equal(res.memoryPatch.openOffer.entry, 118);
  assert.deepEqual(res.memoryPatch.partialTradeMissing, ["exit price"]);
});

test("open: 'yes' logs the trade as OPEN (exit null, no P&L)", async () => {
  const offer = engine.localParse("bought 2 lots nifty 24500 ce at 118");
  const ctx = {
    ...BASE_CTX,
    memory: { onboarded: true, openOffer: offer, openOfferAt: new Date().toISOString() },
  };
  const res = await engine.handleMessage("yes", ctx);
  assert.match(res.reply, /Logged OPEN/i);
  assert.ok(res.tradeToLog);
  assert.equal(res.tradeToLog.exit, null);
  assert.equal(res.tradeToLog.final_pnl, null);
  assert.equal(res.memoryPatch.openOffer, null);
});

test("open: 'no' asks for the exit price and keeps the partial", async () => {
  const offer = engine.localParse("bought 2 lots nifty 24500 ce at 118");
  const ctx = {
    ...BASE_CTX,
    memory: { onboarded: true, openOffer: offer, openOfferAt: new Date().toISOString() },
  };
  const res = await engine.handleMessage("no", ctx);
  assert.match(res.reply, /exit price/i);
  assert.equal(res.tradeToLog, undefined);
  assert.equal(res.memoryPatch.openOffer, null);
  assert.ok(res.memoryPatch.partialTrade);
});

test("open: a bare exit price after the question logs the CLOSED trade", async () => {
  const offer = engine.localParse("bought 2 lots nifty 24500 ce at 118");
  const ctx = {
    ...BASE_CTX,
    memory: {
      onboarded: true,
      partialTrade: offer,
      partialTradeMissing: ["exit price"],
      partialTradeAt: new Date().toISOString(),
    },
  };
  const res = await engine.handleMessage("146", ctx);
  assert.ok(res.tradeToLog, `expected a logged trade, got reply: ${res.reply}`);
  assert.equal(res.tradeToLog.exit, 146);
  // (146-118) * 2 lots * 65 = 3640 — NIFTY lot size (Jan-2026 revision)
  assert.equal(res.tradeToLog.final_pnl, 3640);
});

test("close: detectCloseIntent matches references, skips complete new trades", () => {
  const open = [{ id: "t1", row: openRow() }];
  const hit = engine.detectCloseIntent("sold those at 146", open);
  assert.ok(hit);
  assert.equal(hit.price, 146);
  assert.equal(hit.target.id, "t1");
  // Complete trade in one message → not a close
  assert.equal(engine.detectCloseIntent("bought 2 lots banknifty 48000 ce at 210, sold at 150", open), null);
  // Fresh short position → not a close
  assert.equal(engine.detectCloseIntent("shorted 1 lot banknifty fut at 51200", open), null);
  // Names a contract that isn't open → new trade
  assert.equal(engine.detectCloseIntent("sold 2 lots banknifty 48000 pe at 92", open), null);
});

test("close: 'sold those at 146' closes the open trade with P&L", async () => {
  const ctx = { ...BASE_CTX, openTrades: [{ id: "t1", row: openRow() }] };
  const res = await engine.handleMessage("sold those at 146", ctx);
  assert.ok(res.tradeToUpdate, `expected close, got: ${res.reply}`);
  assert.equal(res.tradeToUpdate.id, "t1");
  assert.equal(res.tradeToUpdate.row.exit, 146);
  assert.equal(res.tradeToUpdate.row.final_pnl, 3640);
  assert.match(res.reply, /Closed/);
});

test("close: short open position closes on 'covered at', P&L sign inverted", async () => {
  const shortRow = openRow({ instrument: "BANKNIFTY", strike: null, option_type: "FUT", side: "sell", lots: 1, entry: 51200 });
  const ctx = { ...BASE_CTX, openTrades: [{ id: "t2", row: shortRow }] };
  const res = await engine.handleMessage("covered at 51050", ctx);
  assert.ok(res.tradeToUpdate, `expected close, got: ${res.reply}`);
  // (51050-51200) * 1 * 30 * -1 (short) = +4500 — BANKNIFTY lot (Jan-2026 revision)
  assert.equal(res.tradeToUpdate.row.final_pnl, 4500);
});

test("close: two open trades and no contract named → asks which one", async () => {
  const ctx = {
    ...BASE_CTX,
    openTrades: [
      { id: "t1", row: openRow() },
      { id: "t2", row: openRow({ instrument: "BANKNIFTY", strike: 48000 }) },
    ],
  };
  const res = await engine.handleMessage("closed it at 100", ctx);
  assert.equal(res.tradeToUpdate, undefined);
  assert.match(res.reply, /which one/i);
  assert.match(res.reply, /NIFTY/);
});

// --- 3. journal / stats command ----------------------------------------------

test("journal: command detection", () => {
  for (const cmd of ["journal", "stats", "/stats", "Summary", "my journal", "show my stats", "stats?"]) {
    assert.ok(engine.isJournalCommand(cmd), cmd);
  }
  assert.ok(!engine.isJournalCommand("journal my trade from today"));
  assert.ok(!engine.isJournalCommand("bought 2 lots nifty"));
});

test("journal: reply shows all-time, this-week, open positions and last closed", async () => {
  const now = new Date().toISOString();
  const trades = [
    { ...openRow({ exit: 146, computed_pnl: 4200, final_pnl: 4200 }), created_at: now },
    { ...openRow({ instrument: "BANKNIFTY", strike: 48000 }), created_at: now },
  ];
  const res = await engine.handleMessage("journal", { ...BASE_CTX, recentTrades: trades });
  assert.match(res.reply, /Your journal/i);
  assert.match(res.reply, /All time:.*2 trades/);
  assert.match(res.reply, /4,200/);
  assert.match(res.reply, /100% win rate/); // the open trade must not count as a loss
  assert.match(res.reply, /Open position/i);
  assert.match(res.reply, /Last closed/i);
  assert.match(res.reply, /dashboard/i);
});

test("journal: empty journal gets the getting-started reply", async () => {
  const res = await engine.handleMessage("stats", { ...BASE_CTX, recentTrades: [] });
  assert.match(res.reply, /empty/i);
});

test("journalSummary: open trades excluded from win rate and net P&L", () => {
  const stats = engine.journalSummary([
    openRow({ exit: 146, computed_pnl: 4200, final_pnl: 4200 }),
    openRow(), // open — no P&L yet
  ]);
  assert.equal(stats.count, 2);
  assert.equal(stats.openCount, 1);
  assert.equal(stats.winRate, 100);
  assert.equal(stats.netPnl, 4200);
});
