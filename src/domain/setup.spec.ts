import { describe, expect, it } from 'vitest';
import {
  addChild,
  addRoute,
  addStop,
  childrenOnRoute,
  moveStop,
  planTrip,
  removeRoute,
  removeStop,
  renameStop,
  setChildActive,
  updateChild,
  updateRoute,
  type Result,
  type Setup
} from './index';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
}

function code<T>(r: Result<T>): string {
  return r.ok ? 'ok' : r.error.code;
}

/** Two routes: morning (3 stops) and afternoon (1 stop), five children. */
function sample(): Setup {
  let s: Setup = { routes: [], children: [] };
  s = unwrap(addRoute(s, { id: 'r1', name: 'Van 1 · morning', direction: 'to_school' }));
  s = unwrap(addRoute(s, { id: 'r2', name: 'Van 1 · afternoon', direction: 'to_home' }));
  s = unwrap(addStop(s, 'r1', { id: 's1', name: 'Taman Contoh' }));
  s = unwrap(addStop(s, 'r1', { id: 's2', name: 'Flat Sri Contoh' }));
  s = unwrap(addStop(s, 'r1', { id: 's3', name: 'Kampung Contoh' }));
  s = unwrap(addStop(s, 'r2', { id: 's4', name: 'Sekolah Contoh' }));
  s = unwrap(addChild(s, { id: 'c1', name: 'Aiman (demo)', routeId: 'r1', stopId: 's2' }));
  s = unwrap(addChild(s, { id: 'c2', name: 'Bala (demo)', routeId: 'r1', stopId: 's1' }));
  s = unwrap(addChild(s, { id: 'c3', name: 'Mei Ling (demo)', routeId: 'r1', stopId: 's1' }));
  return s;
}

const stopNames = (s: Setup, routeId: string) =>
  s.routes.find((r) => r.id === routeId)?.stops.map((x) => x.name);

describe('routes', () => {
  it('adds routes with no stops and trimmed names', () => {
    const s = unwrap(
      addRoute({ routes: [], children: [] }, { id: 'r', name: '  Van   2 ', direction: 'to_home' })
    );
    expect(s.routes).toEqual([{ id: 'r', name: 'Van 2', direction: 'to_home', stops: [] }]);
  });

  it('refuses empty, too long and duplicate route names and ids', () => {
    const s = sample();
    expect(code(addRoute(s, { id: 'x', name: '   ', direction: 'to_home' }))).toBe('invalid_route');
    expect(code(addRoute(s, { id: 'x', name: 'a'.repeat(61), direction: 'to_home' }))).toBe(
      'invalid_route'
    );
    expect(code(addRoute(s, { id: 'x', name: 'van 1 · MORNING', direction: 'to_home' }))).toBe(
      'duplicate'
    );
    expect(code(addRoute(s, { id: 'r1', name: 'Other', direction: 'to_home' }))).toBe('duplicate');
    expect(code(addRoute(s, { id: 'x', name: 'Other', direction: 'sideways' as 'to_home' }))).toBe(
      'invalid_route'
    );
  });

  it('renames a route and changes its direction, but not to another route name', () => {
    const s = sample();
    const renamed = unwrap(
      updateRoute(s, 'r2', { name: 'Van 2 · afternoon', direction: 'to_school' })
    );
    expect(renamed.routes[1]).toMatchObject({ name: 'Van 2 · afternoon', direction: 'to_school' });
    expect(code(updateRoute(s, 'r2', { name: 'Van 1 · morning', direction: 'to_home' }))).toBe(
      'duplicate'
    );
    expect(code(updateRoute(s, 'nope', { name: 'X', direction: 'to_home' }))).toBe('not_found');
  });

  it('removes a route only when no child is assigned', () => {
    const s = sample();
    const blocked = removeRoute(s, 'r1');
    expect(code(blocked)).toBe('in_use');
    expect(!blocked.ok && blocked.error.message).toContain('3 children');
    expect(unwrap(removeRoute(s, 'r2')).routes.map((r) => r.id)).toEqual(['r1']);
  });
});

