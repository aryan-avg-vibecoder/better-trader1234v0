"use client";

import { useCallback, useEffect, useState } from "react";
import Sidebar from "./components/Sidebar";
import ChatPanel from "./components/ChatPanel";
import JournalPanel from "./components/JournalPanel";
import { createBrowserSupabase } from "@/lib/supabase";
import { EMPTY_STATS, type ConversationSummary, type JournalStats, type MessageRow, type TradeRow } from "./components/types";

export default function DashboardPage() {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [trades, setTrades] = useState<TradeRow[]>([]);
  const [stats, setStats] = useState<JournalStats>(EMPTY_STATS);

  const refreshConversations = useCallback(async () => {
    const res = await fetch("/api/conversations");
    if (!res.ok) return;
    const data = await res.json();
    setConversations(data.conversations ?? []);
  }, []);

  const refreshMessages = useCallback(async (id: string) => {
    const res = await fetch(`/api/conversations/${id}/messages`);
    if (!res.ok) return;
    const data = await res.json();
    setMessages(data.messages ?? []);
  }, []);

  const refreshTrades = useCallback(async (id: string) => {
    const res = await fetch(`/api/conversations/${id}/trades`);
    if (!res.ok) return;
    const data = await res.json();
    setTrades(data.trades ?? []);
    setStats(data.stats ?? EMPTY_STATS);
  }, []);

  useEffect(() => {
    refreshConversations();
  }, [refreshConversations]);

  // Keep the sidebar live: any conversation insert/update (new trader, a
  // bumped last-message timestamp, a mode flip) refetches the light list.
  useEffect(() => {
    const supabase = createBrowserSupabase();
    const channel = supabase
      .channel("conversations-list")
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, () => {
        refreshConversations();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [refreshConversations]);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      setTrades([]);
      setStats(EMPTY_STATS);
      return;
    }
    refreshMessages(selectedId);
    refreshTrades(selectedId);

    const supabase = createBrowserSupabase();
    const channel = supabase
      .channel(`conversation-${selectedId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${selectedId}` },
        (payload) => {
          setMessages((prev) => [...prev, payload.new as MessageRow]);
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "trades", filter: `conversation_id=eq.${selectedId}` },
        () => {
          refreshTrades(selectedId);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedId, refreshMessages, refreshTrades]);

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
