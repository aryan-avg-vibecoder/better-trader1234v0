# Better Trader — Launch checklist (before buying the SIM)

State verified on 2026-07-10: code complete, all 6 test suites pass, deployed to Vercel
(`better-trader1234v0`), still on Meta's **test number** (+1 555-076-6096, ~5 allowlisted
recipients). Not done: business verification, WABA payment method, message templates,
`WHATSAPP_TEMPLATE_*` env vars, privacy/terms pages, signup opt-in checkbox.

The SIM is nearly the LAST step. Everything below can — and should — happen first, because
business verification (2–7 days) is the long pole, and templates/verification attach to your
**WABA**, not the phone number, so approvals carry over when the real number is added.

---

## Track 1 — Meta Business Manager (START TODAY — longest lead time)

- [ ] **Decide your legal entity.** Business verification needs registered-business documents.
      In India the cheapest fast path is a sole proprietorship with **Udyam registration + GST**
      (or use existing family business docs if the display name will match). Verification checks
      legal name, address, and that your **website is live and matches the brand**.
- [ ] **Submit Business Verification** (Business Manager → Security Centre). Takes 2–7 business
      days. Without it you're capped and display-name review can stall. Do this before anything else.
- [ ] **Add a payment method to the WABA** (Business Manager → Billing). Until this is done,
      template sends fail with error `141006` — the cron code already logs/alerts this but cannot
      work around it.
- [ ] **Confirm the access token is permanent.** It must be a **System User token** with
      `whatsapp_business_messaging` + `whatsapp_business_management` scopes, not the 24-hour
      API Setup token. Check its expiry in Business Manager → System Users.
- [ ] **Switch the Meta app to Live mode** (App Dashboard). Required to message non-allowlisted
      users once the real number is on.

## Track 2 — Message templates (create NOW — approval attaches to the WABA)

Create in WhatsApp Manager → Message templates; approval usually takes minutes–hours but can
be rejected, so leave iteration time. The code sends all of these **parameterless** — keep
bodies static, no `{{1}}` variables.

- [ ] `bt_otp` — category **Authentication**, language English, button type **Copy code**,
      code expiry **10 minutes** (must match `OTP_TTL_MS`). Without this, public signup OTPs
      are silently impossible — new users have never messaged the bot, so free-form text is
      blocked by Meta.
- [ ] `bt_premarket_nudge` — **Utility**: "Market opens soon. Open your Better Trader journal
      and text your plan for the day before the bell."
- [ ] `bt_postmarket_nudge` — **Utility**: "Market's closed. Reply here with today's trades
      (or 'no trades today') to keep your journal complete."
- [ ] `bt_weekly_scorecard` — **Utility**: "Your Better Trader weekly scorecard is ready.
      Reply 'hi' and I'll send it over."
- [ ] Once approved, set in Vercel: `WHATSAPP_TEMPLATE_OTP`, `WHATSAPP_TEMPLATE_PREMARKET`,
      `WHATSAPP_TEMPLATE_POSTMARKET`, `WHATSAPP_TEMPLATE_SCORECARD`, `WHATSAPP_TEMPLATE_LANG=en`.

## Track 3 — Website compliance gaps (found in this review — blocks Meta review quality)

- [ ] **Add `/privacy` and `/terms` pages.** None exist today. Meta's business-verification and
      display-name reviewers look at the website; you're also collecting phone numbers + passwords,
      so a privacy policy is required independent of Meta. Link both in the site footer.
