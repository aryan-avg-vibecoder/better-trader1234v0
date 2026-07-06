// Phase 2 — reliability: prompt privacy, coaching-line leash, multi-trade
// batches, corrections/undo beyond the last trade, media round-trip for the
// drain loop, credit-monitoring math. Runs offline: keys are stripped so the
// engine uses the localParse fallback, exactly like the rest of the suite.
import { test } from "node:test";
import assert from "node:assert/strict";

delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENROUTER_API_KEY;

const engine = await import("../lib/engine.ts");
const media = await import("../lib/media.ts");
const usage = await import("../lib/usage.ts");

const BASE_CTX = { memory: { onboarded: true }, pendingTrade: null, lastTrade: null };

function row(overrides = {}) {
  return {
    instrument: "NIFTY",
    strike: 24500,
    option_type: "CE",
    side: "buy",
    lots: 2,
    entry: 118,
    exit: 146,
    stated_pnl: null,
    computed_pnl: 4200,
    final_pnl: 4200,
    setup: null,
    conviction: null,
    plan_adherent: null,
    notes: null,
    signature: "SIG-NIFTY",
    validated_against_market: true,
    ...overrides,
  };
}

function rec(overrides = {}) {
  return {
    instrument: "NIFTY",
    strike: 24500,
    option_type: "CE",
    side: "buy",
    lots: 2,
    entry: 118,
    exit: 146,
    stated_pnl: null,
    setup: null,
    conviction: null,
    plan_adherent: null,
    notes: null,
    is_trade: true,
    ...overrides,
  };
}

// --- 1. prompt privacy -------------------------------------------------------

test("privacy: promptSafeMemory strips account (password hash!) and engine state", () => {
  const safe = engine.promptSafeMemory({
    traderName: "Rohan",
    usualInstruments: ["NIFTY"],
    account: { passwordHash: "scrypt$deadbeef", plan: "pro", broker: "zerodha" },
    undeliveredReply: { content: "old reply" },
    partialTrade: { instrument: "NIFTY" },
    openOffer: { instrument: "NIFTY" },
    onboarded: true,
  });
  assert.equal(safe.account, undefined);
  assert.equal(safe.undeliveredReply, undefined);
  assert.equal(safe.partialTrade, undefined);
  assert.equal(safe.openOffer, undefined);
  assert.equal(safe.onboarded, undefined);
  // Profile context stays — it IS the personalization.
  assert.equal(safe.traderName, "Rohan");
  assert.deepEqual(safe.usualInstruments, ["NIFTY"]);
});

// --- 2. coaching-line leash ----------------------------------------------------

test("coach: a normal behavioral line passes through (quotes stripped, first line only)", () => {
  const line = engine.sanitizeCoachingLine('"Your losses cluster on low-conviction FOMO entries — size down there."\nExtra line.');
  assert.equal(line, "Your losses cluster on low-conviction FOMO entries — size down there.");
});

test("coach: advice-shaped output is rejected (falls back to the default)", () => {
  assert.equal(engine.sanitizeCoachingLine("Buy NIFTY calls tomorrow for a bounce."), null);
  assert.equal(engine.sanitizeCoachingLine("NIFTY will rally next week, stay long."), null);
  assert.equal(engine.sanitizeCoachingLine("My prediction: banknifty crosses 60k."), null);
  assert.equal(engine.sanitizeCoachingLine(""), null);
});

test("coach: offline generateCoachingLine returns the deterministic default", async () => {
  const line = await engine.generateCoachingLine({ account: { passwordHash: "x" } }, [row()]);
  assert.ok(line.length > 10);
  assert.doesNotMatch(line, /buy|sell|target/i);
});

// --- 3. multi-trade parsing ----------------------------------------------------

test("multi: extractTradeRecords handles an array, a single object, and code fences", () => {
  const two = engine.extractTradeRecords(
    '[{"instrument":"NIFTY","side":"buy","is_trade":true},{"instrument":"BANKNIFTY","side":"sell","is_trade":true}]'
  );
  assert.equal(two.length, 2);
  assert.equal(two[1].instrument, "BANKNIFTY");

  const one = engine.extractTradeRecords('{"instrument":"NIFTY","is_trade":true}');
  assert.equal(one.length, 1);

  const fenced = engine.extractTradeRecords('```json\n[{"instrument":"NIFTY","is_trade":true}]\n```');
  assert.equal(fenced.length, 1);

  assert.equal(engine.extractTradeRecords("not json at all"), null);
});

