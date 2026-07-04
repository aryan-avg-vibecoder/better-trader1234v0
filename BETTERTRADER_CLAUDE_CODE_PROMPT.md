# Better Trader — WhatsApp Journal Coach Agent (Next.js Application)

## Overview
Build a production-ready **WhatsApp trading-journal agent ("Better Trader · Journal Coach")** for Indian options/futures traders, using the official **Meta WhatsApp Cloud API** with a Next.js app. The trader texts a trade in plain language on WhatsApp → we parse it into a structured record, sanity-check the numbers against the live market, log it to their journal in Supabase, and reply with a *confirm-or-fix* summary. The app also sends pre-market (9:00 AM IST) and post-market (3:15 PM IST) nudges, generates weekly scorecards, and provides a frontend dashboard to view every trader's conversation and journal.

**Positioning rule (hard-coded behavior): this is a journal, NOT a tips/advice bot.** It never gives buy/sell calls, price targets, or market views. Market questions get a polite "this is your personal journal, not a tips/quotes bot" reply.

## Architecture

```
Trader sends WhatsApp message ("sold 2 lots BANKNIFTY 48000 CE at 210, covered at 150, lost 13k")
  → Meta forwards to our webhook (POST /api/webhook)
  → App de-dupes by whatsapp_msg_id, finds/creates conversation by phone
  → engine.ts classifies: command | question/chit-chat | trade
  → If trade: parse via OpenRouter (Gemini Flash)
  → validateTrade(): internal number checks + live index level from Yahoo Finance (±25% band)
  → Valid → log trade row to Supabase + reply confirm summary
  → Invalid/ambiguous/duplicate → HOLD trade (pending_trade), reply asking to `confirm` or resend
  → Cron: 9:00 AM & 3:15 PM IST nudges, weekly scorecard (all IST / Asia/Kolkata)
  → Frontend dashboard shows all conversations + journals in real-time
```

## Tech Stack
- **Framework**: Next.js 14+ (App Router, TypeScript)
- **Database**: Supabase (PostgreSQL) with Supabase JS client + Supabase Realtime
- **AI parsing**: OpenRouter API (OpenAI-compatible SDK, `baseURL: https://openrouter.ai/api/v1`), model `google/gemini-2.5-flash`
- **Market data**: Yahoo Finance quote endpoint (`query1.finance.yahoo.com`) — server-side fetch, no key needed
- **Channel**: Meta WhatsApp Cloud API (Graph API v22.0) — direct to Meta, no Twilio/BSP
- **Styling**: Tailwind CSS
- **Scheduling**: Vercel Cron (or node-cron if self-hosted on Railway/Render)
- **Deployment**: Vercel (ngrok for local webhook testing)

## Meta WhatsApp API Reference

### Webhook Verification (GET /api/webhook)
Meta sends a GET request to verify the webhook. Must return the `hub.challenge` value if `hub.verify_token` matches.

```
Query params: hub.mode, hub.verify_token, hub.challenge
Response: hub.challenge (plain text) if token matches, else 403
```

### Receiving Messages (POST /api/webhook)
Meta sends incoming messages as POST to the webhook.

```json
{
  "object": "whatsapp_business_account",
  "entry": [{
    "changes": [{
      "value": {
        "messages": [{
          "from": "919876543210",
          "type": "text",
          "text": { "body": "bought 3 lots NIFTY 24000 CE at 120, sold at 145" },
          "timestamp": "1234567890",
          "id": "wamid.xxx"
        }],
        "contacts": [{
          "profile": { "name": "User Name" },
          "wa_id": "919876543210"
        }]
      }
    }]
  }]
}
```

### Sending Messages (POST)
```
POST https://graph.facebook.com/v22.0/{PHONE_NUMBER_ID}/messages
Authorization: Bearer {ACCESS_TOKEN}
Content-Type: application/json

{
  "messaging_product": "whatsapp",
  "to": "{recipient_phone}",
  "type": "text",
  "text": { "body": "Response message here" }
}
```

Note: replies use WhatsApp `*bold*` formatting syntax. Business-initiated messages outside the 24-hour customer window require approved **template** messages (utility category); plain text nudges only deliver within 24h of the user's last message.

