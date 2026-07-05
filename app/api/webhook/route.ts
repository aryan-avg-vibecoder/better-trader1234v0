import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabase";
import {
  handleMessage,
  HISTORY_LIMIT,
  type ChatTurn,
  type ConversationContext,
  type PendingTradeState,
} from "@/lib/engine";
import { sendWhatsAppMessage } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

interface MetaMessage {
  from: string;
  type: string;
  text?: { body: string };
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
  let payload: MetaWebhookPayload;
  try {
    payload = await req.json();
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
          if (msg.type !== "text" || !msg.text?.body) continue; // only plain text is supported for now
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
  if (error) throw error;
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

async function fetchLastTradeSignature(
  supabase: SupabaseClient,
  conversationId: string
): Promise<{ signature: string } | null> {
  const { data } = await supabase
    .from("trades")
    .select("signature")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? { signature: data.signature as string } : null;
}

async function processIncomingMessage(supabase: SupabaseClient, msg: MetaMessage, name: string | null) {
  const phone = msg.from;
  const body = msg.text!.body;
  const conversation = await findOrCreateConversation(supabase, phone, name);

  // Fetched BEFORE the new message is stored, so history is everything up to
  // (but not including) the message being processed.
  const history = await fetchRecentHistory(supabase, conversation.id);

  const { error: insertErr } = await supabase.from("messages").insert({
    conversation_id: conversation.id,
    role: "user",
    content: body,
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

  const lastTrade = await fetchLastTradeSignature(supabase, conversation.id);
  const ctx: ConversationContext = {
    memory: conversation.memory ?? {},
    pendingTrade: conversation.pending_trade ?? null,
    lastTrade,
    name: conversation.name,
    history,
  };

  const result = await handleMessage(body, ctx);

  if (result.tradeToLog) {
    await supabase.from("trades").insert({ conversation_id: conversation.id, ...result.tradeToLog });
  }

  const patch: Record<string, unknown> = {};
  if (result.pendingTrade !== undefined) patch.pending_trade = result.pendingTrade;
  if (result.memoryPatch) patch.memory = { ...(conversation.memory ?? {}), ...result.memoryPatch };
  if (Object.keys(patch).length) {
    await supabase.from("conversations").update(patch).eq("id", conversation.id);
  }

  const send = await sendWhatsAppMessage(phone, result.reply);
  await supabase.from("messages").insert({
    conversation_id: conversation.id,
    role: "assistant",
    content: result.reply,
    whatsapp_msg_id: send.messageId ?? null,
  });
}
