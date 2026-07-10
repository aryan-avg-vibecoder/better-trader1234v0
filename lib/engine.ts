import Anthropic from "@anthropic-ai/sdk";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// NSE/BSE lot sizes — the exchange revises these periodically. Current values
// are the NSE revision effective for contracts expiring January 2026 onward
// (NIFTY 75→65, BANKNIFTY 35→30, FINNIFTY 65→60); SENSEX (BSE) unchanged at 20.
// Re-verify against the latest NSE/BSE circular before relying on this for
// real money journaling.
export const LOT_SIZES: Record<string, number> = {
  NIFTY: 65,
  BANKNIFTY: 30,
  FINNIFTY: 60,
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

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

// The most recent logged trade — signature powers the duplicate guard, and
// id+row let corrections ("exit was 250 not 150") and *undo* edit or delete it.
export interface LastTradeRef {
  signature: string;
  id?: string;
  row?: LoggedTradeRow | null;
}

// A trade row that is still open (entry logged, exit null) — close intent
// ("sold those at 146") resolves against these.
export interface OpenTradeRef {
  id: string;
  row: LoggedTradeRow;
}

export interface ConversationContext {
  memory: Record<string, unknown>;
  pendingTrade: PendingTradeState | null;
  lastTrade: LastTradeRef | null;
  // Trader's WhatsApp profile name, when known.
  name?: string | null;
  // Last N messages (oldest first) — gives the parser conversational memory
  // so follow-ups ("ce, 5, 120, 100") resolve against what was just asked.
  history?: ChatTurn[];
  // Currently-open trades (exit null), newest first.
  openTrades?: OpenTradeRef[];
  // Full journal (ascending, with timestamps) — supplied only when the
  // message is a `journal`/`stats` command, so normal messages stay cheap.
  recentTrades?: Array<LoggedTradeRow & { created_at: string }>;
  // Last ~10 logged trades (newest first) — corrections and targeted undo
  // ("the 24500 CE exit was 250", "undo the banknifty trade") resolve
  // against these, not just the very last row.
  editableTrades?: Array<{ id: string; row: LoggedTradeRow }>;
}

export interface EngineResult {
  reply: string;
  tradeToLog?: LoggedTradeRow;
  // Multi-trade messages ("bought X … also shorted Y") log several rows.
  tradesToLog?: LoggedTradeRow[];
  // Correction flow: replace the stored row with this one / delete it.
  tradeToUpdate?: { id: string; row: LoggedTradeRow };
  tradeToDelete?: { id: string };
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
  // Trades still open (exit null) — excluded from netPnl/winRate.
  openCount: number;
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

Commands: */help* — this message · *STOP* — pause nudges & scorecards · *START* — resume them.`;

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

// Credit monitoring — every Anthropic response reports its token usage to
// this sink. The webhook/cron routes wire it to the claude_usage ledger
// (lib/usage.ts); the engine itself stays Supabase-free so the offline test
// suite needs no mocks. A sink failure must never break a trader's message.
export interface ClaudeCallUsage {
  inputTokens: number;
  outputTokens: number;
}
let claudeUsageSink: ((u: ClaudeCallUsage) => void) | null = null;
export function setClaudeUsageSink(sink: ((u: ClaudeCallUsage) => void) | null): void {
  claudeUsageSink = sink;
}
function reportClaudeUsage(msg: Anthropic.Message): void {
  try {
    claudeUsageSink?.({
      inputTokens: msg.usage?.input_tokens ?? 0,
      outputTokens: msg.usage?.output_tokens ?? 0,
    });
  } catch (err) {
    console.error("engine: usage sink failed (ignored)", err);
  }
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
- Classify ONLY the newest trader message (the user message of this request). Any recent-conversation context you are given is for resolving references — it is NOT the thing to classify.
- If the message is a market question, a request for tips/predictions/price targets, or general chit-chat that does not describe a trade the trader took, set "is_trade": false and every other field null.
- An INCOMPLETE trade description is still a trade: "bought banknifty" -> {"instrument": "BANKNIFTY", "side": "buy", "is_trade": true} with every unknown field null. "is_trade" is false only when NO trade action is being described.
- "entry" is ALWAYS the price the position was OPENED at and "exit" the price it was CLOSED at, even for shorts ("sold at 210, covered at 150" -> entry: 210, exit: 150, side: "sell").
- If the message describes MULTIPLE distinct trades, return a JSON ARRAY of these objects — one per trade, in the order mentioned, at most 5. A single trade stays a single object, not an array.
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

// A message can carry several trades ("bought X … also shorted Y") — Claude
// returns an array then. Cap defends against a runaway parse.
const MAX_TRADES_PER_MESSAGE = 5;

export function extractTradeRecords(raw: string): TradeRecord[] | null {
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const normalize = (v: unknown): TradeRecord[] | null => {
    if (Array.isArray(v)) {
      const recs = v
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
        .slice(0, MAX_TRADES_PER_MESSAGE)
        .map(normalizeTradeRecord);
      return recs.length ? recs : null;
    }
    if (v && typeof v === "object") return [normalizeTradeRecord(v as Record<string, unknown>)];
    return null;
  };
  try {
    return normalize(JSON.parse(cleaned));
  } catch {
    // fall through to substring extraction
  }
  const match = cleaned.match(/\[[\s\S]*\]|\{[\s\S]*\}/);
  if (match) {
    try {
      return normalize(JSON.parse(match[0]));
    } catch {
      return null;
    }
  }
  return null;
}

// How much conversational memory the parser sees. 15 messages ≈ several
// trade exchanges — enough to resolve names, references and follow-ups.
export const HISTORY_LIMIT = 15;

export interface ParseContext {
  memory: Record<string, unknown>;
  name?: string | null;
  history?: ChatTurn[];
  partialTrade?: TradeRecord | null;
  partialMissing?: string[] | null;
}

// Keys stripped from the "trader context" JSON before it reaches ANY AI
// prompt: the engine's own transient state (the prompt gets partial trades
// separately), and — critically — the website's `account` blob, which holds
// the scrypt password hash, plan and billing details. Nothing in this list
// may ever leave our infrastructure. (Profile keys like traderName /
// usualInstruments stay IN — they're the context.)
const PROMPT_STRIPPED_MEMORY_KEYS = [
  "partialTrade", "partialTradeMissing", "partialTradeAt",
  "openOffer", "openOfferAt",
  "onboarded", "onboardingStep", "onboardingNameAttempts",
  "undeliveredReply", "account",
];

export function promptSafeMemory(memory: Record<string, unknown>): Record<string, unknown> {
  const mem = { ...memory };
  for (const k of PROMPT_STRIPPED_MEMORY_KEYS) delete mem[k];
  return mem;
}

function parseSystemPrompt(ctx: ParseContext): string {
  const sections: string[] = [PARSE_SYSTEM_PROMPT];

  if (ctx.name) sections.push(`Trader's name: ${ctx.name}`);

  const mem = promptSafeMemory(ctx.memory);
  if (Object.keys(mem).length) {
    sections.push(`Trader context (for disambiguation only): ${JSON.stringify(mem)}`);
  }

  if (ctx.history?.length) {
    sections.push(
      "Recent conversation (oldest first — use it to resolve references and follow-ups):\n" +
        ctx.history
          .map((h) => `${h.role === "user" ? "Trader" : "Bot"}: ${h.content.slice(0, 300)}`)
          .join("\n")
    );
  }

  if (ctx.partialTrade) {
    sections.push(
      `The trader's previous message described an INCOMPLETE trade. Partial record so far: ${JSON.stringify(ctx.partialTrade)}` +
        (ctx.partialMissing?.length
          ? `\nThey were asked to supply, in this order: ${ctx.partialMissing.join(", ")}.`
          : "") +
        `\nIf the new message supplies any of these fields — including as bare positional values (e.g. "ce, 5, 120, 100" answering that exact order) — MERGE them into the partial record and return the complete merged record with "is_trade": true. Fields already present in the partial record keep their values unless the new message clearly changes them.`
    );
  }

  return sections.join("\n\n");
}

async function parseWithClaude(text: string, ctx: ParseContext): Promise<TradeRecord[] | null> {
  const msg = await anthropicClient().messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: 1000,
    temperature: 0,
    system: parseSystemPrompt(ctx),
    messages: [{ role: "user", content: text }],
  });
  reportClaudeUsage(msg);
  const raw = anthropicText(msg);
  if (!raw) return null;
  return extractTradeRecords(raw);
}

