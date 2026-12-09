/**
 * Data model for jemput. Everything here is plain, immutable data: commands in `trip.ts` return new
 * objects and never change their inputs.
 */

export type Direction = 'to_school' | 'to_home';

export interface Stop {
  readonly id: string;
  readonly name: string;
}

/** A van route in one direction. `stops` is in driving order. */
export interface Route {
  readonly id: string;
  readonly name: string;
  readonly direction: Direction;
  readonly stops: readonly Stop[];
  /** Scheduled departure, HH:MM Malaysia time. Optional. */
  readonly departureTime?: string;
  /** Minutes before departure after which a parent's "not riding" is only a notice. Default 30. */
  readonly cutoffMinutes?: number;
}

export interface Child {
  readonly id: string;
  readonly name: string;
  readonly routeId: string;
  /** Pickup stop (to school) or drop-off stop (to home) on the route. */
  readonly stopId: string;
  readonly active: boolean;
}

/** One child on a trip's list, copied from the route when the trip is planned (a snapshot). */
export interface RosterEntry {
  readonly childId: string;
  readonly name: string;
  readonly stopId: string;
  /** Index of the stop in the route's driving order (0 = first stop). */
  readonly stopIndex: number;
}

/** `cancelled`: a planned trip that will not run (see `cancelTrip`). */
export type TripStatus = 'planned' | 'running' | 'ended' | 'cancelled';

export type RollCallKind = 'boarded' | 'dropped_off' | 'absent' | 'not_riding' | 'undo';

/** An append-only roll-call event. The state of each child is derived by replaying the log. */
export interface RollCallEvent {
  /** 1, 2, 3, ... in the order the events were recorded. */
  readonly seq: number;
  readonly childId: string;
  readonly kind: RollCallKind;
  /** ISO 8601 instant given by the caller (the domain never reads the clock). */
  readonly at: string;
}

export interface Trip {
  readonly id: string;
  readonly routeId: string;
  readonly routeName: string;
  readonly direction: Direction;
  /** Calendar date of the trip, YYYY-MM-DD (Malaysia time). */
  readonly date: string;
  readonly status: TripStatus;
  /** Children on this trip, in stop order then name order. */
  readonly roster: readonly RosterEntry[];
  readonly events: readonly RollCallEvent[];
  readonly startedAt?: string;
  readonly endedAt?: string;
  /** Snapshot of the route's scheduled departure (HH:MM Malaysia time) when the trip was planned. */
  readonly departureTime?: string;
  /** Snapshot of the route's cut-off (minutes before departure). */
  readonly cutoffMinutes?: number;
  /** Parent "not riding" messages sent after the cut-off: shown to the driver, the list is not changed. */
  readonly parentNotices?: readonly ParentNotice[];
  /** Driver delay notices to the parents of this trip, oldest first (latest one is current). */
  readonly delayNotices?: readonly DelayNotice[];
  /** When a planned trip was cancelled (status `cancelled`). */
  readonly cancelledAt?: string;
  /** Why it was cancelled (status `cancelled`). */
  readonly cancelReason?: CancelReason;
}

export type CancelReason = 'school_holiday' | 'vehicle' | 'weather' | 'other';

export type DelayReason = 'traffic' | 'weather' | 'vehicle' | 'other';

/**
 * A driver's "the van is running late" message to the parents of one trip. `minutes` 0 means
 * "back on schedule" (it clears an earlier delay).
 */
export interface DelayNotice {
  readonly minutes: number;
  readonly reason: DelayReason;
  /** ISO 8601 instant given by the caller. */
  readonly at: string;
}

/** A parent's "not riding today" sent after the cut-off (or while the child could not be marked). */
export interface ParentNotice {
  readonly childId: string;
  /** ISO 8601 instant given by the caller. */
  readonly at: string;
}

/** A child's state in one trip, derived from the event log. */
export type ChildState = 'expected' | 'boarded' | 'dropped_off' | 'absent' | 'not_riding';
