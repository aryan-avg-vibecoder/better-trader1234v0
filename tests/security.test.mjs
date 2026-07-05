// P0 security unit tests — webhook signature verification.
// Run with the rest: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

const { verifyMetaSignature } = await import("../lib/metaSignature.ts");

const SECRET = "test-app-secret";
const BODY = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
const sign = (body, secret) =>
  "sha256=" + crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");

test("verifyMetaSignature: a correctly signed body is valid", () => {
  assert.equal(verifyMetaSignature(BODY, sign(BODY, SECRET), SECRET), "valid");
});

test("verifyMetaSignature: a tampered body is rejected", () => {
  const sig = sign(BODY, SECRET);
  const tampered = BODY.replace("entry", "Entry");
  assert.equal(verifyMetaSignature(tampered, sig, SECRET), "invalid");
});

test("verifyMetaSignature: a signature from the wrong secret is rejected", () => {
  assert.equal(verifyMetaSignature(BODY, sign(BODY, "attacker-secret"), SECRET), "invalid");
});

test("verifyMetaSignature: missing or malformed header is rejected", () => {
  assert.equal(verifyMetaSignature(BODY, null, SECRET), "invalid");
  assert.equal(verifyMetaSignature(BODY, "sha1=deadbeef", SECRET), "invalid");
  assert.equal(verifyMetaSignature(BODY, "sha256=notchex", SECRET), "invalid");
});

test("verifyMetaSignature: no secret configured reports 'unconfigured' (fail-open with loud log until launch)", () => {
  assert.equal(verifyMetaSignature(BODY, sign(BODY, SECRET), undefined), "unconfigured");
  assert.equal(verifyMetaSignature(BODY, null, ""), "unconfigured");
});