## Domain Logic (the engine — one source of truth)

Put ALL of this in a single shared module `lib/engine.ts` used by the webhook, cron routes, and dashboard send route. Nothing below lives in a route handler.

### Constants
- `LOT_SIZES = { NIFTY: 75, BANKNIFTY: 35, FINNIFTY: 65, SENSEX: 20 }` — add a comment that these change; verify vs the current NSE circular.
- `YAHOO_SYMBOL = { NIFTY: "^NSEI", BANKNIFTY: "^NSEBANK", SENSEX: "^BSESN", FINNIFTY: "NIFTY_FIN_SERVICE.NS" }`
- `SPOT_BAND = 0.25` (±25% plausibility band vs live index level)

### Trade record shape (both parsers MUST produce exactly this)
```json
{
  "instrument": "BANKNIFTY", "strike": 48000, "option_type": "CE|PE|FUT",
  "side": "buy|sell", "lots": 2, "entry": 210, "exit": 150,
  "stated_pnl": -13000, "setup": "breakout fade", "conviction": 7,
  "plan_adherent": true, "notes": "", "is_trade": true
}
```

### Parsing (OpenRouter only)
OpenAI SDK with OpenRouter baseURL, model `google/gemini-2.5-flash`, a strict JSON-only system prompt that outputs the record shape above. Parse defensively: strip code fences → JSON.parse → fallback to first `{...}` substring. **The app must never crash on parser/API failure** — if the OpenRouter call fails or returns unparseable output, reply calmly: "Couldn't reach the parser just now, please resend in a minute." Log nothing.

### Market validation (`validateTrade`)
- Reject impossible numbers: non-positive entry/exit/strike, non-integer lots.
- Fetch live index level from Yahoo (server-side). If the strike (or FUT entry/exit) is more than ±25% from spot → flag as implausible and HOLD.
- Yahoo gives index **spot**, not per-strike option premiums — premiums are NOT price-verified, only strike/level plausibility.
- If Yahoo is unreachable, skip the live check gracefully (accept on internal checks only). Never block on it.

### P&L rules
- `computed_pnl = round((exit - entry) * lots * lotSize)` (sign-adjusted for sell/short side).
- **Prefer the trader's `stated_pnl`** if present, else computed.
- Flag a mismatch when they differ by more than `max(₹500, 10%)`, and call out explicitly when the **sign flips** (stated loss but computed profit, or vice versa).

### Edge-case behaviors (ALL required — these are the product)
1. **Missing data → a message, never a silent row.** Partial trade (e.g. instrument + strike but no entry/exit) → ask for exactly the missing required fields, log nothing. Logged trade missing optional fields (setup/conviction/plan-adherence) → append `ℹ️ Logged without: …` to the confirmation.
2. **Numbers must check out before logging** (validateTrade above). Failures HOLD the trade as `pending_trade`; replying **`confirm`** (or `yes` / `log it` / `accept`) logs it anyway.
3. **Not a trade** (market question, tips request, chit-chat) → the journal-only refusal message. No row, no advice, ever.
4. **Stated P&L sign flip** → flagged explicitly in the confirmation.
5. **Accidental duplicate** of the last logged row (same instrument/strike/side/lots/entry/exit signature) → held with a 🔁 prompt; `confirm` logs the repeat.
6. **Fractional lots** (`1.5 lots`) → rejected. **Absurd lots** (>500) → flagged for confirmation.
7. **Scratched trade** (entry == exit, ₹0 P&L) → held to confirm intent.
8. **Unsupported instrument** (non-index ticker, e.g. RELIANCE) → logged with P&L `—` plus a note there's no lot size on record; ask for the rupee P&L.
9. **`/help` and `/start`** → handled locally (no AI call) with usage + one example message.
10. All confirmations formatted with WhatsApp `*bold*`, ₹ amounts via en-IN formatting.

## Implementation Plan

### Step 1: Project Setup
- Initialize Next.js project with TypeScript, Tailwind, App Router
- Install dependencies: `@supabase/supabase-js`, `openai` (for OpenRouter compatibility)
- Create `.env.example` (see Environment Variables) and set up `.env.local`

