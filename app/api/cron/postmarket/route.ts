import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { postMarketNudge, journalSummary, type LoggedTradeRow } from "@/lib/engine";
import { sendWhatsAppMessage, withinTwentyFourHourWindow } from "@/lib/whatsapp";
import { requireCronSecret } from "@/lib/cronAuth";
import { istDayRangeUtc } from "@/lib/istDates";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 3:15 PM IST weekdays — vercel.json: "45 9 * * 1-5" (UTC)
export async function GET(req: NextRequest) {
  const unauthorized = requireCronSecret(req);
  if (unauthorized) return unauthorized;

  const supabase = supabaseAdmin();
  const { data: conversations, error } = await supabase
    .from("conversations")
    .select("id, phone, last_user_msg_at, mode")
    .eq("mode", "agent");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const { startUtc, endUtc } = istDayRangeUtc();

  let sent = 0;
  let skipped = 0;
  for (const convo of conversations ?? []) {
    if (!withinTwentyFourHourWindow(convo.last_user_msg_at)) {
      skipped++;
      continue;
    }

    const { data: trades } = await supabase
      .from("trades")
      .select("*")
      .eq("conversation_id", convo.id)
      .gte("created_at", startUtc)
      .lt("created_at", endUtc);

    const stats = journalSummary((trades ?? []) as LoggedTradeRow[]);
    const nudge = postMarketNudge({ count: stats.count, netPnl: stats.netPnl, winRate: stats.winRate });

    const result = await sendWhatsAppMessage(convo.phone, nudge);
    await supabase.from("messages").insert({
      conversation_id: convo.id,
      role: "assistant",
      content: nudge,
      whatsapp_msg_id: result.messageId ?? null,
    });
    sent++;
  }

  return NextResponse.json({ ok: true, sent, skipped });
}
