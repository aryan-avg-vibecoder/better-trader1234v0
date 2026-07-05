-- Security hardening (pre-launch P0): the public anon key ships inside the
-- dashboard's JS bundle, so with these read policies ANYONE could read every
-- trader's phone number, chats, and P&L straight from the Supabase REST API.
--
-- The dashboard no longer uses a browser Supabase client (it polls the
-- Basic-Auth-protected Next.js API instead), so anon needs NO access at all.
-- RLS stays enabled; with zero policies for anon, every anon request is
-- denied by default. The service role (server routes / crons) is unaffected.

drop policy if exists "anon read conversations" on conversations;
drop policy if exists "anon read messages" on messages;
drop policy if exists "anon read trades" on trades;

-- Realtime was only consumed by the dashboard's anon client; removing the
-- tables from the publication stops change events from being broadcast at
-- all (belt and braces — anon could no longer read them anyway).
alter publication supabase_realtime drop table messages;
alter publication supabase_realtime drop table trades;
alter publication supabase_realtime drop table conversations;
