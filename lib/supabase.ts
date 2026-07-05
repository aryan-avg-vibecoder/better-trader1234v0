import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// NOTE: there is deliberately no browser Supabase client here. The anon key
// ships in client JS, so it must not be able to read anything — all data
// access goes through authenticated server routes (see proxy.ts), and
// the anon read policies were dropped in 0002_drop_anon_read.sql.

// Server-only instance — service role key, bypasses RLS. Never import this
// from a client component; it must only ever run in route handlers / cron.
let _serviceClient: SupabaseClient | null = null;
export function supabaseAdmin(): SupabaseClient {
  if (_serviceClient) return _serviceClient;
  _serviceClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
  return _serviceClient;
}
