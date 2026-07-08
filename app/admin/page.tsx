"use client";

import { useEffect, useState } from "react";
import Sidebar from "../components/Sidebar";
import ChatPanel from "../components/ChatPanel";
import JournalPanel from "../components/JournalPanel";
import { EMPTY_STATS, type ConversationSummary, type JournalStats, type MessageRow, type TradeRow } from "../components/types";

export default function DashboardPage() {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [trades, setTrades] = useState<TradeRow[]>([]);
  const [stats, setStats] = useState<JournalStats>(EMPTY_STATS);

  // Keep the sidebar live by polling the authenticated API. (The browser
  // Supabase client was removed: the public anon key must not be able to
  // read anything, so Realtime subscriptions are out.)
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      const res = await fetch("/api/conversations");
      if (!res.ok) return;
      const data = await res.json();
      if (!cancelled) setConversations(data.conversations ?? []);
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    const tick = async () => {
      const [mRes, tRes] = await Promise.all([
        fetch(`/api/conversations/${selectedId}/messages`),
        fetch(`/api/conversations/${selectedId}/trades`),
      ]);
      if (mRes.ok) {
        const data = await mRes.json();
        if (!cancelled) setMessages(data.messages ?? []);
      }
      if (tRes.ok) {
        const data = await tRes.json();
        if (!cancelled) {
          setTrades(data.trades ?? []);
          setStats(data.stats ?? EMPTY_STATS);
        }
      }
    };
    tick();
    const id = setInterval(tick, 4000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [selectedId]);

  const selectedConversation = conversations.find((c) => c.id === selectedId) ?? null;

  async function handleModeChange(mode: "agent" | "human") {
    if (!selectedId) return;
    setConversations((prev) => prev.map((c) => (c.id === selectedId ? { ...c, mode } : c)));
    await fetch(`/api/conversations/${selectedId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });
  }

  async function handleSend(text: string) {
    if (!selectedId) return;
    const res = await fetch(`/api/conversations/${selectedId}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.message) setMessages((prev) => [...prev, data.message]);
    }
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#0b141a]">
      <Sidebar conversations={conversations} selectedId={selectedId} onSelect={setSelectedId} />
      <ChatPanel
        conversation={selectedConversation}
        messages={messages}
        onModeChange={handleModeChange}
        onSend={handleSend}
      />
      <JournalPanel trades={trades} stats={stats} />
    </div>
  );
}
