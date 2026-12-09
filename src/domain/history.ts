import type { Trip } from './model';

/** How many past trips are kept on the device. Older ones are dropped when a new one is added. */
export const HISTORY_LIMIT = 30;

/**
 * True when two stored trips are the same recorded trip (same id, started, ended and cancelled at
 * the same instants). A trip cancelled and then planned again for the same route and day has the
 * same id, so the instants tell them apart.
 */
export function sameRecordedTrip(a: Trip, b: Trip): boolean {
  return (
    a.id === b.id &&
    a.startedAt === b.startedAt &&
    a.endedAt === b.endedAt &&
    a.cancelledAt === b.cancelledAt
  );
}

/** When a past trip finished: ended, or cancelled. */
function finishedAt(trip: Trip): number {
  const at = trip.endedAt ?? trip.cancelledAt;
  return at ? Date.parse(at) : 0;
}

/** True for a trip that can be kept as a past trip: ended, or cancelled. */
export function isFinished(trip: Trip): boolean {
  return trip.status === 'ended' || trip.status === 'cancelled';
}

/**
 * Newest first: later trip date first, then the later end (or cancel) time (ISO instants compared
 * as points in time).
 */
function newestFirst(a: Trip, b: Trip): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return finishedAt(b) - finishedAt(a);
}

/**
 * Puts past trips in display order (newest first), removes repeats of the same recorded trip and
 * keeps at most `limit` of them (the oldest are dropped). The input is not changed.
 */
export function normalizeHistory(history: readonly Trip[], limit = HISTORY_LIMIT): Trip[] {
  const unique: Trip[] = [];
  for (const trip of history) {
    if (!unique.some((u) => sameRecordedTrip(u, trip))) unique.push(trip);
  }
  // Array.prototype.sort is stable, so equal keys keep their earlier order.
  return unique.sort(newestFirst).slice(0, Math.max(0, limit));
}

/**
 * Adds a finished trip to the history when the next trip replaces it. Only ended and cancelled
 * trips are kept: a running trip cannot be replaced, and a planned trip with nothing recorded has
 * nothing to keep.
 * Returns the same array when nothing was added.
 */
export function archiveTrip(
  history: readonly Trip[],
  trip: Trip,
  limit = HISTORY_LIMIT
): readonly Trip[] {
  if (!isFinished(trip)) return history;
  if (history.some((h) => sameRecordedTrip(h, trip))) return history;
  return normalizeHistory([trip, ...history], limit);
}
