// IST (UTC+5:30, no DST) day/week boundaries expressed as UTC ISO strings,
// for querying timestamptz columns without needing a TZ database on the server.

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function istDayRangeUtc(offsetDays = 0): { startUtc: string; endUtc: string } {
  const shifted = new Date(Date.now() + IST_OFFSET_MS);
  const istMidnight = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + offsetDays);
  const startUtc = new Date(istMidnight - IST_OFFSET_MS);
  const endUtc = new Date(startUtc.getTime() + 24 * 60 * 60 * 1000);
  return { startUtc: startUtc.toISOString(), endUtc: endUtc.toISOString() };
}

// Monday 00:00 IST through the upcoming Monday 00:00 IST — the week
// containing "now", used for the Sunday-evening scorecard.
export function istWeekRangeUtc(): { startUtc: string; endUtc: string } {
  const shifted = new Date(Date.now() + IST_OFFSET_MS);
  const day = shifted.getUTCDay(); // 0 = Sunday .. 6 = Saturday
  const diffToMonday = day === 0 ? 6 : day - 1;
  const istMonday = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() - diffToMonday);
  const startUtc = new Date(istMonday - IST_OFFSET_MS);
  const endUtc = new Date(startUtc.getTime() + 7 * 24 * 60 * 60 * 1000);
  return { startUtc: startUtc.toISOString(), endUtc: endUtc.toISOString() };
}
