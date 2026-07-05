import crypto from "crypto";

export type SignatureCheck = "valid" | "invalid" | "unconfigured";

// Meta signs every webhook POST with the app secret over the RAW request
// body: `X-Hub-Signature-256: sha256=<hex hmac>`. Verifying it means only
// Meta can deliver messages — nobody else can inject trades into a journal
// or burn parser credits by hitting the public webhook URL.
export function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string | undefined
): SignatureCheck {
  if (!appSecret) return "unconfigured";
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return "invalid";

  const expected = crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const received = signatureHeader.slice("sha256=".length);
  if (received.length !== expected.length) return "invalid";

  return crypto.timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(received, "utf8"))
    ? "valid"
    : "invalid";
}
