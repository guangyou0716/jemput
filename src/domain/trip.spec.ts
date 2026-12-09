import { describe, expect, it } from 'vitest';
import {
  board,
  childState,
  childrenOnBoard,
  createRoute,
  dropOff,
  endTrip,
  isCalendarDate,
  isInstant,
  markAbsent,
  markNotRiding,
  planTrip,
  startTrip,
  summarize,
  undoLast,
  type Child,
  type Result,
  type Route,
  type Trip
} from './index';

const T0 = '2026-12-10T06:30:00+08:00';
const T1 = '2026-12-10T06:40:00+08:00';
const T2 = '2026-12-10T07:10:00+08:00';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`unexpected error ${r.error.code}: ${r.error.message}`);
  return r.value;
}

function code(r: Result<unknown>): string {
  return r.ok ? 'ok' : r.error.code;
}

const route: Route = unwrap(
  createRoute({
    id: 'r1',
    name: 'Van 1 morning',
    direction: 'to_school',
    stops: [
      { id: 's1', name: 'Taman Contoh' },
      { id: 's2', name: 'Flat Sri Contoh' },
      { id: 's3', name: 'SK Contoh' }
    ]
  })
);

const children: Child[] = [
  { id: 'c3', name: 'Chong Wei', routeId: 'r1', stopId: 's2', active: true },
  { id: 'c1', name: 'Aiman', routeId: 'r1', stopId: 's1', active: true },
  { id: 'c2', name: 'Bala', routeId: 'r1', stopId: 's1', active: true },
  { id: 'c4', name: 'Devi (left)', routeId: 'r1', stopId: 's2', active: false },
  { id: 'c9', name: 'Other route', routeId: 'r2', stopId: 'x1', active: true }
];

function planned(): Trip {
  return unwrap(planTrip({ id: 't1', route, children, date: '2026-12-10' }));
}

function running(): Trip {
  return unwrap(startTrip(planned(), T0));
}

describe('routes', () => {
  it('keeps stops in driving order and trims names', () => {
    const r = unwrap(
      createRoute({
        id: 'r',
        name: '  Van 2 ',
        direction: 'to_home',
        stops: [
          { id: 'a', name: ' School ' },
          { id: 'b', name: 'Home' }
        ]
      })
    );
    expect(r.name).toBe('Van 2');
    expect(r.stops.map((s) => s.name)).toEqual(['School', 'Home']);
  });

  it.each([
    ['no stops', { id: 'r', name: 'x', stops: [] }],
    ['blank name', { id: 'r', name: '  ', stops: [{ id: 'a', name: 'A' }] }],
    ['blank id', { id: '', name: 'x', stops: [{ id: 'a', name: 'A' }] }],
    [
      'duplicate stop id',
      {
        id: 'r',
        name: 'x',
        stops: [
          { id: 'a', name: 'A' },
          { id: 'a', name: 'B' }
        ]
      }
    ],
    [
      'duplicate stop name (case-insensitive)',
      {
        id: 'r',
        name: 'x',
        stops: [
          { id: 'a', name: 'Sekolah' },
          { id: 'b', name: 'sekolah' }
        ]
      }
    ],
    ['blank stop name', { id: 'r', name: 'x', stops: [{ id: 'a', name: ' ' }] }]
  ])('refuses a route with %s', (_label, input) => {
    expect(code(createRoute({ direction: 'to_school', ...input }))).toBe('invalid_route');
  });
});

describe('dates and times', () => {
  it.each(['2026-12-10', '2028-02-29', '2026-01-01'])('accepts %s', (d) => {
    expect(isCalendarDate(d)).toBe(true);
  });
  it.each(['2026-02-30', '2026-13-01', '2027-02-29', '10-12-2026', '2026-12-10T00:00:00Z', ''])(
    'rejects %s',
    (d) => {
      expect(isCalendarDate(d)).toBe(false);
    }
  );
  it.each(['2026-12-10T06:30:00+08:00', '2026-12-09T22:30:00Z', '2026-12-10T06:30+08:00'])(
    'accepts instant %s',
    (t) => {
      expect(isInstant(t)).toBe(true);
    }
  );
  it.each([
    '2026-12-10T06:30:00',
    '2026-12-10',
    'yesterday',
    '2026-02-30T06:30:00Z',
    '2026-12-10T24:00:00Z',
    '2026-12-10T06:60:00Z',
    '2026-12-10T06:30:00+25:00'
  ])('rejects instant %s', (t) => {
    expect(isInstant(t)).toBe(false);
  });
});

