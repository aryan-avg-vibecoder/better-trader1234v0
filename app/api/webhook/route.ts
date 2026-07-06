import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabase";
import {
  handleMessage,
  isJournalCommand,
  setClaudeUsageSink,
  HISTORY_LIMIT,
  type ChatTurn,
  type ConversationContext,
  type EngineResult,
  type LastTradeRef,
  type LoggedTradeRow,
  type OpenTradeRef,
  type PendingTradeState,
} from "@/lib/engine";
import { describeMedia, mediaInfoFromStored } from "@/lib/media";
import { sendWhatsAppMessage, sendAdminAlert } from "@/lib/whatsapp";
import { verifyMetaSignature } from "@/lib/metaSignature";
import { recordClaudeUsage } from "@/lib/usage";

export const dynamic = "force-dynamic";
// Claude's worst case (10s timeout × 3 attempts) plus a Yahoo check must fit
// INSIDE the function budget — with the default budget the platform killed
// long parses mid-flight, and the msg-id dedupe then swallowed Meta's retry.
export const maxDuration = 60;

// Every Anthropic call made by the engine lands in the claude_usage ledger
// (credit monitoring + budget alerts). Fire-and-forget by design.
setClaudeUsageSink((u) => {
  void recordClaudeUsage(supabaseAdmin(), u);
});

// Abuse guard: cap how fast one phone can make the bot think. Rate-limited
// messages are still stored (they're part of the journal-of-record) but not
// parsed or replied to.
const RATE_LIMIT_PER_MINUTE = 8;
const RATE_LIMIT_PER_HOUR = 60;

// How long one invocation may exclusively process a conversation. Longer
// than maxDuration so a killed function's lease always expires; short enough
// that a crash stalls a chatty user for seconds, not minutes.
const LEASE_TTL_SECONDS = 90;
const MAX_DRAIN_CYCLES = 5;

interface MetaMessage {
  from: string;
  type: string;
  text?: { body: string };
  // Media payloads — only the caption matters to us (media download needs a
  // separate Graph call; screenshot/voice parsing is a later phase).
  image?: { caption?: string };
  video?: { caption?: string };
  document?: { caption?: string; filename?: string };
  audio?: { voice?: boolean };
  timestamp: string;
  id: string;
}

interface MetaStatus {
  id: string;
  status: string; // sent | delivered | read | failed
  recipient_id?: string;
  errors?: unknown[];
}

interface MetaWebhookPayload {
  object?: string;
  entry?: Array<{
    changes?: Array<{
      value?: {
        messages?: MetaMessage[];
        statuses?: MetaStatus[];
        contacts?: Array<{ profile?: { name?: string }; wa_id: string }>;
      };
    }>;
  }>;
}

interface ConversationRow {
  id: string;
  phone: string;
  name: string | null;
  mode: "agent" | "human";
  memory: Record<string, unknown>;
  pending_trade: PendingTradeState | null;
}

interface StoredMessage {
  id: string;
  content: string;
  created_at: string;
}

// Meta's webhook handshake — must echo hub.challenge back when the verify
// token matches what's configured in the Meta App dashboard.
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    return new NextResponse(challenge ?? "", { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(req: NextRequest) {
  // Signature check runs over the RAW body, before any parsing.
  const rawBody = await req.text();
  const signature = verifyMetaSignature(
    rawBody,
    req.headers.get("x-hub-signature-256"),
    process.env.META_APP_SECRET
  );
  if (signature === "invalid") {
    // Not from Meta — reject before it can poison a journal or burn credits.
    console.error("webhook: X-Hub-Signature-256 check FAILED — request rejected");
    return new NextResponse("invalid signature", { status: 401 });
  }
  if (signature === "unconfigured") {
    console.error(
      "webhook: META_APP_SECRET is not set — accepting UNVERIFIED webhooks. " +
        "Set it (Meta App Dashboard → Settings → Basic → App Secret) before launch."
    );
  }

  let payload: MetaWebhookPayload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: true });
  }

  if (payload.object !== "whatsapp_business_account") {
    return NextResponse.json({ ok: true });
  }

  // Wrapped end-to-end: any uncaught failure here (bad env config, a
  // Supabase outage, etc) must still resolve to a 200, or Meta interprets it
  // as a delivery failure and retries the same batch aggressively.
  try {
    const supabase = supabaseAdmin();

    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;

        // Delivery receipts for OUR sends — a `failed` status means the user
        // never got the reply even though the Graph call succeeded.
        if (value?.statuses?.length) {
          try {
            await handleFailedStatuses(supabase, value.statuses);
          } catch (err) {
            console.error("webhook: failed to process status callbacks", err);
          }
        }

        const messages = value?.messages;
        if (!messages || messages.length === 0) continue;

        for (const msg of messages) {
          // Reactions (👍 on a message) don't open a service window and don't
          // deserve a lecture — skip them entirely. Empty text is ignorable.
          if (msg.type === "reaction") continue;
          if (msg.type === "text" && !msg.text?.body) continue;
          try {
            await handleInbound(supabase, msg, value?.contacts?.[0]?.profile?.name ?? null);
          } catch (err) {
            // Never let one bad message take down the whole webhook batch.
            console.error("webhook: failed to process message", msg.id, err);
          }
        }
      }
    }
  } catch (err) {
    console.error("webhook: unhandled error", err);
  }

  // Always 200 quickly — Meta retries aggressively on non-2xx / timeout.
  return NextResponse.json({ ok: true });
}

