import { err, ok, type Result } from './errors';
import type { ParentNotice, Trip } from './model';
import { childState, isCalendarDate, isInstant, markNotRiding } from './trip';

/** Malaysia has no daylight saving time: UTC+8 all year. */
const MYT_OFFSET_MINUTES = 8 * 60;
export const DEFAULT_CUTOFF_MINUTES = 30;
export const MAX_CUTOFF_MINUTES = 240;

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** True for a 24-hour clock time HH:MM. */
export function isClockTime(value: string): boolean {
  return HHMM_RE.test(value);
}

/** True for a whole number of minutes from 0 to MAX_CUTOFF_MINUTES. */
export function isCutoffMinutes(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= MAX_CUTOFF_MINUTES;
}

/** Milliseconds since the epoch of a Malaysia-time date (YYYY-MM-DD) and clock time (HH:MM). */
function mytToEpoch(date: string, hhmm: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = hhmm.split(':').map(Number) as [number, number];
  return Date.UTC(y, m - 1, d, hh, mm) - MYT_OFFSET_MINUTES * 60_000;
}

/** Formats an epoch time as a Malaysia-time ISO instant (e.g. 2026-12-10T06:00:00+08:00). */
export function toMytInstant(epochMs: number): string {
  const shifted = new Date(epochMs + MYT_OFFSET_MINUTES * 60_000);
  return `${shifted.toISOString().slice(0, 19)}+08:00`;
}

export interface TripCutoff {
  /** Scheduled departure as a Malaysia-time ISO instant. */
  readonly departureAt: string;
  /** Last moment a parent's "not riding" still changes the roll call, as a Malaysia-time ISO instant. */
  readonly cutoffAt: string;
  readonly cutoffMinutes: number;
}

/**
 * The cut-off for a trip: departure minus the cut-off minutes. Null when the trip has no scheduled
 * departure (then a parent's "not riding" changes the list until the trip ends).
 */
export function tripCutoff(trip: Trip): TripCutoff | null {
  if (trip.departureTime === undefined || !isClockTime(trip.departureTime)) return null;
  if (!isCalendarDate(trip.date)) return null;
  const minutes = trip.cutoffMinutes ?? DEFAULT_CUTOFF_MINUTES;
  const departure = mytToEpoch(trip.date, trip.departureTime);
  return {
    departureAt: toMytInstant(departure),
    cutoffAt: toMytInstant(departure - minutes * 60_000),
    cutoffMinutes: minutes
  };
}

export type ParentNoticeOutcome =
  /** Before the cut-off: the child is now "not riding" in the roll call. */
  | 'applied'
  /** After the cut-off: recorded as a notice for the driver; the roll call did not change. */
  | 'late_notice'
  /** The child was already "not riding". */
  | 'already_not_riding';

export interface ParentNoticeResult {
  readonly trip: Trip;
  readonly outcome: ParentNoticeOutcome;
}

function addNotice(trip: Trip, childId: string, at: string): Trip {
  const notices: ParentNotice[] = [...(trip.parentNotices ?? []), { childId, at }];
  return { ...trip, parentNotices: notices };
}

/**
 * Parent: "my child is not riding this trip".
 * - Before the cut-off (or when the trip has no departure time) and the child is still expected:
 *   the child becomes "not riding" in the roll call (the driver sees it).
 * - At or after the cut-off: stored as a notice for the driver; the roll call is not changed.
 * - Refused when the trip has ended, or when the child is already on board or dropped off.
 */
export function parentNotRiding(
  trip: Trip,
  childId: string,
  at: string
): Result<ParentNoticeResult> {
  if (!isInstant(at)) {
    return err(
      'invalid_time',
      `Time must be an ISO 8601 instant with a zone, got "${at}".`,
      'time_invalid',
      {
        at
      }
    );
  }
  const entry = trip.roster.find((r) => r.childId === childId);
  if (!entry) return err('unknown_child', 'This child is not on this trip.', 'child_not_on_trip');
  if (trip.status === 'ended') {
    return err(
      'trip_not_running',
      'This trip has ended; it can no longer receive notices.',
      'trip_ended_no_notices'
    );
  }
  if (trip.status === 'cancelled') {
    return err(
      'trip_not_running',
      'This trip was cancelled; it can no longer change.',
      'trip_cancelled_locked'
    );
  }
  const state = childState(trip, childId);
  if (state === 'not_riding') return ok({ trip, outcome: 'already_not_riding' });
  if (state === 'boarded' || state === 'dropped_off') {
    return err(
      'invalid_transition',
      `${entry.name} is already ${state === 'boarded' ? 'on board' : 'dropped off'}.`,
      state === 'boarded' ? 'already_boarded' : 'already_dropped_off',
      { name: entry.name }
    );
  }
  const cutoff = tripCutoff(trip);
  const late = cutoff !== null && Date.parse(at) >= Date.parse(cutoff.cutoffAt);
  if (late) return ok({ trip: addNotice(trip, childId, at), outcome: 'late_notice' });
  // Before the cut-off. A child the driver already marked absent stays absent: the list is the same
  // for the driver, so just confirm.
  if (state === 'absent') return ok({ trip, outcome: 'already_not_riding' });
  const marked = markNotRiding(trip, childId, at);
  if (!marked.ok) return marked;
  return ok({ trip: marked.value, outcome: 'applied' });
}

/** Late parent notices for a child, oldest first. */
export function parentNoticesFor(trip: Trip, childId: string): ParentNotice[] {
  return (trip.parentNotices ?? []).filter((n) => n.childId === childId);
}
