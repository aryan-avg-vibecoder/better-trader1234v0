export interface ConversationSummary {
  id: string;
  phone: string;
  name: string | null;
  mode: "agent" | "human";
  updated_at: string;
  last_user_msg_at: string | null;
  lastMessage: { content: string; role: "user" | "assistant"; created_at: string } | null;
}

export interface MessageRow {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export interface TradeRow {
  id: string;
  instrument: string;
  strike: number | null;
  option_type: "CE" | "PE" | "FUT" | null;
  side: "buy" | "sell" | null;
  lots: number | null;
  entry: number | null;
  exit: number | null;
  stated_pnl: number | null;
  computed_pnl: number | null;
  final_pnl: number | null;
  setup: string | null;
  conviction: number | null;
  plan_adherent: boolean | null;
  notes: string | null;
  created_at: string;
}

export interface JournalStats {
  count: number;
  netPnl: number;
  winRate: number;
  bestSetup: string | null;
  worstSetup: string | null;
  planAdherentPct: number | null;
}

export const EMPTY_STATS: JournalStats = {
  count: 0,
  netPnl: 0,
  winRate: 0,
  bestSetup: null,
  worstSetup: null,
  planAdherentPct: null,
};
