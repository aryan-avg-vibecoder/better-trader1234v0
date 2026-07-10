import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { preMarketNudge } from "@/lib/engine";
import {
  sendWhatsAppMessage,
  sendWhatsAppTemplate,
  sendAdminAlert,
  withinTwentyFourHourWindow,
} from "@/lib/whatsapp";
import { requireCronSecret } from "@/lib/cronAuth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 9:00 AM IST weekdays — vercel.json: "30 3 * * 1-5" (UTC)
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

  const nudge = await preMarketNudge();

  // Outside the 24h service window, free-form text is rejected by Meta — an
  // approved utility template (name in WHATSAPP_TEMPLATE_PREMARKET) is the
  // only way to deliver. Until one is approved, those users are counted as
  // skipped and the response says so out loud instead of silently dropping.
  const templateName = process.env.WHATSAPP_TEMPLATE_PREMARKET;

  let sent = 0;
  let sentViaTemplate = 0;
  let skippedNoWindow = 0;
  let failed = 0;
  for (const convo of recipients) {
    if (withinTwentyFourHourWindow(convo.last_user_msg_at)) {
      const result = await sendWhatsAppMessage(convo.phone, nudge);
      if (!result.ok) {
        failed++;
        console.error(`premarket: send FAILED to ${convo.phone}`, JSON.stringify(result.error)?.slice(0, 300));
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
          `premarket: template send FAILED to ${convo.phone}`,
          JSON.stringify(result.error)?.slice(0, 300)
        );
        continue;
      }
      await supabase.from("messages").insert({
        conversation_id: convo.id,
        role: "assistant",
        content: `[template:${templateName}] pre-market nudge (outside 24h window)`,
        whatsapp_msg_id: result.messageId ?? null,
      });
      sentViaTemplate++;
    } else {
      skippedNoWindow++;
    }
  }

  if (skippedNoWindow > 0) {
    console.warn(
      `premarket: ${skippedNoWindow} user(s) outside the 24h window got NOTHING — approve a template and set WHATSAPP_TEMPLATE_PREMARKET`
    );
  }
  if (failed > 0) {
    await sendAdminAlert(
      `⚠️ Pre-market nudge: ${failed} send(s) failed (${sent} text ok, ${sentViaTemplate} template ok, ${skippedNoWindow} no-window skips).`
    );
  }

  return NextResponse.json({ ok: true, sent, sentViaTemplate, skippedNoWindow, failed });
}
