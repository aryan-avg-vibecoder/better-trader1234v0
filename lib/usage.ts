import type { SupabaseClient } from "@supabase/supabase-js";
// Relative import with extension (not "@/lib/…") so the node --test suite
// can load this file without a bundler.
import { sendAdminAlert } from "./whatsapp.ts";

// Credit monitoring — every Anthropic call reports its token usage here
// (via the engine's usage sink), it lands in the claude_usage day ledger,
// and the founder gets ONE WhatsApp alert per threshold per day when spend
// crosses 50% / 100% of the daily budget. Zero extra API calls.

// claude-haiku-4-5 pricing (USD per million tokens). If ANTHROPIC_MODEL is
// ever pointed at a pricier model, set these envs to match.
const INPUT_USD_PER_MTOK = Number(process.env.CLAUDE_INPUT_USD_PER_MTOK || 1);
const OUTPUT_USD_PER_MTOK = Number(process.env.CLAUDE_OUTPUT_USD_PER_MTOK || 5);
const DAILY_BUDGET_USD = Number(process.env.CLAUDE_DAILY_BUDGET_USD || 1);

const ALERT_LEVELS = [0.5, 1.0];

export interface ClaudeUsage {
  inputTokens: number;
  outputTokens: number;
}

export function estimateUsd(inputTokens: number, outputTokens: number): number {
  return (inputTokens * INPUT_USD_PER_MTOK + outputTokens * OUTPUT_USD_PER_MTOK) / 1_000_000;
}

// The business runs on IST days, so the ledger does too.
export function istDayKey(now: Date = new Date()): string {
  return new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

interface UsageRow {
  day: string;
  calls: number;
  input_tokens: number;
  output_tokens: number;
  alerted_levels: number[];
}

// Fire-and-forget from the caller's perspective — a ledger hiccup must never
// break a trader's message, so every failure path only logs.
export async function recordClaudeUsage(supabase: SupabaseClient, usage: ClaudeUsage): Promise<void> {
  try {
    const { data, error } = await supabase.rpc("record_claude_usage", {
      usage_day: istDayKey(),
      in_tokens: Math.max(0, Math.round(usage.inputTokens)),
      out_tokens: Math.max(0, Math.round(usage.outputTokens)),
    });
    if (error) {
      // Most likely the 0003 migration hasn't been applied yet — say so.
      console.error(
        "usage: record_claude_usage RPC failed (is supabase/migrations/0003_phase2_reliability.sql applied?)",
        error.message
      );
      return;
    }
    const row = data as UsageRow | null;
    if (!row) return;

    const spentUsd = estimateUsd(row.input_tokens, row.output_tokens);
    const alerted: number[] = Array.isArray(row.alerted_levels) ? row.alerted_levels : [];
    const crossed = ALERT_LEVELS.filter((lvl) => spentUsd >= DAILY_BUDGET_USD * lvl && !alerted.includes(lvl));
    if (!crossed.length) return;

    // Mark BEFORE alerting so a slow/failed alert can't double-fire on the
    // next call. Service role write; alerted_levels only ever grows.
    const { error: markErr } = await supabase
      .from("claude_usage")
      .update({ alerted_levels: [...alerted, ...crossed] })
      .eq("day", row.day);
    if (markErr) {
      console.error("usage: failed to mark alert levels", markErr.message);
      return; // don't alert unmarked — better one missed page than a page storm
    }

    const pct = Math.round((spentUsd / DAILY_BUDGET_USD) * 100);
    await sendAdminAlert(
      `📟 Better Trader · Claude spend today ≈ $${spentUsd.toFixed(3)} (${pct}% of the $${DAILY_BUDGET_USD} daily budget) — ` +
        `${row.calls} call(s), ${row.input_tokens.toLocaleString()} in / ${row.output_tokens.toLocaleString()} out tokens.`
    );
  } catch (err) {
    console.error("usage: recordClaudeUsage crashed (ignored)", err);
  }
}
