import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { postMarketNudge, journalSummary, type LoggedTradeRow } from "@/lib/engine";
import {
  sendWhatsAppMessage,
  sendWhatsAppTemplate,
  sendAdminAlert,
  withinTwentyFourHourWindow,
} from "@/lib/whatsapp";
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
    .select("id, phone, last_user_msg_at, mode, nudges_paused:memory->nudgesPaused")
    .eq("mode", "agent");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Respect the STOP command — paused users get no proactive sends. This is
  // the opt-out promised in the signup consent copy and /privacy.
  const recipients = (conversations ?? []).filter((c) => c.nudges_paused !== true);

  const { startUtc, endUtc } = istDayRangeUtc();

  // Approved-template fallback for users outside the 24h window (see the
  // premarket route for the full story).
  const templateName = process.env.WHATSAPP_TEMPLATE_POSTMARKET;

  let sent = 0;
  let sentViaTemplate = 0;
  let skippedNoWindow = 0;
  let failed = 0;
  for (const convo of recipients) {
    if (withinTwentyFourHourWindow(convo.last_user_msg_at)) {
      const { data: trades } = await supabase
        .from("trades")
        .select("*")
        .eq("conversation_id", convo.id)
        .gte("created_at", startUtc)
        .lt("created_at", endUtc);

      const stats = journalSummary((trades ?? []) as LoggedTradeRow[]);
      const nudge = postMarketNudge({ count: stats.count, netPnl: stats.netPnl, winRate: stats.winRate });

      const result = await sendWhatsAppMessage(convo.phone, nudge);
      if (!result.ok) {
        failed++;
        console.error(`postmarket: send FAILED to ${convo.phone}`, JSON.stringify(result.error)?.slice(0, 300));
        continue;
      }
      await supabase.from("messages").insert({
        conversation_id: convo.id,
        role: "assistant",
        content: nudge,
        whatsapp_msg_id: result.messageId ?? null,
      });
      sent++;
    } else if (templateName) {
      const result = await sendWhatsAppTemplate(convo.phone, templateName);
      if (!result.ok) {
        failed++;
        console.error(
          `postmarket: template send FAILED to ${convo.phone}`,
          JSON.stringify(result.error)?.slice(0, 300)
        );
        continue;
      }
      await supabase.from("messages").insert({
        conversation_id: convo.id,
        role: "assistant",
        content: `[template:${templateName}] post-market nudge (outside 24h window)`,
        whatsapp_msg_id: result.messageId ?? null,
      });
      sentViaTemplate++;
    } else {
      skippedNoWindow++;
    }
  }

  if (skippedNoWindow > 0) {
    console.warn(
      `postmarket: ${skippedNoWindow} user(s) outside the 24h window got NOTHING — approve a template and set WHATSAPP_TEMPLATE_POSTMARKET`
    );
  }
  if (failed > 0) {
    await sendAdminAlert(
      `⚠️ Post-market nudge: ${failed} send(s) failed (${sent} text ok, ${sentViaTemplate} template ok, ${skippedNoWindow} no-window skips).`
    );
  }

  return NextResponse.json({ ok: true, sent, sentViaTemplate, skippedNoWindow, failed });
}
