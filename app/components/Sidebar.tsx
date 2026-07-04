"use client";

import type { ConversationSummary } from "./types";

function timeLabel(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })
    : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" });
}

export default function Sidebar({
  conversations,
  selectedId,
  onSelect,
}: {
  conversations: ConversationSummary[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <aside className="flex h-full w-full max-w-xs shrink-0 flex-col border-r border-zinc-800 bg-[#111b21]">
      <div className="border-b border-zinc-800 px-4 py-4">
        <h1 className="text-sm font-semibold tracking-wide text-zinc-100">Better Trader · Journal Coach</h1>
        <p className="text-xs text-zinc-500">
          {conversations.length} conversation{conversations.length === 1 ? "" : "s"}
        </p>
      </div>
      <div className="flex-1 overflow-y-auto">
        {conversations.map((c) => {
          const active = c.id === selectedId;
          return (
            <button
              key={c.id}
              onClick={() => onSelect(c.id)}
              className={`flex w-full flex-col gap-1 border-b border-zinc-800/60 px-4 py-3 text-left transition-colors ${
                active ? "bg-[#2a3942]" : "hover:bg-[#1a2329]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium text-zinc-100">{c.name || c.phone}</span>
                <span className="shrink-0 text-[10px] text-zinc-500">
                  {timeLabel(c.lastMessage?.created_at ?? c.updated_at)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs text-zinc-400">{c.lastMessage?.content ?? "No messages yet"}</span>
                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                    c.mode === "agent" ? "bg-emerald-900 text-emerald-300" : "bg-orange-900 text-orange-300"
                  }`}
                >
                  {c.mode}
                </span>
              </div>
            </button>
          );
        })}
        {conversations.length === 0 && (
          <p className="px-4 py-6 text-center text-xs text-zinc-500">
            No conversations yet — they&apos;ll appear here once a trader texts in.
          </p>
        )}
      </div>
    </aside>
  );
}
