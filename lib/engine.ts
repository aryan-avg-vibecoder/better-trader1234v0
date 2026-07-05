import Anthropic from "@anthropic-ai/sdk";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// NSE/BSE lot sizes — the exchange revises these periodically (last checked
// against the NSE circular in effect at build time). Re-verify before relying
// on this for real money journaling.
export const LOT_SIZES: Record<string, number> = {
  NIFTY: 75,
  BANKNIFTY: 35,
  FINNIFTY: 65,
  SENSEX: 20,
};

export const YAHOO_SYMBOL: Record<string, string> = {
  NIFTY: "^NSEI",
  BANKNIFTY: "^NSEBANK",
  SENSEX: "^BSESN",
  // FINNIFTY's Yahoo coverage is flaky compared to the others — fetchSpot()
  // degrades gracefully (returns null) rather than blocking a trade.
  FINNIFTY: "NIFTY_FIN_SERVICE.NS",
};

export const SPOT_BAND = 0.25; // +/-25% plausibility band vs the live index level

const CONFIRM_WORDS = new Set(["confirm", "yes", "y", "log it", "accept"]);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type OptionType = "CE" | "PE" | "FUT";
export type Side = "buy" | "sell";

export interface TradeRecord {
  instrument: string | null;
  strike: number | null;
  option_type: OptionType | null;
  side: Side | null;
  lots: number | null;
  entry: number | null;
  exit: number | null;
  stated_pnl: number | null;
  setup: string | null;
  conviction: number | null;
  plan_adherent: boolean | null;
  notes: string | null;
  is_trade: boolean;
}

export interface LoggedTradeRow {
  instrument: string;
  strike: number | null;
  option_type: OptionType | null;
  side: Side | null;
  lots: number | null;
  entry: number | null;
  exit: number | null;
  stated_pnl: number | null;
  computed_pnl: number | null;
  final_pnl: number | null;
  setup: string | null;
  conviction: number | null;
  plan_adherent: boolean | null;
  notes: string | null;
  signature: string;
  validated_against_market: boolean;
}

export interface FieldSpec {
  key: keyof TradeRecord;
  label: string;
}

export interface PendingTradeState {
  trade: TradeRecord;
  reasons: string[];
}

export interface ConversationContext {
  memory: Record<string, unknown>;
  pendingTrade: PendingTradeState | null;
  lastTrade: { signature: string } | null;
}

export interface EngineResult {
  reply: string;
  tradeToLog?: LoggedTradeRow;
  // undefined = leave pending_trade untouched, null = clear it, object = set/replace it
  pendingTrade?: PendingTradeState | null;
  memoryPatch?: Record<string, unknown>;
}

export interface JournalStats {
  count: number;
  netPnl: number;
  winRate: number;
  bestSetup: string | null;
  worstSetup: string | null;
  planAdherentPct: number | null;
}

// ---------------------------------------------------------------------------
// Copy — the journal-only positioning is enforced here in code, not left to
// the AI prompt alone.
// ---------------------------------------------------------------------------

const JOURNAL_ONLY_REPLY =
  "This is your personal trading journal, not a tips or market-view bot 🙂 " +
  "I log your trades and help you review them — I won't call price targets, predictions, or buy/sell advice. " +
  "Send a trade to log it, or try */help*.";

const PARSER_UNAVAILABLE_REPLY = "Couldn't reach the parser just now, please resend in a minute.";

const HELP_TEXT = `*Better Trader · Journal Coach* 📓
I log your options/futures trades from a plain WhatsApp message — I don't give tips or market calls, ever.

*Try:*
"sold 2 lots BANKNIFTY 48000 CE at 210, covered at 150, lost 13k"

I'll parse it, sanity-check the numbers against the market, and log it to your journal. If something looks off I'll ask before logging — reply *confirm* to log it anyway.

Commands: */help* — this message.`;

// ---------------------------------------------------------------------------
// Small formatting / time helpers
// ---------------------------------------------------------------------------