test("multi: extractTradeRecords caps a runaway array at 5", () => {
  const many = JSON.stringify(Array.from({ length: 9 }, () => ({ instrument: "NIFTY", is_trade: true })));
  assert.equal(engine.extractTradeRecords(many).length, 5);
});

test("multi: two clean trades log together with per-trade P&L and a net line", async () => {
  const res = await engine.handleMultiTrade(
    [rec(), rec({ instrument: "BANKNIFTY", strike: 57500, option_type: "PE", side: "sell", lots: 1, entry: 210, exit: 150 })],
    { ...BASE_CTX },
    undefined
  );
  assert.equal(res.tradesToLog.length, 2);
  assert.match(res.reply, /Logged 2 trades/);
  assert.match(res.reply, /Net:/);
  // Short covered below entry = profit; both trades profitable here.
  assert.equal(res.tradesToLog[1].final_pnl, (210 - 150) * 1 * engine.LOT_SIZES.BANKNIFTY);
});

test("multi: a broken trade in the batch is reported, not silently dropped", async () => {
  const res = await engine.handleMultiTrade(
    [rec(), rec({ instrument: "BANKNIFTY", strike: 57500, option_type: "PE", lots: null, entry: 210, exit: 150 })],
    { ...BASE_CTX },
    undefined
  );
  assert.equal(res.tradesToLog.length, 1);
  assert.match(res.reply, /Not logged:/);
  assert.match(res.reply, /missing.*lots/i);
});

test("multi: an entry-only trade in a batch logs as OPEN", async () => {
  const res = await engine.handleMultiTrade(
    [rec(), rec({ instrument: "BANKNIFTY", strike: 57500, option_type: "PE", side: "sell", lots: 1, entry: 210, exit: null })],
    { ...BASE_CTX },
    undefined
  );
  assert.equal(res.tradesToLog.length, 2);
  const open = res.tradesToLog[1];
  assert.equal(open.exit, null);
  assert.equal(open.final_pnl, null);
  assert.match(res.reply, /OPEN/);
});

test("multi: a duplicate inside the batch is held behind confirm", async () => {
  const res = await engine.handleMultiTrade([rec(), rec()], { ...BASE_CTX }, undefined);
  assert.equal(res.tradesToLog.length, 1);
  assert.ok(res.pendingTrade, "duplicate should be held");
  assert.match(res.reply, /identical/);
  assert.match(res.reply, /confirm/);
});

// --- 4. corrections / undo beyond the last trade -------------------------------

const NIFTY_REF = { id: "id-nifty", row: row() };
const BN_REF = {
  id: "id-bn",
  row: row({
    instrument: "BANKNIFTY", strike: 57500, option_type: "PE", side: "sell",
    lots: 1, entry: 210, exit: 150, computed_pnl: 2100, final_pnl: 2100, signature: "SIG-BN",
  }),
};

test("target: no qualifier defaults to the most recent trade", () => {
  const r = engine.resolveEditTarget("exit was 250 not 150", [BN_REF, NIFTY_REF]);
  assert.equal(r.ref.id, "id-bn");
  assert.equal(r.narrowed, false);
});

test("target: an instrument mention narrows to that trade", () => {
  const r = engine.resolveEditTarget("the nifty exit was 250", [BN_REF, NIFTY_REF]);
  assert.equal(r.ref.id, "id-nifty");
  assert.equal(r.narrowed, true);
});

test("target: '24500 ce' narrows by strike; a bare corrected value does not", () => {
  const byStrike = engine.resolveEditTarget("the 24500 ce exit was 250", [BN_REF, NIFTY_REF]);
  assert.equal(byStrike.ref.id, "id-nifty");
  // 51000 here is a NEW value, not a reference — must stay on the last trade.
  const bareNum = engine.resolveEditTarget("entry was 51000 not 51200", [BN_REF, NIFTY_REF]);
  assert.equal(bareNum.ref.id, "id-bn");
  assert.equal(bareNum.narrowed, false);
});

test("target: several matches ask which one", () => {
  const secondNifty = { id: "id-nifty2", row: row({ strike: 24800, signature: "SIG-N2" }) };
  const r = engine.resolveEditTarget("the nifty exit was 250", [secondNifty, NIFTY_REF]);
  assert.equal(r.ref, null);
  assert.equal(r.candidates.length, 2);
});