async function findOrCreateConversation(
  supabase: SupabaseClient,
  phone: string,
  name: string | null
): Promise<ConversationRow> {
  const { data: existing } = await supabase
    .from("conversations")
    .select("id, phone, name, mode, memory, pending_trade")
    .eq("phone", phone)
    .maybeSingle();

  if (existing) {
    if (name && !existing.name) {
      await supabase.from("conversations").update({ name }).eq("id", existing.id);
      existing.name = name;
    }
    return existing as ConversationRow;
  }

  const { data: created, error } = await supabase
    .from("conversations")
    .insert({ phone, name })
    .select("id, phone, name, mode, memory, pending_trade")
    .single();
  if (error) {
    // 23505: two first messages raced and the other invocation created the
    // conversation between our select and insert — use theirs.
    if ((error as { code?: string }).code === "23505") {
      const { data: raced } = await supabase
        .from("conversations")
        .select("id, phone, name, mode, memory, pending_trade")
        .eq("phone", phone)
        .single();
      if (raced) return raced as ConversationRow;
    }
    throw error;
  }
  return created as ConversationRow;
}

// ---------------------------------------------------------------------------
// Inbound: store first, then drain. Storing and processing are decoupled so
// (a) a crash mid-processing leaves the message with processed_at NULL and it
// gets picked up on Meta's retry or the user's next message — never lost —
// and (b) concurrent invocations for one phone serialize behind a lease
// instead of clobbering each other's memory/pending_trade writes.
// ---------------------------------------------------------------------------

async function handleInbound(supabase: SupabaseClient, msg: MetaMessage, name: string | null) {
  const phone = msg.from;
  const media = describeMedia(msg.type, msg.image?.caption ?? msg.video?.caption ?? msg.document?.caption);
  const body = msg.text?.body ?? media?.caption ?? "";
  const conversation = await findOrCreateConversation(supabase, phone, name);

  const { data: inserted, error: insertErr } = await supabase
    .from("messages")
    .insert({
      conversation_id: conversation.id,
      role: "user",
      content: media ? media.storedContent : body,
      whatsapp_msg_id: msg.id,
      // Human mode: a person answers from the dashboard — the drain loop must
      // never come back later and auto-reply to these.
      processed_at: conversation.mode === "human" ? new Date().toISOString() : null,
    })
    .select("id, content, created_at")
    .single();

  let stored = inserted as StoredMessage | null;
  if (insertErr) {
    if ((insertErr as { code?: string }).code !== "23505") throw insertErr;
    // Meta re-delivered a message we already stored. If it was fully handled,
    // ignore the retry; if a crash left it unprocessed, this retry is exactly
    // the second chance the drain needs — fall through with the stored row.
    const { data: existing } = await supabase
      .from("messages")
      .select("id, content, created_at, processed_at")
      .eq("whatsapp_msg_id", msg.id)
      .maybeSingle();
    if (!existing || existing.processed_at) return;
    console.warn(`webhook: Meta retried unprocessed message ${msg.id} — recovering it`);
    stored = existing as StoredMessage;
  } else {
    await supabase
      .from("conversations")
      .update({ last_user_msg_at: new Date().toISOString() })
      .eq("id", conversation.id);
  }

  if (conversation.mode === "human") return;

  await drainConversation(supabase, conversation, stored);
}