describe('planning a trip', () => {
  it('snapshots active children of the route in stop order, then name order', () => {
    const t = planned();
    expect(t.status).toBe('planned');
    expect(t.roster.map((r) => r.name)).toEqual(['Aiman', 'Bala', 'Chong Wei']);
    expect(t.roster.map((r) => r.stopIndex)).toEqual([0, 0, 1]);
    expect(t.direction).toBe('to_school');
    expect(t.events).toEqual([]);
  });

  it('does not change when the source children list changes later', () => {
    const list = children.map((c) => ({ ...c }));
    const t = unwrap(planTrip({ id: 't', route, children: list, date: '2026-12-10' }));
    list.length = 0;
    expect(t.roster).toHaveLength(3);
  });

  it('refuses a bad date and a blank id', () => {
    expect(code(planTrip({ id: 't', route, children, date: '2026-02-30' }))).toBe('invalid_date');
    expect(code(planTrip({ id: ' ', route, children, date: '2026-12-10' }))).toBe('invalid_route');
  });

  it('refuses a child of this route whose stop is not on the route', () => {
    const bad: Child[] = [{ id: 'c', name: 'X', routeId: 'r1', stopId: 'nope', active: true }];
    expect(code(planTrip({ id: 't', route, children: bad, date: '2026-12-10' }))).toBe(
      'child_not_on_route'
    );
  });

  it('refuses duplicate child ids', () => {
    const dup = [children[1] as Child, children[1] as Child];
    expect(code(planTrip({ id: 't', route, children: dup, date: '2026-12-10' }))).toBe(
      'invalid_route'
    );
  });
});

describe('starting a trip', () => {
  it('moves planned -> running and records the start time', () => {
    const t = running();
    expect(t.status).toBe('running');
    expect(t.startedAt).toBe(T0);
  });

  it('cannot start twice', () => {
    expect(code(startTrip(running(), T1))).toBe('trip_not_planned');
  });

  it('refuses a bad time', () => {
    expect(code(startTrip(planned(), '06:30'))).toBe('invalid_time');
  });
});

