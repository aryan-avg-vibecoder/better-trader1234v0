import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Browser/client-safe instance — anon key only, respects RLS.
export function createBrowserSupabase(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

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
