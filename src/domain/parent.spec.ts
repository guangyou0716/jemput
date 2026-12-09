import { describe, expect, it } from 'vitest';
import {
  board,
  dropOff,
  endTrip,
  markAbsent,
  parentNotRiding,
  planTrip,
  startTrip,
  tripCutoff,
  undoLast,
  childState,
  type Result,
  type Route,
  type Trip
} from './index';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
}

const route: Route = {
  id: 'r1',
  name: 'Van 1 · morning',
  direction: 'to_school',
  stops: [{ id: 's1', name: 'Taman Contoh' }],
  departureTime: '06:30',
  cutoffMinutes: 30
};

function trip(r: Route = route): Trip {
  return unwrap(
    planTrip({
      id: 't1',
      route: r,
      date: '2026-12-10',
      children: [
        { id: 'c1', name: 'Aiman (demo)', routeId: 'r1', stopId: 's1', active: true },
        { id: 'c2', name: 'Bala (demo)', routeId: 'r1', stopId: 's1', active: true }
      ]
    })
  );
}

describe('trip cut-off', () => {
  it('is the departure minus the cut-off minutes, in Malaysia time', () => {
    expect(tripCutoff(trip())).toEqual({
      departureAt: '2026-12-10T06:30:00+08:00',
      cutoffAt: '2026-12-10T06:00:00+08:00',
      cutoffMinutes: 30
    });
  });

  it('defaults to 30 minutes and crosses midnight correctly', () => {
    const { cutoffMinutes: _omit, ...rest } = route;
    void _omit;
    const noCutoff: Route = { ...rest, departureTime: '00:15' };
    expect(tripCutoff(trip(noCutoff))).toMatchObject({
      cutoffAt: '2026-12-09T23:45:00+08:00',
      cutoffMinutes: 30
    });
  });

  it('is null when the route has no departure time', () => {
    const { departureTime: _d, ...noDeparture } = route;
    void _d;
    expect(tripCutoff(trip(noDeparture))).toBeNull();
  });

  it('copies the schedule from the route into the planned trip', () => {
    expect(trip()).toMatchObject({ departureTime: '06:30', cutoffMinutes: 30 });
  });
});

describe('parent "not riding today"', () => {
  it('before the cut-off marks the child not riding in the roll call', () => {
    const r = unwrap(parentNotRiding(trip(), 'c1', '2026-12-10T05:59:59+08:00'));
    expect(r.outcome).toBe('applied');
    expect(childState(r.trip, 'c1')).toBe('not_riding');
    expect(r.trip.parentNotices).toBeUndefined();
  });

  it('compares instants across zones (UTC time equal to the cut-off is late)', () => {
    // 06:00 MYT == 22:00 UTC the day before.
    const r = unwrap(parentNotRiding(trip(), 'c1', '2026-12-09T22:00:00Z'));
    expect(r.outcome).toBe('late_notice');
  });

  it('at or after the cut-off stores a notice and does not change the roll call', () => {
    const r = unwrap(parentNotRiding(trip(), 'c1', '2026-12-10T06:00:00+08:00'));
    expect(r.outcome).toBe('late_notice');
    expect(childState(r.trip, 'c1')).toBe('expected');
    expect(r.trip.parentNotices).toEqual([{ childId: 'c1', at: '2026-12-10T06:00:00+08:00' }]);
  });

  it('after the cut-off while running is also only a notice', () => {
    const running = unwrap(startTrip(trip(), '2026-12-10T06:30:00+08:00'));
    const r = unwrap(parentNotRiding(running, 'c2', '2026-12-10T06:40:00+08:00'));
    expect(r.outcome).toBe('late_notice');
    expect(childState(r.trip, 'c2')).toBe('expected');
  });

  it('without a departure time the notice changes the list until the trip ends', () => {
    const { departureTime: _d, ...noDeparture } = route;
    void _d;
    const running = unwrap(startTrip(trip(noDeparture), '2026-12-10T09:00:00+08:00'));
    const r = unwrap(parentNotRiding(running, 'c1', '2026-12-10T09:30:00+08:00'));
    expect(r.outcome).toBe('applied');
  });

  it('a second notice before the cut-off reports already not riding and adds no event', () => {
    const first = unwrap(parentNotRiding(trip(), 'c1', '2026-12-10T05:00:00+08:00'));
    const second = unwrap(parentNotRiding(first.trip, 'c1', '2026-12-10T05:10:00+08:00'));
    expect(second.outcome).toBe('already_not_riding');
    expect(second.trip.events).toHaveLength(1);
  });

  it('is refused for a child on board or dropped off, and after the trip ended', () => {
    let running = unwrap(startTrip(trip(), '2026-12-10T05:00:00+08:00'));
    running = unwrap(board(running, 'c1', '2026-12-10T05:10:00+08:00'));
    const onBoard = parentNotRiding(running, 'c1', '2026-12-10T05:20:00+08:00');
    expect(!onBoard.ok && onBoard.error.code).toBe('invalid_transition');
    const dropped = unwrap(dropOff(running, 'c1', '2026-12-10T05:30:00+08:00'));
    expect(parentNotRiding(dropped, 'c1', '2026-12-10T05:31:00+08:00').ok).toBe(false);
    const ended = unwrap(endTrip(dropped, '2026-12-10T05:40:00+08:00'));
    expect(parentNotRiding(ended, 'c2', '2026-12-10T05:41:00+08:00').ok).toBe(false);
  });

  it('refuses unknown children and invalid times', () => {
    expect(parentNotRiding(trip(), 'zz', '2026-12-10T05:00:00+08:00').ok).toBe(false);
    expect(parentNotRiding(trip(), 'c1', '2026-12-10 05:00').ok).toBe(false);
  });

  it('a late notice does not block ending, and the driver can still board the child', () => {
    let running = unwrap(startTrip(trip(), '2026-12-10T06:30:00+08:00'));
    running = unwrap(parentNotRiding(running, 'c1', '2026-12-10T06:31:00+08:00')).trip;
    expect(endTrip(running, '2026-12-10T07:00:00+08:00').ok).toBe(true);
    const boarded = unwrap(board(running, 'c1', '2026-12-10T06:35:00+08:00'));
    expect(childState(boarded, 'c1')).toBe('boarded');
  });

  it('undo of an applied parent notice returns the child to expected', () => {
    const applied = unwrap(parentNotRiding(trip(), 'c1', '2026-12-10T05:00:00+08:00')).trip;
    const undone = unwrap(undoLast(applied, 'c1', '2026-12-10T05:01:00+08:00'));
    expect(childState(undone, 'c1')).toBe('expected');
  });

  it('before the cut-off, a child the driver marked absent is left as absent', () => {
    let running = unwrap(startTrip(trip(), '2026-12-10T05:00:00+08:00'));
    running = unwrap(markAbsent(running, 'c1', '2026-12-10T05:05:00+08:00'));
    const r = unwrap(parentNotRiding(running, 'c1', '2026-12-10T05:10:00+08:00'));
    expect(childState(r.trip, 'c1')).toBe('absent');
    expect(r.trip.events).toHaveLength(1);
  });

  it('does not change the input trip', () => {
    const t = trip();
    const before = JSON.stringify(t);
    parentNotRiding(t, 'c1', '2026-12-10T05:00:00+08:00');
    parentNotRiding(t, 'c1', '2026-12-10T06:30:00+08:00');
    expect(JSON.stringify(t)).toBe(before);
  });
});
