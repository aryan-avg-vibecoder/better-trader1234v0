// Stub for the weekly-review Google Meet invite. Wired up in the scorecard
// cron's interface but intentionally not implemented — Google OAuth setup is
// out of scope for this build. Swap the body for a real Calendar API call
// (service account or per-user OAuth) when that's ready.

export interface WeeklyReviewInvite {
  email: string;
  traderName: string | null;
  weekOf: string; // ISO date, Monday of the week being reviewed
}

export async function scheduleWeeklyReviewInvite(invite: WeeklyReviewInvite): Promise<{ ok: boolean }> {
  // TODO: create a Google Calendar event (Google Meet conferencing) via the
  // Calendar API, inviting `invite.email`. Requires Google OAuth credentials
  // that are not part of this build.
  void invite;
  return { ok: false };
}
