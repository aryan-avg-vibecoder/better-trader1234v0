import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { sendWhatsAppMessage, sendWhatsAppAuthCode } from "@/lib/whatsapp";
import {
  hashPassword,
  isValidEmail,
  normalizeIndianPhone,
  generateOtp,
  hashOtp,
  type AccountRecord,
} from "@/lib/auth";
import { isKnownBroker } from "@/lib/brokers";
import { rateLimit, clientIp, pruneRateEvents } from "@/lib/ratelimit";

export const runtime = "nodejs";

// Step 1 of signup: verify the person controls the WhatsApp number BEFORE any
// account exists or any marketing text is sent. This endpoint validates the
// form, stages it in `phone_verifications`, and sends a 6-digit code. The
// account is materialised only in /api/auth/signup/verify once the code is
// confirmed — so signup can no longer fire an unsolicited WhatsApp at a number
// the requester doesn't own. `AccountRecord` import kept for the staged shape.
export type { AccountRecord };

const OTP_TTL_MS = 10 * 60 * 1000;

function otpText(code: string): string {
  return (
    `*${code}* is your Better Trader verification code.\n\n` +
    `Enter it on the signup page to connect this number. It expires in 10 minutes.\n` +
    `If you didn't request this, ignore this message.`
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
  // Documented WhatsApp opt-in (Meta business-messaging policy): nothing is
  // staged and no code goes out unless the signup checkbox was ticked. The
  // consent record itself is written onto the account at verify time.
  if (body.whatsappOptIn !== true)
    return NextResponse.json(
      { error: "Please agree to receive WhatsApp messages — the journal works entirely over WhatsApp." },
      { status: 400 }
    );

  const supabase = supabaseAdmin();

  // Rate limit per IP and per phone. Even though the code — not a marketing
  // message — is what goes out now, an unthrottled OTP endpoint is still an
  // SMS/WhatsApp-bomb vector, so both windows stay strict.
  const ip = clientIp(req);
  const [ipLimit, phoneLimit] = await Promise.all([
    rateLimit(supabase, `signup:ip:${ip}`, 6, 60 * 60 * 1000), // 6 / hour / IP
    rateLimit(supabase, `signup:phone:${phone}`, 5, 60 * 60 * 1000), // 5 codes / hour / number
  ]);
  if (!ipLimit.allowed || !phoneLimit.allowed) {
    const retry = Math.max(ipLimit.retryAfterSec, phoneLimit.retryAfterSec);
    return NextResponse.json(
      { error: "Too many attempts. Please wait a while and try again." },
      { status: 429, headers: { "Retry-After": String(retry) } }
    );
  }
  pruneRateEvents(supabase);

  // Fast feedback: reject already-registered phone/email before sending a code.
  // The account is only truly created (and uniqueness finally enforced) at
  // verify time.
  const { data: byPhone } = await supabase
    .from("conversations")
    .select("id, memory")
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
    .select("id")
    .eq("email", email)
    .not("memory->account", "is", null)
    .maybeSingle();
  if (byEmail) {
    return NextResponse.json({ error: "This email is already registered — log in instead." }, { status: 409 });
  }

  // Stage the signup + code. Upsert on phone so a resend replaces the previous
  // code and resets the wrong-attempt counter. Password is already scrypt'd.
  const code = generateOtp();
  const staged = {
    phone,
    otp_hash: hashOtp(code),
    attempts: 0,
    name,
    email,
    broker,
    password_hash: hashPassword(password),
    expires_at: new Date(Date.now() + OTP_TTL_MS).toISOString(),
    created_at: new Date().toISOString(),
  };
  const { error: upsertErr } = await supabase
    .from("phone_verifications")
    .upsert(staged, { onConflict: "phone" });
  if (upsertErr) {
    console.error("signup: failed to stage verification", upsertErr.message);
    return NextResponse.json({ error: "Something went wrong — please try again." }, { status: 500 });
  }
  void supabase.rpc("prune_phone_verifications"); // best-effort GC

  // Send the code. New signups have never messaged the business, so Meta blocks
  // free-form text to them — the code MUST go through an approved authentication
  // template (WHATSAPP_TEMPLATE_OTP). Free-form text is only kept as a fallback
  // when no template is configured (local dev, or a recipient already inside the
  // 24h service window). If it can't be delivered we can't prove ownership, so
  // signup does NOT proceed — the staged row is dropped and the user is told.
  const otpTemplate = process.env.WHATSAPP_TEMPLATE_OTP;
  const send = otpTemplate
    ? await sendWhatsAppAuthCode(phone, code, otpTemplate)
    : await sendWhatsAppMessage(phone, otpText(code));
  if (!send.ok) {
    await supabase.from("phone_verifications").delete().eq("phone", phone);
    console.warn("signup: OTP send failed", JSON.stringify(send.error)?.slice(0, 300));
    return NextResponse.json(
      {
        error:
          "Couldn't send your code on WhatsApp. Double-check the number is on WhatsApp and try again.",
      },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true, step: "verify", phone });
}
