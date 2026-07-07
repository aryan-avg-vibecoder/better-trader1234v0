import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { setSessionCookie, verifyPassword, hashPassword, type AccountRecord } from "@/lib/auth";
import { rateLimit, clientIp, pruneRateEvents } from "@/lib/ratelimit";

export const runtime = "nodejs";

// A valid scrypt hash of a value nobody can log in with. Verifying the
// submitted password against THIS for unknown accounts makes a missing email
// cost the same wall-clock time as a wrong password — no timing oracle for
// "is this email registered?". Computed once per cold start.
const DECOY_HASH = hashPassword(`decoy-${Date.now()}-${Math.random()}`);

const WINDOW_MS = 15 * 60 * 1000;
const PER_IP = 20; // generous for shared NAT / a fat-fingered user
const PER_EMAIL = 8; // per-account attempts before the window locks out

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

  const supabase = supabaseAdmin();

  // Rate limit BEFORE any DB lookup or scrypt work — brute force / credential
  // stuffing shouldn't even reach the account query. IP and email are checked
  // independently so a distributed attack still trips the per-email budget.
  const ip = clientIp(req);
  const [ipLimit, emailLimit] = await Promise.all([
    rateLimit(supabase, `login:ip:${ip}`, PER_IP, WINDOW_MS),
    rateLimit(supabase, `login:email:${email}`, PER_EMAIL, WINDOW_MS),
  ]);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    const retry = Math.max(ipLimit.retryAfterSec, emailLimit.retryAfterSec);
    return NextResponse.json(
      { error: "Too many attempts. Please wait a few minutes and try again." },
      { status: 429, headers: { "Retry-After": String(retry) } }
    );
  }
  pruneRateEvents(supabase);

  const { data: row } = await supabase
    .from("conversations")
    .select("id, phone, name, memory")
    .eq("email", email)
    .not("memory->account", "is", null)
    .maybeSingle();

  const account = (row?.memory as { account?: AccountRecord } | null)?.account;

  // Constant-work path: always run exactly one scrypt verify (real hash or
  // decoy) so unknown-email and wrong-password are indistinguishable by timing.
  const ok = account?.passwordHash
    ? verifyPassword(password, account.passwordHash)
    : (verifyPassword(password, DECOY_HASH), false);

  if (!row || !ok) {
    // Same message for unknown email and wrong password — don't leak which.
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  }

  await setSessionCookie({ cid: row.id as string, phone: row.phone as string, name: (row.name as string) ?? "" });
  return NextResponse.json({ ok: true, name: row.name ?? "" });
}
