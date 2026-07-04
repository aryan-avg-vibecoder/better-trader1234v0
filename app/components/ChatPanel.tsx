"use client";

import { useEffect, useRef, useState } from "react";
import type { ConversationSummary, MessageRow } from "./types";

export default function ChatPanel({
  conversation,
  messages,
  onModeChange,
  onSend,
}: {
  conversation: ConversationSummary | null;
  messages: MessageRow[];
  onModeChange: (mode: "agent" | "human") => void;
  onSend: (text: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  if (!conversation) {
    return (
      <section className="flex flex-1 items-center justify-center bg-[#0b141a] text-sm text-zinc-500">
        Select a conversation to view the chat.
      </section>
    );
  }

  async function handleSend() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setDraft("");
    try {
      await onSend(text);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-[#0b141a]">
      <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-zinc-100">{conversation.name || conversation.phone}</p>
          <p className="truncate text-xs text-zinc-500">{conversation.phone}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-xs text-zinc-400">Mode</span>
          <div className="flex overflow-hidden rounded-full border border-zinc-700 text-xs">
            <button
              onClick={() => onModeChange("agent")}
              className={`px-3 py-1 font-medium transition-colors ${
                conversation.mode === "agent" ? "bg-emerald-700 text-white" : "text-zinc-400 hover:bg-zinc-800"
              }`}
            >
              Agent
            </button>
            <button
              onClick={() => onModeChange("human")}
              className={`px-3 py-1 font-medium transition-colors ${
                conversation.mode === "human" ? "bg-orange-700 text-white" : "text-zinc-400 hover:bg-zinc-800"
              }`}
            >
              Human
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto px-4 py-4">
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}>
            <div
              className={`max-w-[70%] rounded-lg px-3 py-2 text-sm shadow ${
                m.role === "user" ? "bg-[#202c33] text-zinc-100" : "bg-[#005c4b] text-zinc-50"
              }`}
            >
              <p className="whitespace-pre-wrap break-words">{m.content}</p>
              <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-zinc-400">
                <span>{m.role === "user" ? "Trader" : "AI"}</span>
                <span>·</span>
                <span>
                  {new Date(m.created_at).toLocaleTimeString("en-IN", {
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "Asia/Kolkata",
                  })}
                </span>
              </div>
            </div>
          </div>
        ))}
        {messages.length === 0 && <p className="text-center text-xs text-zinc-500">No messages yet.</p>}
        <div ref={bottomRef} />
      </div>

      <div className="flex items-center gap-2 border-t border-zinc-800 px-4 py-3">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={conversation.mode === "human" ? "Reply as yourself…" : "Send a manual override…"}
          className="flex-1 rounded-full border border-zinc-700 bg-[#202c33] px-4 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-600 focus:outline-none"
        />
        <button
          onClick={handleSend}
          disabled={sending || !draft.trim()}
          className="rounded-full bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Send
        </button>
      </div>
    </section>
  );
}