### Step 2: Database Schema (Supabase via MCP)
Use the Supabase MCP server (configured in `.mcp.json` as HTTP type) to apply migrations directly. The MCP tool `apply_migration` runs DDL against the project.

```
MCP Tool: apply_migration
Name: create_bettertrader_schema
Query:
```
```sql
create table conversations (
  id uuid default gen_random_uuid() primary key,
  phone text unique not null,
  name text,
  email text,
  mode text not null default 'agent' check (mode in ('agent', 'human')),
  memory jsonb not null default '{}'::jsonb,          -- per-customer memory for personalization
  pending_trade jsonb,                                 -- held trade awaiting `confirm`
  last_user_msg_at timestamp with time zone,           -- for the 24h WhatsApp window check
  updated_at timestamp with time zone default now(),
  created_at timestamp with time zone default now()
);

create table messages (
  id uuid default gen_random_uuid() primary key,
  conversation_id uuid references conversations(id) on delete cascade not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  whatsapp_msg_id text unique,
  created_at timestamp with time zone default now()
);

create table trades (
  id uuid default gen_random_uuid() primary key,
  conversation_id uuid references conversations(id) on delete cascade not null,
  instrument text not null,
  strike numeric,
  option_type text check (option_type in ('CE', 'PE', 'FUT')),
  side text check (side in ('buy', 'sell')),
  lots numeric,
  entry numeric,
  exit numeric,
  stated_pnl numeric,
  computed_pnl numeric,
  final_pnl numeric,                                   -- stated preferred, else computed
  setup text,
  conviction int,
  plan_adherent boolean,
  notes text,
  signature text,                                      -- duplicate detection
  validated_against_market boolean default false,
  created_at timestamp with time zone default now()
);

create index idx_messages_conversation on messages(conversation_id);
create index idx_conversations_updated on conversations(updated_at desc);
create index idx_trades_conversation on trades(conversation_id, created_at desc);
```

> Use `list_tables` to verify after applying. The `mode` and `memory` columns are included from the start — no separate ALTER needed.

### Step 3: Engine Module (`lib/engine.ts`)
Implement the full Domain Logic section above as pure functions: `parseWithAI`, `validateTrade`, `computePnl`, `tradeSignature`, `buildConfirmation`, `requiredMissing`, `optionalMissing`, `looksLikeQuestion`, and the orchestrator `handleMessage(text, conversation)` that returns `{ reply, tradeToLog?, pendingTrade?, memoryPatch? }`. Also `fetchSpot(instrument)` for Yahoo, `fmtINR`, `istNow()` (Asia/Kolkata regardless of server TZ), `preMarketNudge()`, `postMarketNudge(dayStats)`, `journalSummary(trades)`.

### Step 4: Webhook API Route (`/api/webhook`)
- **GET handler**: verify webhook with Meta (check verify_token, return challenge)
- **POST handler**:
  1. Parse incoming message from Meta's webhook payload
  2. Ignore status updates (only process `messages`)
  3. De-dupe on `whatsapp_msg_id` (Meta retries)
  4. Find or create conversation by phone number; update `last_user_msg_at`
  5. Store user message in DB
  6. **Check `mode`**: if `human` → store only, do NOT auto-reply (human replies from dashboard). If `agent` → continue.
  7. If a `pending_trade` exists and the text is a confirm word → log it as a trade row, clear pending, reply confirmation
  8. Otherwise run `handleMessage()` → log trade / set pending / build reply
  9. Send reply via Meta Graph API, store as assistant message
  10. Return 200 within 5 seconds (kick heavy work to a non-blocking async path)

