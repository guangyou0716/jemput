import { err, ok, type DomainErrorCode, type Result } from './errors';
import type { Child, Direction, Route, Stop, Trip } from './model';
import { isClockTime, isCutoffMinutes, MAX_CUTOFF_MINUTES } from './parent';
import { planTrip } from './trip';

/**
 * Operator setup: the routes (with ordered stops) and the children assigned to them.
 * All functions are pure: they return a new Setup and never change their inputs.
 * Trips keep a snapshot of their roster, so setup changes never rewrite a planned or running trip.
 */
export interface Setup {
  readonly routes: readonly Route[];
  readonly children: readonly Child[];
}

export const NAME_MAX = 60;

const DIRECTIONS: readonly Direction[] = ['to_school', 'to_home'];

function clean(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

function key(name: string): string {
  return clean(name).toLocaleLowerCase('en');
}

type NameField = 'route' | 'stop' | 'child';
const FIELD_LABEL: Record<NameField, string> = {
  route: 'Route name',
  stop: 'Stop name',
  child: 'Child name'
};

function checkName(name: string, field: NameField, code: DomainErrorCode): Result<string> {
  const what = FIELD_LABEL[field];
  const cleaned = clean(name);
  if (cleaned === '') return err(code, `${what} is required.`, `${field}_name_required`);
  if (cleaned.length > NAME_MAX) {
    return err(code, `${what} must be ${NAME_MAX} characters or fewer.`, `${field}_name_too_long`, {
      max: NAME_MAX
    });
  }
  return ok(cleaned);
}

function findRoute(setup: Setup, routeId: string): Result<Route> {
  const route = setup.routes.find((r) => r.id === routeId);
  return route ? ok(route) : err('not_found', 'This route no longer exists.', 'route_gone');
}

function replaceRoute(setup: Setup, route: Route): Setup {
  return { ...setup, routes: setup.routes.map((r) => (r.id === route.id ? route : r)) };
}

export interface NewRouteInput {
  readonly id: string;
  readonly name: string;
  readonly direction: Direction;
}

/** Adds a route with no stops yet (stops are added afterwards, in driving order). */
export function addRoute(setup: Setup, input: NewRouteInput): Result<Setup> {
  if (input.id.trim() === '')
    return err('invalid_route', 'Route id is required.', 'route_id_required');
  if (setup.routes.some((r) => r.id === input.id)) {
    return err('duplicate', 'A route with this id already exists.', 'route_id_exists');
  }
  const name = checkName(input.name, 'route', 'invalid_route');
  if (!name.ok) return name;
  if (!DIRECTIONS.includes(input.direction)) {
    return err('invalid_route', 'Choose a direction: to school or to home.', 'choose_direction');
  }
  if (setup.routes.some((r) => key(r.name) === key(name.value))) {
    return err('duplicate', `A route named "${name.value}" already exists.`, 'route_name_exists', {
      name: name.value
    });
  }
  const route: Route = { id: input.id, name: name.value, direction: input.direction, stops: [] };
  return ok({ ...setup, routes: [...setup.routes, route] });
}

export function updateRoute(
  setup: Setup,
  routeId: string,
  changes: { readonly name: string; readonly direction: Direction }
): Result<Setup> {
  const found = findRoute(setup, routeId);
  if (!found.ok) return found;
  const name = checkName(changes.name, 'route', 'invalid_route');
  if (!name.ok) return name;
  if (!DIRECTIONS.includes(changes.direction)) {
    return err('invalid_route', 'Choose a direction: to school or to home.', 'choose_direction');
  }
  if (setup.routes.some((r) => r.id !== routeId && key(r.name) === key(name.value))) {
    return err('duplicate', `A route named "${name.value}" already exists.`, 'route_name_exists', {
      name: name.value
    });
  }
  return ok(
    replaceRoute(setup, { ...found.value, name: name.value, direction: changes.direction })
  );
}

export interface ScheduleInput {
  /** HH:MM Malaysia time, or '' / null for no scheduled departure. */
  readonly departureTime: string | null;
  readonly cutoffMinutes: number;
}

/**
 * Sets the route's scheduled departure and the parent's "not riding" cut-off (minutes before
 * departure). Applies to trips planned from now on; existing trips keep their snapshot.
 */
export function setRouteSchedule(
  setup: Setup,
  routeId: string,
  input: ScheduleInput
): Result<Setup> {
  const found = findRoute(setup, routeId);
  if (!found.ok) return found;
  const departure = input.departureTime === null ? '' : input.departureTime.trim();
  if (departure !== '' && !isClockTime(departure)) {
    return err('invalid_time', 'Departure time must be a 24-hour time HH:MM.', 'departure_invalid');
  }
  if (!isCutoffMinutes(input.cutoffMinutes)) {
    return err(
      'invalid_time',
      `The cut-off must be a whole number of minutes from 0 to ${MAX_CUTOFF_MINUTES}.`,
      'cutoff_invalid',
      { max: MAX_CUTOFF_MINUTES }
    );
  }
  const route: Route = {
    id: found.value.id,
    name: found.value.name,
    direction: found.value.direction,
    stops: found.value.stops,
    ...(departure === '' ? {} : { departureTime: departure }),
    cutoffMinutes: input.cutoffMinutes
  };
  return ok(replaceRoute(setup, route));
}

/** Removes a route. Refused while any child (active or not) is assigned to it. */
export function removeRoute(setup: Setup, routeId: string): Result<Setup> {
  const found = findRoute(setup, routeId);
  if (!found.ok) return found;
  const assigned = setup.children.filter((c) => c.routeId === routeId);
  if (assigned.length > 0) {
    return err(
      'in_use',
      `${found.value.name} still has ${assigned.length} ${assigned.length === 1 ? 'child' : 'children'}. Move or remove them first.`,
      'route_has_children',
      { route: found.value.name, n: assigned.length }
    );
  }
  return ok({ ...setup, routes: setup.routes.filter((r) => r.id !== routeId) });
}

export function addStop(
  setup: Setup,
  routeId: string,
  stop: { readonly id: string; readonly name: string }
): Result<Setup> {
  const found = findRoute(setup, routeId);
  if (!found.ok) return found;
  if (stop.id.trim() === '')
    return err('invalid_route', 'Stop id is required.', 'stop_id_required');
  if (setup.routes.some((r) => r.stops.some((s) => s.id === stop.id))) {
    return err('duplicate', 'A stop with this id already exists.', 'stop_id_exists');
  }
  const name = checkName(stop.name, 'stop', 'invalid_route');
  if (!name.ok) return name;
  if (found.value.stops.some((s) => key(s.name) === key(name.value))) {
    return err(
      'duplicate',
      `"${name.value}" is already a stop on ${found.value.name}.`,
      'stop_name_exists',
      {
        name: name.value,
        route: found.value.name
      }
    );
  }
  const stops: Stop[] = [...found.value.stops, { id: stop.id, name: name.value }];
  return ok(replaceRoute(setup, { ...found.value, stops }));
}

export function renameStop(
  setup: Setup,
  routeId: string,
  stopId: string,
  newName: string
): Result<Setup> {
  const found = findRoute(setup, routeId);
  if (!found.ok) return found;
  if (!found.value.stops.some((s) => s.id === stopId)) {
    return err('not_found', 'This stop is no longer on the route.', 'stop_gone');
  }
  const name = checkName(newName, 'stop', 'invalid_route');
  if (!name.ok) return name;
  if (found.value.stops.some((s) => s.id !== stopId && key(s.name) === key(name.value))) {
    return err(
      'duplicate',
      `"${name.value}" is already a stop on ${found.value.name}.`,
      'stop_name_exists',
      {
        name: name.value,
        route: found.value.name
      }
    );
  }
  const stops = found.value.stops.map((s) => (s.id === stopId ? { ...s, name: name.value } : s));
  return ok(replaceRoute(setup, { ...found.value, stops }));
}

/** Moves a stop one place earlier ('up') or later ('down') in the driving order. */
export function moveStop(
  setup: Setup,
  routeId: string,
  stopId: string,
  direction: 'up' | 'down'
): Result<Setup> {
  const found = findRoute(setup, routeId);
  if (!found.ok) return found;
  const stops = [...found.value.stops];
  const index = stops.findIndex((s) => s.id === stopId);
  if (index < 0) return err('not_found', 'This stop is no longer on the route.', 'stop_gone');
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= stops.length) {
    return err(
      'invalid_move',
      direction === 'up' ? 'This stop is already first.' : 'This stop is already last.',
      direction === 'up' ? 'stop_already_first' : 'stop_already_last'
    );
  }
  const a = stops[index] as Stop;
  stops[index] = stops[target] as Stop;
  stops[target] = a;
  return ok(replaceRoute(setup, { ...found.value, stops }));
}

