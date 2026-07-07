import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { sendWhatsAppMessage, sendAdminAlert } from "@/lib/whatsapp";
import {
  hashPassword,
  isValidEmail,
  normalizeIndianPhone,
  setSessionCookie,
  type AccountRecord,
} from "@/lib/auth";
import { brokerLabel, isKnownBroker } from "@/lib/brokers";
import { rateLimit, clientIp, pruneRateEvents } from "@/lib/ratelimit";

export const runtime = "nodejs";

// Registering on the website IS registering with the bot: the account lives on
// the same conversations row the WhatsApp webhook resolves by phone, and the
// welcome text goes out at the moment of signup. The send is best-effort —
// business-initiated texts only deliver inside Meta's rules (test-number
// recipient list / 24h window / approved template), so a failed send never
// fails the signup.

function firstName(full: string): string {
  return full.trim().split(/\s+/)[0] || "trader";
}

function istNowLabel(): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

function welcomeText(name: string, broker: string): string {
  return (
    `Hi ${firstName(name)}! 👋 Welcome to *Better Trader* — your trading journal, right here on WhatsApp.\n\n` +
    `✅ Your number is registered (broker: ${broker}).\n` +
    `🆓 The service is *free* right now — paid plans come later.\n\n` +
    `Text me your first trade in plain language, e.g.:\n` +
    `_bought 2 lots nifty 24500 CE at 118, sold at 146_\n\n` +
    `I'll parse it, sanity-check it against the live market, and log it to your journal. Type /help anytime.`
  );
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const name = String(body.name ?? "").trim();
  const email = String(body.email ?? "").trim().toLowerCase();
  const broker = String(body.broker ?? "").trim();
  const password = String(body.password ?? "");
  const phone = normalizeIndianPhone(String(body.phone ?? ""));

  if (name.length < 2) return NextResponse.json({ error: "Please enter your full name." }, { status: 400 });
  if (!isValidEmail(email)) return NextResponse.json({ error: "That email doesn't look right." }, { status: 400 });
  if (!phone)
    return NextResponse.json(
      { error: "Please enter a valid 10-digit Indian mobile number (this is where the bot texts you)." },
      { status: 400 }
    );
  if (!isKnownBroker(broker)) return NextResponse.json({ error: "Please pick your broker." }, { status: 400 });
  if (password.length < 8)
    return NextResponse.json({ error: "Password needs at least 8 characters." }, { status: 400 });

  const supabase = supabaseAdmin();

  // Rate limit valid-shaped attempts, per IP and per phone. The welcome text
  // goes to WHATEVER number is typed with NO ownership check — so an
  // unthrottled signup endpoint is an unsolicited-WhatsApp cannon that can
  // get the business number banned by Meta. Both windows are strict.
  const ip = clientIp(req);
  const [ipLimit, phoneLimit] = await Promise.all([
    rateLimit(supabase, `signup:ip:${ip}`, 6, 60 * 60 * 1000), // 6 / hour / IP
    rateLimit(supabase, `signup:phone:${phone}`, 3, 24 * 60 * 60 * 1000), // 3 / day / number
  ]);
  if (!ipLimit.allowed || !phoneLimit.allowed) {
    const retry = Math.max(ipLimit.retryAfterSec, phoneLimit.retryAfterSec);
    return NextResponse.json(
      { error: "Too many signup attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(retry) } }
    );
  }
  pruneRateEvents(supabase);

  // One account per phone AND per email.
  const { data: byPhone } = await supabase
    .from("conversations")
    .select("id, name, email, memory")
    .eq("phone", phone)
    .maybeSingle();
  if (byPhone && (byPhone.memory as Record<string, unknown>)?.account) {
    return NextResponse.json(
      { error: "This WhatsApp number is already registered — log in instead." },
      { status: 409 }
    );
  }
  const { data: byEmail } = await supabase
    .from("conversations")
    .select("id, memory")
    .eq("email", email)
    .not("memory->account", "is", null)
    .maybeSingle();
  if (byEmail) {
    return NextResponse.json({ error: "This email is already registered — log in instead." }, { status: 409 });
  }

  const account: AccountRecord = {
    passwordHash: hashPassword(password),
    broker,
    plan: "free",
    signedUpAt: new Date().toISOString(),
  };

  let conversationId: string;
  if (byPhone) {
    // They've texted the bot before signing up on the website — attach the
    // account to the existing journal instead of losing it.
    const memory = { ...((byPhone.memory as Record<string, unknown>) ?? {}), account };
    const patch: Record<string, unknown> = { memory, email };
    if (!byPhone.name) patch.name = name;
    const { error } = await supabase.from("conversations").update(patch).eq("id", byPhone.id);
    if (error) {
      console.error("signup: failed to attach account", error);
      return NextResponse.json({ error: "Could not create your account — try again." }, { status: 500 });
    }
    conversationId = byPhone.id as string;
  } else {
    const { data: created, error } = await supabase
      .from("conversations")
      .insert({ phone, name, email, memory: { account } })
      .select("id")
      .single();
    if (error || !created) {
      // Unique violation = a concurrent signup won the race on this phone or
      // email (DB constraint, not our TOCTOU check). Treat as "already exists".
      if ((error as { code?: string })?.code === "23505") {
        return NextResponse.json(
          { error: "This email or number is already registered — log in instead." },
          { status: 409 }
        );
      }
      console.error("signup: insert failed", error);
      return NextResponse.json({ error: "Could not create your account — try again." }, { status: 500 });
    }
    conversationId = created.id as string;
  }

  // The bot texts the new number right now (IST) — best-effort.
  const label = brokerLabel(broker);
  const send = await sendWhatsAppMessage(phone, welcomeText(name, label));
  const welcomeSend = {
    ok: send.ok,
    at: new Date().toISOString(),
    ...(send.ok ? {} : { error: JSON.stringify(send.error)?.slice(0, 300) }),
  };
  await supabase
    .from("conversations")
    .update({ memory: { ...(byPhone?.memory as Record<string, unknown> ?? {}), account: { ...account, welcomeSend } } })
    .eq("id", conversationId);
  if (!send.ok) {
    console.warn("signup: welcome text not delivered", welcomeSend.error);
  }

  // Tell the founder a customer just signed up (best-effort, never throws).
  await sendAdminAlert(
    `🆕 Website signup — ${name} · +${phone} · ${label} · ${email} · ${istNowLabel()} IST · welcome text ${send.ok ? "delivered ✅" : "NOT delivered (outside Meta test-recipient/24h rules) ⚠️"}`
  );

  await setSessionCookie({ cid: conversationId, phone, name });
  return NextResponse.json({ ok: true, name, phone, welcomeSent: send.ok });
}
