import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { journalSummary, type LoggedTradeRow } from "@/lib/engine";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("trades")
    .select("*")
    .eq("conversation_id", id)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const stats = journalSummary((data ?? []) as LoggedTradeRow[]);
  return NextResponse.json({ trades: data, stats });
}