export function fmtINR(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString("en-IN")}`;
}

function fmtLevel(n: number): string {
  return Math.round(n).toLocaleString("en-IN");
}

// Server may run in any TZ (Vercel = UTC). This returns a Date whose getters
// (getHours/getDay/etc) read as IST wall-clock time, regardless of host TZ.
export function istNow(): Date {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
}

// ---------------------------------------------------------------------------
// Yahoo Finance spot lookup
// ---------------------------------------------------------------------------

export async function fetchSpot(instrument: string): Promise<number | null> {
  const symbol = YAHOO_SYMBOL[instrument];
  if (!symbol) return null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`,
      { signal: controller.signal, headers: { "User-Agent": "Mozilla/5.0" }, cache: "no-store" }
    );
    clearTimeout(timeout);
    if (!res.ok) return null;
    const data = await res.json();
    const meta = data?.chart?.result?.[0]?.meta;
    // Off-hours/holidays Yahoo can omit regularMarketPrice — fall back to the
    // previous close so validation still has a plausibility anchor.
    const price = meta?.regularMarketPrice ?? meta?.chartPreviousClose;
    return typeof price === "number" ? price : null;
  } catch {
    // Yahoo unreachable/timed out — callers must skip the live check gracefully.
    return null;
  }
}

// ---------------------------------------------------------------------------
// Claude parsing — the primary (and only) AI parser. OpenRouter was removed
// on request; localParse below is strictly a last-resort outage fallback.
// ---------------------------------------------------------------------------

// Central Anthropic config — the ONLY place ANTHROPIC_API_KEY is read.
// Same model + max_tokens the CC prototype pins for this parse task.
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || "claude-haiku-4-5-20251001";

if (!ANTHROPIC_API_KEY) {
  // Loud, but not fatal: the localParse fallback keeps the journal alive
  // without Claude, so a missing key degrades rather than crashes.
  console.error(
    "engine: ANTHROPIC_API_KEY is not set — Claude parsing is DISABLED. " +
      "Set it in .env.local (dev) or the Vercel project env (prod) to enable the primary parser."
  );
}

function anthropicClient(): Anthropic {
  // 2 SDK-level retries with a per-attempt timeout keeps transient API blips
  // from dropping a parse to the offline fallback, while still finishing well
  // inside the webhook's function budget (Meta retries are deduped anyway).
  return new Anthropic({ apiKey: ANTHROPIC_API_KEY, maxRetries: 2, timeout: 10_000 });
}

function anthropicText(msg: Anthropic.Message): string {
  return msg.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");
}

const PARSE_SYSTEM_PROMPT = `You are a strict JSON extraction engine for an Indian options/futures trading journal called Better Trader.
Given a WhatsApp message from a trader, extract ONLY the following JSON object — no prose, no markdown, no code fences:

{
  "instrument": string | null,       // e.g. "NIFTY", "BANKNIFTY", "FINNIFTY", "SENSEX", or a stock ticker/name in UPPERCASE
  "strike": number | null,           // option strike price; null for futures or if not an option
  "option_type": "CE" | "PE" | "FUT" | null,
  "side": "buy" | "sell" | null,     // "buy" for bought/long, "sell" for sold/short/wrote
  "lots": number | null,
  "entry": number | null,
  "exit": number | null,             // null if the trade hasn't been closed yet
  "stated_pnl": number | null,       // rupee P&L if the trader explicitly stated one (negative for a loss)
  "setup": string | null,            // trade thesis/setup in a few words, if mentioned
  "conviction": number | null,       // 1-10 if mentioned
  "plan_adherent": boolean | null,   // whether the trader says they followed their plan
  "notes": string | null,
  "is_trade": boolean                // true only if this message describes an actual trade the trader took
}

Rules:
- If the message is a market question, a request for tips/predictions/price targets, or general chit-chat that does not describe a trade the trader took, set "is_trade": false and every other field null.
- "entry" is ALWAYS the price the position was OPENED at and "exit" the price it was CLOSED at, even for shorts ("sold at 210, covered at 150" -> entry: 210, exit: 150, side: "sell").
- Never invent numbers that are not stated or clearly implied by the message.
- Output raw JSON only, nothing else.`;

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

function bool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}