// The lease holder drains ALL unprocessed messages in order; invocations
// that lose the lease just leave — the holder will reach their message. The
// post-release re-check closes the race where a message lands after the
// holder's last look but its own invocation already lost the acquire.
async function drainConversation(
  supabase: SupabaseClient,
  conversation: ConversationRow,
  fallbackMsg: StoredMessage | null
) {
  for (let cycle = 0; cycle < MAX_DRAIN_CYCLES; cycle++) {
    const { data: acquired, error: leaseErr } = await supabase.rpc("acquire_conversation_lease", {
      conv_id: conversation.id,
      ttl_seconds: LEASE_TTL_SECONDS,
    });
    if (leaseErr) {
      // Migration 0003 not applied (or RPC broken) — degrade to the old
      // unserialized behavior rather than going silent, and say so LOUDLY.
      console.error(
        "webhook: acquire_conversation_lease RPC failed — processing WITHOUT serialization. " +
          "Apply supabase/migrations/0003_phase2_reliability.sql.",
        leaseErr.message
      );
      if (fallbackMsg) await processAndMark(supabase, conversation.id, fallbackMsg);
      return;
    }
    if (!acquired) return; // another invocation is draining; it'll take ours too

    try {
      for (;;) {
        const { data: pending, error } = await supabase
          .from("messages")
          .select("id, content, created_at")
          .eq("conversation_id", conversation.id)
          .eq("role", "user")
          .is("processed_at", null)
          .order("created_at", { ascending: true })
          .limit(10);
        if (error) {
          console.error("webhook: fetching unprocessed messages failed", error.message);
          break;
        }
        if (!pending?.length) break;
        for (const m of pending) {
          await processAndMark(supabase, conversation.id, m as StoredMessage);
        }
      }
    } finally {
      const { error: releaseErr } = await supabase.rpc("release_conversation_lease", {
        conv_id: conversation.id,
      });
      if (releaseErr) {
        // Not fatal: the lease self-heals via its TTL.
        console.error("webhook: release_conversation_lease failed", releaseErr.message);
      }
    }

    const { count } = await supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", conversation.id)
      .eq("role", "user")
      .is("processed_at", null);
    if (!count) return;
    // A message raced in while we held the lease — loop and re-acquire.
  }
  console.error(`webhook: drain gave up after ${MAX_DRAIN_CYCLES} cycles for conversation ${conversation.id}`);
}

async function markProcessed(supabase: SupabaseClient, messageId: string) {
  const { error } = await supabase
    .from("messages")
    .update({ processed_at: new Date().toISOString() })
    .eq("id", messageId);
  if (error) console.error("webhook: failed to mark message processed", messageId, error.message);
}

async function processAndMark(supabase: SupabaseClient, conversationId: string, msg: StoredMessage) {
  // Fresh conversation state per message — the previous drained message may
  // have just changed memory / pending_trade.
  const { data: convo, error } = await supabase
    .from("conversations")
    .select("id, phone, name, mode, memory, pending_trade")
    .eq("id", conversationId)
    .single();
  if (error || !convo) {
    // Leave the message unprocessed (a later drain retries) but abort this
    // drain — re-looping on the same failing fetch would spin forever.
    throw new Error(`conversation fetch failed: ${error?.message ?? "not found"}`);
  }
  const conversation = convo as ConversationRow;
  if (conversation.mode === "human") {
    await markProcessed(supabase, msg.id);
    return;
  }

  try {
    await processStoredMessage(supabase, conversation, msg);
  } catch (err) {
    console.error("webhook: engine failed on message", msg.id, err);
    // A poison message must not wedge the queue — mark it, tell the trader
    // honestly (never silence), and page the founder.
    await markProcessed(supabase, msg.id);
    const note = "⚠️ Hit a snag processing that message — it was NOT logged. Please resend it in a minute.";
    const send = await sendWhatsAppMessage(conversation.phone, note);
    await supabase.from("messages").insert({
      conversation_id: conversation.id,
      role: "assistant",
      content: send.ok ? note : `[NOT DELIVERED] ${note}`,
      whatsapp_msg_id: send.messageId ?? null,
    });
    await sendAdminAlert(
      `⚠️ Better Trader: engine crashed on a message from ${conversation.phone} — they were asked to resend. Check the logs.`
    );
  }
}

