import { err, ok, type Result } from './errors';
import type { Child, Direction, Route, Stop } from './model';

export interface RouteInput {
  readonly id: string;
  readonly name: string;
  readonly direction: Direction;
  /** Stops in driving order. */
  readonly stops: readonly Stop[];
}

/** Builds a route after checking it has a name, at least one stop, and unique stop ids and names. */
export function createRoute(input: RouteInput): Result<Route> {
  if (input.id.trim() === '')
    return err('invalid_route', 'Route id is required.', 'route_id_required');
  if (input.name.trim() === '')
    return err('invalid_route', 'Route name is required.', 'route_name_required');
  if (input.stops.length === 0)
    return err('invalid_route', 'A route needs at least one stop.', 'route_needs_stop');
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const stop of input.stops) {
    if (stop.id.trim() === '' || stop.name.trim() === '') {
      return err('invalid_route', 'Every stop needs an id and a name.', 'stop_needs_id_and_name');
    }
    if (ids.has(stop.id))
      return err('invalid_route', `Duplicate stop id "${stop.id}".`, 'duplicate_stop_id', {
        id: stop.id
      });
    const key = stop.name.trim().toLowerCase();
    if (names.has(key))
      return err('invalid_route', `Duplicate stop name "${stop.name}".`, 'duplicate_stop_name', {
        name: stop.name
      });
    ids.add(stop.id);
    names.add(key);
  }
  return ok({
    id: input.id,
    name: input.name.trim(),
    direction: input.direction,
    stops: input.stops.map((s) => Object.freeze({ id: s.id, name: s.name.trim() }))
  });
}

/** Checks that a child can ride this route: same route id and a stop that is on the route. */
export function checkChildOnRoute(route: Route, child: Child): Result<void> {
  if (child.routeId !== route.id) {
    return err(
      'child_not_on_route',
      `${child.name} is not on route ${route.name}.`,
      'child_not_on_route',
      {
        child: child.name,
        route: route.name
      }
    );
  }
  if (!route.stops.some((s) => s.id === child.stopId)) {
    return err(
      'child_not_on_route',
      `${child.name}'s stop is not on route ${route.name}.`,
      'child_stop_not_on_route',
      { child: child.name, route: route.name }
    );
  }
  return ok(undefined);
}
