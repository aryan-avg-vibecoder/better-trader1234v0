import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { sendWhatsAppMessage, sendAdminAlert } from "@/lib/whatsapp";
import { normalizeIndianPhone, setSessionCookie, verifyOtp, type AccountRecord } from "@/lib/auth";
import { brokerLabel } from "@/lib/brokers";
import { rateLimit, clientIp } from "@/lib/ratelimit";

export const runtime = "nodejs";

// Step 2 of signup: confirm the 6-digit code, then — and only then —
// materialise the account and send the welcome. Passing this endpoint is proof
// the requester controls the WhatsApp number.

const MAX_ATTEMPTS = 5;

interface StagedSignup {
  phone: string;
  otp_hash: string;
  attempts: number;
  name: string;
  email: string;
  broker: string;
  password_hash: string;
  expires_at: string;
}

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
    `✅ Your number is verified & registered (broker: ${broker}).\n` +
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
  const phone = normalizeIndianPhone(String(body.phone ?? ""));
  const code = String(body.code ?? "").trim();
  if (!phone) return NextResponse.json({ error: "Missing or invalid number." }, { status: 400 });
  if (!/^\d{6}$/.test(code)) return NextResponse.json({ error: "Enter the 6-digit code." }, { status: 400 });

  const supabase = supabaseAdmin();

  // Rate limit code submissions so the 6-digit space can't be brute forced
  // faster than the per-record attempt cap on its own would allow.
  const ip = clientIp(req);
  const [ipLimit, phoneLimit] = await Promise.all([
    rateLimit(supabase, `verify:ip:${ip}`, 30, 15 * 60 * 1000),
    rateLimit(supabase, `verify:phone:${phone}`, 10, 15 * 60 * 1000),
  ]);
  if (!ipLimit.allowed || !phoneLimit.allowed) {
    const retry = Math.max(ipLimit.retryAfterSec, phoneLimit.retryAfterSec);
    return NextResponse.json(
      { error: "Too many attempts. Please wait a few minutes." },
      { status: 429, headers: { "Retry-After": String(retry) } }
    );
  }

  const { data: stagedRow } = await supabase
    .from("phone_verifications")
    .select("phone, otp_hash, attempts, name, email, broker, password_hash, expires_at")
    .eq("phone", phone)
    .maybeSingle();
  const staged = stagedRow as StagedSignup | null;

  if (!staged) {
    return NextResponse.json(
      { error: "No pending verification — start signup again to get a new code." },
      { status: 400 }
    );
  }
  if (new Date(staged.expires_at).getTime() < Date.now()) {
    await supabase.from("phone_verifications").delete().eq("phone", phone);
    return NextResponse.json({ error: "That code expired. Request a new one." }, { status: 400 });
  }
  if (staged.attempts >= MAX_ATTEMPTS) {
    await supabase.from("phone_verifications").delete().eq("phone", phone);
    return NextResponse.json(
      { error: "Too many wrong codes. Start signup again to get a fresh code." },
      { status: 429 }
    );
  }

  if (!verifyOtp(code, staged.otp_hash)) {
    // Count the wrong try; after MAX_ATTEMPTS the code above burns the record.
    await supabase
      .from("phone_verifications")
      .update({ attempts: staged.attempts + 1 })
      .eq("phone", phone);
    const left = MAX_ATTEMPTS - staged.attempts - 1;
    return NextResponse.json(
      { error: left > 0 ? `Incorrect code. ${left} attempt${left === 1 ? "" : "s"} left.` : "Incorrect code." },
      { status: 401 }
    );
  }

  // --- Code correct → materialise the account (ownership proven) ---
  const account: AccountRecord = {
    passwordHash: staged.password_hash,
    broker: staged.broker,
    plan: "free",
    signedUpAt: new Date().toISOString(),
    // Durable record of the WhatsApp opt-in: the signup endpoint refuses to
    // stage without the checkbox, and entering the OTP proves number
    // ownership — so every account that reaches this line consented.
    whatsappConsent: { optIn: true, at: new Date().toISOString(), source: "signup-form-v1" },
  };

  // Someone may have texted the bot from this number before signing up — attach
  // the account to that existing journal rather than orphaning it.
  const { data: byPhone } = await supabase
    .from("conversations")
    .select("id, name, email, memory")
    .eq("phone", phone)
    .maybeSingle();

  // Re-check uniqueness at commit time (a race since we issued the code); the
  // DB unique index on email is the final backstop.
  if (byPhone && (byPhone.memory as Record<string, unknown>)?.account) {
    await supabase.from("phone_verifications").delete().eq("phone", phone);
    return NextResponse.json(
      { error: "This number is already registered — log in instead." },
      { status: 409 }
    );
  }

  let conversationId: string;
  if (byPhone) {
    const memory = { ...((byPhone.memory as Record<string, unknown>) ?? {}), account };
    const patch: Record<string, unknown> = { memory, email: staged.email };
    if (!byPhone.name) patch.name = staged.name;
    const { error } = await supabase.from("conversations").update(patch).eq("id", byPhone.id);
    if (error) {
      console.error("verify: failed to attach account", error);
      return NextResponse.json({ error: "Could not finish signup — try again." }, { status: 500 });
    }
    conversationId = byPhone.id as string;
  } else {
    const { data: created, error } = await supabase
      .from("conversations")
      .insert({ phone, name: staged.name, email: staged.email, memory: { account } })
      .select("id")
      .single();
    if (error || !created) {
      if ((error as { code?: string })?.code === "23505") {
        await supabase.from("phone_verifications").delete().eq("phone", phone);
        return NextResponse.json(
          { error: "This email or number is already registered — log in instead." },
          { status: 409 }
        );
      }
      console.error("verify: insert failed", error);
      return NextResponse.json({ error: "Could not finish signup — try again." }, { status: 500 });
    }
    conversationId = created.id as string;
  }

  // Verification consumed — drop the staged row so the code can't be reused.
  await supabase.from("phone_verifications").delete().eq("phone", phone);

  // Now the welcome text is safe to send: the number is proven.
  const label = brokerLabel(staged.broker);
  const send = await sendWhatsAppMessage(phone, welcomeText(staged.name, label));
  const welcomeSend = {
    ok: send.ok,
    at: new Date().toISOString(),
    ...(send.ok ? {} : { error: JSON.stringify(send.error)?.slice(0, 300) }),
  };
  await supabase
    .from("conversations")
    .update({ memory: { ...((byPhone?.memory as Record<string, unknown>) ?? {}), account: { ...account, welcomeSend } } })
    .eq("id", conversationId);

  await sendAdminAlert(
    `🆕 Website signup (phone verified ✅) — ${staged.name} · +${phone} · ${label} · ${staged.email} · ${istNowLabel()} IST · welcome text ${send.ok ? "delivered ✅" : "NOT delivered ⚠️"}`
  );

  await setSessionCookie({ cid: conversationId, phone, name: staged.name });
  return NextResponse.json({ ok: true, name: staged.name, phone, welcomeSent: send.ok });
}
