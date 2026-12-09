import { err, ok, type DomainMessageKey, type Result } from './errors';
import type {
  Child,
  ChildState,
  RollCallEvent,
  RollCallKind,
  RosterEntry,
  Route,
  Trip
} from './model';
import { checkChildOnRoute } from './route';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written YYYY-MM-DD (rejects 2026-02-30). */
export function isCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** True for an ISO 8601 instant with a time and an explicit zone (Z or +08:00). */
export function isInstant(value: string): boolean {
  if (
    !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,3})?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/.test(
      value
    )
  ) {
    return false;
  }
  return !Number.isNaN(Date.parse(value)) && isCalendarDate(value.slice(0, 10));
}

export interface PlanTripInput {
  readonly id: string;
  readonly route: Route;
  /** All known children; only active children of this route are put on the trip's list. */
  readonly children: readonly Child[];
  readonly date: string;
}

/**
 * Plans a trip for a route on a date. The list of children is a snapshot in route order (stop order,
 * then name), so later changes to the route's children do not change a planned or running trip.
 */
export function planTrip(input: PlanTripInput): Result<Trip> {
  if (input.id.trim() === '')
    return err('invalid_route', 'Trip id is required.', 'trip_id_required');
  if (!isCalendarDate(input.date)) {
    return err(
      'invalid_date',
      `Trip date must be a real date YYYY-MM-DD, got "${input.date}".`,
      'trip_date_invalid',
      { date: input.date }
    );
  }
  const stopIndex = new Map(input.route.stops.map((s, i) => [s.id, i]));
  const roster: RosterEntry[] = [];
  const seen = new Set<string>();
  for (const child of input.children) {
    if (!child.active || child.routeId !== input.route.id) continue;
    const onRoute = checkChildOnRoute(input.route, child);
    if (!onRoute.ok) return onRoute;
    if (seen.has(child.id))
      return err('invalid_route', `Duplicate child id "${child.id}".`, 'duplicate_child_id', {
        id: child.id
      });
    seen.add(child.id);
    roster.push({
      childId: child.id,
      name: child.name,
      stopId: child.stopId,
      stopIndex: stopIndex.get(child.stopId) as number
    });
  }
  roster.sort((a, b) => a.stopIndex - b.stopIndex || a.name.localeCompare(b.name, 'en'));
  return ok({
    id: input.id,
    routeId: input.route.id,
    routeName: input.route.name,
    direction: input.route.direction,
    date: input.date,
    status: 'planned',
    roster,
    events: [],
    ...(input.route.departureTime !== undefined
      ? { departureTime: input.route.departureTime }
      : {}),
    ...(input.route.cutoffMinutes !== undefined ? { cutoffMinutes: input.route.cutoffMinutes } : {})
  });
}

function checkInstant(at: string): Result<void> {
  return isInstant(at)
    ? ok(undefined)
    : err(
        'invalid_time',
        `Time must be an ISO 8601 instant with a zone, got "${at}".`,
        'time_invalid',
        {
          at
        }
      );
}

function onRoster(trip: Trip, childId: string): RosterEntry | undefined {
  return trip.roster.find((r) => r.childId === childId);
}

function append(trip: Trip, childId: string, kind: RollCallKind, at: string): Trip {
  const event: RollCallEvent = { seq: trip.events.length + 1, childId, kind, at };
  return { ...trip, events: [...trip.events, event] };
}

export function startTrip(trip: Trip, at: string): Result<Trip> {
  if (trip.status === 'cancelled') return err(...notOpen(trip));
  if (trip.status !== 'planned') {
    return err(
      'trip_not_planned',
      `Trip is ${trip.status}; only a planned trip can start.`,
      'trip_not_planned',
      {
        status: trip.status
      }
    );
  }
  const t = checkInstant(at);
  if (!t.ok) return t;
  return ok({ ...trip, status: 'running', startedAt: at });
}

/**
 * Derives every roster child's state by replaying the event log in seq order.
 * `undo` removes the child's latest effective event (undo events themselves are never undone).
 */
export function childStates(trip: Trip): Map<string, ChildState> {
  const stacks = new Map<string, ChildState[]>();
  for (const r of trip.roster) stacks.set(r.childId, []);
  const ordered = [...trip.events].sort((a, b) => a.seq - b.seq);
  for (const e of ordered) {
    const stack = stacks.get(e.childId);
    if (!stack) continue; // events for children not on this trip are ignored (cannot be recorded)
    if (e.kind === 'undo') stack.pop();
    else stack.push(e.kind);
  }
  const states = new Map<string, ChildState>();
  for (const [childId, stack] of stacks) {
    states.set(childId, stack.length === 0 ? 'expected' : (stack[stack.length - 1] as ChildState));
  }
  return states;
}

export function childState(trip: Trip, childId: string): ChildState | undefined {
  return childStates(trip).get(childId);
}

type Action = Exclude<RollCallKind, 'undo'>;

/** States from which each action is allowed. */
const ALLOWED_FROM: Record<Action, readonly ChildState[]> = {
  // The driver wins over an earlier "absent" or parent "not riding" if the child turns up.
  boarded: ['expected', 'absent', 'not_riding'],
  dropped_off: ['boarded'],
  absent: ['expected'],
  not_riding: ['expected']
};

