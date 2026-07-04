const GRAPH_VERSION = "v22.0";

export interface WhatsAppSendResult {
  ok: boolean;
  messageId?: string;
  error?: unknown;
}

export async function sendWhatsAppMessage(to: string, body: string): Promise<WhatsAppSendResult> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!phoneNumberId || !accessToken) {
    return { ok: false, error: "WhatsApp credentials are not configured" };
  }

  try {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { body, preview_url: false },
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      return { ok: false, error: json };
    }
    return { ok: true, messageId: json?.messages?.[0]?.id };
  } catch (error) {
    return { ok: false, error };
  }
}

// WhatsApp only allows free-form text within 24h of the user's last message;
// outside that window, business-initiated sends need an approved template.
export function withinTwentyFourHourWindow(lastUserMsgAt: string | null): boolean {
  if (!lastUserMsgAt) return false;
  const last = new Date(lastUserMsgAt).getTime();
  return Date.now() - last < 24 * 60 * 60 * 1000;
}
