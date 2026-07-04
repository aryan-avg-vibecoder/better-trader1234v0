import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { preMarketNudge } from "@/lib/engine";
import { sendWhatsAppMessage, withinTwentyFourHourWindow } from "@/lib/whatsapp";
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
    .select("id, phone, last_user_msg_at, mode")
    .eq("mode", "agent");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const nudge = await preMarketNudge();

  let sent = 0;
  let skipped = 0;
  for (const convo of conversations ?? []) {
    if (!withinTwentyFourHourWindow(convo.last_user_msg_at)) {
      // Outside the 24h free-form window — would need an approved utility
      // template to deliver here; not configured in this build, so skip.
      skipped++;
      continue;
    }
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