// Last N messages BEFORE the one being processed (oldest first) — the engine
// feeds these to the parser so follow-ups resolve against what was just asked.
async function fetchRecentHistory(
  supabase: SupabaseClient,
  conversationId: string,
  before: string
): Promise<ChatTurn[]> {
  const { data } = await supabase
    .from("messages")
    .select("role, content")
    .eq("conversation_id", conversationId)
    .in("role", ["user", "assistant"])
    .lt("created_at", before)
    .order("created_at", { ascending: false })
    .limit(HISTORY_LIMIT);
  return ((data ?? []) as ChatTurn[]).reverse();
}

async function userMessagesSince(
  supabase: SupabaseClient,
  conversationId: string,
  windowMs: number
): Promise<number> {
  const { count } = await supabase
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("conversation_id", conversationId)
    .eq("role", "user")
    .gte("created_at", new Date(Date.now() - windowMs).toISOString());
  return count ?? 0;
}

const TRADE_COLUMNS =
  "id, instrument, strike, option_type, side, lots, entry, exit, stated_pnl, computed_pnl, final_pnl, setup, conviction, plan_adherent, notes, signature, validated_against_market";

// The last ~10 logged trades, newest first — row 0 powers the duplicate
// guard and default corrections/undo; the rest let "the 24500 CE exit was
// 250" or "undo the banknifty trade" reach beyond the very last row.
async function fetchEditableTrades(
  supabase: SupabaseClient,
  conversationId: string
): Promise<Array<{ id: string; row: LoggedTradeRow }>> {
  const { data } = await supabase
    .from("trades")
    .select(TRADE_COLUMNS)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(10);
  return ((data ?? []) as Array<{ id: string } & LoggedTradeRow>).map(({ id, ...row }) => ({ id, row }));
}

// Open positions (entry logged, exit still null) — "sold those at 146"
// resolves against these, newest first.
async function fetchOpenTrades(supabase: SupabaseClient, conversationId: string): Promise<OpenTradeRef[]> {
  const { data } = await supabase
    .from("trades")
    .select(TRADE_COLUMNS)
    .eq("conversation_id", conversationId)
    .is("exit", null)
    .not("entry", "is", null)
    .order("created_at", { ascending: false })
    .limit(5);
  return ((data ?? []) as Array<{ id: string } & LoggedTradeRow>).map(({ id, ...row }) => ({ id, row }));
}

// The whole journal (ascending, timestamped) for the `journal` command.
async function fetchJournalTrades(supabase: SupabaseClient, conversationId: string) {
  const { data } = await supabase
    .from("trades")
    .select(`${TRADE_COLUMNS}, created_at`)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(500);
  return (data ?? []) as Array<LoggedTradeRow & { created_at: string }>;
}

const SAVE_FAILED_REPLY =
  "⚠️ Couldn't save that to your journal just now — *nothing was logged*. Please resend it in a minute.";