/** Removes a stop. Refused while any child is assigned to it. */
export function removeStop(setup: Setup, routeId: string, stopId: string): Result<Setup> {
  const found = findRoute(setup, routeId);
  if (!found.ok) return found;
  const stop = found.value.stops.find((s) => s.id === stopId);
  if (!stop) return err('not_found', 'This stop is no longer on the route.', 'stop_gone');
  const assigned = setup.children.filter((c) => c.routeId === routeId && c.stopId === stopId);
  if (assigned.length > 0) {
    return err(
      'in_use',
      `${stop.name} still has ${assigned.length} ${assigned.length === 1 ? 'child' : 'children'} assigned. Move them to another stop first.`,
      'stop_has_children',
      { stop: stop.name, n: assigned.length }
    );
  }
  const stops = found.value.stops.filter((s) => s.id !== stopId);
  return ok(replaceRoute(setup, { ...found.value, stops }));
}

export interface ChildInput {
  readonly name: string;
  readonly routeId: string;
  readonly stopId: string;
}

function checkChildPlacement(setup: Setup, input: ChildInput): Result<string> {
  const name = checkName(input.name, 'child', 'invalid_child');
  if (!name.ok) return name;
  const route = setup.routes.find((r) => r.id === input.routeId);
  if (!route)
    return err('invalid_child', 'Choose a route for this child.', 'choose_route_for_child');
  if (!route.stops.some((s) => s.id === input.stopId)) {
    return err(
      'invalid_child',
      `Choose a stop on ${route.name} for this child.`,
      'choose_stop_for_child',
      {
        route: route.name
      }
    );
  }
  return name;
}