describe('roll call', () => {
  it('boards and drops off a child', () => {
    let t = running();
    t = unwrap(board(t, 'c1', T1));
    expect(childState(t, 'c1')).toBe('boarded');
    t = unwrap(dropOff(t, 'c1', T2));
    expect(childState(t, 'c1')).toBe('dropped_off');
    expect(t.events.map((e) => [e.seq, e.kind])).toEqual([
      [1, 'boarded'],
      [2, 'dropped_off']
    ]);
  });

  it('does not mutate the trip it is given', () => {
    const t = running();
    const before = JSON.stringify(t);
    unwrap(board(t, 'c1', T1));
    unwrap(markAbsent(t, 'c2', T1));
    expect(JSON.stringify(t)).toBe(before);
  });

  it('refuses drop-off before boarding, and boarding twice', () => {
    const t = running();
    expect(code(dropOff(t, 'c1', T1))).toBe('invalid_transition');
    const b = unwrap(board(t, 'c1', T1));
    expect(code(board(b, 'c1', T1))).toBe('invalid_transition');
    const d = unwrap(dropOff(b, 'c1', T2));
    expect(code(dropOff(d, 'c1', T2))).toBe('invalid_transition');
    expect(code(board(d, 'c1', T2))).toBe('invalid_transition');
  });

  it('refuses absent / not riding for a child on board or already dropped off', () => {
    const b = unwrap(board(running(), 'c1', T1));
    expect(code(markAbsent(b, 'c1', T1))).toBe('invalid_transition');
    expect(code(markNotRiding(b, 'c1', T1))).toBe('invalid_transition');
    const d = unwrap(dropOff(b, 'c1', T2));
    expect(code(markAbsent(d, 'c1', T2))).toBe('invalid_transition');
  });

  it('lets the driver board a child earlier marked absent or not riding (driver wins)', () => {
    const a = unwrap(markAbsent(running(), 'c1', T1));
    expect(childState(unwrap(board(a, 'c1', T1)), 'c1')).toBe('boarded');
    const n = unwrap(markNotRiding(running(), 'c2', T1));
    expect(childState(unwrap(board(n, 'c2', T1)), 'c2')).toBe('boarded');
  });

  it('records a parent "not riding" before the trip starts, and the driver can undo it', () => {
    const p = unwrap(markNotRiding(planned(), 'c3', T0));
    expect(childState(p, 'c3')).toBe('not_riding');
    const s = unwrap(startTrip(p, T0));
    expect(childState(s, 'c3')).toBe('not_riding');
    expect(childState(unwrap(undoLast(s, 'c3', T1)), 'c3')).toBe('expected');
  });

  it('refuses driver roll-call actions before the trip starts', () => {
    const p = planned();
    expect(code(board(p, 'c1', T0))).toBe('trip_not_running');
    expect(code(dropOff(p, 'c1', T0))).toBe('trip_not_running');
    expect(code(markAbsent(p, 'c1', T0))).toBe('trip_not_running');
  });

  it('refuses any change after the trip ended', () => {
    const e = unwrap(endTrip(running(), T2));
    expect(code(board(e, 'c1', T2))).toBe('trip_not_running');
    expect(code(markNotRiding(e, 'c1', T2))).toBe('trip_not_running');
    expect(code(undoLast(e, 'c1', T2))).toBe('trip_not_running');
    expect(code(endTrip(e, T2))).toBe('trip_not_running');
    expect(code(startTrip(e, T2))).toBe('trip_not_planned');
  });

  it('refuses children who are not on this trip', () => {
    const t = running();
    expect(code(board(t, 'c9', T1))).toBe('unknown_child');
    expect(code(board(t, 'c4', T1))).toBe('unknown_child'); // inactive, not on the snapshot
    expect(code(undoLast(t, 'nobody', T1))).toBe('unknown_child');
  });

  it('refuses a bad event time', () => {
    expect(code(board(running(), 'c1', 'soon'))).toBe('invalid_time');
  });
});

describe('undo', () => {
  it('takes back the latest event, step by step', () => {
    let t = unwrap(board(running(), 'c1', T1));
    t = unwrap(dropOff(t, 'c1', T2));
    t = unwrap(undoLast(t, 'c1', T2));
    expect(childState(t, 'c1')).toBe('boarded');
    t = unwrap(undoLast(t, 'c1', T2));
    expect(childState(t, 'c1')).toBe('expected');
    expect(code(undoLast(t, 'c1', T2))).toBe('nothing_to_undo');
  });

  it('returns to absent after undoing a boarding that overrode absent', () => {
    let t = unwrap(markAbsent(running(), 'c1', T1));
    t = unwrap(board(t, 'c1', T1));
    t = unwrap(undoLast(t, 'c1', T2));
    expect(childState(t, 'c1')).toBe('absent');
  });

  it('only affects the given child and keeps the log append-only', () => {
    let t = unwrap(board(running(), 'c1', T1));
    t = unwrap(board(t, 'c2', T1));
    const u = unwrap(undoLast(t, 'c1', T2));
    expect(childState(u, 'c1')).toBe('expected');
    expect(childState(u, 'c2')).toBe('boarded');
    expect(u.events.slice(0, 2)).toEqual(t.events);
    expect(u.events[2]).toMatchObject({ seq: 3, childId: 'c1', kind: 'undo' });
  });

  it('refuses undo when there is nothing to undo', () => {
    expect(code(undoLast(running(), 'c1', T1))).toBe('nothing_to_undo');
    expect(code(undoLast(planned(), 'c1', T1))).toBe('nothing_to_undo');
  });
});

