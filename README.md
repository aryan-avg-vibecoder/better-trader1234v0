# Better Trader · Journal Coach

A WhatsApp trading-journal agent for Indian options/futures traders. A trader texts a trade in plain
language → it's parsed, sanity-checked against the live market, logged to Supabase, and confirmed back
on WhatsApp. Pre-market and post-market nudges and weekly scorecards go out on a schedule, and a
dashboard shows every trader's conversation and journal in real time.

**This is a journal, not a tips bot.** It never gives buy/sell calls, price targets, or market views —
see `lib/engine.ts` for where that's enforced in code.

## Stack

- Next.js 16 (App Router, TypeScript), Tailwind CSS
- Supabase (Postgres + Realtime)
- OpenRouter (`google/gemini-2.5-flash`) for trade parsing, via the OpenAI SDK
- Yahoo Finance (unauthenticated chart endpoint) for live index levels
- Meta WhatsApp Cloud API (direct, no Twilio/BSP)
- Vercel Cron for the scheduled nudges/scorecard

## Project layout

```
lib/engine.ts               all domain logic — parsing, validation, P&L, confirmations, nudges (single source of truth)
lib/whatsapp.ts              Meta Graph API send helper
lib/supabase.ts               browser (anon) + server (service-role) Supabase clients
lib/calendar.ts                 stub for the weekly-review Google Meet invite (not implemented — see TODO)
lib/istDates.ts                  IST day/week boundary helpers for the cron routes
lib/cronAuth.ts                   shared CRON_SECRET check
app/api/webhook/                   Meta webhook (GET verify, POST receive)
app/api/cron/                       premarket / postmarket / scorecard routes
app/api/conversations/               dashboard REST API
app/                                   dashboard UI (Sidebar, ChatPanel, JournalPanel)
supabase/migrations/                    SQL schema (see below — apply manually)
```

## 1. Install

```bash
npm install
cp .env.example .env.local
```

Fill in `.env.local`:

| Variable | Where to get it |
|---|---|
| `WHATSAPP_VERIFY_TOKEN` | any string you choose — used in step 4 |
| `WHATSAPP_ACCESS_TOKEN` | Meta App → WhatsApp → API Setup → a **permanent** System User token (not the 24h temporary one) |
| `WHATSAPP_PHONE_NUMBER_ID` | Meta App → WhatsApp → API Setup |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase project → Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase project → Settings → API (server-only — never expose to the browser) |
| `OPENROUTER_API_KEY` | https://openrouter.ai — keys page |
| `CRON_SECRET` | any random string, e.g. `openssl rand -hex 32` |
| `CLAUDE_DAILY_BUDGET_USD` | optional, default `1` — Claude spend per IST day; `ALERT_PHONE` gets a WhatsApp ping at 50% and 100% |
| `CLAUDE_INPUT_USD_PER_MTOK`, `CLAUDE_OUTPUT_USD_PER_MTOK` | optional, default `1` / `5` (claude-haiku-4-5 pricing) — override if `ANTHROPIC_MODEL` changes |

## 2. Database

No Supabase MCP server was configured in this environment, so the schema wasn't applied automatically.
Run the files in `supabase/migrations/` **in order** (`0001_init.sql`, `0002_drop_anon_read.sql`,
`0003_phase2_reliability.sql` — the last one adds the message-processing ledger, the per-conversation
lease, and the Claude usage ledger; without it the webhook logs loud errors and falls back to
unserialized processing). Either paste them into the Supabase SQL editor, or with the CLI:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

This creates `conversations`, `messages`, `trades`, enables Realtime on all three, and turns on RLS with
a read-only policy for the `anon` key (the dashboard's browser client uses `anon` for Realtime
subscriptions; every write goes through a server route using the service-role key, which bypasses RLS).

## 3. Run locally + expose via ngrok

```bash
npm run dev        # localhost:3000
ngrok http 3000     # in a second terminal
```

Take the `https://xxxx.ngrok-free.app` URL from ngrok — you'll need it for the webhook.

## 4. Configure the Meta webhook

In your Meta App → WhatsApp → Configuration:

- **Callback URL**: `https://xxxx.ngrok-free.app/api/webhook`
- **Verify token**: whatever you set as `WHATSAPP_VERIFY_TOKEN`
- Click **Verify and save** (this triggers the `GET` handler)
- Subscribe to the **messages** webhook field

Test the webhook locally before touching a real number:

```bash
curl -X POST http://localhost:3000/api/webhook \
  -H "Content-Type: application/json" \
  -d '{
    "object": "whatsapp_business_account",
    "entry": [{
      "changes": [{
        "value": {
          "messages": [{
            "from": "919876543210",
            "type": "text",
            "text": { "body": "sold 2 lots BANKNIFTY 48000 CE at 210, covered at 150, lost 13k" },
            "timestamp": "1234567890",
            "id": "wamid.test1"
          }],
          "contacts": [{ "profile": { "name": "Test Trader" }, "wa_id": "919876543210" }]
        }
      }]
    }]
  }'
```

Check the `conversations`/`messages`/`trades` tables in Supabase, and the dashboard at `localhost:3000`.

## 5. Deploy

```bash
vercel deploy
```

Set the same env vars in the Vercel project settings, then re-point the Meta webhook Callback URL at the
production domain. `vercel.json` already declares the three cron schedules (all IST, expressed in UTC):

- `30 3 * * 1-5` → 9:00 AM IST pre-market nudge
- `45 9 * * 1-5` → 3:15 PM IST post-market nudge
- `30 12 * * 0` → Sunday 6:00 PM IST weekly scorecard

Vercel automatically sends `Authorization: Bearer $CRON_SECRET` on cron-triggered requests, which is what
`lib/cronAuth.ts` checks for. Confirm they're firing under Vercel → Project → Cron Jobs → logs.