test("correction: editableTrades lets a named older trade be corrected", async () => {
  const ctx = {
    ...BASE_CTX,
    lastTrade: { id: NIFTY_REF.id, signature: NIFTY_REF.row.signature, row: NIFTY_REF.row },
    editableTrades: [NIFTY_REF, BN_REF], // NIFTY is the most recent
  };
  const res = await engine.handleMessage("actually the banknifty exit was 180 not 150", ctx);
  assert.ok(res.tradeToUpdate, `expected an update, got: ${res.reply}`);
  assert.equal(res.tradeToUpdate.id, "id-bn");
  assert.equal(res.tradeToUpdate.row.exit, 180);
  // Short: covering higher shrinks the profit.
  assert.equal(res.tradeToUpdate.row.computed_pnl, (210 - 180) * 1 * engine.LOT_SIZES.BANKNIFTY);
});

test("correction: ambiguous reference asks which trade instead of guessing", async () => {
  const secondNifty = { id: "id-nifty2", row: row({ strike: 24800, signature: "SIG-N2" }) };
  const ctx = { ...BASE_CTX, editableTrades: [secondNifty, NIFTY_REF] };
  const res = await engine.handleMessage("actually the nifty exit was 250 not 146", ctx);
  assert.equal(res.tradeToUpdate, undefined);
  assert.match(res.reply, /which one/i);
});

test("undo: 'undo the banknifty trade' deletes that trade, not the last one", async () => {
  const ctx = { ...BASE_CTX, editableTrades: [NIFTY_REF, BN_REF] };
  const res = await engine.handleMessage("undo the banknifty trade", ctx);
  assert.ok(res.tradeToDelete, `expected a delete, got: ${res.reply}`);
  assert.equal(res.tradeToDelete.id, "id-bn");
  assert.match(res.reply, /Deleted/);
});

test("undo: plain 'undo' still deletes the most recent trade", async () => {
  const ctx = {
    ...BASE_CTX,
    lastTrade: { id: NIFTY_REF.id, signature: NIFTY_REF.row.signature, row: NIFTY_REF.row },
    editableTrades: [NIFTY_REF, BN_REF],
  };
  const res = await engine.handleMessage("undo", ctx);
  assert.equal(res.tradeToDelete.id, "id-nifty");
});

test("undo: 'delete my account' names no contract and deletes nothing", async () => {
  const ctx = { ...BASE_CTX, editableTrades: [NIFTY_REF, BN_REF] };
  const res = await engine.handleMessage("delete my account", ctx);
  assert.equal(res.tradeToDelete, undefined);
});

// --- 5. media round-trip (drain loop reconstructs from stored content) ---------

test("media: storedContent round-trips through mediaInfoFromStored", () => {
  const img = media.describeMedia("image", "bought 2 lots nifty 24500 ce at 118");
  const back = media.mediaInfoFromStored(img.storedContent);
  assert.equal(back.kind, "image");
  assert.equal(back.caption, "bought 2 lots nifty 24500 ce at 118");
  assert.equal(back.captionPrefix, img.captionPrefix);

  const sticker = media.describeMedia("sticker");
  const backSticker = media.mediaInfoFromStored(sticker.storedContent);
  assert.equal(backSticker.kind, "sticker");
  assert.equal(backSticker.caption, null);
  assert.equal(backSticker.reply, sticker.reply);
});

test("media: plain text content is not mistaken for media", () => {
  assert.equal(media.mediaInfoFromStored("bought 2 lots nifty 24500 ce at 118"), null);
  assert.equal(media.mediaInfoFromStored("[not a media] tag"), null);
});

// --- 6. credit monitoring math --------------------------------------------------

test("usage: estimateUsd uses haiku pricing and istDayKey is IST-anchored", () => {
  // 1M input at $1 + 1M output at $5
  assert.equal(usage.estimateUsd(1_000_000, 1_000_000), 6);
  assert.equal(usage.estimateUsd(0, 0), 0);
  // 2026-01-01T20:00Z is already Jan 2 in IST (+5:30).
  assert.equal(usage.istDayKey(new Date("2026-01-01T20:00:00Z")), "2026-01-02");
  assert.equal(usage.istDayKey(new Date("2026-01-01T10:00:00Z")), "2026-01-01");
});
