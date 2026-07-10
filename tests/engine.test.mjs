// Engine test suite — runs with Node's built-in test runner (node --test).
// No API keys are used: both are deleted before the engine loads, so the
// AI chain short-circuits to the offline localParse path and no credits are
// spent. Yahoo Finance calls are free; tests that depend on a live quote
// skip themselves gracefully if Yahoo is unreachable.
import { test, before } from "node:test";
import assert from "node:assert/strict";

delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENROUTER_API_KEY;

const engine = await import("../lib/engine.ts");
const {
  computePnl,
  localParse,
  looksLikeQuestion,
  tradeSignature,
  journalSummary,
  fetchSpot,
  validateTrade,
  handleMessage,
  generateCoachingLine,
  postMarketNudge,
  buildScorecardMessage,
  LOT_SIZES,
} = engine;

// An already-onboarded trader — the default for trade-flow tests.
const freshCtx = () => ({ memory: { onboarded: true }, pendingTrade: null, lastTrade: null });
// A brand-new contact — hits the onboarding interview.
const newUserCtx = () => ({ memory: {}, pendingTrade: null, lastTrade: null });

// Live spots fetched once; strike choices derive from them so the plausibility
// band never goes stale as the index moves.
let niftySpot = null;
let bankniftySpot = null;
before(async () => {
  [niftySpot, bankniftySpot] = await Promise.all([fetchSpot("NIFTY"), fetchSpot("BANKNIFTY")]);
});
const niftyStrike = () => (niftySpot ? Math.round(niftySpot / 50) * 50 : 24300);
const bankniftyStrike = () => (bankniftySpot ? Math.round(bankniftySpot / 100) * 100 : 57900);

// ---------------------------------------------------------------------------
// P&L math
// ---------------------------------------------------------------------------

test("computePnl: long option profit = (exit-entry) * lots * lotSize", () => {
  const pnl = computePnl({ instrument: "NIFTY", side: "buy", lots: 2, entry: 120, exit: 150 });
  assert.equal(pnl, (150 - 120) * 2 * LOT_SIZES.NIFTY); // 4500
});

test("computePnl: short (sell) flips the sign — sell high, cover low is a profit", () => {
  const pnl = computePnl({ instrument: "BANKNIFTY", side: "sell", lots: 2, entry: 210, exit: 150 });
  assert.equal(pnl, (210 - 150) * 2 * LOT_SIZES.BANKNIFTY); // +4200
});

test("computePnl: unsupported instrument (no lot size) returns null", () => {
  assert.equal(computePnl({ instrument: "RELIANCE", side: "buy", lots: 1, entry: 100, exit: 120 }), null);
});

// ---------------------------------------------------------------------------
// Offline parser
// ---------------------------------------------------------------------------

test("localParse: full short trade with '-13k' stated loss", () => {
  const r = localParse("sold 2 lots BANKNIFTY 48000 CE at 210, covered at 150, lost 13k");
  assert.equal(r.instrument, "BANKNIFTY");
  assert.equal(r.option_type, "CE");
  assert.equal(r.side, "sell");
  assert.equal(r.lots, 2);
  assert.equal(r.strike, 48000);
  assert.equal(r.entry, 210);
  assert.equal(r.exit, 150);
  assert.equal(r.stated_pnl, -13000);
  assert.equal(r.is_trade, true);
});

test("localParse: 'bought … sold at' keeps the opening side = buy", () => {
  const r = localParse("bought 1 lot nifty 24300 pe at 110 sold at 95");
  assert.equal(r.side, "buy");
  assert.equal(r.entry, 110);
  assert.equal(r.exit, 95);
});

test("localParse: short closed with 'bought back' maps entry/exit correctly", () => {
  const r = localParse("shorted 1 lot nifty 24000 ce at 130, bought back 90");
  assert.equal(r.side, "sell");
  assert.equal(r.entry, 130);
  assert.equal(r.exit, 90);
});

test("looksLikeQuestion: tips question yes, trade message no", () => {
  assert.equal(looksLikeQuestion("should i buy nifty tomorrow?"), true);
  assert.equal(looksLikeQuestion("bought 2 lots nifty 24300 ce at 120, exited 150"), false);
});

