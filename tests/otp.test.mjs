// OTP helper unit tests. The full signup→verify flow needs Supabase + WhatsApp,
// so it's exercised by the live post-deploy probe; here we pin the crypto.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.AUTH_SECRET = "test-auth-secret-for-otp-suite";
const auth = await import("../lib/auth.ts");

test("generateOtp: always 6 numeric digits, leading zeros kept", () => {
  for (let i = 0; i < 500; i++) {
    const code = auth.generateOtp();
    assert.match(code, /^\d{6}$/, `bad code: ${code}`);
  }
});

test("generateOtp: covers a wide range (not a constant)", () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(auth.generateOtp());
  assert.ok(seen.size > 150, `expected variety, got ${seen.size} distinct`);
});

test("hashOtp: deterministic, and not the raw code", () => {
  const h1 = auth.hashOtp("004213");
  const h2 = auth.hashOtp("004213");
  assert.equal(h1, h2);
  assert.notEqual(h1, "004213");
  assert.ok(h1.length > 20);
});

test("verifyOtp: accepts the right code, rejects wrong ones", () => {
  const hash = auth.hashOtp("123456");
  assert.equal(auth.verifyOtp("123456", hash), true);
  assert.equal(auth.verifyOtp("123457", hash), false);
  assert.equal(auth.verifyOtp("000000", hash), false);
  assert.equal(auth.verifyOtp("", hash), false);
});

test("verifyOtp: leading-zero codes aren't confused with their numeric value", () => {
  const hash = auth.hashOtp("004213");
  assert.equal(auth.verifyOtp("004213", hash), true);
  assert.equal(auth.verifyOtp("4213", hash), false);
});
