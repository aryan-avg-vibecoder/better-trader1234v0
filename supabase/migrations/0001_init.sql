-- Better Trader — initial schema
-- Applied to project dxtrafsxjgjauxinrlte via the Supabase MCP on 2026-07-04
-- (as migrations create_bettertrader_schema + lock_down_trigger_function).
-- Kept here as the source-of-truth copy for new environments.

create extension if not exists pgcrypto;

create table if not exists conversations (
  id uuid default gen_random_uuid() primary key,
  phone text unique not null,
  name text,
  email text,
  mode text not null default 'agent' check (mode in ('agent', 'human')),
  memory jsonb not null default '{}'::jsonb,          -- per-customer memory for personalization
  pending_trade jsonb,                                 -- held trade awaiting `confirm`
  last_user_msg_at timestamp with time zone,           -- for the 24h WhatsApp window check
  updated_at timestamp with time zone default now(),
  created_at timestamp with time zone default now()
);

create table if not exists messages (
  id uuid default gen_random_uuid() primary key,
  conversation_id uuid references conversations(id) on delete cascade not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  whatsapp_msg_id text unique,
  created_at timestamp with time zone default now()
);

create table if not exists trades (
  id uuid default gen_random_uuid() primary key,
  conversation_id uuid references conversations(id) on delete cascade not null,
  instrument text not null,
  strike numeric,
  option_type text check (option_type in ('CE', 'PE', 'FUT')),
  side text check (side in ('buy', 'sell')),
  lots numeric,
  entry numeric,
  exit numeric,
  stated_pnl numeric,
  computed_pnl numeric,
  final_pnl numeric,                                   -- stated preferred, else computed
  setup text,
  conviction int,
  plan_adherent boolean,
  notes text,
  signature text,                                      -- duplicate detection
  validated_against_market boolean default false,
  created_at timestamp with time zone default now()
);

create index if not exists idx_messages_conversation on messages(conversation_id);
create index if not exists idx_conversations_updated on conversations(updated_at desc);
create index if not exists idx_trades_conversation on trades(conversation_id, created_at desc);

-- Keep conversations.updated_at fresh whenever a message lands, so the
-- dashboard sidebar can sort by latest activity with a single column.
create or replace function touch_conversation_updated_at()
returns trigger as $$
begin
  update conversations set updated_at = now() where id = new.conversation_id;
  return new;
end;
$$ language plpgsql;

-- The trigger only ever fires on inserts done by the service role (anon has
-- no insert policy), so nobody needs to call this via /rest/v1/rpc.
revoke execute on function touch_conversation_updated_at() from public, anon, authenticated;

drop trigger if exists trg_touch_conversation on messages;
create trigger trg_touch_conversation
  after insert on messages
  for each row execute function touch_conversation_updated_at();

-- Enable Realtime for the dashboard's live chat + journal subscriptions.
alter publication supabase_realtime add table messages;
alter publication supabase_realtime add table trades;
alter publication supabase_realtime add table conversations;

-- The dashboard's browser client uses the public anon key for Realtime
-- subscriptions (webhook/cron/mutations always go through server routes
-- using the service-role key, which bypasses RLS entirely). Without RLS,
-- the anon key — which ships in client JS — would let anyone read or write
-- every trader's phone number and trade history directly via Supabase.
-- Lock it down to read-only for anon; there is no anon insert/update/delete
-- policy, so those are denied by default once RLS is enabled.
alter table conversations enable row level security;
alter table messages enable row level security;
alter table trades enable row level security;

create policy "anon read conversations" on conversations for select to anon using (true);
create policy "anon read messages" on messages for select to anon using (true);
create policy "anon read trades" on trades for select to anon using (true);