test("tradeSignature is stable and uppercased", () => {
  const t = { instrument: "nifty", strike: 24300, option_type: "CE", side: "buy", lots: 2, entry: 120, exit: 150 };
  assert.equal(tradeSignature(t), "NIFTY|24300|CE|BUY|2|120|150");
});

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

test("validateTrade: non-positive entry and fractional lots are hard errors", async () => {
  const { hardErrors } = await validateTrade({
    instrument: "NIFTY", strike: 24300, option_type: "CE", side: "buy",
    lots: 1.5, entry: -5, exit: 150, stated_pnl: null, is_trade: true,
  });
  assert.ok(hardErrors.some((r) => r.includes("entry price")));
  assert.ok(hardErrors.some((r) => r.includes("whole number")));
});

test("validateTrade: strike far from the live index level is held (live Yahoo)", async (t) => {
  if (!niftySpot) return t.skip("Yahoo unreachable — spot check skipped by design");
  const { holdReasons } = await validateTrade({
    instrument: "NIFTY", strike: Math.round(niftySpot * 2), option_type: "CE", side: "buy",
    lots: 1, entry: 100, exit: 120, stated_pnl: null, is_trade: true,
  });
  assert.ok(holdReasons.some((r) => r.includes("looks far from the current NIFTY level")));
});

test("fetchSpot: NIFTY returns a live number (Yahoo reachable)", async (t) => {
  if (!niftySpot) return t.skip("Yahoo unreachable in this environment");
  assert.equal(typeof niftySpot, "number");
  assert.ok(niftySpot > 1000);
});

// ---------------------------------------------------------------------------
// handleMessage orchestration (offline parse path)
// ---------------------------------------------------------------------------

test("handleMessage: /help replies with journal positioning, logs nothing", async () => {
  const res = await handleMessage("/help", freshCtx());
  assert.match(res.reply, /Better Trader/);
  assert.equal(res.tradeToLog, undefined);
});

test("handleMessage: STOP pauses nudges, START resumes them", async () => {
  const stop = await handleMessage("STOP", freshCtx());
  assert.match(stop.reply, /off/i);
  assert.equal(stop.memoryPatch.nudgesPaused, true);
  assert.equal(stop.tradeToLog, undefined);

  const paused = { memory: { onboarded: true, nudgesPaused: true }, pendingTrade: null, lastTrade: null };
  const start = await handleMessage("start", paused);
  assert.match(start.reply, /back on/i);
  assert.equal(start.memoryPatch.nudgesPaused, false);
});

test("handleMessage: 'start' from a non-paused user is NOT the resume command", async () => {
  const res = await handleMessage("/start", freshCtx());
  assert.match(res.reply, /Better Trader/); // help text, not the resume reply
});

test("handleMessage: tips question gets the journal-only refusal", async () => {
  const res = await handleMessage("what's your view on nifty tomorrow?", freshCtx());
  assert.match(res.reply, /not a tips or market-view bot/);
  assert.equal(res.tradeToLog, undefined);
});

test("handleMessage: partial trade asks for exactly the missing fields, logs nothing", async () => {
  const res = await handleMessage(`bought nifty ${niftyStrike()} ce`, freshCtx());
  assert.match(res.reply, /Almost there/);
  assert.match(res.reply, /lots/);
  assert.match(res.reply, /entry price/);
  assert.match(res.reply, /exit price/);
  assert.equal(res.tradeToLog, undefined);
});

test("handleMessage: clean trade logs with computed P&L", async () => {
  const res = await handleMessage(
    `sold 2 lots BANKNIFTY ${bankniftyStrike()} PE at 210, covered at 150`,
    freshCtx()
  );
  assert.match(res.reply, /\*Logged:\*/);
  assert.ok(res.tradeToLog);
  assert.equal(res.tradeToLog.computed_pnl, (210 - 150) * 2 * LOT_SIZES.BANKNIFTY);
  assert.equal(res.tradeToLog.final_pnl, res.tradeToLog.computed_pnl);
});