async function processStoredMessage(
  supabase: SupabaseClient,
  conversation: ConversationRow,
  msg: StoredMessage
) {
  const phone = conversation.phone;

  // Rate limiting — the stored message is included in the counts.
  const perMinute = await userMessagesSince(supabase, conversation.id, 60_000);
  if (perMinute > RATE_LIMIT_PER_MINUTE) {
    console.warn(`webhook: rate limit — ${phone} sent ${perMinute} messages in a minute, skipping`);
    await markProcessed(supabase, msg.id);
    if (perMinute === RATE_LIMIT_PER_MINUTE + 1) {
      // Tell them once, then go quiet until the window clears.
      const note = "Whoa — that's faster than I can journal 🙏 Give me a minute, then resend the last one.";
      const send = await sendWhatsAppMessage(phone, note);
      await supabase.from("messages").insert({
        conversation_id: conversation.id,
        role: "assistant",
        content: send.ok ? note : `[NOT DELIVERED] ${note}`,
        whatsapp_msg_id: send.messageId ?? null,
      });
    }
    return;
  }
  const perHour = await userMessagesSince(supabase, conversation.id, 3_600_000);
  if (perHour > RATE_LIMIT_PER_HOUR) {
    console.warn(`webhook: rate limit — ${phone} sent ${perHour} messages in an hour, skipping`);
    await markProcessed(supabase, msg.id);
    return;
  }

  // The drain works off the stored row, so media messages are reconstructed
  // from their stored "[📷 image] caption" form — same handling either way.
  const media = mediaInfoFromStored(msg.content);
  const body = media ? media.caption ?? "" : msg.content;

  let result: EngineResult;
  if (media && !media.caption) {
    // Nothing to parse — reply honestly and keep the journal-of-record intact.
    result = { reply: media.reply };
  } else {
    const [editableTrades, openTrades, recentTrades, history] = await Promise.all([
      fetchEditableTrades(supabase, conversation.id),
      fetchOpenTrades(supabase, conversation.id),
      // The full journal is only pulled for `journal`/`stats` commands.
      isJournalCommand(body) ? fetchJournalTrades(supabase, conversation.id) : Promise.resolve(undefined),
      fetchRecentHistory(supabase, conversation.id, msg.created_at),
    ]);
    const first = editableTrades[0];
    const lastTrade: LastTradeRef | null = first
      ? { id: first.id, signature: first.row.signature, row: first.row }
      : null;
    const ctx: ConversationContext = {
      memory: conversation.memory ?? {},
      pendingTrade: conversation.pending_trade ?? null,
      lastTrade,
      name: conversation.name,
      history,
      openTrades,
      recentTrades,
      editableTrades,
    };
    result = await handleMessage(body, ctx);
    if (media?.captionPrefix) result.reply = media.captionPrefix + result.reply;
  }

  // Journal writes are the product — a failed write must NEVER be reported
  // as "Logged ✅". On any failure the reply is replaced with the honest
  // version, state patches are skipped (so a held/partial trade isn't
  // cleared for a save that never happened), and the founder is paged.
  let dbFailed = false;
  const failDb = async (what: string, errMsg: string) => {
    dbFailed = true;
    console.error(`webhook: ${what} FAILED for ${phone} — telling the user nothing was saved`, errMsg);
    await sendAdminAlert(`⚠️ Better Trader: Supabase ${what} failed for ${phone} (${errMsg.slice(0, 120)}). User was told to resend.`);
  };

  const tradesToInsert = result.tradesToLog ?? (result.tradeToLog ? [result.tradeToLog] : []);
  if (tradesToInsert.length) {
    const { error } = await supabase
      .from("trades")
      .insert(tradesToInsert.map((row) => ({ conversation_id: conversation.id, ...row })));
    if (error) await failDb("trade insert", error.message);
  }
  if (!dbFailed && result.tradeToUpdate) {
    const { error } = await supabase.from("trades").update(result.tradeToUpdate.row).eq("id", result.tradeToUpdate.id);
    if (error) await failDb("trade update", error.message);
  }
  if (!dbFailed && result.tradeToDelete) {
    const { error } = await supabase.from("trades").delete().eq("id", result.tradeToDelete.id);
    if (error) await failDb("trade delete", error.message);
  }

  // If the previous reply never reached them, prepend it now — their new
  // inbound message proves the 24h window is open again. The header is added
  // only at send time; `combinedBody` stays undecorated so repeated failures
  // accumulate replies without nesting headers.
  const memoryBefore = (conversation.memory ?? {}) as Record<string, unknown>;
  const undelivered = memoryBefore.undeliveredReply as { content?: string } | null | undefined;
  const baseReply = dbFailed ? SAVE_FAILED_REPLY : result.reply;
  const combinedBody = undelivered?.content
    ? `${undelivered.content}\n\n———\n\n${baseReply}`.slice(0, 3500)
    : baseReply;
  const replyText = undelivered?.content
    ? `📬 *Catching you up — this couldn't be delivered earlier:*\n${combinedBody}`.slice(0, 3900)
    : baseReply;

  if (!dbFailed) {
    const memoryAfter: Record<string, unknown> = { ...memoryBefore, ...(result.memoryPatch ?? {}) };
    if (undelivered) memoryAfter.undeliveredReply = null;

    const patch: Record<string, unknown> = {};
    if (result.pendingTrade !== undefined) patch.pending_trade = result.pendingTrade;
    if (result.memoryPatch || undelivered) patch.memory = memoryAfter;
    if (Object.keys(patch).length) {
      const { error } = await supabase.from("conversations").update(patch).eq("id", conversation.id);
      if (error) {
        // The reply may promise state we failed to store ("reply confirm…").
        // Loud log + page; the message itself was still handled.
        console.error(`webhook: conversation state patch FAILED for ${phone}`, error.message);
        await sendAdminAlert(`⚠️ Better Trader: conversation state save failed for ${phone} (${error.message.slice(0, 120)}).`);
      }
    }
  }

  // Mark processed BEFORE sending: if the send crashes the process, a retry
  // must not re-run the engine (that would double-log the trade). A lost
  // reply is recoverable (statuses callback / next-message replay); a
  // duplicated journal row silently corrupts money data.
  await markProcessed(supabase, msg.id);

  const send = await sendWhatsAppMessage(phone, replyText);
  await supabase.from("messages").insert({
    conversation_id: conversation.id,
    role: "assistant",
    // The transcript never lies: undelivered replies are marked as such.
    content: send.ok ? replyText : `[NOT DELIVERED] ${replyText}`,
    whatsapp_msg_id: send.messageId ?? null,
  });

  if (!send.ok) {
    // The user's message WAS processed (journal already updated) but the
    // reply didn't go out even after retries. Never silent: log it, remember
    // it for replay on their next message, and page the founder.
    console.error(
      `webhook: DELIVERY FAILED to ${phone} after ${send.attempts ?? "?"} attempt(s) — reply stored, will replay on their next message`,
      JSON.stringify(send.error)?.slice(0, 500)
    );
    const { data: freshConvo } = await supabase
      .from("conversations")
      .select("memory")
      .eq("id", conversation.id)
      .single();
    const freshMemory = ((freshConvo?.memory ?? {}) as Record<string, unknown>) ?? {};
    await supabase
      .from("conversations")
      .update({
        memory: {
          ...freshMemory,
          undeliveredReply: { content: combinedBody.slice(0, 3000), at: new Date().toISOString() },
        },
      })
      .eq("id", conversation.id);
    await sendAdminAlert(
      `⚠️ Better Trader: couldn't deliver a reply to ${phone} after retries. Their message WAS processed; the reply auto-resends when they text next.`
    );
  }
}