describe('end-of-trip check: no child left on the van', () => {
  it('refuses to end while a child is on board and names the children in route order', () => {
    let t = running();
    t = unwrap(board(t, 'c3', T1));
    t = unwrap(board(t, 'c1', T1));
    const r = endTrip(t, T2);
    expect(code(r)).toBe('children_on_board');
    if (!r.ok) {
      expect(r.error.children.map((c) => c.name)).toEqual(['Aiman', 'Chong Wei']);
      expect(r.error.message).toContain('2 children are still on board (Aiman, Chong Wei)');
    }
    expect(t.status).toBe('running');
  });

  it('uses the singular for one child', () => {
    const t = unwrap(board(running(), 'c2', T1));
    const r = endTrip(t, T2);
    if (!r.ok) expect(r.error.message).toContain('1 child is still on board (Bala)');
  });

  it('ends when every boarded child has been dropped off and the rest are absent / not riding / expected', () => {
    let t = running();
    t = unwrap(board(t, 'c1', T1));
    t = unwrap(dropOff(t, 'c1', T2));
    t = unwrap(markAbsent(t, 'c2', T1));
    t = unwrap(markNotRiding(t, 'c3', T1));
    const e = unwrap(endTrip(t, T2));
    expect(e.status).toBe('ended');
    expect(e.endedAt).toBe(T2);
  });

  it('an undone drop-off puts the child back on board and blocks ending again', () => {
    let t = unwrap(board(running(), 'c1', T1));
    t = unwrap(dropOff(t, 'c1', T2));
    expect(summarize(t).canEnd).toBe(true);
    t = unwrap(undoLast(t, 'c1', T2));
    expect(childrenOnBoard(t).map((r) => r.childId)).toEqual(['c1']);
    expect(code(endTrip(t, T2))).toBe('children_on_board');
  });

  it('cannot end a planned trip', () => {
    expect(code(endTrip(planned(), T2))).toBe('trip_not_running');
  });

  it('refuses a bad end time', () => {
    expect(code(endTrip(running(), '7am'))).toBe('invalid_time');
  });

  it('summarizes the roll call', () => {
    let t = running();
    t = unwrap(board(t, 'c1', T1));
    t = unwrap(markAbsent(t, 'c2', T1));
    expect(summarize(t)).toEqual({
      expected: 1,
      boarded: 1,
      droppedOff: 0,
      absent: 1,
      notRiding: 0,
      canEnd: false
    });
    expect(summarize(planned()).canEnd).toBe(false);
  });
});

describe('property: an ended trip never has a child on board', () => {
  // Small deterministic PRNG (mulberry32) so failures can be reproduced from the seed.
  function prng(seed: number) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let x = a;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('holds over 2,000 random trips', () => {
    const ids = ['c1', 'c2', 'c3'];
    let ended = 0;
    let refusedEnds = 0;
    for (let seed = 1; seed <= 2000; seed++) {
      const rnd = prng(seed);
      let t = planned();
      const steps = 1 + Math.floor(rnd() * 25);
      for (let i = 0; i < steps; i++) {
        const child = ids[Math.floor(rnd() * ids.length)] as string;
        const pick = Math.floor(rnd() * 7);
        const at = T1;
        let r: Result<Trip>;
        switch (pick) {
          case 0:
            r = startTrip(t, at);
            break;
          case 1:
            r = board(t, child, at);
            break;
          case 2:
            r = dropOff(t, child, at);
            break;
          case 3:
            r = markAbsent(t, child, at);
            break;
          case 4:
            r = markNotRiding(t, child, at);
            break;
          case 5:
            r = undoLast(t, child, at);
            break;
          default:
            r = endTrip(t, at);
            if (!r.ok && r.error.code === 'children_on_board') refusedEnds++;
        }
        if (r.ok) t = r.value;
        // Invariant checked after every command, accepted or refused.
        if (t.status === 'ended') {
          expect(childrenOnBoard(t), `seed ${seed}`).toHaveLength(0);
        }
        // seq numbers are 1..n in order.
        expect(t.events.map((e) => e.seq)).toEqual(t.events.map((_, k) => k + 1));
      }
      if (t.status === 'ended') ended++;
    }
    expect(ended).toBeGreaterThan(100);
    expect(refusedEnds).toBeGreaterThan(100);
  });

  it('replaying the log gives the same state whatever the input array order of seq', () => {
    let t = running();
    t = unwrap(board(t, 'c1', T1));
    t = unwrap(dropOff(t, 'c1', T2));
    t = unwrap(undoLast(t, 'c1', T2));
    const shuffled: Trip = { ...t, events: [...t.events].reverse() };
    for (const id of ['c1', 'c2', 'c3']) {
      expect(childState(shuffled, id)).toBe(childState(t, id));
    }
  });
});