test("handleMessage: stated P&L far from computed is logged but flagged", async () => {
  const res = await handleMessage(
    `sold 2 lots BANKNIFTY ${bankniftyStrike()} PE at 210, covered at 150, made 15000`,
    freshCtx()
  );
  assert.ok(res.tradeToLog);
  assert.match(res.reply, /differs from the computed one/);
  assert.equal(res.tradeToLog.stated_pnl, 15000);
  assert.equal(res.tradeToLog.final_pnl, 15000); // trader's figure wins
  // (210-150) * 2 lots * 30 (BANKNIFTY lot, Jan-2026 revision) = 3600
  assert.equal(res.tradeToLog.computed_pnl, 3600);
});

test("handleMessage: stated loss vs computed profit flags a sign flip", async () => {
  const res = await handleMessage(
    `sold 2 lots BANKNIFTY ${bankniftyStrike()} PE at 210, covered at 150, lost 5000`,
    freshCtx()
  );
  assert.ok(res.tradeToLog);
  assert.match(res.reply, /opposite directions/);
  assert.equal(res.tradeToLog.final_pnl, -5000);
});

test("handleMessage: scratched trade (entry == exit) is held, confirm logs ₹0", async () => {
  const ctx = freshCtx();
  const held = await handleMessage(`bought 1 lot NIFTY ${niftyStrike()} CE at 100, exited at 100`, ctx);
  assert.match(held.reply, /scratched trade/);
  assert.equal(held.tradeToLog, undefined);
  assert.ok(held.pendingTrade);

  ctx.pendingTrade = held.pendingTrade;
  const confirmed = await handleMessage("confirm", ctx);
  assert.ok(confirmed.tradeToLog);
  assert.equal(confirmed.tradeToLog.final_pnl, 0);
  assert.equal(confirmed.pendingTrade, null); // cleared after logging
});

test("handleMessage: duplicate of the last logged trade is held with 🔁", async () => {
  const text = `bought 2 lots NIFTY ${niftyStrike()} CE at 120, exited at 150`;
  const ctx = freshCtx();
  const first = await handleMessage(text, ctx);
  assert.ok(first.tradeToLog);

  ctx.lastTrade = { signature: first.tradeToLog.signature };
  const dup = await handleMessage(text, ctx);
  assert.equal(dup.tradeToLog, undefined);
  assert.match(dup.reply, /🔁/);
});

test("handleMessage: absurd lot count (>500) is held for confirmation", async () => {
  const res = await handleMessage(`bought 501 lots NIFTY ${niftyStrike()} CE at 100, exited at 120`, freshCtx());
  assert.equal(res.tradeToLog, undefined);
  assert.match(res.reply, /unusually large/);
});

test("handleMessage: fractional lots are hard-rejected", async () => {
  const res = await handleMessage(`bought 1.5 lots NIFTY ${niftyStrike()} CE at 100, exited at 120`, freshCtx());
  assert.equal(res.tradeToLog, undefined);
  assert.match(res.reply, /whole number/);
});

test("handleMessage: unsupported instrument logs with no computed P&L + a note", async () => {
  const res = await handleMessage("bought 1 lot RELIANCE 2800 CE at 100, sold at 120", freshCtx());
  assert.ok(res.tradeToLog);
  assert.equal(res.tradeToLog.computed_pnl, null);
  assert.match(res.reply, /no lot size on record/i);
});

