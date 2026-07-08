const GRAPH_VERSION = "v22.0";

// Transient Graph API failures (network blips, 429s, 5xx) get retried with a
// short backoff so a single hiccup can't silently eat a user's confirmation.
// Hard 4xx errors (bad token, unknown recipient, template rejected) don't heal
// with retries, so they fail fast.
const SEND_BACKOFF_MS = [400, 1200];

export interface WhatsAppSendResult {
  ok: boolean;
  messageId?: string;
  error?: unknown;
  attempts?: number;
}

function credentials(): { phoneNumberId: string; accessToken: string } | null {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!phoneNumberId || !accessToken) return null;
  return { phoneNumberId, accessToken };
}

async function postToGraph(
  payload: Record<string, unknown>
): Promise<WhatsAppSendResult & { retryable: boolean }> {
  const creds = credentials();
  if (!creds) {
    return { ok: false, error: "WhatsApp credentials are not configured", retryable: false };
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${creds.phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${creds.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      }
    );
    const json = await res.json();
    if (!res.ok) {
      return { ok: false, error: json, retryable: res.status === 429 || res.status >= 500 };
    }
    return { ok: true, messageId: json?.messages?.[0]?.id, retryable: false };
  } catch (error) {
    return { ok: false, error, retryable: true };
  }
}

async function sendWithRetry(payload: Record<string, unknown>): Promise<WhatsAppSendResult> {
  let last: WhatsAppSendResult & { retryable: boolean } = {
    ok: false,
    error: "not attempted",
    retryable: false,
  };
  for (let attempt = 0; attempt <= SEND_BACKOFF_MS.length; attempt++) {
    last = await postToGraph(payload);
    if (last.ok || !last.retryable) {
      return { ok: last.ok, messageId: last.messageId, error: last.error, attempts: attempt + 1 };
    }
    if (attempt < SEND_BACKOFF_MS.length) {
      console.warn(
        `whatsapp: send attempt ${attempt + 1} failed (retryable), retrying in ${SEND_BACKOFF_MS[attempt]}ms`
      );
      await new Promise((r) => setTimeout(r, SEND_BACKOFF_MS[attempt]));
    }
  }
  return { ok: false, error: last.error, attempts: SEND_BACKOFF_MS.length + 1 };
}

export async function sendWhatsAppMessage(to: string, body: string): Promise<WhatsAppSendResult> {
  return sendWithRetry({
    messaging_product: "whatsapp",
    to,
    type: "text",
    text: { body, preview_url: false },
  });
}

// Business-initiated message OUTSIDE the 24h service window — requires a
// template that was approved in Meta Business Manager. `bodyParams` fill the
// template's {{1}}, {{2}}… body variables in order (omit for a static body).
export async function sendWhatsAppTemplate(
  to: string,
  templateName: string,
  bodyParams: string[] = [],
  languageCode: string = process.env.WHATSAPP_TEMPLATE_LANG || "en"
): Promise<WhatsAppSendResult> {
  return sendWithRetry({
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: templateName,
      language: { code: languageCode },
      ...(bodyParams.length
        ? {
            components: [
              {
                type: "body",
                parameters: bodyParams.map((text) => ({ type: "text", text })),
              },
            ],
          }
        : {}),
    },
  });
}

// One-time-password delivery via an approved AUTHENTICATION-category template.
// This is the ONLY way to reach a user who hasn't messaged the business in the
// last 24h — i.e. every new signup. Free-form text (sendWhatsAppMessage) is
// silently rejected by Meta for cold recipients, which is why plain-text OTPs
// never arrive. Meta requires the code in BOTH the body ({{1}}) and the OTP
// button parameter (sub_type "url", index 0). The button/expiry/disclaimer are
// defined on the template itself at creation time.
export async function sendWhatsAppAuthCode(
  to: string,
  code: string,
  templateName: string,
  languageCode: string = process.env.WHATSAPP_TEMPLATE_LANG || "en"
): Promise<WhatsAppSendResult> {
  return sendWithRetry({
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: templateName,
      language: { code: languageCode },
      components: [
        { type: "body", parameters: [{ type: "text", text: code }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
      ],
    },
  });
}

// Ops alert to the founder's own WhatsApp (ALERT_PHONE env, digits with
// country code). Best-effort: failures are logged, never thrown, and it is
// only ever called ABOUT a problem — so it must not create recursion.
export async function sendAdminAlert(text: string): Promise<void> {
  const alertPhone = process.env.ALERT_PHONE;
  if (!alertPhone) {
    console.warn("sendAdminAlert: ALERT_PHONE not set — alert only logged:", text);
    return;
  }
  const result = await sendWhatsAppMessage(alertPhone, text);
  if (!result.ok) {
    console.error("sendAdminAlert: alert delivery ALSO failed", JSON.stringify(result.error)?.slice(0, 300));
  }
}

// WhatsApp only allows free-form text within 24h of the user's last message;
// outside that window, business-initiated sends need an approved template.
export function withinTwentyFourHourWindow(lastUserMsgAt: string | null): boolean {
  if (!lastUserMsgAt) return false;
  const last = new Date(lastUserMsgAt).getTime();
  return Date.now() - last < 24 * 60 * 60 * 1000;
}
