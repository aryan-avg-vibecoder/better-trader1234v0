-- Security hardening: rate-limit ledger for the website auth endpoints, and a
-- unique index that closes the signup email race. Additive; safe on a live DB.

-- ── Rate-limit events ─────────────────────────────────────────────────────
-- One row per auth attempt, keyed by an opaque bucket ("login:ip:1.2.3.4",
-- "signup:phone:9198…"). A fixed-window count over this table gates login
-- (brute force / credential stuffing) and signup (WhatsApp welcome-spam to
-- arbitrary numbers). Service role only.
create table if not exists rate_events (
  id bigint generated always as identity primary key,
  bucket text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_rate_events_bucket on rate_events (bucket, created_at desc);
alter table rate_events enable row level security; -- no anon policies

-- Opportunistic GC so the table can't grow unbounded — anything older than a
-- day is well past every window we enforce.
create or replace function prune_rate_events()
returns void as $$
  delete from rate_events where created_at < now() - interval '1 day';
$$ language sql;
revoke execute on function prune_rate_events() from public, anon, authenticated;
grant execute on function prune_rate_events() to service_role;

-- ── Close the signup email race ───────────────────────────────────────────
-- Signup checks email uniqueness with a SELECT then INSERT (TOCTOU). A
-- partial unique index makes the DB the source of truth. Only built when no
-- duplicate emails already exist, so applying this never fails on live data.
do $$
begin
  if exists (
    select 1 from conversations where email is not null group by email having count(*) > 1
  ) then
    raise notice 'uq_conversations_email skipped: duplicate emails present — dedupe first';
  else
    create unique index if not exists uq_conversations_email
      on conversations (email) where email is not null;
  end if;
end $$;