### Step 5: Send Message Utility (`lib/whatsapp.ts`)
```typescript
async function sendWhatsAppMessage(to: string, body: string) {
  const res = await fetch(
    `https://graph.facebook.com/v22.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { body },
      }),
    }
  );
  return res.json();
}
```

### Step 6: Cron Routes — Nudges & Weekly Scorecard
Create secret-protected routes (check `Authorization: Bearer ${CRON_SECRET}`) and wire them in `vercel.json`:

- **`GET /api/cron/premarket`** — 9:00 AM IST (`30 3 * * 1-5` UTC): pre-market journaling nudge with baseline market context (framed as *information, never a recommendation*). Send to every conversation whose `last_user_msg_at` is within 24h; skip (or use an approved utility template, if configured) otherwise.
- **`GET /api/cron/postmarket`** — 3:15 PM IST (`45 9 * * 1-5` UTC): post-close nudge including that trader's live day stats (net P&L, trade count, win rate) from `trades`.
- **`GET /api/cron/scorecard`** — Sunday 6 PM IST (`30 12 * * 0` UTC): per-trader weekly scorecard (trades, net P&L, win rate, best/worst setup, plan-adherence %, one coaching line generated via OpenRouter using the trader's `memory` + week's rows). Send on WhatsApp.

Google Meet invites for the weekly review (Google Calendar API, using `conversations.email`) are a stub in this build — create `lib/calendar.ts` with a TODO and a clean interface; do not block on Google OAuth setup.

### Step 7: Frontend Dashboard

#### Layout
- **Sidebar (left)**: list of all conversations sorted by latest message — contact name/phone, last message preview, timestamp, unread indicator for new messages in human mode, active conversation highlighted
- **Chat panel (center)**: full message history, WhatsApp dark-mode styling (user bubbles left, bot/human replies right), timestamps, role label ("AI" or "You")
- **Journal panel (right)**: terminal-style trade table for the selected trader — every `trades` row with live-recomputed **Net P&L / trade count / win rate** header stats

#### Chat Panel Features
- **Mode toggle (top)**: Agent ↔ Human per conversation; updates `conversations.mode` (green badge = Agent, orange = Human)
- **Message input (bottom)**, visible in BOTH modes: in Human mode the human replies (sent via Meta API, stored as role `assistant`); in Agent mode it's available for manual overrides
- Real-time updates via Supabase Realtime subscriptions on `messages` and `trades`

#### API Routes for Frontend
- `GET /api/conversations` — list conversations with last message
- `GET /api/conversations/[id]/messages` — messages for a conversation
- `GET /api/conversations/[id]/trades` — journal rows + stats for a conversation
- `PATCH /api/conversations/[id]` — update mode (agent/human)
- `POST /api/conversations/[id]/send` — manual message from dashboard (Meta API + store in DB)

### Step 8: Deployment & Webhook Setup
- Deploy to Vercel (or use `ngrok http 3000` for local testing)
- Set the webhook URL in Meta App > WhatsApp > Configuration, verify with the chosen verify token
- Subscribe to the "messages" event
- Confirm Vercel Cron entries fire (check function logs)

## Environment Variables (`.env.example`)
```
WHATSAPP_VERIFY_TOKEN=
WHATSAPP_ACCESS_TOKEN=          # permanent System User token
WHATSAPP_PHONE_NUMBER_ID=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=      # server-only, used by webhook & cron
OPENROUTER_API_KEY=             # required — all trade parsing goes through OpenRouter
OPENROUTER_MODEL=google/gemini-2.5-flash
CRON_SECRET=                    # any random string; cron routes reject requests without it (prevents strangers triggering nudges)
```

## Key Considerations
- Always return 200 to the Meta webhook quickly (within 5 seconds) to avoid retries
- Handle duplicate messages (Meta may retry) using `whatsapp_msg_id`
- All secrets stay server-side — OpenRouter and WhatsApp keys must never reach the browser
- Store conversation history for AI context (last N messages) and pass `memory` into parse/coaching prompts
- The agent NEVER gives trading advice — enforce the journal-only refusal in `handleMessage`, not in the AI prompt alone
- Business-initiated messages outside the 24h window need approved utility templates; the plain-text nudge path must check `last_user_msg_at` first
- Lot sizes and Yahoo symbols change — keep them as clearly-commented constants
- FINNIFTY's Yahoo symbol is less reliable than NIFTY/BANKNIFTY/SENSEX; degrade gracefully
- Test the webhook locally by POSTing Meta-shaped payloads with curl before touching a real number
- Finish with a successful `npm run build` and a short README covering setup, ngrok flow, and Meta webhook configuration