function normalizeTradeRecord(obj: Record<string, unknown>): TradeRecord {
  const instrument = str(obj?.instrument);
  const optionTypeRaw = str(obj?.option_type)?.toUpperCase() ?? null;
  const option_type: OptionType | null =
    optionTypeRaw === "CE" || optionTypeRaw === "PE" || optionTypeRaw === "FUT" ? optionTypeRaw : null;
  const sideRaw = str(obj?.side)?.toLowerCase() ?? null;
  const side: Side | null = sideRaw === "buy" || sideRaw === "sell" ? sideRaw : null;

  return {
    instrument: instrument ? instrument.toUpperCase() : null,
    strike: num(obj?.strike),
    option_type,
    side,
    lots: num(obj?.lots),
    entry: num(obj?.entry),
    exit: num(obj?.exit),
    stated_pnl: num(obj?.stated_pnl),
    setup: str(obj?.setup),
    conviction: num(obj?.conviction),
    plan_adherent: bool(obj?.plan_adherent),
    notes: str(obj?.notes),
    is_trade: typeof obj?.is_trade === "boolean" ? (obj.is_trade as boolean) : Boolean(instrument || side),
  };
}

function extractTradeJson(raw: string): TradeRecord | null {
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return normalizeTradeRecord(JSON.parse(cleaned));
  } catch {
    // fall through to substring extraction
  }
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      return normalizeTradeRecord(JSON.parse(match[0]));
    } catch {
      return null;
    }
  }
  return null;
}

function parseSystemPrompt(memory: Record<string, unknown>): string {
  return (
    PARSE_SYSTEM_PROMPT +
    (Object.keys(memory).length
      ? `\n\nTrader context (for disambiguation only): ${JSON.stringify(memory)}`
      : "")
  );
}

async function parseWithClaude(
  text: string,
  memory: Record<string, unknown>
): Promise<TradeRecord | null> {
  const msg = await anthropicClient().messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: 1000,
    temperature: 0,
    system: parseSystemPrompt(memory),
    messages: [{ role: "user", content: text }],
  });
  const raw = anthropicText(msg);
  if (!raw) return null;
  return extractTradeJson(raw);
}