function record(trip: Trip, childId: string, action: Action, at: string): Result<Trip> {
  // A parent can say "not riding today" before the van leaves; every driver action needs a running trip.
  const parentBeforeStart = action === 'not_riding' && trip.status === 'planned';
  if (trip.status !== 'running' && !parentBeforeStart) return err(...notOpen(trip));
  const entry = onRoster(trip, childId);
  if (!entry) return err('unknown_child', 'This child is not on this trip.', 'child_not_on_trip');
  const t = checkInstant(at);
  if (!t.ok) return t;
  const state = childState(trip, childId) as ChildState;
  if (!ALLOWED_FROM[action].includes(state)) {
    return err(
      'invalid_transition',
      `${entry.name} is ${label(state)}; cannot mark ${label(action)}.`,
      'invalid_transition',
      { name: entry.name, state, action }
    );
  }
  return ok(append(trip, childId, action, at));
}

function notOpen(trip: Trip): ['trip_not_running', string, DomainMessageKey] {
  if (trip.status === 'cancelled') {
    return [
      'trip_not_running',
      'This trip was cancelled; it can no longer change.',
      'trip_cancelled_locked'
    ];
  }
  return trip.status === 'planned'
    ? ['trip_not_running', 'Start the trip before recording the roll call.', 'start_trip_first']
    : [
        'trip_not_running',
        'This trip has ended; its roll call can no longer change.',
        'trip_ended_locked'
      ];
}

function label(s: ChildState | Action): string {
  return s.replace('_', ' ');
}

/** Driver: the child got on the van. */
export function board(trip: Trip, childId: string, at: string): Result<Trip> {
  return record(trip, childId, 'boarded', at);
}

/** Driver: the child got off the van (at school in the morning, at their stop in the afternoon). */
export function dropOff(trip: Trip, childId: string, at: string): Result<Trip> {
  return record(trip, childId, 'dropped_off', at);
}

/** Driver: the child did not come to the stop. */
export function markAbsent(trip: Trip, childId: string, at: string): Result<Trip> {
  return record(trip, childId, 'absent', at);
}

/** Parent: the child is not riding this trip (recorded before the child boards). */
export function markNotRiding(trip: Trip, childId: string, at: string): Result<Trip> {
  return record(trip, childId, 'not_riding', at);
}

/** Takes back the child's latest effective roll-call event (a mis-tap). */
export function undoLast(trip: Trip, childId: string, at: string): Result<Trip> {
  if (trip.status === 'ended' || trip.status === 'cancelled') return err(...notOpen(trip));
  const entry = onRoster(trip, childId);
  if (!entry) return err('unknown_child', 'This child is not on this trip.', 'child_not_on_trip');
  const t = checkInstant(at);
  if (!t.ok) return t;
  if (!hasEffectiveEvent(trip, childId)) {
    return err(
      'nothing_to_undo',
      `${entry.name} has no roll-call event to undo.`,
      'nothing_to_undo',
      {
        name: entry.name
      }
    );
  }
  // Before the trip starts only a parent's "not riding" can exist, so undo is fine there too.
  return ok(append(trip, childId, 'undo', at));
}

function hasEffectiveEvent(trip: Trip, childId: string): boolean {
  let depth = 0;
  for (const e of [...trip.events].sort((a, b) => a.seq - b.seq)) {
    if (e.childId !== childId) continue;
    depth = e.kind === 'undo' ? Math.max(0, depth - 1) : depth + 1;
  }
  return depth > 0;
}

/** Children marked on board (boarded and not yet dropped off), in route order. */
export function childrenOnBoard(trip: Trip): RosterEntry[] {
  const states = childStates(trip);
  return trip.roster.filter((r) => states.get(r.childId) === 'boarded');
}

/**
 * Ends a running trip. THE SAFETY RULE: refused while any child is still marked on board
 * ("no child left on the van"); the error lists those children in route order.
 */
export function endTrip(trip: Trip, at: string): Result<Trip> {
  if (trip.status === 'cancelled') return err(...notOpen(trip));
  if (trip.status !== 'running') {
    return err(
      'trip_not_running',
      trip.status === 'planned'
        ? 'A planned trip has not started.'
        : 'This trip has already ended.',
      trip.status === 'planned' ? 'trip_not_started' : 'trip_already_ended'
    );
  }
  const t = checkInstant(at);
  if (!t.ok) return t;
  const onBoard = childrenOnBoard(trip);
  if (onBoard.length > 0) {
    const names = onBoard.map((r) => r.name).join(', ');
    return err(
      'children_on_board',
      `Cannot end the trip: ${onBoard.length} ${onBoard.length === 1 ? 'child is' : 'children are'} still on board (${names}). Check the van.`,
      'children_still_on_board',
      { n: onBoard.length, names },
      onBoard.map((r) => ({ childId: r.childId, name: r.name }))
    );
  }
  return ok({ ...trip, status: 'ended', endedAt: at });
}

export interface TripSummary {
  readonly expected: number;
  readonly boarded: number;
  readonly droppedOff: number;
  readonly absent: number;
  readonly notRiding: number;
  /** True when the trip is running and nobody is on board. */
  readonly canEnd: boolean;
}

export function summarize(trip: Trip): TripSummary {
  const counts = { expected: 0, boarded: 0, dropped_off: 0, absent: 0, not_riding: 0 };
  for (const s of childStates(trip).values()) counts[s] += 1;
  return {
    expected: counts.expected,
    boarded: counts.boarded,
    droppedOff: counts.dropped_off,
    absent: counts.absent,
    notRiding: counts.not_riding,
    canEnd: trip.status === 'running' && counts.boarded === 0
  };
}
