-- OTP phone verification for website signup. The account + welcome text are
-- created only AFTER the 6-digit code is verified, so a signup can no longer
-- fire an unsolicited WhatsApp to a number the requester doesn't control.
--
-- A pending signup is staged here (never in `conversations`) so unverified
-- attempts don't pollute the journal table. password_hash is already scrypt'd
-- by the app; otp_hash is an HMAC (never the raw code). Service role only.

create table if not exists phone_verifications (
  phone text primary key,
  otp_hash text not null,
  attempts int not null default 0,
  name text not null,
  email text not null,
  broker text not null,
  password_hash text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_phone_verifications_expiry on phone_verifications (expires_at);
alter table phone_verifications enable row level security; -- no anon policies

-- Opportunistic GC of expired / abandoned verifications.
create or replace function prune_phone_verifications()
returns void as $$
  delete from phone_verifications where expires_at < now();
$$ language sql;
revoke execute on function prune_phone_verifications() from public, anon, authenticated;
grant execute on function prune_phone_verifications() to service_role;