// ---------------------------------------------------------------------------
// Meta delivery receipts — a `failed` status means a reply the Graph API
// accepted never actually reached the phone (blocked, window expired, …).
// Store it for the next-message replay and page the founder, so a delivery
// failure is never silent even when the send call itself reported success.
// ---------------------------------------------------------------------------

async function handleFailedStatuses(supabase: SupabaseClient, statuses: MetaStatus[]) {
  const failed = statuses.filter((s) => s.status === "failed");
  if (!failed.length) return;

  let stored = 0;
  for (const st of failed) {
    console.error(
      `webhook: Meta reports delivery FAILED for message ${st.id}`,
      JSON.stringify(st.errors)?.slice(0, 400)
    );
    const { data: msgRow } = await supabase
      .from("messages")
      .select("conversation_id, content")
      .eq("whatsapp_msg_id", st.id)
      .eq("role", "assistant")
      .maybeSingle();
    if (!msgRow) continue;

    // Re-read memory just before writing to keep the clobber window tiny —
    // status callbacks normally arrive when no drain is running.
    const { data: convo } = await supabase
      .from("conversations")
      .select("id, memory")
      .eq("id", msgRow.conversation_id)
      .single();
    if (!convo) continue;

    const memory = ((convo.memory ?? {}) as Record<string, unknown>) ?? {};
    const existing = memory.undeliveredReply as { content?: string } | null | undefined;
    const content = (msgRow.content as string).replace(/^\[NOT DELIVERED\] /, "");
    // Meta re-delivers status callbacks — don't queue the same reply twice.
    if (existing?.content?.includes(content.slice(0, 200))) continue;
    const combined = existing?.content ? `${existing.content}\n\n———\n\n${content}` : content;
    await supabase
      .from("conversations")
      .update({
        memory: { ...memory, undeliveredReply: { content: combined.slice(0, 3000), at: new Date().toISOString() } },
      })
      .eq("id", convo.id);
    stored++;
  }

  if (stored) {
    await sendAdminAlert(
      `⚠️ Better Trader: Meta reported ${stored} failed deliver${stored === 1 ? "y" : "ies"} — the replies are queued to replay on the user's next message.`
    );
  }
}
