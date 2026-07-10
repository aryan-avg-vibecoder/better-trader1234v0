import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  generateCoachingLine,
  buildScorecardMessage,
  journalSummary,
  setClaudeUsageSink,
  type LoggedTradeRow,
} from "@/lib/engine";
import { recordClaudeUsage } from "@/lib/usage";
import {
  sendWhatsAppMessage,
  sendWhatsAppTemplate,
  sendAdminAlert,
  withinTwentyFourHourWindow,
} from "@/lib/whatsapp";
import { requireCronSecret } from "@/lib/cronAuth";
import { istWeekRangeUtc } from "@/lib/istDates";
import { scheduleWeeklyReviewInvite } from "@/lib/calendar";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Coaching-line calls count against the daily Claude budget too.
setClaudeUsageSink((u) => {
  void recordClaudeUsage(supabaseAdmin(), u);
});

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

  // Respect the STOP command — paused users get no proactive sends. This is
  // the opt-out promised in the signup consent copy and /privacy.
  const recipients = (conversations ?? []).filter(
    (c) => ((c.memory as Record<string, unknown>) ?? {}).nudgesPaused !== true
  );

  const { startUtc, endUtc } = istWeekRangeUtc();

  // Outside the 24h window the scorecard itself can't go out as free text.
  // The approved template (WHATSAPP_TEMPLATE_SCORECARD) is a re-engagement
  // ping — "your weekly scorecard is ready, reply hi to get it" — and the
  // reply that comes back reopens the window.
  const templateName = process.env.WHATSAPP_TEMPLATE_SCORECARD;

  let sent = 0;
  let sentViaTemplate = 0;
  let skippedNoTrades = 0;
  let skippedNoWindow = 0;
  let failed = 0;
  for (const convo of recipients) {
    const { data: trades } = await supabase
      .from("trades")
      .select("*")
      .eq("conversation_id", convo.id)
      .gte("created_at", startUtc)
      .lt("created_at", endUtc);

    const rows = (trades ?? []) as LoggedTradeRow[];
    if (rows.length === 0) {
      skippedNoTrades++;
      continue; // nothing to score this week
    }

    if (withinTwentyFourHourWindow(convo.last_user_msg_at)) {
      const stats = journalSummary(rows);
      const coachingLine = await generateCoachingLine((convo.memory as Record<string, unknown>) ?? {}, rows);
      const message = buildScorecardMessage(convo.name, stats, coachingLine);

      const result = await sendWhatsAppMessage(convo.phone, message);
      if (!result.ok) {
        failed++;
        console.error(`scorecard: send FAILED to ${convo.phone}`, JSON.stringify(result.error)?.slice(0, 300));
      } else {
        await supabase.from("messages").insert({
          conversation_id: convo.id,
          role: "assistant",
          content: message,
          whatsapp_msg_id: result.messageId ?? null,
        });
        sent++;
      }
    } else if (templateName) {
      const result = await sendWhatsAppTemplate(convo.phone, templateName);
      if (!result.ok) {
        failed++;
        console.error(
          `scorecard: template send FAILED to ${convo.phone}`,
          JSON.stringify(result.error)?.slice(0, 300)
        );
      } else {
        await supabase.from("messages").insert({
          conversation_id: convo.id,
          role: "assistant",
          content: `[template:${templateName}] weekly scorecard re-engagement ping (outside 24h window)`,
          whatsapp_msg_id: result.messageId ?? null,
        });
        sentViaTemplate++;
      }
    } else {
      skippedNoWindow++;
    }

    if (convo.email) {
      await scheduleWeeklyReviewInvite({ email: convo.email, traderName: convo.name, weekOf: startUtc });
    }
  }

  if (skippedNoWindow > 0) {
    console.warn(
      `scorecard: ${skippedNoWindow} user(s) with trades this week got NO scorecard (outside 24h window) — approve a template and set WHATSAPP_TEMPLATE_SCORECARD`
    );
  }
  if (failed > 0) {
    await sendAdminAlert(
      `⚠️ Weekly scorecard: ${failed} send(s) failed (${sent} text ok, ${sentViaTemplate} template ok, ${skippedNoWindow} no-window skips).`
    );
  }

  return NextResponse.json({ ok: true, sent, sentViaTemplate, skippedNoTrades, skippedNoWindow, failed });
}
