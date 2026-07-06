import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabase";
import {
  handleMessage,
  isJournalCommand,
  HISTORY_LIMIT,
  type ChatTurn,
  type ConversationContext,
  type EngineResult,
  type LastTradeRef,
  type LoggedTradeRow,
  type OpenTradeRef,
  type PendingTradeState,
} from "@/lib/engine";
import { describeMedia } from "@/lib/media";
import { sendWhatsAppMessage, sendAdminAlert } from "@/lib/whatsapp";
import { verifyMetaSignature } from "@/lib/metaSignature";

export const dynamic = "force-dynamic";

// Abuse guard: cap how fast one phone can make the bot think. Rate-limited
// messages are still stored (they're part of the journal-of-record) but not
// parsed or replied to.
const RATE_LIMIT_PER_MINUTE = 8;
const RATE_LIMIT_PER_HOUR = 60;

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

interface MetaWebhookPayload {
  object?: string;
  entry?: Array<{
    changes?: Array<{
      value?: {
        messages?: MetaMessage[];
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
        const messages = value?.messages;
        if (!messages || messages.length === 0) continue; // status callbacks etc — nothing to do

        for (const msg of messages) {
          // Reactions (👍 on a message) don't open a service window and don't
          // deserve a lecture — skip them entirely. Empty text is ignorable.
          if (msg.type === "reaction") continue;
          if (msg.type === "text" && !msg.text?.body) continue;
          try {
            await processIncomingMessage(supabase, msg, value?.contacts?.[0]?.profile?.name ?? null);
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

// Last N messages, oldest first — the engine feeds these to the parser so
// follow-ups resolve against what was just asked (and it knows the trader).
async function fetchRecentHistory(
  supabase: SupabaseClient,
  conversationId: string
): Promise<ChatTurn[]> {
  const { data } = await supabase
    .from("messages")
    .select("role, content")
    .eq("conversation_id", conversationId)
    .in("role", ["user", "assistant"])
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

// Full row, not just the signature: corrections ("exit was 250 not 150") and
// `undo` need the id and fields of the last logged trade to edit/delete it.
async function fetchLastTrade(
  supabase: SupabaseClient,
  conversationId: string
): Promise<LastTradeRef | null> {
  const { data } = await supabase
    .from("trades")
    .select(
      "id, instrument, strike, option_type, side, lots, entry, exit, stated_pnl, computed_pnl, final_pnl, setup, conviction, plan_adherent, notes, signature, validated_against_market"
    )
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const { id, ...row } = data as { id: string } & LoggedTradeRow;
  return { id, signature: row.signature, row };
}

const TRADE_COLUMNS =
  "id, instrument, strike, option_type, side, lots, entry, exit, stated_pnl, computed_pnl, final_pnl, setup, conviction, plan_adherent, notes, signature, validated_against_market";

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

async function processIncomingMessage(supabase: SupabaseClient, msg: MetaMessage, name: string | null) {
  const phone = msg.from;
  // Media message? A caption still gets parsed as a trade; without one the
  // engine is skipped and a canned per-kind reply goes out (zero AI cost).
  const media = describeMedia(msg.type, msg.image?.caption ?? msg.video?.caption ?? msg.document?.caption);
  const body = msg.text?.body ?? media?.caption ?? "";
  const conversation = await findOrCreateConversation(supabase, phone, name);

  // Fetched BEFORE the new message is stored, so history is everything up to
  // (but not including) the message being processed.
  const history = await fetchRecentHistory(supabase, conversation.id);

  const { error: insertErr } = await supabase.from("messages").insert({
    conversation_id: conversation.id,
    role: "user",
    content: media ? media.storedContent : body,
    whatsapp_msg_id: msg.id,
  });
  if (insertErr) {
    // Unique violation on whatsapp_msg_id => Meta retried a message we already logged.
    if ((insertErr as { code?: string }).code === "23505") return;
    throw insertErr;
  }

  await supabase
    .from("conversations")
    .update({ last_user_msg_at: new Date().toISOString() })
    .eq("id", conversation.id);

  // Human mode: store only, a person replies from the dashboard.
  if (conversation.mode === "human") return;

  // Rate limiting — the just-inserted message is included in the counts.
  const perMinute = await userMessagesSince(supabase, conversation.id, 60_000);
  if (perMinute > RATE_LIMIT_PER_MINUTE) {
    console.warn(`webhook: rate limit — ${phone} sent ${perMinute} messages in a minute, skipping`);
    if (perMinute === RATE_LIMIT_PER_MINUTE + 1) {
      // Tell them once, then go quiet until the window clears.
      const note = "Whoa — that's faster than I can journal 🙏 Give me a minute, then resend the last one.";
      const send = await sendWhatsAppMessage(phone, note);
      await supabase.from("messages").insert({
        conversation_id: conversation.id,
        role: "assistant",
        content: note,
        whatsapp_msg_id: send.messageId ?? null,
      });
    }
    return;
  }
  const perHour = await userMessagesSince(supabase, conversation.id, 3_600_000);
  if (perHour > RATE_LIMIT_PER_HOUR) {
    console.warn(`webhook: rate limit — ${phone} sent ${perHour} messages in an hour, skipping`);
    return;
  }

  let result: EngineResult;
  if (media && !media.caption) {
    // Nothing to parse — reply honestly and keep the journal-of-record intact.
    result = { reply: media.reply };
  } else {
    const [lastTrade, openTrades, recentTrades] = await Promise.all([
      fetchLastTrade(supabase, conversation.id),
      fetchOpenTrades(supabase, conversation.id),
      // The full journal is only pulled for `journal`/`stats` commands.
      isJournalCommand(body) ? fetchJournalTrades(supabase, conversation.id) : Promise.resolve(undefined),
    ]);
    const ctx: ConversationContext = {
      memory: conversation.memory ?? {},
      pendingTrade: conversation.pending_trade ?? null,
      lastTrade,
      name: conversation.name,
      history,
      openTrades,
      recentTrades,
    };
    result = await handleMessage(body, ctx);
    if (media?.captionPrefix) result.reply = media.captionPrefix + result.reply;
  }

  if (result.tradeToLog) {
    await supabase.from("trades").insert({ conversation_id: conversation.id, ...result.tradeToLog });
  }
  if (result.tradeToUpdate) {
    await supabase.from("trades").update(result.tradeToUpdate.row).eq("id", result.tradeToUpdate.id);
  }
  if (result.tradeToDelete) {
    await supabase.from("trades").delete().eq("id", result.tradeToDelete.id);
  }

  // If the previous reply never reached them (see below), prepend it now —
  // their new inbound message proves the 24h window is open again. The header
  // is added only at send time; `combinedBody` stays undecorated so repeated
  // failures accumulate replies without nesting headers.
  const memoryBefore = (conversation.memory ?? {}) as Record<string, unknown>;
  const undelivered = memoryBefore.undeliveredReply as { content?: string } | null | undefined;
  const combinedBody = undelivered?.content
    ? `${undelivered.content}\n\n———\n\n${result.reply}`.slice(0, 3500)
    : result.reply;
  const replyText = undelivered?.content
    ? `📬 *Catching you up — this couldn't be delivered earlier:*\n${combinedBody}`.slice(0, 3900)
    : result.reply;

  const memoryAfter: Record<string, unknown> = { ...memoryBefore, ...(result.memoryPatch ?? {}) };
  if (undelivered) memoryAfter.undeliveredReply = null;

  const patch: Record<string, unknown> = {};
  if (result.pendingTrade !== undefined) patch.pending_trade = result.pendingTrade;
  if (result.memoryPatch || undelivered) patch.memory = memoryAfter;
  if (Object.keys(patch).length) {
    await supabase.from("conversations").update(patch).eq("id", conversation.id);
  }

  const send = await sendWhatsAppMessage(phone, replyText);
  await supabase.from("messages").insert({
    conversation_id: conversation.id,
    role: "assistant",
    content: replyText,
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
    await supabase
      .from("conversations")
      .update({
        memory: {
          ...memoryAfter,
          undeliveredReply: { content: combinedBody.slice(0, 3000), at: new Date().toISOString() },
        },
      })
      .eq("id", conversation.id);
    await sendAdminAlert(
      `⚠️ Better Trader: couldn't deliver a reply to ${phone} after retries. Their message WAS processed; the reply auto-resends when they text next.`
    );
  }
}
