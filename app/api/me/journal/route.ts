import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { getSession, type AccountRecord } from "@/lib/auth";
import { brokerLabel } from "@/lib/brokers";
import { summarizeJournal, type JournalTrade } from "@/lib/journal";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const supabase = supabaseAdmin();
  const { data: row } = await supabase
    .from("conversations")
    .select("id, phone, name, email, last_user_msg_at, memory")
    .eq("id", session.cid)
    .maybeSingle();
  if (!row) return NextResponse.json({ error: "Account not found" }, { status: 401 });

  const { data: trades, error } = await supabase
    .from("trades")
    .select(
      "id, instrument, strike, option_type, side, lots, entry, exit, stated_pnl, computed_pnl, final_pnl, setup, conviction, plan_adherent, notes, created_at"
    )
    .eq("conversation_id", row.id)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("journal: trades query failed", error);
    return NextResponse.json({ error: "Could not load your journal." }, { status: 500 });
  }

  const account = (row.memory as { account?: AccountRecord } | null)?.account;
  const list = (trades ?? []) as JournalTrade[];
  return NextResponse.json({
    user: {
      name: row.name ?? session.name,
      phone: row.phone,
      broker: brokerLabel(account?.broker),
      plan: account?.plan ?? "free",
      botLinked: Boolean(row.last_user_msg_at),
      welcomeSent: account?.welcomeSend?.ok ?? null,
    },
    trades: list,
    summary: summarizeJournal(list),
  });
}
