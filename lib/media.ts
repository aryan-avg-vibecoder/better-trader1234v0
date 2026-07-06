// Non-text WhatsApp messages (screenshots, voice notes, stickers…) — the bot
// can't read them yet, but it must never go silent. Each kind gets an honest,
// helpful reply; an image/video/document CAPTION is still parsed as a trade.
// Pure module (no Meta/Supabase imports) so it's unit-testable offline.

export type MediaKind =
  | "image"
  | "video"
  | "audio"
  | "sticker"
  | "document"
  | "location"
  | "contacts"
  | "other";

export interface MediaInfo {
  kind: MediaKind;
  caption: string | null;
  // What goes into the journal-of-record messages table, e.g. "[📷 image] caption".
  storedContent: string;
  // Canned reply when there's no caption to parse.
  reply: string;
  // Prepended to the engine's reply when the caption WAS parsed as a trade.
  captionPrefix: string;
}

const EXAMPLE = "*bought 2 lots nifty 24500 CE at 118, sold 146*";

const KIND_CONFIG: Record<MediaKind, { emoji: string; reply: string; captionPrefix: string }> = {
  image: {
    emoji: "📷",
    reply: `I can't read chart screenshots yet 📷 (that's coming soon). Type the trade as text and I'll log it — e.g. ${EXAMPLE}.`,
    captionPrefix: "📷 Can't read the image itself yet — I went by your caption:\n\n",
  },
  video: {
    emoji: "🎬",
    reply: "Can't watch videos yet 🎬 — type the trade as text and I'll log it in seconds.",
    captionPrefix: "🎬 Can't watch the video itself — I went by your caption:\n\n",
  },
  audio: {
    emoji: "🎙️",
    reply: "Can't listen to voice notes yet 🎙️ (coming soon). Type the trade and I'll log it in seconds.",
    captionPrefix: "",
  },
  sticker: {
    emoji: "😄",
    reply: "Nice sticker 😄 When you're ready, text me a trade and I'll journal it.",
    captionPrefix: "",
  },
  document: {
    emoji: "📄",
    reply: "Can't open files yet 📄 — paste the trade as text and I'll log it.",
    captionPrefix: "📄 Can't open the file itself — I went by your caption:\n\n",
  },
  location: {
    emoji: "📍",
    reply: `I only journal trades, not locations 🙂 Text me a trade and I'll log it — e.g. ${EXAMPLE}.`,
    captionPrefix: "",
  },
  contacts: {
    emoji: "👤",
    reply: `I only journal trades 🙂 Text me one in plain language and I'll log it — e.g. ${EXAMPLE}.`,
    captionPrefix: "",
  },
  other: {
    emoji: "💬",
    reply: `I can only read text right now 🙏 Type your trade and I'll log it — e.g. ${EXAMPLE}.`,
    captionPrefix: "",
  },
};

const TYPE_TO_KIND: Record<string, MediaKind> = {
  image: "image",
  video: "video",
  audio: "audio",
  voice: "audio",
  sticker: "sticker",
  document: "document",
  location: "location",
  contacts: "contacts",
};

// `type` is Meta's message.type. Returns null for plain text (not media);
// reactions should be skipped entirely by the caller (they don't open a
// service window and deserve no lecture).
export function describeMedia(type: string, caption?: string | null): MediaInfo | null {
  if (type === "text") return null;
  const kind = TYPE_TO_KIND[type] ?? "other";
  const cfg = KIND_CONFIG[kind];
  const cleanCaption = caption?.trim() || null;
  return {
    kind,
    caption: cleanCaption,
    storedContent: `[${cfg.emoji} ${kind}]${cleanCaption ? ` ${cleanCaption}` : ""}`,
    reply: cfg.reply,
    captionPrefix: cfg.captionPrefix,
  };
}

// Reverse of storedContent — the webhook's drain loop processes messages from
// the DB (not from the in-flight Meta payload), so a stored "[📷 image] cap"
// must round-trip back into the same MediaInfo the live path would have used.
// Returns null for plain text content.
const STORED_MEDIA_RE = new RegExp(
  `^\\[\\S+ (${(Object.keys(KIND_CONFIG) as MediaKind[]).join("|")})\\]( ([\\s\\S]*))?$`
);

export function mediaInfoFromStored(content: string): MediaInfo | null {
  const m = content.match(STORED_MEDIA_RE);
  if (!m) return null;
  const kind = m[1] as MediaKind;
  const cfg = KIND_CONFIG[kind];
  const caption = m[3]?.trim() || null;
  return {
    kind,
    caption,
    storedContent: content,
    reply: cfg.reply,
    captionPrefix: cfg.captionPrefix,
  };
}