## 6. Nudge templates — reaching users OUTSIDE the 24h window

Free-form text only delivers within 24h of the user's last message. The cron routes now attempt an
**approved template message** for everyone else — but only once you finish the Meta-side process:

1. **Fix the WABA payment method** (Business Manager → Billing). Until then template sends fail with
   error `141006` — the code logs the failure and alerts you, it can't work around it.
2. **Create + submit templates** in WhatsApp Manager → Message templates (category *Utility*, language
   English). Suggested static bodies (no `{{1}}` variables — the code sends them parameterless):
   - `bt_premarket_nudge` — "Market opens soon. Open your Better Trader journal and text your plan for
     the day before the bell."
   - `bt_postmarket_nudge` — "Market's closed. Reply here with today's trades (or 'no trades today') to
     keep your journal complete."
   - `bt_weekly_scorecard` — "Your Better Trader weekly scorecard is ready. Reply 'hi' and I'll send it
     over."
3. **Set the env vars** (Vercel → Settings → Environment Variables) once approved:
   `WHATSAPP_TEMPLATE_PREMARKET`, `WHATSAPP_TEMPLATE_POSTMARKET`, `WHATSAPP_TEMPLATE_SCORECARD`
   (exact template names), optional `WHATSAPP_TEMPLATE_LANG` (default `en`).
4. **Signup OTP template (required for public signups):** new signups have never messaged the
   bot, so the verification code CANNOT go out as free-form text — Meta rejects it. Create a
   template in WhatsApp Manager → Message templates → category **Authentication**, name
   `bt_otp`, language English, button type **Copy code**, code expiry **10 minutes** (matches
   `OTP_TTL_MS`). Once approved, set `WHATSAPP_TEMPLATE_OTP=bt_otp` in Vercel and redeploy —
   the signup route then sends the code via the template (`sendWhatsAppAuthCode`). While the
   var is unset it falls back to free-form text (works only for allow-listed numbers inside
   an open 24h window, i.e. dev testing).
5. **Real number:** the project currently sends from Meta's shared **test number**
   (`+1 555-076-6096`) which only delivers to ~5 allow-listed recipients. Public signups need
   a real number registered in WhatsApp Manager (and the display-name review that comes with
   it). After switching, update `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_BOT_NUMBER`.

Unset vars = those users are counted in `skippedNoWindow` in the cron JSON and a warning is logged, so
the gap is visible instead of silent. The scorecard template is a *re-engagement ping* — the trader's
reply reopens the 24h window (the scorecard itself needs a variable-rich template or a fetch command,
later).

**Delivery alerting:** set `ALERT_PHONE` (your own WhatsApp number, digits with country code) and any
reply/nudge that still fails after the built-in retries pings you on WhatsApp. Failed webhook replies
are also remembered and automatically prepended to the bot's next reply to that user ("📬 Catching you
up…"), so a dropped confirmation is never lost.

## Notes / known gaps

- **Lot sizes and Yahoo symbols** (`lib/engine.ts`) are hard-coded and NSE revises lot sizes periodically —
  re-verify against the current circular before relying on this for real trading decisions.
- **FINNIFTY** on Yahoo is less reliable than the other indices; `fetchSpot` degrades gracefully (returns
  `null`, market-band validation is skipped) rather than blocking a trade.
- **Google Meet invites** for the weekly review (`lib/calendar.ts`) are a stub — the interface exists but
  Google OAuth isn't wired up.
- **Business-initiated nudges** outside the 24h window need the template setup in §6 — until the WABA
  payment method + template approvals are done, those sends are counted and logged as skipped.
- The webhook processes messages synchronously within the request (no queue); Meta's `whatsapp_msg_id`
  uniqueness constraint makes retries safe if a request ever runs long.

## Build

```bash
npm run build
```

## 7. Customer website (added 2026-07-06)

Public site + customer accounts, built with shadcn/ui (radix-nova, Tailwind v4), dark
emerald theme (dark-only; tokens in `app/globals.css` `:root`). Design source: `btphoto/`.

- `/` — marketing landing + pricing (₹0 free beta live; ₹499 Pro / ₹999 Elite "coming soon").
- `/signup`, `/login` — customer auth (name, email, +91 WhatsApp number, broker, password).
- `/welcome` — post-signup: bot-registration status, free-now messaging.
- `/dashboard` — the customer's own journal: stat cards, equity curve (recharts), P&L by
  setup, discipline streak, daily/weekly journal tabs, weekly baseline report with
  deterministic coach notes, CSV export. Polls every 15s so bot-logged trades appear live.
- **Admin dashboard moved `/` → `/admin`** (same Basic Auth; `proxy.ts` matcher now covers
  only `/admin` and `/api/conversations*`).

**Accounts have no `users` table** (no schema change needed): the account lives on the
customer's `conversations` row in `memory.account` `{passwordHash (scrypt), broker, plan,
signedUpAt, welcomeSend}` — one phone = one account = one bot conversation. Sessions are
HMAC-signed `bt_session` cookies (`lib/auth.ts`; secret = `AUTH_SECRET` →
`META_APP_SECRET` → service-role key fallback). Signup immediately (at that IST moment)
sends the WhatsApp welcome via `sendWhatsAppMessage` (best-effort: on the test WABA,
non-allowlisted numbers get Meta error 131030 and the UI shows "bot will text you soon")
and a `sendAdminAlert` new-signup ping to `ALERT_PHONE`.

New API routes: `POST /api/auth/signup|login|logout`, `GET /api/me`, `GET /api/me/journal`
(analytics in `lib/journal.ts`, IST day/week grouping — tested in `tests/journal.test.mjs`).
