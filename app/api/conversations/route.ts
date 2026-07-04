import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = supabaseAdmin();
  const { data: conversations, error } = await supabase
    .from("conversations")
    .select("id, phone, name, mode, updated_at, last_user_msg_at")
    .order("updated_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const ids = (conversations ?? []).map((c) => c.id);
  const lastMessageByConvo = new Map<string, { content: string; role: string; created_at: string }>();

  if (ids.length) {
    // One query for the whole batch, newest-first, keep the first hit per
    // conversation — avoids an N+1 round trip per sidebar row.
    const { data: messages } = await supabase
      .from("messages")
      .select("conversation_id, content, role, created_at")
      .in("conversation_id", ids)
      .order("created_at", { ascending: false });
    for (const m of messages ?? []) {
      if (!lastMessageByConvo.has(m.conversation_id)) {
        lastMessageByConvo.set(m.conversation_id, { content: m.content, role: m.role, created_at: m.created_at });
      }
    }
  }

  const result = (conversations ?? []).map((c) => ({
    ...c,
    lastMessage: lastMessageByConvo.get(c.id) ?? null,
  }));

  return NextResponse.json({ conversations: result });
}