- [ ] **Add an explicit WhatsApp opt-in checkbox to `/signup`** ("I agree to receive WhatsApp
      messages from Better Trader — journal confirmations, daily nudges, weekly scorecards").
      Meta requires documented opt-in for business-initiated messages; store the consent
      timestamp in `memory.account`.
- [ ] Keep the "journal, not advice" SEBI-style disclaimer prominent on the landing page —
      it's your policy-compliance argument for a finance-adjacent bot.

## Track 4 — Infra verification (all doable now, no number needed)

- [ ] **Supabase migrations:** confirm ALL FIVE are applied — `0001` … `0005`. The README only
      documents 1–3; `0004_security_ratelimit.sql` and `0005_phone_verification.sql` are newer
      and the OTP signup flow depends on 0005.
- [ ] **Vercel env vars mirror `.env.local`:** `WHATSAPP_*`, `SUPABASE_*`, `ANTHROPIC_API_KEY`,
      `META_APP_SECRET`, `CRON_SECRET`, `ADMIN_PASSWORD`, `ALERT_PHONE`. Also set an explicit
      `AUTH_SECRET` (currently session signing silently falls back to `META_APP_SECRET`).
- [ ] **Webhook on production:** Callback URL = `https://<prod-domain>/api/webhook` (not ngrok),
      verify token matches, **messages** field subscribed, signature check passing
      (`META_APP_SECRET`).
- [ ] **Crons firing:** Vercel → Project → Cron Jobs → logs. Check all three ran at least once
      and returned 200 (premarket Mon–Fri 9:00 IST, postmarket 15:15 IST, scorecard Sun 18:00 IST).
- [ ] **Re-verify hard-coded lot sizes** in `lib/engine.ts` against the current NSE circular —
      NSE revises these periodically and wrong lot sizes corrupt every P&L in the journal.
- [ ] **Rotate `ADMIN_PASSWORD`** to something long/random before public launch; it guards the
      admin dashboard which shows every user's conversation.
- [ ] `npm run build` clean (tests already pass — re-run after the signup-checkbox change).

## Track 5 — Full dry run on the TEST number (before spending on the SIM)

- [ ] End-to-end with an allowlisted number: signup → OTP → welcome → text a trade →
      confirmation → correction/undo → "journal" command → image/media message.
- [ ] Trigger each cron manually with `Authorization: Bearer $CRON_SECRET` and check the JSON
      (`skippedNoWindow` counts will show template gaps until Track 2 is done).
- [ ] Verify admin dashboard realtime, customer `/dashboard` analytics, CSV export, and that
      `ALERT_PHONE` gets failure/new-signup pings.
- [ ] Treat the ~5 allowlisted testers as your pilot cohort — collect parsing failures now;
      each parser fix pre-launch is 10 support messages saved post-launch.

## Track 6 — The number itself (LAST — do only after Tracks 1–5)

Requirements: must receive one SMS/voice OTP at registration; must have **never had a WhatsApp
account** (or delete it first); dedicated to the business. Practical guidance for India:

- [ ] Prefer a **real prepaid/postpaid SIM** over VoIP/virtual numbers — many VoIP numbers are
      rejected or fail OTP delivery. Buy it in a name/entity you control long-term.
- [ ] **Never install consumer WhatsApp on it.** Keep the SIM active (recharge it) — you'll need
      it again for re-verification and 2FA resets.
- [ ] Add the number in WhatsApp Manager → verify via OTP → set the **two-step verification PIN**
      (store it in a password manager) → submit **display name** ("Better Trader", matching the
      website) for review.
- [ ] Update in Vercel: `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BOT_NUMBER` → redeploy →
      re-verify webhook → repeat the Track 5 dry run with a NON-allowlisted number (the real test).
- [ ] Know the limits: a fresh number starts at **250 business-initiated conversations/24h**
      (fine for beta) and scales up automatically with quality rating. User-initiated replies
      (the 24h window) are unlimited.

## Post-launch backlog (known, deliberately deferred)

- `lib/calendar.ts` Google Meet weekly-review invite — stub, needs Google OAuth.
- FINNIFTY spot via Yahoo is flaky (already degrades gracefully).
- Webhook processes synchronously — fine at beta scale, queue later.
- Scorecard content-over-template (variable-rich template or fetch command).

## Suggested order this week

1. Today: submit business verification + add WABA payment method + create all 4 templates.
2. While waiting: privacy/terms pages, opt-in checkbox, verify migrations 0004/0005, mirror
   Vercel env vars, set AUTH_SECRET, rotate admin password, verify lot sizes.
3. Dry run on test number; fix whatever breaks.
4. Verification approved + templates approved → buy the SIM → register → display name → flip
   the two env vars → final dry run → open signups.
