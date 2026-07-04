import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { sendWhatsAppMessage } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return NextResponse.json({ error: "text is required" }, { status: 400 });

  const supabase = supabaseAdmin();
  const { data: convo, error: convoErr } = await supabase
    .from("conversations")
    .select("id, phone")
    .eq("id", id)
    .single();
  if (convoErr || !convo) return NextResponse.json({ error: "conversation not found" }, { status: 404 });

  const result = await sendWhatsAppMessage(convo.phone, text);
  if (!result.ok) {
    return NextResponse.json({ error: "failed to send WhatsApp message", detail: result.error }, { status: 502 });
  }

  const { data: message, error: msgErr } = await supabase
    .from("messages")
    .insert({ conversation_id: id, role: "assistant", content: text, whatsapp_msg_id: result.messageId ?? null })
    .select("id, role, content, created_at")
    .single();
  if (msgErr) return NextResponse.json({ error: msgErr.message }, { status: 500 });

  return NextResponse.json({ message });
}