// Claude is the parser. A null return (no key, API failure after the SDK's
// retries, or an unparseable reply) sends handleMessage to the offline
// localParse fallback — the only case where a trade isn't parsed by Claude.
// One element per trade in the message; almost always length 1.
export async function parseWithAI(
  text: string,
  ctx: ParseContext = { memory: {} }
): Promise<TradeRecord[] | null> {
  if (!ANTHROPIC_API_KEY) return null;
  try {
    return await parseWithClaude(text, ctx);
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
    // Heading verb — "Logged" by default, e.g. "Updated (exit)" for corrections.
    verb?: string;
  } = {}
): string {
  const lines: string[] = [];
  const optPart = row.option_type ? ` ${row.option_type}` : "";
  const strikePart = row.strike ? ` ${row.strike}` : "";
  lines.push(
    `*${opts.verb ?? "Logged"}:* ${row.side?.toUpperCase() ?? ""} ${row.lots ?? ""} lot(s) ${row.instrument}${strikePart}${optPart} @ ${row.entry} → ${row.exit}`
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
// Onboarding — the first contact runs a short Q&A (name, usual instruments,
// usual size). Answers live in conversation.memory, flow into the parser's
// trader context, and personalise replies from the first trade onward.
// ---------------------------------------------------------------------------

// Ordered so compound names win ("banknifty" must not also count as "nifty").
const INSTRUMENT_PATTERNS: Array<[RegExp, string]> = [
  [/bank\s*nifty/i, "BANKNIFTY"],
  [/fin\s*nifty/i, "FINNIFTY"],
  [/sensex/i, "SENSEX"],
  [/nifty/i, "NIFTY"],
];

function extractInstruments(text: string): string[] {
  const found: string[] = [];
  let rest = text;
  for (const [re, name] of INSTRUMENT_PATTERNS) {
    if (re.test(rest)) {
      found.push(name);
      rest = rest.replace(new RegExp(re.source, "gi"), " ");
    }
  }
  return found;
}

// Greeting/intro words stripped, letters only — what's left should be a name.
function nameCandidateOf(text: string): string {
  return text
    .replace(/^(hi|hey|hello|yo|namaste)[,!. ]*/i, "")
    .replace(/\b(i am|i'?m|my name is|this is|call me|it'?s|myself)\b/gi, " ")
    .replace(/[^\p{L} .'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanName(text: string): string {
  const cleaned = nameCandidateOf(text);
  if (!cleaned) return "trader";
  return cleaned
    .split(" ")
    .slice(0, 3)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
    .slice(0, 40);
}

// Words that mean the "name" answer wasn't a name — questions, commands,
// trade talk. Checked AFTER intro-stripping so "call me Rohan" still passes.
const NAME_STOPWORDS_RE = new RegExp(
  "\\b(?:what|whats|who|whom|whose|why|how|when|where|which|can|could|do|does|did|" +
    "will|would|should|shall|is|are|am|the|help|explain|tell|show|kya|kaun|kaise|kab|kahan|" +
    "tip|tips|trade|trades|trading|buy|sell|bought|sold|lot|lots|nifty|banknifty|finnifty|sensex|" +
    "option|options|future|futures|call|put|price|market|you|your|u|ur|bot|journal|" +
    "ok|okay|yes|no|thanks|thank|undo|delete|cancel|confirm|start|stop|test|testing|nothing|none|idk|dunno)\\b",
  "i"
);

export function looksLikeName(text: string): boolean {
  const raw = text.trim();
  if (!raw || raw.length > 60) return false;
  if (/[?\d]/.test(raw)) return false;
  const candidate = nameCandidateOf(raw);
  if (!candidate || candidate.split(" ").length > 4) return false;
  return !NAME_STOPWORDS_RE.test(candidate);
}

// Returns the next onboarding reply, or null when the message is already a
// trade — a trader who opens with a real trade skips the interview.
function onboardingReply(text: string, ctx: ConversationContext): EngineResult | null {
  if (localParse(text).is_trade) return null;

  const step = Number(ctx.memory?.onboardingStep ?? 0);

  if (step === 0) {
    return {
      reply:
        "Hey! 👋 I'm *Better Trader* — your personal trade-journal coach on WhatsApp. " +
        "I log every trade you send me, sanity-check the numbers against the live market, and help you review your own patterns. No tips, no market calls — just your journal.\n\n" +
        "Quick setup so I can personalise things (30 seconds):\n\n" +
        "1️⃣ What should I call you?",
      memoryPatch: { onboardingStep: 1 },
    };
  }

  if (step === 1) {
    // Guard: "what can you do?" must not become the trader's name. Re-ask
    // once; on the second non-name, fall back to the WhatsApp profile name
    // (or "trader") and move on rather than looping forever.
    if (!looksLikeName(text)) {
      const attempts = Number(ctx.memory?.onboardingNameAttempts ?? 0);
      if (attempts < 1) {
        return {
          reply:
            "Happy to explain 🙂 I'm a trade *journal* — you text me trades in plain English, I sanity-check the numbers against the live market and log them. No tips, no market calls.\n\n" +
            'First though: 1️⃣ what should I call you? Just your name, e.g. *"Rohan"*.',
          memoryPatch: { onboardingNameAttempts: attempts + 1 },
        };
      }
      const fallbackName = ctx.name && looksLikeName(ctx.name) ? cleanName(ctx.name) : "trader";
      return {
        reply:
          `No stress — I'll call you *${fallbackName}* for now 🙂\n\n` +
          "2️⃣ What do you usually trade? (e.g. NIFTY / BANKNIFTY / FINNIFTY / SENSEX — options or futures)",
        memoryPatch: { traderName: fallbackName, onboardingStep: 2, onboardingNameAttempts: null },
      };
    }
    const traderName = cleanName(text);
    return {
      reply:
        `Nice to meet you, ${traderName} 🤝\n\n` +
        "2️⃣ What do you usually trade? (e.g. NIFTY / BANKNIFTY / FINNIFTY / SENSEX — options or futures)",
      memoryPatch: { traderName, onboardingStep: 2, onboardingNameAttempts: null },
    };
  }

  if (step === 2) {
    const instruments = extractInstruments(text);
    const usualInstruments = instruments.length ? instruments : [text.trim().slice(0, 60)];
    return {
      reply: "Got it ✅\n\n3️⃣ Last one — how many lots do you usually trade at a time?",
      memoryPatch: { usualInstruments, onboardingStep: 3 },
    };
  }

  // Step 3 — usual size, then the interview is done.
  const lotsMatch = text.match(/\d+/);
  const usualLots: number | string = lotsMatch ? parseInt(lotsMatch[0], 10) : text.trim().slice(0, 30);
  const name = typeof ctx.memory?.traderName === "string" ? (ctx.memory.traderName as string) : "trader";
  const instruments = Array.isArray(ctx.memory?.usualInstruments)
    ? (ctx.memory.usualInstruments as string[])
    : [];
  const exampleInstrument = instruments[0] ?? "NIFTY";
  // A plausible strike for the example, so the demo line doesn't look off.
  const exampleStrike =
    { NIFTY: 24300, BANKNIFTY: 57500, FINNIFTY: 26800, SENSEX: 80500 }[exampleInstrument] ?? 24300;
  return {
    reply:
      `Perfect — *I'm now personalised to you, ${name}* ✅\n` +
      `Your usual game: ${instruments.length ? instruments.join(", ") : "index trading"}` +
      (typeof usualLots === "number" ? ` · ~${usualLots} lot(s) a trade` : "") +
      ".\n\n" +
      "Let's start logging your trades 📓 Send one in plain English, e.g.:\n" +
      `"bought 2 lots ${exampleInstrument} ${exampleStrike} CE at 120, sold at 150"`,
    memoryPatch: { usualLots, onboarded: true, onboardingStep: null },
  };
}

// ---------------------------------------------------------------------------
// Acknowledgments, corrections, undo — all deterministic (no AI call, so a
// "thanks" or a typo fix never costs a credit and can never be mis-parsed).
// ---------------------------------------------------------------------------

// A whole-message acknowledgment must never get the journal-only lecture.
const ACK_SINGLE = new Set([
  "ok", "okay", "okk", "okie", "kk", "k", "cool", "nice", "great", "perfect",
  "awesome", "super", "good", "fine", "sure", "done", "noted", "gotcha",
  "haan", "acha", "accha", "sahi", "badhiya", "thanks", "thank", "thx", "ty",
  "tysm", "thanku", "shukriya", "dhanyavad", "welcome", "cheers", "sorry",
]);
// Multi-word acks ("ok thanks", "got it", "thank you so much") — every word
// must be harmless filler for the message to count as an ack.
const ACK_FILLER = new Set([
  "ok", "okay", "cool", "nice", "great", "perfect", "good", "fine", "sure",
  "done", "noted", "got", "it", "thanks", "thank", "you", "u", "so", "much",
  "a", "lot", "man", "bro", "bhai", "boss", "yaar", "buddy", "very", "that",
  "is", "thats", "this", "helpful", "works", "job", "one", "bot", "sorry",
]);

export function isAcknowledgment(text: string): boolean {
  const raw = text.trim();
  if (!raw) return false;
  // Emoji-only messages ("👍", "🙏🙏") are acknowledgments.
  const noEmoji = raw.replace(/[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f]/gu, "").trim();
  // Digits are \p{Emoji_Component} (keycap parts), so a bare "146" strips to
  // empty too — a number is a price answer, never an ack.
  if (!noEmoji) return !/[0-9]/.test(raw);
  const words = noEmoji
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (!words.length || words.length > 5) return false;
  if (words.length === 1) return ACK_SINGLE.has(words[0]);
  return words.every((w) => ACK_FILLER.has(w));
}

const ACK_REPLIES = [
  "👍",
  "Anytime — keep the trades coming 📓",
  "🙏 Here whenever you're ready to log the next one.",
  "Noted 👍",
];

function ackReply(text: string, hasPending: boolean): string {
  // Varies by message length so it doesn't feel canned, yet stays deterministic.
  const base = ACK_REPLIES[text.trim().length % ACK_REPLIES.length];
  return hasPending
    ? `${base}\n\n(Your held trade is still waiting — reply *confirm* to log it, or resend it with fixed numbers.)`
    : base;
}

const UNDO_RE =
  /^(?:undo|undo (?:that|it|last|the last(?: trade)?)|(?:delete|remove) (?:that|it|last|my last|the last)(?: trade| one| entry)?|scratch that)[!. ]*$/i;
const DISCARD_RE =
  /^(?:no|nope|nah|cancel|discard|skip(?: it)?|drop (?:it|that)|leave (?:it|that)|don'?t log(?: it| that)?|wrong|galat)[!. ]*$/i;
// Corrective phrasing — only trusted when the message is NOT itself a full
// trade (localParse gate in the orchestrator) and a number/side/type is named.
const CORRECTION_INTENT_RE =
  /\b(?:actually|correction|correct that|i meant|meant to say|typo|my bad|oops|sorry|no wait|wait no|it was|that was|should (?:be|have been)|make (?:that|it)|change (?:that|it|the)|galti)\b|\bnot \d|\bnot (?:a )?(?:ce|pe|fut|call|put|buy|sell|long|short)\b/i;

const CORRECTION_HELP_REPLY =
  'I can fix your last trade — tell me like: *"exit was 250 not 150"*, *"3 lots not 2"*, or *"it was a PE not CE"*. To remove it entirely, reply *undo*.';

// ---------------------------------------------------------------------------
// Open-trade lifecycle — a trade with an entry but no exit is offered as an
// OPEN position ("still holding?"); `yes` logs it open (exit null), `no`
// asks for the exit price, and a later "sold those at 146" closes it.
// ---------------------------------------------------------------------------

const OPEN_YES_RE =
  /^(?:yes|yeah|yep|ya|haan|ha|sure|open|its open|it'?s open|still open|keep (?:it )?open|log (?:it )?(?:as )?open|still holding|holding|running)[!. ]*$/i;
const OPEN_NO_RE =
  /^(?:no|nope|nah|not open|closed|its closed|it'?s closed|squared (?:off|up)|already (?:closed|exited|out)|exited)[!. ]*$/i;

// Verbs that mean "I squared off" — buy-side closes ("sold", "booked") and
// short-covering closes ("covered", "bought back") both included.
const CLOSE_VERB_RE =
  /\b(?:sold|sell|selling|covered?|cover|bought back|buy ?back|closed?|close|exit(?:ed|ing)?|squared?(?:\s*(?:off|up))?|booked?|out)\b/i;
// Words that reference an existing position rather than describing a new one.
const CLOSE_REF_RE = /\b(?:those|that|it|them|my|the (?:position|trade)|position)\b/i;

function finalizeOpenTrade(trade: TradeRecord): LoggedTradeRow {
  return {
    instrument: trade.instrument as string,
    strike: trade.strike,
    option_type: trade.option_type,
    side: trade.side,
    lots: trade.lots,
    entry: trade.entry,
    exit: null,
    stated_pnl: null,
    computed_pnl: null,
    final_pnl: null,
    setup: trade.setup,
    conviction: trade.conviction,
    plan_adherent: trade.plan_adherent,
    notes: trade.notes,
    signature: tradeSignature(trade),
    validated_against_market: false,
  };
}

function buildOpenOfferReply(trade: TradeRecord): string {
  return [
    `Got it — *${tradeLabel(finalizeOpenTrade(trade))} @ ${trade.entry}*, no exit price yet.`,
    "",
    "Is this an *open* position (still holding)?",
    "• Reply *yes* — I'll log it as open",
    "• Or send the *exit price* if you've already squared off",
  ].join("\n");
}

function buildOpenLoggedReply(row: LoggedTradeRow, optMissing: string[]): string {
  const lines = [
    `📖 *Logged OPEN:* ${tradeLabel(row)} @ ${row.entry}`,
    "No exit yet — your journal shows it as *open*.",
    `When you square off, just tell me — e.g. *"${row.side === "sell" ? "covered at 95" : "sold those at 146"}"* — and I'll close it with the P&L.`,
  ];
  if (optMissing.length) lines.push(`ℹ️ Logged without: ${optMissing.join(", ")}`);
  return lines.join("\n");
}

export interface CloseIntent {
  target: OpenTradeRef | null; // null = ambiguous between `candidates`
  candidates: OpenTradeRef[];
  price: number;
  statedPnl: number | null;
}

// Deterministic close detection — runs BEFORE the AI parse whenever open
// trades exist, so "sold those at 146" never gets misread as a new short.
export function detectCloseIntent(text: string, openTrades: OpenTradeRef[]): CloseIntent | null {
  if (!openTrades.length || !CLOSE_VERB_RE.test(text)) return null;

  const lp = localParse(text);
  // A message carrying BOTH prices is a complete new trade — but localParse
  // can match ONE price under both keyword sets ("closed it at 100"), so two
  // equal values still mean a single close price.
  if (lp.entry !== null && lp.exit !== null && lp.entry !== lp.exit) return null;
  // Opening verbs without "back" describe a fresh position, not a close —
  // unless the message clearly references an existing one ("sold those…").
  if (/\b(?:bought|buying|short(?:ed|ing)?|added|wrote)\b/i.test(text) && !/\bback\b/i.test(text) && !CLOSE_REF_RE.test(text)) {
    return null;
  }

  // The close price: "at/@ N" wins, else the parsed price, else the last number.
  const atMatch = text.match(/(?:\bat|@)\s*(\d+(?:\.\d+)?)/i);
  const lastNum = text.match(/(\d+(?:\.\d+)?)(?!.*\d)/);
  const price = atMatch ? Number(atMatch[1]) : lp.entry ?? lp.exit ?? (lastNum ? Number(lastNum[1]) : null);
  if (price === null || price <= 0) return null;

  // A 4-6 digit close price ("covered at 51050") gets misread by localParse
  // as a strike — only treat it as a strike mention when it isn't the price.
  const strikeMention = lp.strike !== null && lp.strike !== price ? lp.strike : null;

  // Narrow by whatever contract details the message names.
  let candidates = openTrades;
  if (lp.instrument) candidates = candidates.filter((o) => o.row.instrument === lp.instrument);
  if (strikeMention !== null) candidates = candidates.filter((o) => num(o.row.strike) === strikeMention);
  if (lp.option_type) candidates = candidates.filter((o) => o.row.option_type === lp.option_type);
  // Names a contract that isn't open → this is a new trade, not a close.
  if (lp.instrument && candidates.length === 0) return null;
  if (candidates.length === 0) return null;

  // A named strike/lots on an unmatched contract means a fresh trade too.
  if (!lp.instrument && (strikeMention !== null || lp.lots !== null) && !CLOSE_REF_RE.test(text)) return null;

  return {
    target: candidates.length === 1 ? candidates[0] : null,
    candidates,
    price,
    statedPnl: lp.stated_pnl,
  };
}

function buildWhichOpenTradeReply(candidates: OpenTradeRef[]): string {
  const lines = ["You have more than one open trade — which one did you close?"];
  candidates.forEach((c, i) => lines.push(`${i + 1}. ${tradeLabel(c.row)} @ ${c.row.entry}`));
  lines.push("", "Name the contract (e.g. *sold the 24500 CE at 146*) and I'll close that one.");
  return lines.join("\n");
}

export function tradeLabel(row: LoggedTradeRow): string {
  const bits = [
    row.side ? row.side.toUpperCase() : null,
    row.lots != null ? `${row.lots} lot(s)` : null,
    row.instrument,
    row.strike != null ? String(row.strike) : null,
    row.option_type,
  ].filter(Boolean);
  const core = bits.join(" ");
  return row.entry != null && row.exit != null ? `${core} @ ${row.entry} → ${row.exit}` : core;
}

// A stored row back into a parseable record (numerics defensively coerced —
// Postgres numeric columns can come back as strings).
function rowToTradeRecord(row: LoggedTradeRow): TradeRecord {
  return {
    instrument: row.instrument ?? null,
    strike: num(row.strike),
    option_type: row.option_type ?? null,
    side: row.side ?? null,
    lots: num(row.lots),
    entry: num(row.entry),
    exit: num(row.exit),
    stated_pnl: num(row.stated_pnl),
    setup: row.setup ?? null,
    conviction: num(row.conviction),
    plan_adherent: row.plan_adherent ?? null,
    notes: row.notes ?? null,
    is_trade: true,
  };
}

// Parse "field was X (not Y)" corrections against an existing record. Returns
// the corrected record plus which fields changed.
export function extractCorrections(
  text: string,
  current: TradeRecord
): { updated: TradeRecord; changed: string[] } {
  const t = " " + text.toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ") + " ";
  const updated: TradeRecord = { ...current };
  const changed: string[] = [];
  const set = <K extends keyof TradeRecord>(key: K, value: TradeRecord[K] | null) => {
    if (value !== null && value !== undefined && value !== current[key]) {
      updated[key] = value as TradeRecord[K];
      changed.push(String(key));
    }
  };

  // Up to two numbers right after a field keyword; the one that differs from
  // the current value is the new one ("exit was 250 not 150" -> 250).
  const numsNear = (kw: string): number[] => {
    const m = t.match(
      new RegExp(`\\b(?:${kw})\\b\\D{0,18}?(-?\\d+(?:\\.\\d+)?)(?:\\D{1,12}?(-?\\d+(?:\\.\\d+)?))?`, "i")
    );
    return m ? [m[1], m[2]].filter((s): s is string => !!s).map(Number) : [];
  };
  const pickNew = (cands: number[], cur: number | null): number | null => {
    const fresh = cands.filter((c) => c !== cur);
    return fresh.length ? fresh[0] : null;
  };

  // Close/open verbs depend on the side of the ORIGINAL trade: on a short,
  // "sold at" names the entry and "covered at" the exit.
  const entryKw =
    current.side === "sell"
      ? "entry|entered|entry price|sold at|shorted at|wrote at"
      : "entry|entered|entry price|bought at|buy price|in at";
  const exitKw =
    current.side === "sell"
      ? "exit|exited|exit price|covered at|covered|bought back at|bought back|cover price"
      : "exit|exited|exit price|sold at|sold|out at|booked at|closed at";
  set("entry", pickNew(numsNear(entryKw), current.entry));
  set("exit", pickNew(numsNear(exitKw), current.exit));
  set("strike", pickNew(numsNear("strike"), current.strike));

  const lotsCands = numsNear("lots?");
  const lotsBefore = t.match(/(-?\d+(?:\.\d+)?) ?lots?\b/);
  if (lotsBefore) lotsCands.push(Number(lotsBefore[1]));
  set("lots", pickNew(lotsCands, current.lots));

  const pnlM = t.match(/\b(?:pnl|p&l|profit|loss|made|lost)\b\D{0,12}?(-?\d+(?:\.\d+)?) ?(k\b)?/i);
  if (pnlM) {
    let v = Number(pnlM[1]) * (pnlM[2] ? 1000 : 1);
    if (v > 0 && /\b(?:loss|lost|down)\b/.test(t)) v = -v;
    set("stated_pnl", pickNew([v], current.stated_pnl));
  }

  const sideM =
    t.match(/\b(buy|long|sell|short)\b [^.]{0,10}?\bnot\b [^.]{0,10}?\b(?:buy|long|sell|short)\b/) ||
    t.match(/\b(?:it was|should be|side (?:was|is|should be)?:?) (?:a )?(buy|long|sell|short)\b/);
  if (sideM) set("side", sideM[1] === "buy" || sideM[1] === "long" ? "buy" : "sell");

  const typeM =
    t.match(/\b(ce|pe|fut|call|put)\b [^.]{0,10}?\bnot\b [^.]{0,10}?\b(?:ce|pe|fut|call|put)\b/) ||
    t.match(/\b(?:it was|should be|make (?:that|it)) (?:a )?(ce|pe|fut|call|put)\b/);
  if (typeM) {
    const map: Record<string, OptionType> = { ce: "CE", call: "CE", pe: "PE", put: "PE", fut: "FUT" };
    set("option_type", map[typeM[1]]);
  }

  return { updated, changed };
}

// Which recent trade is a correction/undo aimed at? Instrument and strike
// mentions narrow the pool (option-type words don't — "it was a PE" is a
// CHANGE, not a reference); with no effective qualifier the most recent
// trade wins, preserving the original "fix your last trade" behavior.
export interface EditTargetResolution {
  ref: { id: string; row: LoggedTradeRow } | null; // null + candidates>1 = ask which
  candidates: Array<{ id: string; row: LoggedTradeRow }>;
  narrowed: boolean; // did the message actually name a specific trade?
}

export function resolveEditTarget(
  text: string,
  pool: Array<{ id: string; row: LoggedTradeRow }>
): EditTargetResolution {
  if (!pool.length) return { ref: null, candidates: [], narrowed: false };
  const lp = localParse(text);
  // A strike only counts as a REFERENCE when written the way traders name a
  // contract — number followed by its type ("24500 ce"). A bare number after
  // a field keyword ("entry was 51000 not 51200") is a corrected VALUE and
  // must not redirect the edit to some older trade that happens to match.
  const strikeRef = text.match(/\b(\d{4,6})\s*(?:ce|pe|calls?|puts?|fut)\b/i);
  const strikeQualifier = strikeRef ? Number(strikeRef[1]) : null;
  let candidates = pool;
  let narrowed = false;
  // Narrow only when the filter matches something — a mention that matches
  // nothing must not eat the default-to-last-trade path.
  if (lp.instrument) {
    const f = candidates.filter((c) => c.row.instrument === lp.instrument);
    if (f.length) {
      candidates = f;
      narrowed = true;
    }
  }
  if (strikeQualifier !== null) {
    const f = candidates.filter((c) => num(c.row.strike) === strikeQualifier);
    if (f.length) {
      candidates = f;
      narrowed = true;
    }
  }
  if (!narrowed) return { ref: pool[0], candidates: [pool[0]], narrowed: false };
  if (candidates.length === 1) return { ref: candidates[0], candidates, narrowed: true };
  return { ref: null, candidates: candidates.slice(0, 5), narrowed: true };
}

function buildWhichTradeToEditReply(
  candidates: Array<{ id: string; row: LoggedTradeRow }>,
  action: string
): string {
  const lines = [`That matches more than one recent trade — which one should I ${action}?`];
  candidates.forEach((c, i) => lines.push(`${i + 1}. ${tradeLabel(c.row)}`));
  lines.push("", "Name it more precisely (e.g. *the 24500 CE*) and I'll get the right one.");
  return lines.join("\n");
}

// "undo the banknifty trade" / "delete the 24500 ce" — an undo aimed at a
// specific recent trade rather than the last one. Only fires when the
// remainder actually names a contract; "delete my account" falls through.
const TARGETED_UNDO_RE =
  /^(?:undo|delete|remove|scratch)\b(?:\s+(?:the|that|my))?\s+(.{2,60}?)(?:\s+(?:trade|one|entry|row))?[!. ]*$/i;

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

function isConfirmWord(text: string): boolean {
  return CONFIRM_WORDS.has(text.trim().toLowerCase());
}

// The trades a correction/undo may edit: the recent window when the caller
// supplies it, else just the last trade (older callers / tests).
function editPool(ctx: ConversationContext): Array<{ id: string; row: LoggedTradeRow }> {
  if (ctx.editableTrades?.length) return ctx.editableTrades;
  if (ctx.lastTrade?.id && ctx.lastTrade.row) return [{ id: ctx.lastTrade.id, row: ctx.lastTrade.row }];
  return [];
}

// An incomplete trade is remembered in conversation.memory so the next
// message ("ce, 5, 120, 100") can complete it instead of being misread as
// chit-chat. Stale partials are ignored after this long.
const PARTIAL_TTL_MS = 12 * 60 * 60 * 1000;
// Clears ALL transient trade state — the remembered partial AND the pending
// "log it as open?" offer — so a logged/discarded trade can't leak either.
const CLEAR_PARTIAL = {
  partialTrade: null,
  partialTradeMissing: null,
  partialTradeAt: null,
  openOffer: null,
  openOfferAt: null,
};

function hasAnyTradeField(rec: TradeRecord): boolean {
  return (
    rec.instrument !== null || rec.option_type !== null || rec.side !== null ||
    rec.strike !== null || rec.lots !== null || rec.entry !== null ||
    rec.exit !== null || rec.stated_pnl !== null
  );
}

// Merge a follow-up message's fields into the remembered partial trade.
// New non-null values win; everything else carries over from the partial.
function mergeTradeRecords(base: TradeRecord, add: TradeRecord): TradeRecord {
  return {
    instrument: add.instrument ?? base.instrument,
    strike: add.strike ?? base.strike,
    option_type: add.option_type ?? base.option_type,
    side: add.side ?? base.side,
    lots: add.lots ?? base.lots,
    entry: add.entry ?? base.entry,
    exit: add.exit ?? base.exit,
    stated_pnl: add.stated_pnl ?? base.stated_pnl,
    setup: add.setup ?? base.setup,
    conviction: add.conviction ?? base.conviction,
    plan_adherent: add.plan_adherent ?? base.plan_adherent,
    notes: add.notes ?? base.notes,
    is_trade: true,
  };
}

export async function handleMessage(text: string, ctx: ConversationContext): Promise<EngineResult> {
  const trimmed = text.trim();
  const lowerCmd = trimmed.toLowerCase();

  // WhatsApp-convention opt-out. The signup consent copy and /privacy promise
  // "text STOP anytime" — the cron nudge routes skip anyone with nudgesPaused.
  if (lowerCmd === "stop" || lowerCmd === "/stop" || lowerCmd === "stop nudges") {
    return {
      reply:
        "Done — daily nudges and weekly scorecards are *off* for this number. 🔕\n" +
        "Your journal still works: send a trade anytime to log it.\n" +
        "Text *START* whenever you want nudges back.",
      memoryPatch: { nudgesPaused: true, nudgesPausedAt: new Date().toISOString() },
    };
  }
  if (ctx.memory?.nudgesPaused && (lowerCmd === "start" || lowerCmd === "resume")) {
    return {
      reply: "Nudges are back on 👍 You'll get the pre-market check-in, post-market debrief, and weekly scorecard again.",
      memoryPatch: { nudgesPaused: false, nudgesPausedAt: null },
    };
  }

  if (lowerCmd === "/help" || lowerCmd === "/start") {
    return { reply: HELP_TEXT };
  }

  // `journal` / `stats` — answer from their own rows, no parser round-trip.
  // Handled before onboarding so a curious first "stats" doesn't get quizzed.
  if (isJournalCommand(trimmed)) {
    const traderName =
      (typeof ctx.memory?.traderName === "string" ? (ctx.memory.traderName as string) : null) ?? ctx.name ?? null;
    return { reply: buildJournalReply(traderName, ctx.recentTrades ?? []) };
  }

  // First contact: run the onboarding interview — unless the trader opened
  // with an actual trade, in which case skip it for good and just log.
  if (!ctx.memory?.onboarded) {
    const onboarding = onboardingReply(trimmed, ctx);
    if (onboarding) return onboarding;
    const result = await handleTradeMessage(text, ctx);
    result.memoryPatch = { ...(result.memoryPatch ?? {}), onboarded: true };
    return result;
  }

  return handleTradeMessage(text, ctx);
}

async function handleTradeMessage(text: string, ctx: ConversationContext): Promise<EngineResult> {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();

  // Read the remembered partial trade (if any, and still fresh).
  const partialAtRaw = ctx.memory?.partialTradeAt;
  const partialAt = typeof partialAtRaw === "string" ? Date.parse(partialAtRaw) : NaN;
  const partialFresh = Number.isFinite(partialAt) && Date.now() - partialAt < PARTIAL_TTL_MS;
  const partialTrade = partialFresh ? ((ctx.memory?.partialTrade as TradeRecord | null) ?? null) : null;
  const partialMissing = partialFresh
    ? ((ctx.memory?.partialTradeMissing as string[] | null) ?? null)
    : null;

  // An entry-only trade waiting on the "log it as open?" question. It's also
  // stored as the partial, so an exit price sent instead of yes/no completes
  // it through the normal merge path.
  const openOfferAtRaw = ctx.memory?.openOfferAt;
  const openOfferAt = typeof openOfferAtRaw === "string" ? Date.parse(openOfferAtRaw) : NaN;
  const openOfferFresh = Number.isFinite(openOfferAt) && Date.now() - openOfferAt < PARTIAL_TTL_MS;
  const openOffer = openOfferFresh ? ((ctx.memory?.openOffer as TradeRecord | null) ?? null) : null;

  if (openOffer) {
    if (OPEN_YES_RE.test(trimmed) || isConfirmWord(trimmed)) {
      const row = finalizeOpenTrade(openOffer);
      return {
        reply: buildOpenLoggedReply(row, optionalMissing(openOffer)),
        tradeToLog: row,
        pendingTrade: null,
        memoryPatch: CLEAR_PARTIAL,
      };
    }
    if (OPEN_NO_RE.test(trimmed)) {
      return {
        reply: "Got it — so it's closed. What was your *exit price*? Send just the number and I'll log the full trade.",
        memoryPatch: {
          // Keep the trade as the remembered partial; only the offer clears.
          partialTrade: openOffer,
          partialTradeMissing: ["exit price"],
          partialTradeAt: new Date().toISOString(),
          openOffer: null,
          openOfferAt: null,
        },
      };
    }
    // Anything else falls through — an exit price completes the partial below.
  }

  // A pending trade is waiting on `confirm` (or an equivalent word).
  if (ctx.pendingTrade && isConfirmWord(trimmed)) {
    const row = finalizeTrade(ctx.pendingTrade.trade);
    return {
      reply: buildConfirmation(row, { optionalMissing: optionalMissing(ctx.pendingTrade.trade) }),
      tradeToLog: row,
      pendingTrade: null,
      memoryPatch: CLEAR_PARTIAL,
    };
  }

  // A bare `confirm` with nothing held must not round-trip the parser.
  if (isConfirmWord(trimmed)) {
    return { reply: "Nothing is waiting for confirmation 🙂 Send a trade and I'll log it." };
  }

  // "no" / "cancel" — discard whatever is in flight (held or half-given trade).
  if (DISCARD_RE.test(trimmed)) {
    if (ctx.pendingTrade || partialFresh) {
      return {
        reply: "Okay — discarded, nothing logged 👍",
        pendingTrade: ctx.pendingTrade ? null : undefined,
        memoryPatch: CLEAR_PARTIAL,
      };
    }
    return { reply: "Nothing's pending 🙂 Send a trade whenever you're ready." };
  }

  // "undo" / "delete last": held trade → discard; else remove the last logged row.
  if (UNDO_RE.test(trimmed)) {
    if (ctx.pendingTrade) {
      return {
        reply: "Okay — discarded. That held trade was never logged.",
        pendingTrade: null,
        memoryPatch: CLEAR_PARTIAL,
      };
    }
    if (partialFresh) {
      return { reply: "Okay — dropped that unfinished trade. Send it fresh anytime.", memoryPatch: CLEAR_PARTIAL };
    }
    if (ctx.lastTrade?.id) {
      const label = ctx.lastTrade.row ? tradeLabel(ctx.lastTrade.row) : "your last trade";
      const pnl = num(ctx.lastTrade.row?.final_pnl);
      return {
        reply:
          `🗑️ Deleted from your journal:\n${label}${pnl !== null ? ` (P&L ${fmtINR(pnl)})` : ""}\n\n` +
          "Resend it anytime if that was a mistake.",
        tradeToDelete: { id: ctx.lastTrade.id },
      };
    }
    return { reply: "Your journal is empty — nothing to delete." };
  }

  // Targeted undo — "undo the banknifty trade", "delete the 24500 ce". Only
  // fires on an unambiguous match against a recent trade; a fuzzy guess must
  // never delete money data, and "delete my account" names no contract so it
  // falls through to the normal flow.
  const targetedUndo = trimmed.match(TARGETED_UNDO_RE);
  if (targetedUndo && !localParse(trimmed).is_trade) {
    const resolution = resolveEditTarget(targetedUndo[1], editPool(ctx));
    if (resolution.narrowed) {
      if (!resolution.ref) {
        return { reply: buildWhichTradeToEditReply(resolution.candidates, "delete") };
      }
      const pnl = num(resolution.ref.row.final_pnl);
      return {
        reply:
          `🗑️ Deleted from your journal:\n${tradeLabel(resolution.ref.row)}${pnl !== null ? ` (P&L ${fmtINR(pnl)})` : ""}\n\n` +
          "Resend it anytime if that was a mistake.",
        tradeToDelete: { id: resolution.ref.id },
      };
    }
  }

  // "thanks" / "ok" / 👍 — a warm one-liner, never the journal-only lecture.
  if (isAcknowledgment(trimmed)) {
    return { reply: ackReply(trimmed, !!ctx.pendingTrade) };
  }

  // #6 — corrections ("exit was 250 not 150") applied to the held trade if
  // one exists, else to the last logged row. The localParse gate keeps full
  // new-trade messages ("sold 2 lots … actually made 8k") out of this path,
  // and a fresh partial takes priority (numbers there are completions).
  const correctionSignal =
    CORRECTION_INTENT_RE.test(lower) && /\d|\b(?:ce|pe|fut|call|put|buy|sell|long|short)\b/i.test(lower);
  if (correctionSignal && !partialFresh && !localParse(trimmed).is_trade) {
    if (ctx.pendingTrade) {
      const { updated, changed } = extractCorrections(trimmed, ctx.pendingTrade.trade);
      if (!changed.length) return { reply: CORRECTION_HELP_REPLY };
      const { hardErrors, holdReasons } = await validateTrade(updated);
      if (hardErrors.length) return { reply: buildHardRejectReply(hardErrors) };
      const allHoldReasons = [...holdReasons];
      if (updated.entry !== null && updated.entry === updated.exit) {
        allHoldReasons.push("entry and exit are the same — this looks like a scratched trade (₹0 P&L)");
      }
      if (allHoldReasons.length) {
        return {
          reply: `✏️ Corrected (${changed.join(", ")}).\n\n` + buildHoldReply(allHoldReasons),
          pendingTrade: { trade: updated, reasons: allHoldReasons },
          memoryPatch: CLEAR_PARTIAL,
        };
      }
      const row = finalizeTrade(updated);
      const { mismatch, signFlip } = pnlMismatch(updated, row.computed_pnl);
      return {
        reply:
          `✏️ Corrected (${changed.join(", ")}) — looks good now:\n` +
          buildConfirmation(row, {
            optionalMissing: optionalMissing(updated),
            mismatch,
            signFlip,
            unsupportedInstrument: row.computed_pnl === null,
          }),
        tradeToLog: row,
        pendingTrade: null,
        memoryPatch: CLEAR_PARTIAL,
      };
    }
    const pool = editPool(ctx);
    if (pool.length) {
      // The correction may name a specific recent trade ("the 24500 CE exit
      // was 250") — resolve it; with no qualifier the last trade is edited.
      const resolution = resolveEditTarget(trimmed, pool);
      if (!resolution.ref) {
        return { reply: buildWhichTradeToEditReply(resolution.candidates, "correct") };
      }
      const base = rowToTradeRecord(resolution.ref.row);
      const { updated, changed } = extractCorrections(trimmed, base);
      if (!changed.length) return { reply: CORRECTION_HELP_REPLY };
      // Plausibility holds are intentionally skipped on explicit edits — the
      // trader just typed the number on purpose; hard errors still reject.
      const hardErrors = hardRejectReasons(updated);
      if (hardErrors.length) return { reply: buildHardRejectReply(hardErrors) };
      const row = finalizeTrade(updated);
      const { mismatch, signFlip } = pnlMismatch(updated, row.computed_pnl);
      return {
        reply: buildConfirmation(row, {
          verb: `Updated (${changed.join(", ")})`,
          mismatch,
          signFlip,
          unsupportedInstrument: row.computed_pnl === null,
        }),
        tradeToUpdate: { id: resolution.ref.id, row },
      };
    }
    return { reply: "Nothing logged yet to correct 🙂 Send the full trade and I'll journal it." };
  }

  // Any other message clears a stale pending trade — it's being replaced by
  // whatever this new message turns out to be (a fresh trade, a question, etc).
  const clearsPending = ctx.pendingTrade ? null : undefined;

  // Closing an open position ("sold those at 146", "covered at 95") — checked
  // deterministically BEFORE the AI parse so it can't be misread as a new
  // trade. Skipped while a partial is fresh: numbers there are completions.
  if (!partialFresh && ctx.openTrades?.length) {
    const close = detectCloseIntent(trimmed, ctx.openTrades);
    if (close) {
      if (!close.target) {
        return { reply: buildWhichOpenTradeReply(close.candidates), pendingTrade: clearsPending };
      }
      const rec = rowToTradeRecord(close.target.row);
      rec.exit = close.price;
      if (close.statedPnl !== null) rec.stated_pnl = close.statedPnl;
      const hardErrors = hardRejectReasons(rec);
      if (hardErrors.length) {
        return { reply: buildHardRejectReply(hardErrors), pendingTrade: clearsPending };
      }
      const row = finalizeTrade(rec);
      const { mismatch, signFlip } = pnlMismatch(rec, row.computed_pnl);
      return {
        reply: buildConfirmation(row, {
          verb: "Closed",
          mismatch,
          signFlip,
          unsupportedInstrument: row.computed_pnl === null,
        }),
        tradeToUpdate: { id: close.target.id, row },
        pendingTrade: clearsPending,
        memoryPatch: CLEAR_PARTIAL,
      };
    }
  }

  if (looksLikeQuestion(trimmed)) {
    return { reply: JOURNAL_ONLY_REPLY, pendingTrade: clearsPending };
  }

  // A bare price ("146" / "at 146") answering an ask-for-exit is completed
  // deterministically — no parser round-trip, works even with the AI down.
  const bareExit =
    partialTrade && partialMissing?.some((m) => /exit/i.test(m))
      ? trimmed.match(/^(?:at\s*)?₹?(\d+(?:\.\d+)?)[!. ]*$/)
      : null;

  const parsedList: TradeRecord[] | null = bareExit
    ? [{ ...partialTrade!, exit: Number(bareExit[1]), is_trade: true }]
    : await parseWithAI(trimmed, {
        memory: ctx.memory,
        // Prefer the name the trader gave during onboarding over the WhatsApp
        // profile name.
        name: (typeof ctx.memory?.traderName === "string" ? (ctx.memory.traderName as string) : null) ?? ctx.name,
        history: ctx.history,
        partialTrade,
        partialMissing,
      });
  let parserNote = "";
  let parsed: TradeRecord;
  if (!parsedList || parsedList.length === 0) {
    // Claude is unreachable (or no key). Fall back to the offline regex
    // parser, but only trust it when it actually sees a trade (or supplies
    // fields for a remembered partial one) — otherwise keep the honest
    // "parser unavailable" reply rather than misfiling a message the regexes
    // couldn't read. The reply says the fallback was used, so a silently
    // mis-parsed row never masquerades as a Claude parse.
    const fallback = localParse(trimmed);
    if (!fallback.is_trade && !(partialTrade && hasAnyTradeField(fallback))) {
      return { reply: PARSER_UNAVAILABLE_REPLY };
    }
    console.warn("handleMessage: Claude unavailable, used local fallback parser");
    parserNote = "⚠️ Smart parser was unreachable — parsed with the basic fallback, double-check the numbers.\n\n";
    parsed = fallback;
  } else if (parsedList.length > 1) {
    // Claude split the message into several trades ("bought X … also
    // shorted Y"). Two or more real trades take the batch path; the
    // localParse fallback is single-trade only, so this is Claude-only.
    const tradeRecs = parsedList.filter((r) => r.is_trade);
    if (tradeRecs.length > 1) {
      return handleMultiTrade(tradeRecs, ctx, clearsPending);
    }
    parsed = tradeRecs[0] ?? parsedList[0];
  } else {
    parsed = parsedList[0];
  }

  // Complete the remembered partial trade with whatever this message adds —
  // unless the message names a different contract, which starts a new trade.
  if (partialTrade && hasAnyTradeField(parsed)) {
    const differentContract =
      parsed.instrument !== null &&
      partialTrade.instrument !== null &&
      parsed.instrument !== partialTrade.instrument;
    if (!differentContract) parsed = mergeTradeRecords(partialTrade, parsed);
  }

  if (!parsed.is_trade) {
    return { reply: JOURNAL_ONLY_REPLY, pendingTrade: clearsPending };
  }

  const missing = requiredMissing(parsed);
  // Everything present except the exit → maybe an open position. Ask, don't
  // assume: `yes` logs it open, an exit price logs it closed.
  if (missing.length === 1 && missing[0].key === "exit") {
    const hardErrors = hardRejectReasons(parsed);
    if (hardErrors.length) {
      return { reply: parserNote + buildHardRejectReply(hardErrors), pendingTrade: clearsPending };
    }
    const now = new Date().toISOString();
    return {
      reply: parserNote + buildOpenOfferReply(parsed),
      pendingTrade: clearsPending,
      memoryPatch: {
        // Stored as BOTH the offer (for yes/no) and the partial (so a bare
        // exit price completes it through the normal merge path).
        openOffer: parsed,
        openOfferAt: now,
        partialTrade: parsed,
        partialTradeMissing: ["exit price"],
        partialTradeAt: now,
      },
    };
  }
  if (missing.length) {
    // Remember the partial so the next message can complete it.
    return {
      reply: parserNote + buildMissingFieldsReply(missing),
      pendingTrade: clearsPending,
      memoryPatch: {
        partialTrade: parsed,
        partialTradeMissing: missing.map((m) => m.label),
        partialTradeAt: new Date().toISOString(),
      },
    };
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
    // The (now complete) trade moved into pending_trade — drop the partial.
    return {
      reply: parserNote + buildHoldReply(allHoldReasons),
      pendingTrade: { trade: parsed, reasons: allHoldReasons },
      memoryPatch: CLEAR_PARTIAL,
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
    memoryPatch: CLEAR_PARTIAL,
  };
}

// ---------------------------------------------------------------------------
// Multi-trade messages — each trade is validated on its own; clean ones log,
// problematic ones are listed out loud (never silently dropped). At most one
// hold-worthy trade can wait on `confirm` (pending_trade holds a single
// trade); further problematic ones are asked to be resent individually.
// ---------------------------------------------------------------------------

// Exported for the offline test suite — production callers reach it only
// through handleMessage (Claude returning 2+ records).
export async function handleMultiTrade(
  records: TradeRecord[],
  ctx: ConversationContext,
  clearsPending: null | undefined
): Promise<EngineResult> {
  const logged: LoggedTradeRow[] = [];
  const loggedLines: string[] = [];
  const issues: string[] = [];
  let heldTrade: PendingTradeState | null = null;
  // Duplicate guard covers the batch itself AND the previously-logged trade.
  const seenSigs = new Set<string>(ctx.lastTrade?.signature ? [ctx.lastTrade.signature] : []);

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const label = `Trade ${i + 1}`;
    const missing = requiredMissing(rec);

    // Entry-without-exit inside a batch is logged OPEN outright — the
    // interactive "is this open?" question doesn't scale to a batch, and the
    // trader can close it later ("sold those at …") like any open position.
    if (missing.length === 1 && missing[0].key === "exit") {
      const hard = hardRejectReasons(rec);
      if (hard.length) {
        issues.push(`${label}: ${hard.join("; ")}`);
        continue;
      }
      const row = finalizeOpenTrade(rec);
      logged.push(row);
      loggedLines.push(`${loggedLines.length + 1}. 📖 OPEN — ${tradeLabel(row)} @ ${row.entry}`);
      continue;
    }
    if (missing.length) {
      issues.push(`${label}: missing ${missing.map((m) => m.label).join(", ")} — resend it on its own`);
      continue;
    }

    const { hardErrors, holdReasons } = await validateTrade(rec);
    if (hardErrors.length) {
      issues.push(`${label}: ${hardErrors.join("; ")}`);
      continue;
    }

    const sig = tradeSignature(rec);
    const allHold = [...holdReasons];
    if (rec.entry !== null && rec.entry === rec.exit) {
      allHold.push("entry and exit are the same — scratched trade (₹0 P&L)?");
    }
    if (seenSigs.has(sig)) allHold.push("🔁 identical to another trade just logged");
    if (allHold.length) {
      const desc = tradeLabel(finalizeTrade(rec));
      if (!heldTrade) {
        heldTrade = { trade: rec, reasons: allHold };
        issues.push(`${label} (${desc}): ${allHold.join("; ")} — reply *confirm* to log it anyway`);
      } else {
        issues.push(`${label} (${desc}): ${allHold.join("; ")} — resend it on its own to log it`);
      }
      continue;
    }

    seenSigs.add(sig);
    const row = finalizeTrade(rec);
    const { mismatch, signFlip } = pnlMismatch(rec, row.computed_pnl);
    logged.push(row);
    const pnl = row.final_pnl;
    let line = `${loggedLines.length + 1}. ${pnl !== null ? `${pnl >= 0 ? "🟢" : "🔴"} ` : ""}${tradeLabel(row)}${
      pnl !== null ? ` · ${fmtINR(pnl)}` : " · P&L — (no lot size on record)"
    }`;
    if (signFlip) line += " ⚠️ stated vs computed P&L point opposite directions (logged your figure)";
    else if (mismatch) line += ` ⚠️ stated ${fmtINR(row.stated_pnl as number)} ≠ computed ${fmtINR(row.computed_pnl as number)} (logged your figure)`;
    loggedLines.push(line);
  }

  if (!logged.length && !issues.length) {
    return { reply: JOURNAL_ONLY_REPLY, pendingTrade: clearsPending };
  }

  const lines: string[] = [];
  if (logged.length) {
    lines.push(`*Logged ${logged.length} trade${logged.length === 1 ? "" : "s"}:*`);
    lines.push(...loggedLines);
    const closed = logged.filter((r) => r.final_pnl !== null);
    if (closed.length > 1) {
      const total = closed.reduce((s, r) => s + (r.final_pnl as number), 0);
      lines.push(`*Net:* ${total >= 0 ? "🟢" : "🔴"} ${fmtINR(total)}`);
    }
  }
  if (issues.length) {
    if (lines.length) lines.push("");
    lines.push("*Not logged:*");
    lines.push(...issues.map((s) => `• ${s}`));
  }

  return {
    reply: lines.join("\n"),
    tradesToLog: logged.length ? logged : undefined,
    // A held trade replaces any stale pending one; otherwise stale pendings
    // are cleared exactly like the single-trade path does.
    pendingTrade: heldTrade ?? clearsPending,
    memoryPatch: CLEAR_PARTIAL,
  };
}

// ---------------------------------------------------------------------------
// Journal stats + scheduled nudges
// ---------------------------------------------------------------------------

export function journalSummary(trades: LoggedTradeRow[]): JournalStats {
  const count = trades.length;
  // Open trades (no exit yet) have no P&L — they must not drag the win rate
  // down as phantom losses, so the rate is computed over closed trades only.
  const openCount = trades.filter((t) => t.exit === null && t.entry !== null).length;
  const closed = trades.filter((t) => t.final_pnl !== null);
  const netPnl = closed.reduce((s, t) => s + (t.final_pnl as number), 0);
  const wins = closed.filter((t) => (t.final_pnl as number) > 0).length;
  const winRate = closed.length ? Math.round((wins / closed.length) * 100) : 0;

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

  return { count, netPnl, winRate, bestSetup, worstSetup, planAdherentPct, openCount };
}

// ---------------------------------------------------------------------------
// `journal` / `stats` command — the trader's scoreboard on demand, straight
// in WhatsApp. Fully deterministic: no AI call, just their own rows.
// ---------------------------------------------------------------------------

export function isJournalCommand(text: string): boolean {
  return /^\/?(?:journal|stats?|statistics|summary|scorecard|report|my (?:journal|stats|trades)|show (?:me )?(?:my )?(?:journal|stats|trades))[!?. ]*$/i.test(
    text.trim()
  );
}

const DASHBOARD_URL = process.env.SITE_URL || "https://better-trader1234v0.vercel.app";
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

// Monday-anchored IST week key, same convention as the website dashboard.
function istWeekKeyOf(iso: string): string {
  const d = new Date(new Date(iso).getTime() + IST_OFFSET_MS);
  const day = d.getUTCDay();
  const diff = day === 0 ? 6 : day - 1;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diff)).toISOString().slice(0, 10);
}

export function buildJournalReply(
  name: string | null,
  trades: Array<LoggedTradeRow & { created_at: string }>
): string {
  if (!trades.length) {
    return (
      "*Your journal* 📓 is empty so far.\n\n" +
      "Text me a trade in plain language and it starts filling up — e.g. *bought 2 lots nifty 24500 CE at 118, sold at 146*."
    );
  }

  const all = journalSummary(trades);
  const thisWeekKey = istWeekKeyOf(new Date().toISOString());
  const week = journalSummary(trades.filter((t) => istWeekKeyOf(t.created_at) === thisWeekKey));
  const open = trades.filter((t) => t.exit === null && t.entry !== null);
  const lastClosed = [...trades].reverse().find((t) => t.final_pnl !== null);

  const pnlEmoji = (n: number) => (n >= 0 ? "🟢" : "🔴");
  const lines = [`*Your journal* 📓${name ? ` — ${name}` : ""}`, ""];
  lines.push(
    `*All time:* ${all.count} trade${all.count === 1 ? "" : "s"} · ${pnlEmoji(all.netPnl)} ${fmtINR(all.netPnl)} · ${all.winRate}% win rate`
  );
  lines.push(
    week.count
      ? `*This week:* ${week.count} trade${week.count === 1 ? "" : "s"} · ${pnlEmoji(week.netPnl)} ${fmtINR(week.netPnl)}`
      : "*This week:* nothing logged yet"
  );
  const extras: string[] = [];
  if (all.planAdherentPct !== null) extras.push(`plan adherence ${all.planAdherentPct}%`);
  if (all.bestSetup) extras.push(`best setup: ${all.bestSetup}`);
  if (extras.length) lines.push(`*Discipline:* ${extras.join(" · ")}`);

  if (open.length) {
    lines.push("", `*Open position${open.length === 1 ? "" : "s"}:*`);
    for (const t of open.slice(0, 5)) lines.push(`• ${tradeLabel(t)} @ ${t.entry}`);
  }
  if (lastClosed) {
    lines.push("", `*Last closed:* ${tradeLabel(lastClosed)} (${fmtINR(lastClosed.final_pnl as number)})`);
  }
  lines.push("", `Full dashboard → ${DASHBOARD_URL}/dashboard`);
  return lines.join("\n");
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

// The scorecard's coaching line is the ONLY AI-authored text a trader ever
// receives — keep it on a short leash: first line only, capped length, and
// anything advice-shaped (buy/sell calls, targets, predictions) is replaced
// by the deterministic default. The prompt already forbids advice; this is
// the in-code backstop so positioning never depends on the model behaving.
const COACH_FORBIDDEN_RE =
  /\b(?:buy|sell|short|long|accumulate|add)\s+(?:the\s+)?(?:nifty|banknifty|finnifty|sensex|calls?|puts?|futures?|\d{4,6})\b|\btargets? (?:of|at|is)\b|\bstop ?loss at\b|\bwill (?:rise|fall|rally|crash|go (?:up|down))\b|\bprediction\b/i;

export function sanitizeCoachingLine(raw: string): string | null {
  let line = raw.trim().split("\n")[0].trim().replace(/^["'“”]+|["'“”]+$/g, "").trim();
  if (!line) return null;
  if (line.length > 240) line = line.slice(0, 237) + "…";
  if (COACH_FORBIDDEN_RE.test(line)) {
    console.warn("generateCoachingLine: line looked like market advice — using the default instead:", line);
    return null;
  }
  return line;
}

export async function generateCoachingLine(
  memory: Record<string, unknown>,
  trades: LoggedTradeRow[]
): Promise<string> {
  const summary = journalSummary(trades);
  // Strip secrets (memory.account!) and engine state; send only the trade
  // fields the coach needs, capped so the prompt can't grow unbounded.
  const safeTrades = trades.slice(-100).map((t) => ({
    instrument: t.instrument, strike: t.strike, option_type: t.option_type,
    side: t.side, lots: t.lots, entry: t.entry, exit: t.exit,
    final_pnl: t.final_pnl, setup: t.setup, conviction: t.conviction,
    plan_adherent: t.plan_adherent,
  }));
  const userContent = JSON.stringify({
    traderContext: promptSafeMemory(memory),
    weekSummary: summary,
    trades: safeTrades,
  });

  if (ANTHROPIC_API_KEY) {
    try {
      const msg = await anthropicClient().messages.create({
        model: ANTHROPIC_MODEL,
        max_tokens: 200, // a 30-word line — no reason to allow more output spend
        temperature: 0.4,
        system: COACH_SYSTEM_PROMPT,
        messages: [{ role: "user", content: userContent }],
      });
      reportClaudeUsage(msg);
      const line = sanitizeCoachingLine(anthropicText(msg));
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
