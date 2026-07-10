import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";

// next/headers is imported lazily inside the cookie helpers below so this
// module's pure crypto (passwords, OTP, tokens) can be unit-tested in plain
// Node — a static top-level import of it fails to resolve outside Next.
async function cookieJar() {
  const { cookies } = await import("next/headers");
  return cookies();
}

// Customer accounts are stored on the existing `conversations` row (one phone =
// one account = one bot conversation) inside the namespaced `memory.account`
// object, which the webhook's spread-merge memory writes never touch. A
// dedicated `users` table is the production upgrade path once schema changes
// can be applied.

export const SESSION_COOKIE = "bt_session";
const SESSION_TTL_S = 30 * 24 * 60 * 60; // 30 days

export interface AccountRecord {
  passwordHash: string;
  broker: string;
  plan: string;
  signedUpAt: string;
  welcomeSend?: { ok: boolean; at: string; error?: string };
  // WhatsApp opt-in proof (Meta policy): checkbox on the signup form, then
  // OTP entry proving the number. Kept per-account for review/audit.
  whatsappConsent?: { optIn: boolean; at: string; source: string };
}

export interface SessionPayload {
  cid: string; // conversation id
  phone: string;
  name: string;
  exp: number; // unix seconds
}

function secret(): string {
  // Prefer a dedicated AUTH_SECRET. The fallbacks keep sessions working with
  // zero new env vars, but they reuse secrets from other trust domains:
  // rotating META_APP_SECRET (a webhook-security action) would silently log
  // out every customer. Warn loudly so prod gets its own AUTH_SECRET.
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  const fallback = process.env.META_APP_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!fallback) throw new Error("No AUTH_SECRET / META_APP_SECRET / SUPABASE_SERVICE_ROLE_KEY configured");
  console.warn(
    "auth: AUTH_SECRET is not set — signing sessions with a shared fallback secret. " +
      "Set a dedicated AUTH_SECRET in the environment before launch."
  );
  return fallback;
}

// --- passwords (scrypt, no external deps) ---

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split(":");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

// --- OTP codes (signup phone verification) ---

// 6-digit numeric, uniformly random (crypto, not Math.random). Leading zeros
// preserved so "004213" is a valid code.
export function generateOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

// Stored as an HMAC over the app secret, never the raw code — a DB read can't
// reveal live codes. Domain-separated from session signing by the "otp:" tag.
export function hashOtp(code: string): string {
  return createHmac("sha256", secret()).update(`otp:${code}`).digest("base64url");
}

export function verifyOtp(code: string, storedHash: string): boolean {
  const a = Buffer.from(hashOtp(code));
  const b = Buffer.from(storedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

// --- session tokens (HMAC-signed, cookie-borne) ---

function sign(data: string): string {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}

export function createSessionToken(payload: Omit<SessionPayload, "exp">): string {
  const full: SessionPayload = { ...payload, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_S };
  const body = Buffer.from(JSON.stringify(full)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot < 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as SessionPayload;
    if (!payload.cid || !payload.phone || payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function setSessionCookie(payload: Omit<SessionPayload, "exp">): Promise<void> {
  const jar = await cookieJar();
  jar.set(SESSION_COOKIE, createSessionToken(payload), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_S,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookieJar();
  jar.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
}

export async function getSession(): Promise<SessionPayload | null> {
  const jar = await cookieJar();
  return verifySessionToken(jar.get(SESSION_COOKIE)?.value);
}

// --- input normalization ---

// "98765 43210" / "+91 98765-43210" / "919876543210" → "919876543210".
// Returns null when it can't be an Indian mobile number.
export function normalizeIndianPhone(input: string): string | null {
  const digits = (input || "").replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) return digits;
  return null;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}
