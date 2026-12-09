import type { RollCallKind, Trip } from './model';

export type TimelineKind = 'trip_started' | 'trip_ended' | Exclude<RollCallKind, 'undo'>;

export interface TimelineEntry {
  readonly kind: TimelineKind;
  /** ISO 8601 instant, as recorded. */
  readonly at: string;
}

/**
 * What happened to one child on a trip, oldest first, for the parent: when the trip started, the
 * child's roll-call events that still count (an `undo` removes the child's latest one, exactly as
 * the roll call does), and when the trip ended. Derived from the append-only log; nothing is stored.
 * Entries at the same instant keep this order: trip started, the child's events in seq order,
 * trip ended.
 */
export function childTimeline(trip: Trip, childId: string): TimelineEntry[] {
  if (!trip.roster.some((r) => r.childId === childId)) return [];
  const effective: TimelineEntry[] = [];
  for (const e of [...trip.events].sort((a, b) => a.seq - b.seq)) {
    if (e.childId !== childId) continue;
    if (e.kind === 'undo') effective.pop();
    else effective.push({ kind: e.kind, at: e.at });
  }
  const entries: TimelineEntry[] = [
    ...(trip.startedAt ? [{ kind: 'trip_started' as const, at: trip.startedAt }] : []),
    ...effective,
    ...(trip.endedAt ? [{ kind: 'trip_ended' as const, at: trip.endedAt }] : [])
  ];
  // Stable sort by the instant (offsets may differ: +08:00 and Z compare as points in time).
  return entries
    .map((entry, i) => ({ entry, i, t: Date.parse(entry.at) }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map((x) => x.entry);
}
