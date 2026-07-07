import type { SupabaseClient } from "@supabase/supabase-js";

// DB-backed fixed-window rate limiter. Serverless has no shared memory, so the
// counter lives in Supabase (same pattern the webhook uses for per-phone
// caps). One insert + one count per check.
//
// Fails OPEN on a DB error and logs loudly: if Supabase is unreachable the
// auth endpoints can't function anyway (they read/write the same DB), so
// locking users out on a blip would add an availability failure without any
// security gain.

export interface RateResult {
  allowed: boolean;
  count: number;
  retryAfterSec: number;
}

export async function rateLimit(
  supabase: SupabaseClient,
  bucket: string,
  limit: number,
  windowMs: number
): Promise<RateResult> {
  const since = new Date(Date.now() - windowMs).toISOString();
  try {
    const { error: insErr } = await supabase.from("rate_events").insert({ bucket });
    if (insErr) {
      console.error("ratelimit: insert failed (failing open)", insErr.message);
      return { allowed: true, count: 0, retryAfterSec: 0 };
    }
    const { count, error } = await supabase
      .from("rate_events")
      .select("id", { count: "exact", head: true })
      .eq("bucket", bucket)
      .gte("created_at", since);
    if (error) {
      console.error("ratelimit: count failed (failing open)", error.message);
      return { allowed: true, count: 0, retryAfterSec: 0 };
    }
    const n = count ?? 0;
    return { allowed: n <= limit, count: n, retryAfterSec: Math.ceil(windowMs / 1000) };
  } catch (err) {
    console.error("ratelimit: crashed (failing open)", err);
    return { allowed: true, count: 0, retryAfterSec: 0 };
  }
}

// Best-effort GC — call occasionally, never await-block a request on it.
export function pruneRateEvents(supabase: SupabaseClient): void {
  void supabase.rpc("prune_rate_events").then(({ error }) => {
    if (error) console.error("ratelimit: prune failed", error.message);
  });
}

// Vercel puts the real client IP first in x-forwarded-for. Never trust it for
// authz — it's spoofable — but it's a fine coarse key for rate limiting.
export function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0].trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}
