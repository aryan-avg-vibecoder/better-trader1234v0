import { NextRequest, NextResponse } from "next/server";

// Cron routes are public URLs (Vercel Cron hits them with no built-in auth),
// so gate them on a shared secret to stop strangers from triggering nudges.
export function requireCronSecret(req: NextRequest): NextResponse | null {
  const auth = req.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET}`;
  if (!process.env.CRON_SECRET || auth !== expected) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}
