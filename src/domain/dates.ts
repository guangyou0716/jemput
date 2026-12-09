/** Malaysia has no daylight saving time: UTC+8 all year. */
const MYT_OFFSET_MS = 8 * 60 * 60_000;

/**
 * The Malaysia-time calendar date (YYYY-MM-DD) of an instant given as epoch milliseconds.
 * The caller passes the time (the domain never reads the clock), so tests can pin it.
 */
export function mytDate(epochMs: number): string {
  return new Date(epochMs + MYT_OFFSET_MS).toISOString().slice(0, 10);
}
