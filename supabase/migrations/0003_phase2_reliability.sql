-- Phase 2 — reliability: message processing ledger, per-conversation lease,
-- Claude usage ledger. All additive; safe to run on a live database.

-- ── 1. Message processing ledger ──────────────────────────────────────────
-- processed_at marks a user message as fully handled. A crash between insert
-- and reply leaves it NULL, so Meta's retry (or the next message's drain)
-- picks it up instead of being swallowed by the whatsapp_msg_id dedupe.
alter table messages add column if not exists processed_at timestamptz;

-- Everything already in the table was handled by the pre-ledger code path.
update messages set processed_at = created_at where processed_at is null;

create index if not exists idx_messages_unprocessed
  on messages (conversation_id, created_at)
  where processed_at is null and role = 'user';

-- ── 2. Per-conversation processing lease ──────────────────────────────────
-- Two webhook invocations for the same phone must not run the engine
-- concurrently (they'd clobber memory/pending_trade). The lease holder
-- drains ALL unprocessed messages in order; losers just store and exit.
alter table conversations add column if not exists processing_until timestamptz;

create or replace function acquire_conversation_lease(conv_id uuid, ttl_seconds int default 90)
returns boolean as $$
begin
  update conversations
     set processing_until = now() + make_interval(secs => ttl_seconds)
   where id = conv_id
     and (processing_until is null or processing_until < now());
  return found; -- expired leases (crashed holder) are stealable by design
end;
$$ language plpgsql;

create or replace function release_conversation_lease(conv_id uuid)
returns void as $$
begin
  update conversations set processing_until = null where id = conv_id;
end;
$$ language plpgsql;

-- Revoking PUBLIC strips the implicit grant service_role relies on — grant
-- it back explicitly; the webhook calls these via the service-role client.
revoke execute on function acquire_conversation_lease(uuid, int) from public, anon, authenticated;
revoke execute on function release_conversation_lease(uuid) from public, anon, authenticated;
grant execute on function acquire_conversation_lease(uuid, int) to service_role;
grant execute on function release_conversation_lease(uuid) to service_role;

-- ── 3. Claude usage ledger (credit monitoring) ────────────────────────────
-- One row per IST day, incremented atomically after every Anthropic call.
-- alerted_levels remembers which budget thresholds already paged the founder
-- today, so an alert fires once per level per day.
create table if not exists claude_usage (
  day date primary key,
  calls int not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  alerted_levels jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table claude_usage enable row level security; -- no anon policies: service role only

create or replace function record_claude_usage(usage_day date, in_tokens bigint, out_tokens bigint)
returns claude_usage as $$
declare row_out claude_usage;
begin
  insert into claude_usage (day, calls, input_tokens, output_tokens)
  values (usage_day, 1, in_tokens, out_tokens)
  on conflict (day) do update
    set calls = claude_usage.calls + 1,
        input_tokens = claude_usage.input_tokens + excluded.input_tokens,
        output_tokens = claude_usage.output_tokens + excluded.output_tokens,
        updated_at = now()
  returning * into row_out;
  return row_out;
end;
$$ language plpgsql;

revoke execute on function record_claude_usage(date, bigint, bigint) from public, anon, authenticated;
grant execute on function record_claude_usage(date, bigint, bigint) to service_role;