test("handleMessage: unparseable non-trade with no AI available says parser unavailable", async () => {
  const res = await handleMessage("hello there my friend", freshCtx());
  assert.match(res.reply, /Couldn't reach the parser/);
  assert.equal(res.tradeToLog, undefined);
});

test("onboarding: first 'Hey' runs the interview and personalises the bot", async () => {
  const ctx = newUserCtx();

  const r1 = await handleMessage("Hey", ctx);
  assert.match(r1.reply, /What should I call you/);
  ctx.memory = { ...ctx.memory, ...r1.memoryPatch };

  const r2 = await handleMessage("i'm Aryan", ctx);
  assert.match(r2.reply, /Nice to meet you, Aryan/);
  ctx.memory = { ...ctx.memory, ...r2.memoryPatch };

  const r3 = await handleMessage("mostly banknifty and nifty options", ctx);
  assert.match(r3.reply, /how many lots/);
  ctx.memory = { ...ctx.memory, ...r3.memoryPatch };
  assert.deepEqual(ctx.memory.usualInstruments, ["BANKNIFTY", "NIFTY"]);

  const r4 = await handleMessage("usually 2 lots", ctx);
  assert.match(r4.reply, /personalised to you, Aryan/);
  assert.match(r4.reply, /start logging your trades/);
  ctx.memory = { ...ctx.memory, ...r4.memoryPatch };
  assert.equal(ctx.memory.onboarded, true);
  assert.equal(ctx.memory.traderName, "Aryan");
  assert.equal(ctx.memory.usualLots, 2);

  // After onboarding a trade logs normally.
  const r5 = await handleMessage(`bought 2 lots NIFTY ${niftyStrike()} CE at 120, exited at 150`, ctx);
  assert.ok(r5.tradeToLog);
});

test("onboarding: a first message that is already a trade skips the interview", async () => {
  const ctx = newUserCtx();
  const res = await handleMessage(`bought 2 lots NIFTY ${niftyStrike()} CE at 120, exited at 150`, ctx);
  assert.ok(res.tradeToLog, `expected trade to log, got:\n${res.reply}`);
  assert.equal(res.memoryPatch?.onboarded, true);
});

test("handleMessage: partial trade is remembered, follow-up completes and logs it", async () => {
  const ctx = freshCtx();

  // 1. Incomplete trade → asks for the missing fields AND stores the partial.
  const first = await handleMessage(`bought 2 lots banknifty ${bankniftyStrike()} ce`, ctx);
  assert.match(first.reply, /Almost there/);
  assert.equal(first.tradeToLog, undefined);
  assert.ok(first.memoryPatch?.partialTrade, "partial trade stored in memory");
  assert.ok(Array.isArray(first.memoryPatch?.partialTradeMissing));

  // 2. Simulate the webhook persisting the memory patch, then send just the
  //    missing fields — they must merge into the remembered partial.
  ctx.memory = { ...ctx.memory, ...first.memoryPatch };
  const second = await handleMessage("at 210, out 250", ctx);
  assert.ok(second.tradeToLog, `expected merged trade to log; reply was:\n${second.reply}`);
  assert.equal(second.tradeToLog.instrument, "BANKNIFTY");
  assert.equal(second.tradeToLog.entry, 210);
  assert.equal(second.tradeToLog.exit, 250);
  assert.equal(second.tradeToLog.computed_pnl, (250 - 210) * 2 * LOT_SIZES.BANKNIFTY);
  assert.equal(second.memoryPatch?.partialTrade, null); // cleared after logging
});

test("handleMessage: a different contract does NOT inherit the stale partial", async () => {
  const ctx = freshCtx();
  const first = await handleMessage(`bought 2 lots banknifty ${bankniftyStrike()} ce`, ctx);
  ctx.memory = { ...ctx.memory, ...first.memoryPatch };

  // A complete trade on a different instrument starts fresh (no lots=2 leak).
  const second = await handleMessage(`sold 1 lot nifty ${niftyStrike()} pe at 95, covered at 60`, ctx);
  assert.ok(second.tradeToLog);
  assert.equal(second.tradeToLog.instrument, "NIFTY");
  assert.equal(second.tradeToLog.lots, 1);
  assert.equal(second.tradeToLog.computed_pnl, (95 - 60) * 1 * LOT_SIZES.NIFTY);
});

test("handleMessage: offline-fallback parse is flagged in the reply, never silent", async () => {
  // No AI keys in this suite, so any parsed trade came from localParse — the
  // reply must say so instead of masquerading as a Claude parse.
  const res = await handleMessage(
    `bought 2 lots NIFTY ${niftyStrike()} CE at 120, exited at 150`,
    freshCtx()
  );
  assert.ok(res.tradeToLog);
  assert.match(res.reply, /Smart parser was unreachable/);
});

// ---------------------------------------------------------------------------
// Summaries / nudges
// ---------------------------------------------------------------------------

test("journalSummary: net P&L, win rate, best/worst setup", () => {
  const stats = journalSummary([
    { final_pnl: 4500, setup: "momentum", plan_adherent: true },
    { final_pnl: -2000, setup: "reversal", plan_adherent: false },
  ]);
  assert.equal(stats.count, 2);
  assert.equal(stats.netPnl, 2500);
  assert.equal(stats.winRate, 50);
  assert.equal(stats.bestSetup, "momentum");
  assert.equal(stats.worstSetup, "reversal");
  assert.equal(stats.planAdherentPct, 50);
});

test("generateCoachingLine: falls back to the default line with no AI keys", async () => {
  const line = await generateCoachingLine({}, []);
  assert.match(line, /journaling/i);
});

test("postMarketNudge: empty day asks for trades", () => {
  assert.match(postMarketNudge({ count: 0, netPnl: 0, winRate: 0 }), /Nothing logged today/);
});

test("buildScorecardMessage includes stats and coaching line", () => {
  const msg = buildScorecardMessage("Aryan", journalSummary([{ final_pnl: 1000, setup: null, plan_adherent: null }]), "Keep it up.");
  assert.match(msg, /Weekly Scorecard/);
  assert.match(msg, /₹1,000/);
  assert.match(msg, /Keep it up\./);
});

// ---------------------------------------------------------------------------
// Phase 1 launch blockers #6/#8/#9 — corrections & undo, acknowledgments,
// onboarding name validation. All deterministic paths: zero AI calls.
// ---------------------------------------------------------------------------

const JOURNAL_LECTURE = /personal trading journal/i;

// A logged NIFTY long to correct/undo against: 2 lots, 120 -> 150 (+₹4,500).
const loggedRow = () => ({
  instrument: "NIFTY", strike: 24300, option_type: "CE", side: "buy", lots: 2,
  entry: 120, exit: 150, stated_pnl: null, computed_pnl: 4500, final_pnl: 4500,
  setup: null, conviction: null, plan_adherent: null, notes: null,
  signature: "NIFTY|24300|CE|BUY|2|120|150", validated_against_market: true,
});
const ctxWithLastTrade = () => ({
  memory: { onboarded: true },
  pendingTrade: null,
  lastTrade: { id: "trade-1", signature: loggedRow().signature, row: loggedRow() },
});

test("ack: 'thanks' gets a short friendly reply, never the lecture", async () => {
  for (const msg of ["thanks", "ok", "Thank you so much 🙏", "👍", "got it"]) {
    const res = await handleMessage(msg, freshCtx());
    assert.ok(!JOURNAL_LECTURE.test(res.reply), `"${msg}" hit the lecture`);
    assert.ok(res.reply.length < 120, `"${msg}" reply too long: ${res.reply}`);
    assert.equal(res.tradeToLog, undefined);
  }
});

test("ack with a held trade reminds about confirm and keeps it held", async () => {
  const ctx = { ...freshCtx(), pendingTrade: { trade: localParse("bought 2 lots nifty 24300 ce at 120 sold at 120"), reasons: ["scratched"] } };
  const res = await handleMessage("ok", ctx);
  assert.match(res.reply, /confirm/i);
  assert.equal(res.pendingTrade, undefined); // untouched — confirm still works after
});

test("bare 'confirm' with nothing pending gets a graceful reply, no parser trip", async () => {
  const res = await handleMessage("confirm", freshCtx());
  assert.match(res.reply, /Nothing is waiting/i);
  assert.equal(res.tradeToLog, undefined);
});

test("'cancel' discards a held trade instead of the lecture", async () => {
  const ctx = { ...freshCtx(), pendingTrade: { trade: localParse("bought 600 lots nifty 24300 ce at 120 sold at 150"), reasons: ["large"] } };
  const res = await handleMessage("cancel", ctx);
  assert.match(res.reply, /discarded/i);
  assert.equal(res.pendingTrade, null);
  assert.equal(res.tradeToLog, undefined);
});

test("undo deletes the last logged trade and says what went", async () => {
  const res = await handleMessage("undo", ctxWithLastTrade());
  assert.deepEqual(res.tradeToDelete, { id: "trade-1" });
  assert.match(res.reply, /Deleted/i);
  assert.match(res.reply, /NIFTY/);
});

test("undo with an empty journal says so", async () => {
  const res = await handleMessage("delete last trade", freshCtx());
  assert.match(res.reply, /nothing to delete/i);
  assert.equal(res.tradeToDelete, undefined);
});

test("correction: 'exit was 250 not 150' updates the last trade and recomputes P&L", async () => {
  const res = await handleMessage("exit was 250 not 150", ctxWithLastTrade());
  assert.ok(res.tradeToUpdate, `expected an update, got reply: ${res.reply}`);
  assert.equal(res.tradeToUpdate.id, "trade-1");
  assert.equal(res.tradeToUpdate.row.exit, 250);
  assert.equal(res.tradeToUpdate.row.computed_pnl, (250 - 120) * 2 * LOT_SIZES.NIFTY);
  assert.match(res.reply, /Updated \(exit\)/i);
});

test("correction: '3 lots not 2' updates the lot count", async () => {
  const res = await handleMessage("3 lots not 2", ctxWithLastTrade());
  assert.ok(res.tradeToUpdate, `expected an update, got reply: ${res.reply}`);
  assert.equal(res.tradeToUpdate.row.lots, 3);
  assert.equal(res.tradeToUpdate.row.computed_pnl, (150 - 120) * 3 * LOT_SIZES.NIFTY);
});

test("correction: 'it was a PE not CE' flips the option type", async () => {
  const res = await handleMessage("it was a PE not CE", ctxWithLastTrade());
  assert.ok(res.tradeToUpdate, `expected an update, got reply: ${res.reply}`);
  assert.equal(res.tradeToUpdate.row.option_type, "PE");
});

test("correction to a nonsense number is hard-rejected, row untouched", async () => {
  const res = await handleMessage("exit was 0 not 150", ctxWithLastTrade());
  assert.equal(res.tradeToUpdate, undefined);
  assert.match(res.reply, /doesn't quite add up/i);
});

test("correction with nothing logged points at logging first", async () => {
  const res = await handleMessage("exit was 250 not 150", freshCtx());
  assert.equal(res.tradeToUpdate, undefined);
  assert.match(res.reply, /Nothing logged yet/i);
});

test("correction fixes a held (scratched) trade and logs it when clean", async () => {
  const trade = localParse(`bought 2 lots nifty ${niftyStrike()} ce at 120 sold at 120`);
  const ctx = { ...freshCtx(), pendingTrade: { trade, reasons: ["scratched"] } };
  const res = await handleMessage("exit was 150 actually", ctx);
  assert.ok(res.tradeToLog, `expected a logged trade, got reply: ${res.reply}`);
  assert.equal(res.tradeToLog.exit, 150);
  assert.equal(res.pendingTrade, null);
  assert.match(res.reply, /Corrected \(exit\)/i);
});

test("a full new trade with 'actually' still logs as a NEW trade, not a correction", async () => {
  const ctx = ctxWithLastTrade();
  const res = await handleMessage(
    `actually bought 3 lots banknifty ${bankniftyStrike()} ce at 200, sold at 260`,
    ctx
  );
  assert.equal(res.tradeToUpdate, undefined, `should not edit: ${res.reply}`);
  assert.ok(res.tradeToLog, `expected a new logged trade, got: ${res.reply}`);
  assert.equal(res.tradeToLog.lots, 3);
});

test("onboarding: a question as the name answer re-asks instead of 'Nice to meet you, What Can You Do'", async () => {
  const ctx = { memory: { onboardingStep: 1 }, pendingTrade: null, lastTrade: null };
  const res = await handleMessage("what can you do?", ctx);
  assert.ok(!/nice to meet you/i.test(res.reply), `accepted a question as a name: ${res.reply}`);
  assert.match(res.reply, /call you/i); // re-asks the name question
  assert.equal(res.memoryPatch?.traderName, undefined);
});

test("onboarding: second non-name falls back to the profile name and moves on", async () => {
  const ctx = {
    memory: { onboardingStep: 1, onboardingNameAttempts: 1 },
    pendingTrade: null,
    lastTrade: null,
    name: "Aryan Jain",
  };
  const res = await handleMessage("why do you need that", ctx);
  assert.equal(res.memoryPatch?.traderName, "Aryan Jain");
  assert.match(res.reply, /What do you usually trade/i); // question 2
});

test("onboarding: a real name still works, including 'call me X' phrasing", async () => {
  const ctx = { memory: { onboardingStep: 1 }, pendingTrade: null, lastTrade: null };
  const res = await handleMessage("call me Rohan", ctx);
  assert.equal(res.memoryPatch?.traderName, "Rohan");
  assert.match(res.reply, /Nice to meet you, Rohan/);
});
