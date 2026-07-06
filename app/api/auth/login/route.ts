import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { setSessionCookie, verifyPassword, type AccountRecord } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  if (!email || !password) {
    return NextResponse.json({ error: "Enter your email and password." }, { status: 400 });
  }

  const { data: row } = await supabaseAdmin()
    .from("conversations")
    .select("id, phone, name, memory")
    .eq("email", email)
    .not("memory->account", "is", null)
    .maybeSingle();

  const account = (row?.memory as { account?: AccountRecord } | null)?.account;
  if (!row || !account?.passwordHash || !verifyPassword(password, account.passwordHash)) {
    // Same message for unknown email and wrong password — don't leak which.
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  }

  await setSessionCookie({ cid: row.id as string, phone: row.phone as string, name: (row.name as string) ?? "" });
  return NextResponse.json({ ok: true, name: row.name ?? "" });
}
