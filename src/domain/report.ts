import type { ChildState, Trip } from './model';
import { childTimeline } from './timeline';
import { childStates } from './trip';

/** One child's line in a trip report: final state and the time of each roll-call step that still counts. */
export interface ReportRow {
  readonly childId: string;
  readonly name: string;
  readonly stopId: string;
  readonly state: ChildState;
  readonly boardedAt?: string;
  readonly droppedOffAt?: string;
  readonly absentAt?: string;
  readonly notRidingAt?: string;
}

/**
 * A trip's roll call as report rows, in route order (the roster order). Times come from the
 * child's effective timeline, so undone events do not count. A child marked absent who then turned
 * up keeps both times (absent, then boarded), which is what happened. Derived from the append-only
 * log; nothing is stored.
 */
export function tripReport(trip: Trip): ReportRow[] {
  const states = childStates(trip);
  return trip.roster.map((r) => {
    const times: Partial<Record<'boarded' | 'dropped_off' | 'absent' | 'not_riding', string>> = {};
    for (const e of childTimeline(trip, r.childId)) {
      if (e.kind === 'trip_started' || e.kind === 'trip_ended') continue;
      times[e.kind] = e.at;
    }
    return {
      childId: r.childId,
      name: r.name,
      stopId: r.stopId,
      state: states.get(r.childId) ?? 'expected',
      ...(times.boarded !== undefined ? { boardedAt: times.boarded } : {}),
      ...(times.dropped_off !== undefined ? { droppedOffAt: times.dropped_off } : {}),
      ...(times.absent !== undefined ? { absentAt: times.absent } : {}),
      ...(times.not_riding !== undefined ? { notRidingAt: times.not_riding } : {})
    };
  });
}