describe('stops', () => {
  it('appends stops in driving order', () => {
    expect(stopNames(sample(), 'r1')).toEqual([
      'Taman Contoh',
      'Flat Sri Contoh',
      'Kampung Contoh'
    ]);
  });

  it('refuses duplicate stop names on the same route (case-insensitive) and duplicate ids', () => {
    const s = sample();
    expect(code(addStop(s, 'r1', { id: 'n', name: 'taman contoh' }))).toBe('duplicate');
    expect(code(addStop(s, 'r1', { id: 's4', name: 'New place' }))).toBe('duplicate');
    expect(code(addStop(s, 'r1', { id: 'n', name: '' }))).toBe('invalid_route');
    expect(code(addStop(s, 'missing', { id: 'n', name: 'New place' }))).toBe('not_found');
    // The same stop name on another route is fine.
    expect(code(addStop(s, 'r2', { id: 'n', name: 'Taman Contoh' }))).toBe('ok');
  });

  it('renames a stop', () => {
    const s = unwrap(renameStop(sample(), 'r1', 's2', 'Flat Baru Contoh'));
    expect(stopNames(s, 'r1')).toEqual(['Taman Contoh', 'Flat Baru Contoh', 'Kampung Contoh']);
    expect(code(renameStop(sample(), 'r1', 's2', 'Kampung Contoh'))).toBe('duplicate');
    expect(code(renameStop(sample(), 'r1', 'zz', 'X'))).toBe('not_found');
  });

  it('moves stops up and down and refuses moving past the ends', () => {
    const s = sample();
    expect(stopNames(unwrap(moveStop(s, 'r1', 's3', 'up')), 'r1')).toEqual([
      'Taman Contoh',
      'Kampung Contoh',
      'Flat Sri Contoh'
    ]);
    expect(stopNames(unwrap(moveStop(s, 'r1', 's1', 'down')), 'r1')).toEqual([
      'Flat Sri Contoh',
      'Taman Contoh',
      'Kampung Contoh'
    ]);
    expect(code(moveStop(s, 'r1', 's1', 'up'))).toBe('invalid_move');
    expect(code(moveStop(s, 'r1', 's3', 'down'))).toBe('invalid_move');
  });

  it('removes a stop only when no child is assigned to it', () => {
    const s = sample();
    expect(code(removeStop(s, 'r1', 's1'))).toBe('in_use');
    expect(stopNames(unwrap(removeStop(s, 'r1', 's3')), 'r1')).toEqual([
      'Taman Contoh',
      'Flat Sri Contoh'
    ]);
  });

  it('does not change the input setup', () => {
    const s = sample();
    const before = JSON.stringify(s);
    moveStop(s, 'r1', 's3', 'up');
    addStop(s, 'r1', { id: 'n', name: 'New' });
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('children', () => {
  it('adds an active child on a stop of the chosen route', () => {
    const s = unwrap(
      addChild(sample(), { id: 'c9', name: ' Siti (demo) ', routeId: 'r1', stopId: 's3' })
    );
    expect(s.children.at(-1)).toEqual({
      id: 'c9',
      name: 'Siti (demo)',
      routeId: 'r1',
      stopId: 's3',
      active: true
    });
  });

  it('refuses a child without a name, on an unknown route, or on a stop of another route', () => {
    const s = sample();
    expect(code(addChild(s, { id: 'c9', name: ' ', routeId: 'r1', stopId: 's1' }))).toBe(
      'invalid_child'
    );
    expect(code(addChild(s, { id: 'c9', name: 'X', routeId: 'zz', stopId: 's1' }))).toBe(
      'invalid_child'
    );
    expect(code(addChild(s, { id: 'c9', name: 'X', routeId: 'r1', stopId: 's4' }))).toBe(
      'invalid_child'
    );
    expect(code(addChild(s, { id: 'c1', name: 'X', routeId: 'r1', stopId: 's1' }))).toBe(
      'duplicate'
    );
  });

  it('moves a child to another route and stop, keeping the active flag', () => {
    let s = unwrap(setChildActive(sample(), 'c1', false));
    s = unwrap(updateChild(s, 'c1', { name: 'Aiman (demo)', routeId: 'r2', stopId: 's4' }));
    expect(s.children.find((c) => c.id === 'c1')).toMatchObject({
      routeId: 'r2',
      stopId: 's4',
      active: false
    });
    expect(code(updateChild(s, 'c1', { name: 'Aiman (demo)', routeId: 'r2', stopId: 's1' }))).toBe(
      'invalid_child'
    );
    expect(code(updateChild(s, 'zz', { name: 'A', routeId: 'r1', stopId: 's1' }))).toBe(
      'not_found'
    );
  });

  it('lists children of a route in driving order, then by name', () => {
    expect(childrenOnRoute(sample(), 'r1').map((c) => c.name)).toEqual([
      'Bala (demo)',
      'Mei Ling (demo)',
      'Aiman (demo)'
    ]);
  });

  it('inactive children are not put on a new trip planned from the setup', () => {
    const s = unwrap(setChildActive(sample(), 'c2', false));
    const route = s.routes[0]!;
    const trip = unwrap(planTrip({ id: 't', route, date: '2026-12-10', children: s.children }));
    expect(trip.roster.map((r) => r.name)).toEqual(['Mei Ling (demo)', 'Aiman (demo)']);
  });

  it('reordering stops changes the order of children on a new trip', () => {
    const s = unwrap(moveStop(sample(), 'r1', 's2', 'up'));
    const trip = unwrap(
      planTrip({ id: 't', route: s.routes[0]!, date: '2026-12-10', children: s.children })
    );
    expect(trip.roster.map((r) => r.name)).toEqual([
      'Aiman (demo)',
      'Bala (demo)',
      'Mei Ling (demo)'
    ]);
  });
});