// Claude is the parser. A null return (no key, API failure after the SDK's
// retries, or an unparseable reply) sends handleMessage to the offline
// localParse fallback — the only case where a trade isn't parsed by Claude.
export async function parseWithAI(
  text: string,
  memory: Record<string, unknown> = {}
): Promise<TradeRecord | null> {
  if (!ANTHROPIC_API_KEY) return null;
  try {
    return await parseWithClaude(text, memory);
  } catch (err) {
    console.error("parseWithAI: Anthropic call failed", err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Offline fallback parser — regex/heuristics, no network. Ported from the CC
// prototype's localParse. Used ONLY when Claude is unreachable, so journaling
// never goes down with the API; the reply flags that the fallback was used.
// Best-effort: standard phrasings parse fine, unusual ones may not.
// ---------------------------------------------------------------------------

const KNOWN_SETUPS = [
  "pin break", "breakout fade", "breakdown", "breakout", "reversal", "momentum",
  "gap fade", "pullback", "trend", "support", "resistance", "vwap", "orb",
  "straddle", "strangle", "scalp", "fade",
];

export function localParse(text: string): TradeRecord {
  const t = " " + String(text).toLowerCase().replace(/,/g, "") + " ";
  const toNum = (s: string | null | undefined): number | null => (s == null ? null : parseFloat(s));

  let instrument: string | null = null;
  if (/bank\s*nifty/.test(t)) instrument = "BANKNIFTY";
  else if (/fin\s*nifty/.test(t)) instrument = "FINNIFTY";
  else if (/sensex/.test(t)) instrument = "SENSEX";
  else if (/nifty/.test(t)) instrument = "NIFTY";

  let option_type: OptionType | null = null;
  if (/\bfut\b|future/.test(t)) option_type = "FUT";
  else if (/\bce\b|\bcall\b/.test(t)) option_type = "CE";
  else if (/\bpe\b|\bput\b/.test(t)) option_type = "PE";

  if (!instrument && option_type) {
    const raw = String(text).match(/\b([A-Z]{3,})\b/);
    if (raw && !["CE", "PE", "FUT"].includes(raw[1])) instrument = raw[1];
  }

  // Opening side = whichever action verb appears first ("bought ... sold at"
  // is a buy whose exit happened via selling, and vice versa for shorts).
  const buyIdx = t.search(/\b(bought|buy|long|entered)\b/);
  const sellIdx = t.search(/\b(sold|sell|short|shorted|wrote)\b/);
  let side: Side | null = null;
  if (buyIdx !== -1 && (sellIdx === -1 || buyIdx < sellIdx)) side = "buy";
  else if (sellIdx !== -1) side = "sell";

  let lots: number | null = null;
  const lm = t.match(/(\d+(?:\.\d+)?)\s*lots?\b/);
  if (lm) lots = toNum(lm[1]);

  let strike: number | null = null;
  if (option_type !== "FUT") {
    const sm = t.match(/\b(\d{4,6})\b/);
    if (sm) strike = parseInt(sm[1], 10);
  }

  const firstNumAfter = (keywords: string): number | null => {
    // Skip lot counts ("2 lots") and strike positions ("24300 ce") — a number
    // that names the contract is never an entry/exit price.
    // (?!\.?\d) pins the match to the WHOLE number so backtracking can't
    // shave digits off to sneak past the lookaheads that follow.
    const re = new RegExp(
      "(?:" + keywords + ")\\b[^\\d]{0,8}(\\d+(?:\\.\\d+)?)(?!\\.?\\d)(?!\\s*lots?\\b)(?!\\s*(?:ce|pe|call|put)\\b)",
      "g"
    );
    const m = re.exec(t);
    return m ? toNum(m[1]) : null;
  };
  // Shorts open with a sell and close with a cover/buy-back, so the keyword
  // lists swap: "sold" opens (entry) and "covered"/"bought back" closes (exit).
  const entry =
    side === "sell"
      ? firstNumAfter("\\bat|\\bentry|\\bentered|\\benter|\\bin|\\bsold|\\bsell|\\bshorted|\\bshort|\\bwrote")
      : firstNumAfter("\\bat|\\bentry|\\bentered|\\benter|\\bin|\\bbought|\\bbuy|\\blong");
  const exit =
    side === "sell"
      ? firstNumAfter("\\bexit|\\bexited|\\bout|\\bcovered|\\bcover|\\bbought\\s+back|\\bbuy\\s*back|\\bbooked|\\bsquared|\\bclosed?")
      : firstNumAfter("\\bexit|\\bexited|\\bout|\\bcovered|\\bbooked|\\bsquared|\\bclosed?|\\bcover|\\bsold");

  let stated_pnl: number | null = null;
  const km = t.match(/(-?\d+(?:\.\d+)?)\s*k\b/);
  if (km) {
    stated_pnl = parseFloat(km[1]) * 1000;
  } else {
    const rm = t.match(/(?:lost|loss|made|profit|gain|booked|pnl|p&l|down|up)\D{0,6}(\d{3,7})/);
    if (rm) stated_pnl = parseFloat(rm[1]);
  }
  if (stated_pnl != null && stated_pnl > 0 && /\b(lost|loss|down|red|-)\b/.test(t)) {
    stated_pnl = -stated_pnl;
  }

  let conviction: number | null = null;
  const cm = t.match(/conviction\s*(?:of\s*)?(\d{1,2})/);
  if (cm) conviction = Math.min(10, parseInt(cm[1], 10));

  let plan_adherent: boolean | null = null;
  if (/stuck to|followed (?:the |my )?plan|as planned|plan adher|disciplin/.test(t)) plan_adherent = true;
  else if (/broke (?:the |my )?plan|didn'?t follow|against (?:the |my )?plan|fomo|revenge|no plan/.test(t)) plan_adherent = false;

  let setup: string | null = null;
  for (const s of KNOWN_SETUPS) {
    if (t.includes(s)) { setup = s; break; }
  }

  const is_trade =
    (entry != null && exit != null) ||
    (instrument != null && option_type != null && (entry != null || exit != null || stated_pnl != null)) ||
    // A side verb + contract ("bought nifty 24300 ce") is a partial trade the
    // missing-fields flow should pick up, even before any price is given.
    (instrument != null && option_type != null && side != null && (strike != null || lots != null));

  return {
    instrument, strike, option_type, side, lots, entry, exit,
    stated_pnl, setup, conviction, plan_adherent, notes: null, is_trade,
  };
}

// ---------------------------------------------------------------------------
// Pre-AI question / chit-chat heuristic — guarantees the journal-only refusal
// even if the AI call never happens (saves a request, and is a hard backstop
// in case the model ever drifts on a tips-y prompt).
// ---------------------------------------------------------------------------

const TRADE_VERBS = /\b(bought|sold|buy|sell|long|short|entered|covered|booked|closed|lot|lots)\b/i;
const TIP_PATTERNS =
  /\b(should i|your view|target for|tip|recommend|suggest|buy call|sell call|which stock|best stock|market view|prediction|will (nifty|banknifty|sensex|finnifty)|advice|kal kya|kya lagta|kya karu)\b/i;

export function looksLikeQuestion(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  // A tips-shaped ask with no numbers can't be a trade log, even when it
  // contains a trade verb ("should i buy nifty tomorrow?").
  if (TIP_PATTERNS.test(t) && !/\d/.test(t)) return true;
  if (TRADE_VERBS.test(t)) return false;
  if (TIP_PATTERNS.test(t)) return true;
  if (t.endsWith("?") && !/\d/.test(t)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Field requirements
// ---------------------------------------------------------------------------

function isSupportedInstrument(instrument: string | null): boolean {
  return !!instrument && instrument in LOT_SIZES;
}

export function requiredMissing(trade: TradeRecord): FieldSpec[] {
  const missing: FieldSpec[] = [];
  if (!trade.instrument) {
    missing.push({ key: "instrument", label: "instrument (e.g. NIFTY, BANKNIFTY, or a stock name)" });
    return missing;
  }
  if (isSupportedInstrument(trade.instrument)) {
    if (!trade.option_type) missing.push({ key: "option_type", label: "CE / PE / FUT" });
    if (trade.option_type && trade.option_type !== "FUT" && (trade.strike === null || trade.strike === undefined)) {
      missing.push({ key: "strike", label: "strike price" });
    }
  }
  if (!trade.side) missing.push({ key: "side", label: "side (buy or sell)" });
  if (trade.lots === null) missing.push({ key: "lots", label: "number of lots" });
  if (trade.entry === null) missing.push({ key: "entry", label: "entry price" });
  if (trade.exit === null) missing.push({ key: "exit", label: "exit price" });
  return missing;
}

export function optionalMissing(trade: TradeRecord): string[] {
  const missing: string[] = [];
  if (!trade.setup) missing.push("setup");
  if (trade.conviction === null) missing.push("conviction");
  if (trade.plan_adherent === null) missing.push("plan-adherence");
  return missing;
}

// ---------------------------------------------------------------------------
// Validation — hard errors (reject, ask to resend) vs. hold reasons (log
// only after an explicit `confirm`)
// ---------------------------------------------------------------------------

function hardRejectReasons(trade: TradeRecord): string[] {
  const reasons: string[] = [];
  if (trade.entry !== null && trade.entry <= 0) reasons.push("entry price must be a positive number");
  if (trade.exit !== null && trade.exit <= 0) reasons.push("exit price must be a positive number");
  if (trade.option_type !== "FUT" && trade.strike !== null && trade.strike <= 0) {
    reasons.push("strike must be a positive number");
  }
  if (trade.lots !== null && trade.lots <= 0) reasons.push("lots must be a positive number");
  if (trade.lots !== null && !Number.isInteger(trade.lots)) {
    reasons.push("lots must be a whole number — fractional lots aren't tradable");
  }
  return reasons;
}

async function plausibilityHoldReasons(trade: TradeRecord): Promise<string[]> {
  const reasons: string[] = [];
  if (trade.lots !== null && trade.lots > 500) {
    reasons.push(`${trade.lots} lots is unusually large — please confirm that's correct`);
  }

  const lotSize = trade.instrument ? LOT_SIZES[trade.instrument] : undefined;
  if (lotSize && trade.instrument) {
    const spot = await fetchSpot(trade.instrument);
    if (spot) {
      const levels = trade.option_type === "FUT" ? [trade.entry, trade.exit] : [trade.strike];
      for (const level of levels) {
        if (level === null || level === undefined) continue;
        const deviation = Math.abs(level - spot) / spot;
        if (deviation > SPOT_BAND) {
          reasons.push(
            `${level} looks far from the current ${trade.instrument} level (~${fmtLevel(spot)}) — please confirm`
          );
          break;
        }
      }
    }
    // Yahoo unreachable → spot is null → skip the live check gracefully.
  }

  return reasons;
}

export async function validateTrade(
  trade: TradeRecord
): Promise<{ hardErrors: string[]; holdReasons: string[] }> {
  const hardErrors = hardRejectReasons(trade);
  const holdReasons = await plausibilityHoldReasons(trade);
  return { hardErrors, holdReasons };
}

// ---------------------------------------------------------------------------
// P&L + signatures
// ---------------------------------------------------------------------------

export function computePnl(trade: TradeRecord): number | null {
  if (!trade.instrument) return null;
  const lotSize = LOT_SIZES[trade.instrument];
  if (!lotSize || trade.entry === null || trade.exit === null || trade.lots === null) return null;
  const raw = (trade.exit - trade.entry) * trade.lots * lotSize;
  const signed = trade.side === "sell" ? -raw : raw;
  return Math.round(signed);
}

export function tradeSignature(trade: TradeRecord): string {
  return [trade.instrument, trade.strike, trade.option_type, trade.side, trade.lots, trade.entry, trade.exit]
    .map((v) => (v === null || v === undefined ? "" : String(v)))
    .join("|")
    .toUpperCase();
}

function pnlMismatch(
  trade: TradeRecord,
  computed: number | null
): { mismatch: boolean; signFlip: boolean } {
  if (trade.stated_pnl === null || computed === null) return { mismatch: false, signFlip: false };
  const diff = Math.abs(trade.stated_pnl - computed);
  const threshold = Math.max(500, Math.abs(computed) * 0.1);
  const mismatch = diff > threshold;
  const signFlip =
    trade.stated_pnl !== 0 && computed !== 0 && Math.sign(trade.stated_pnl) !== Math.sign(computed);
  return { mismatch, signFlip };
}

function finalizeTrade(trade: TradeRecord): LoggedTradeRow {
  const computed = computePnl(trade);
  const final = trade.stated_pnl ?? computed;
  return {
    instrument: trade.instrument as string,
    strike: trade.strike,
    option_type: trade.option_type,
    side: trade.side,
    lots: trade.lots,
    entry: trade.entry,
    exit: trade.exit,
    stated_pnl: trade.stated_pnl,
    computed_pnl: computed,
    final_pnl: final,
    setup: trade.setup,
    conviction: trade.conviction,
    plan_adherent: trade.plan_adherent,
    notes: trade.notes,
    signature: tradeSignature(trade),
    validated_against_market: computed !== null,
  };
}

// ---------------------------------------------------------------------------
// Reply builders
// ---------------------------------------------------------------------------

export function buildMissingFieldsReply(missing: FieldSpec[]): string {
  return `Almost there — I still need: ${missing.map((m) => m.label).join(", ")}. Resend with those and I'll log it.`;
}

export function buildHardRejectReply(reasons: string[]): string {
  return `That doesn't quite add up:\n${reasons.map((r) => `• ${r}`).join("\n")}\nResend with corrected numbers.`;
}

export function buildHoldReply(reasons: string[]): string {
  return [
    "*Hold on* — before I log this:",
    ...reasons.map((r) => `• ${r}`),
    "",
    "Reply *confirm* to log it as-is, or resend the trade with corrected numbers.",
  ].join("\n");
}

export function buildConfirmation(
  row: LoggedTradeRow,
  opts: {
    optionalMissing?: string[];
    mismatch?: boolean;
    signFlip?: boolean;
    unsupportedInstrument?: boolean;
  } = {}
): string {
  const lines: string[] = [];
  const optPart = row.option_type ? ` ${row.option_type}` : "";
  const strikePart = row.strike ? ` ${row.strike}` : "";
  lines.push(
    `*Logged:* ${row.side?.toUpperCase() ?? ""} ${row.lots ?? ""} lot(s) ${row.instrument}${strikePart}${optPart} @ ${row.entry} → ${row.exit}`
  );

  if (row.final_pnl !== null) {
    const emoji = row.final_pnl >= 0 ? "🟢" : "🔴";
    lines.push(`${emoji} *P&L:* ${fmtINR(row.final_pnl)}`);
  } else {
    lines.push(`*P&L:* — (no lot size on record for ${row.instrument})`);
  }

  if (opts.signFlip) {
    lines.push(
      `⚠️ Heads up — your stated P&L and the computed one point opposite directions (profit vs loss). Logged your stated figure; reply to correct if needed.`
    );
  } else if (opts.mismatch) {
    lines.push(
      `⚠️ Your stated P&L (${fmtINR(row.stated_pnl as number)}) differs from the computed one (${fmtINR(row.computed_pnl as number)}). Logged your stated figure.`
    );
  }

  if (opts.unsupportedInstrument) {
    lines.push(`ℹ️ No lot size on record for ${row.instrument} — reply with the ₹ P&L for this trade if you'd like it captured.`);
  }

  if (opts.optionalMissing && opts.optionalMissing.length) {
    lines.push(`ℹ️ Logged without: ${opts.optionalMissing.join(", ")}`);
  }

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

function isConfirmWord(text: string): boolean {
  return CONFIRM_WORDS.has(text.trim().toLowerCase());
}

export async function handleMessage(text: string, ctx: ConversationContext): Promise<EngineResult> {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();

  if (lower === "/help" || lower === "/start") {
    return { reply: HELP_TEXT };
  }

  // A pending trade is waiting on `confirm` (or an equivalent word).
  if (ctx.pendingTrade && isConfirmWord(trimmed)) {
    const row = finalizeTrade(ctx.pendingTrade.trade);
    return {
      reply: buildConfirmation(row, { optionalMissing: optionalMissing(ctx.pendingTrade.trade) }),
      tradeToLog: row,
      pendingTrade: null,
    };
  }

  // Any other message clears a stale pending trade — it's being replaced by
  // whatever this new message turns out to be (a fresh trade, a question, etc).
  const clearsPending = ctx.pendingTrade ? null : undefined;

  if (looksLikeQuestion(trimmed)) {
    return { reply: JOURNAL_ONLY_REPLY, pendingTrade: clearsPending };
  }

  let parsed = await parseWithAI(trimmed, ctx.memory);
  let parserNote = "";
  if (!parsed) {
    // Claude is unreachable (or no key). Fall back to the offline regex
    // parser, but only trust it when it actually sees a trade — otherwise
    // keep the honest "parser unavailable" reply rather than misfiling a
    // message the regexes couldn't read. The reply says the fallback was
    // used, so a silently mis-parsed row never masquerades as a Claude parse.
    const fallback = localParse(trimmed);
    if (!fallback.is_trade) {
      return { reply: PARSER_UNAVAILABLE_REPLY };
    }
    console.warn("handleMessage: Claude unavailable, used local fallback parser");
    parserNote = "⚠️ Smart parser was unreachable — parsed with the basic fallback, double-check the numbers.\n\n";
    parsed = fallback;
  }

  if (!parsed.is_trade) {
    return { reply: JOURNAL_ONLY_REPLY, pendingTrade: clearsPending };
  }

  const missing = requiredMissing(parsed);
  if (missing.length) {
    return { reply: parserNote + buildMissingFieldsReply(missing), pendingTrade: clearsPending };
  }

  const { hardErrors, holdReasons } = await validateTrade(parsed);
  if (hardErrors.length) {
    return { reply: parserNote + buildHardRejectReply(hardErrors), pendingTrade: clearsPending };
  }

  const scratched = parsed.entry !== null && parsed.exit !== null && parsed.entry === parsed.exit;
  const signature = tradeSignature(parsed);
  const duplicate = ctx.lastTrade?.signature === signature;

  const allHoldReasons = [...holdReasons];
  if (scratched) allHoldReasons.push("entry and exit are the same — this looks like a scratched trade (₹0 P&L)");
  if (duplicate) allHoldReasons.push("🔁 this looks identical to the trade you just logged");

  if (allHoldReasons.length) {
    return {
      reply: parserNote + buildHoldReply(allHoldReasons),
      pendingTrade: { trade: parsed, reasons: allHoldReasons },
    };
  }

  const row = finalizeTrade(parsed);
  const { mismatch, signFlip } = pnlMismatch(parsed, row.computed_pnl);
  return {
    reply: parserNote + buildConfirmation(row, {
      optionalMissing: optionalMissing(parsed),
      mismatch,
      signFlip,
      unsupportedInstrument: row.computed_pnl === null,
    }),
    tradeToLog: row,
    pendingTrade: clearsPending,
  };
}

// ---------------------------------------------------------------------------
// Journal stats + scheduled nudges
// ---------------------------------------------------------------------------

export function journalSummary(trades: LoggedTradeRow[]): JournalStats {
  const count = trades.length;
  const netPnl = trades.reduce((s, t) => s + (t.final_pnl ?? 0), 0);
  const wins = trades.filter((t) => (t.final_pnl ?? 0) > 0).length;
  const winRate = count ? Math.round((wins / count) * 100) : 0;

  const bySetup = new Map<string, number>();
  for (const t of trades) {
    if (!t.setup) continue;
    bySetup.set(t.setup, (bySetup.get(t.setup) ?? 0) + (t.final_pnl ?? 0));
  }
  let bestSetup: string | null = null;
  let worstSetup: string | null = null;
  let bestVal = -Infinity;
  let worstVal = Infinity;
  for (const [setup, pnl] of bySetup) {
    if (pnl > bestVal) {
      bestVal = pnl;
      bestSetup = setup;
    }
    if (pnl < worstVal) {
      worstVal = pnl;
      worstSetup = setup;
    }
  }

  const adherenceKnown = trades.filter((t) => t.plan_adherent !== null).length;
  const adherentCount = trades.filter((t) => t.plan_adherent === true).length;
  const planAdherentPct = adherenceKnown ? Math.round((adherentCount / adherenceKnown) * 100) : null;

  return { count, netPnl, winRate, bestSetup, worstSetup, planAdherentPct };
}

export async function preMarketNudge(): Promise<string> {
  const [nifty, banknifty] = await Promise.all([fetchSpot("NIFTY"), fetchSpot("BANKNIFTY")]);
  const lines = ["*Good morning* — pre-market check-in from Better Trader.", ""];
  if (nifty || banknifty) {
    lines.push("Levels (info only, not a call):");
    if (nifty) lines.push(`• NIFTY: ${fmtLevel(nifty)}`);
    if (banknifty) lines.push(`• BANKNIFTY: ${fmtLevel(banknifty)}`);
    lines.push("");
  }
  lines.push(
    "What's your plan for today? Journal it here before the bell — setups, levels you're watching, position sizing. This is your journal, not a signal service."
  );
  return lines.join("\n");
}

export function postMarketNudge(dayStats: { count: number; netPnl: number; winRate: number }): string {
  if (dayStats.count === 0) {
    return `*Market's closed* 🔔 Nothing logged today yet — reply with your trades (or "no trades today") to keep the journal complete.`;
  }
  const emoji = dayStats.netPnl >= 0 ? "🟢" : "🔴";
  return [
    "*Market's closed* 🔔 Today's log:",
    `${dayStats.count} trade(s) · ${emoji} ${fmtINR(dayStats.netPnl)} · ${dayStats.winRate}% win rate`,
    "",
    "Anything left to log? Send it now, or reply with a quick reflection for the day.",
  ].join("\n");
}

const DEFAULT_COACHING_LINE = "Consistent journaling is the edge — keep logging every trade, win or lose.";

const COACH_SYSTEM_PROMPT =
  "You are a trading journal coach. Given a trader's weekly stats and history, write ONE short, specific, honest coaching line (max 30 words) about their own behavior/discipline. Never give market predictions or buy/sell advice.";

export async function generateCoachingLine(
  memory: Record<string, unknown>,
  trades: LoggedTradeRow[]
): Promise<string> {
  const summary = journalSummary(trades);
  const userContent = JSON.stringify({ memory, weekSummary: summary, trades });

  if (ANTHROPIC_API_KEY) {
    try {
      const msg = await anthropicClient().messages.create({
        model: ANTHROPIC_MODEL,
        max_tokens: 1000,
        temperature: 0.4,
        system: COACH_SYSTEM_PROMPT,
        messages: [{ role: "user", content: userContent }],
      });
      const line = anthropicText(msg).trim();
      if (line) return line;
    } catch (err) {
      console.error("generateCoachingLine: Anthropic call failed", err);
    }
  }

  return DEFAULT_COACHING_LINE;
}

export function buildScorecardMessage(name: string | null, stats: JournalStats, coachingLine: string): string {
  const emoji = stats.netPnl >= 0 ? "🟢" : "🔴";
  const lines = [`*Weekly Scorecard* 📊${name ? ` — ${name}` : ""}`];
  lines.push(`Trades: ${stats.count} · Net P&L: ${emoji} ${fmtINR(stats.netPnl)} · Win rate: ${stats.winRate}%`);
  if (stats.bestSetup) lines.push(`Best setup: ${stats.bestSetup}`);
  if (stats.worstSetup && stats.worstSetup !== stats.bestSetup) lines.push(`Worst setup: ${stats.worstSetup}`);
  if (stats.planAdherentPct !== null) lines.push(`Plan adherence: ${stats.planAdherentPct}%`);
  lines.push("", `_${coachingLine}_`);
  return lines.join("\n");
}
