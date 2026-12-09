import type { Trip } from './model';

/** How many past trips are kept on the device. Older ones are dropped when a new one is added. */
export const HISTORY_LIMIT = 30;

/** True when two stored trips are the same recorded trip (same id, started and ended at the same instants). */
export function sameRecordedTrip(a: Trip, b: Trip): boolean {
  return a.id === b.id && a.startedAt === b.startedAt && a.endedAt === b.endedAt;
}

/** Newest first: later trip date first, then the later end time (ISO instants compared as points in time). */
function newestFirst(a: Trip, b: Trip): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  const ea = a.endedAt ? Date.parse(a.endedAt) : 0;
  const eb = b.endedAt ? Date.parse(b.endedAt) : 0;
  return eb - ea;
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
 * Adds a finished trip to the history when the next trip replaces it. Only ended trips are kept:
 * a running trip cannot be replaced, and a planned trip with nothing recorded has nothing to keep.
 * Returns the same array when nothing was added.
 */
export function archiveTrip(
  history: readonly Trip[],
  trip: Trip,
  limit = HISTORY_LIMIT
): readonly Trip[] {
  if (trip.status !== 'ended') return history;
  if (history.some((h) => sameRecordedTrip(h, trip))) return history;
  return normalizeHistory([trip, ...history], limit);
}
