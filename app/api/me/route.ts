import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { getSession, type AccountRecord } from "@/lib/auth";
import { brokerLabel } from "@/lib/brokers";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const { data: row } = await supabaseAdmin()
    .from("conversations")
    .select("id, phone, name, email, last_user_msg_at, memory")
    .eq("id", session.cid)
    .maybeSingle();
  if (!row) return NextResponse.json({ error: "Account not found" }, { status: 401 });

  const account = (row.memory as { account?: AccountRecord } | null)?.account;
  return NextResponse.json({
    user: {
      name: row.name ?? session.name,
      email: row.email,
      phone: row.phone,
      broker: brokerLabel(account?.broker),
      plan: account?.plan ?? "free",
      welcomeSent: account?.welcomeSend?.ok ?? null,
      // "bot linked" = the customer has texted the bot at least once
      botLinked: Boolean(row.last_user_msg_at),
      lastUserMsgAt: row.last_user_msg_at,
      // WhatsApp can't deliver the bot's first message to a user who has never
      // texted it (24h-window rule) — the welcome page needs the bot's number
      // so the user can open the chat themselves. Digits with country code.
      botNumber: process.env.WHATSAPP_BOT_NUMBER ?? null,
    },
  });
}
