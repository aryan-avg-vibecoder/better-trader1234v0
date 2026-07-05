import { NextRequest, NextResponse } from "next/server";

// HTTP Basic Auth for the dashboard and its API routes. The WhatsApp webhook
// and the Vercel crons are excluded via the matcher below — they carry their
// own auth (Meta's X-Hub-Signature-256 / CRON_SECRET). Fails closed: if
// ADMIN_PASSWORD isn't configured, nothing behind the proxy is served.
const REALM = 'Basic realm="Better Trader dashboard", charset="UTF-8"';

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function proxy(req: NextRequest) {
  const expected = process.env.ADMIN_PASSWORD;
  const header = req.headers.get("authorization") ?? "";

  if (expected && header.startsWith("Basic ")) {
    try {
      const decoded = atob(header.slice("Basic ".length));
      const sep = decoded.indexOf(":");
      const user = decoded.slice(0, sep);
      const pass = decoded.slice(sep + 1);
      if (user === "bettertrader" && constantTimeEqual(pass, expected)) {
        return NextResponse.next();
      }
    } catch {
      // malformed base64 — falls through to 401
    }
  }

  return new NextResponse(
    expected ? "Authentication required" : "ADMIN_PASSWORD is not configured",
    { status: 401, headers: { "WWW-Authenticate": REALM } }
  );
}

export const config = {
  matcher: ["/((?!api/webhook|api/cron|_next|favicon.ico).*)"],
};