/** Adds an active child on a route at one of the route's stops. */
export function addChild(setup: Setup, input: ChildInput & { readonly id: string }): Result<Setup> {
  if (input.id.trim() === '')
    return err('invalid_child', 'Child id is required.', 'child_id_required');
  if (setup.children.some((c) => c.id === input.id)) {
    return err('duplicate', 'A child with this id already exists.', 'child_id_exists');
  }
  const name = checkChildPlacement(setup, input);
  if (!name.ok) return name;
  const child: Child = {
    id: input.id,
    name: name.value,
    routeId: input.routeId,
    stopId: input.stopId,
    active: true
  };
  return ok({ ...setup, children: [...setup.children, child] });
}

/** Changes a child's name, route and/or stop. */
export function updateChild(setup: Setup, childId: string, input: ChildInput): Result<Setup> {
  const child = setup.children.find((c) => c.id === childId);
  if (!child) return err('not_found', 'This child no longer exists.', 'child_gone');
  const name = checkChildPlacement(setup, input);
  if (!name.ok) return name;
  const updated: Child = {
    ...child,
    name: name.value,
    routeId: input.routeId,
    stopId: input.stopId
  };
  return ok({
    ...setup,
    children: setup.children.map((c) => (c.id === childId ? updated : c))
  });
}

/** Inactive children stay in the setup but are not put on new trips. */
export function setChildActive(setup: Setup, childId: string, active: boolean): Result<Setup> {
  const child = setup.children.find((c) => c.id === childId);
  if (!child) return err('not_found', 'This child no longer exists.', 'child_gone');
  return ok({
    ...setup,
    children: setup.children.map((c) => (c.id === childId ? { ...c, active } : c))
  });
}

/** Children assigned to a route, in stop (driving) order, then by name. */
export function childrenOnRoute(setup: Setup, routeId: string): Child[] {
  const route = setup.routes.find((r) => r.id === routeId);
  if (!route) return [];
  const order = new Map(route.stops.map((s, i) => [s.id, i]));
  return setup.children
    .filter((c) => c.routeId === routeId)
    .sort(
      (a, b) =>
        (order.get(a.stopId) ?? Number.MAX_SAFE_INTEGER) -
          (order.get(b.stopId) ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name, 'en')
    );
}

/** The id of the trip for a route on a date (one trip per route and date). */
export function tripId(routeId: string, date: string): string {
  return `trip-${routeId}-${date}`;
}

/**
 * Plans the next trip for a route in the setup on a date (YYYY-MM-DD, Malaysia time), with the
 * route's current children and schedule.
 */
export function planNextTrip(setup: Setup, routeId: string, date: string): Result<Trip> {
  const route = setup.routes.find((r) => r.id === routeId);
  if (!route) return err('not_found', 'This route no longer exists.', 'route_gone');
  return planTrip({ id: tripId(route.id, date), route, date, children: setup.children });
}

/**
 * True while a trip can still be swapped for another route or date without losing anything:
 * planned, with no roll-call events and no parent notices yet.
 */
export function canReplan(trip: Trip): boolean {
  return (
    trip.status === 'planned' &&
    trip.events.length === 0 &&
    (trip.parentNotices ?? []).length === 0 &&
    (trip.delayNotices ?? []).length === 0
  );
}
