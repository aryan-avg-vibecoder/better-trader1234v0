import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { generateCoachingLine, buildScorecardMessage, journalSummary, type LoggedTradeRow } from "@/lib/engine";
import { sendWhatsAppMessage, withinTwentyFourHourWindow } from "@/lib/whatsapp";
import { requireCronSecret } from "@/lib/cronAuth";
import { istWeekRangeUtc } from "@/lib/istDates";
import { scheduleWeeklyReviewInvite } from "@/lib/calendar";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Sunday 6:00 PM IST — vercel.json: "30 12 * * 0" (UTC)
export async function GET(req: NextRequest) {
  const unauthorized = requireCronSecret(req);
  if (unauthorized) return unauthorized;

  const supabase = supabaseAdmin();
  const { data: conversations, error } = await supabase
    .from("conversations")
    .select("id, phone, name, email, memory, last_user_msg_at, mode")
    .eq("mode", "agent");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const { startUtc, endUtc } = istWeekRangeUtc();

  let sent = 0;
  let skipped = 0;
  for (const convo of conversations ?? []) {
    const { data: trades } = await supabase
      .from("trades")
      .select("*")
      .eq("conversation_id", convo.id)
      .gte("created_at", startUtc)
      .lt("created_at", endUtc);

    const rows = (trades ?? []) as LoggedTradeRow[];
    if (rows.length === 0) {
      skipped++;
      continue; // nothing to score this week
    }

    const stats = journalSummary(rows);
    const coachingLine = await generateCoachingLine((convo.memory as Record<string, unknown>) ?? {}, rows);
    const message = buildScorecardMessage(convo.name, stats, coachingLine);

    if (withinTwentyFourHourWindow(convo.last_user_msg_at)) {
      const result = await sendWhatsAppMessage(convo.phone, message);
      await supabase.from("messages").insert({
        conversation_id: convo.id,
        role: "assistant",
        content: message,
        whatsapp_msg_id: result.messageId ?? null,
      });
      sent++;
    } else {
      skipped++;
    }

    if (convo.email) {
      await scheduleWeeklyReviewInvite({ email: convo.email, traderName: convo.name, weekOf: startUtc });
    }
  }

  return NextResponse.json({ ok: true, sent, skipped });
}
