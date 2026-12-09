import { describe, expect, it } from 'vitest';
import {
  board,
  canReplan,
  currentDelay,
  DELAY_CHOICES,
  endTrip,
  expectedDeparture,
  latestDelay,
  MAX_DELAY_MINUTES,
  planTrip,
  postDelay,
  startTrip,
  childStates,
  dropOff,
  type DelayReason,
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
      children: [{ id: 'c1', name: 'Aiman (demo)', routeId: 'r1', stopId: 's1', active: true }]
    })
  );
}

const T1 = '2026-12-10T06:10:00+08:00';
const T2 = '2026-12-10T06:25:00+08:00';
const T3 = '2026-12-10T06:50:00+08:00';

describe('postDelay', () => {
  it('records a delay on a planned trip without touching the roll call', () => {
    const before = trip();
    const after = unwrap(postDelay(before, 15, 'traffic', T1));
    expect(after.delayNotices).toEqual([{ minutes: 15, reason: 'traffic', at: T1 }]);
    expect(after.events).toEqual(before.events);
    expect(childStates(after)).toEqual(childStates(before));
    expect(before.delayNotices).toBeUndefined();
  });

  it('works while the trip is running', () => {
    const running = unwrap(startTrip(trip(), T1));
    const after = unwrap(postDelay(running, 10, 'weather', T2));
    expect(currentDelay(after)).toEqual({ minutes: 10, reason: 'weather', at: T2 });
  });

  it('keeps every notice; the latest one is current', () => {
    let t = unwrap(postDelay(trip(), 10, 'traffic', T1));
    t = unwrap(postDelay(t, 20, 'vehicle', T2));
    expect(t.delayNotices).toHaveLength(2);
    expect(currentDelay(t)?.minutes).toBe(20);
    expect(latestDelay(t)?.reason).toBe('vehicle');
  });

  it('clears a delay with 0 ("back on schedule")', () => {
    const delayed = unwrap(postDelay(trip(), 10, 'traffic', T1));
    const cleared = unwrap(postDelay(delayed, 0, 'traffic', T2));
    expect(currentDelay(cleared)).toBeNull();
    expect(latestDelay(cleared)).toEqual({ minutes: 0, reason: 'other', at: T2 });
  });

  it('refuses "back on schedule" when no delay is in force', () => {
    const r = postDelay(trip(), 0, 'other', T1);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.key).toBe('delay_nothing_to_clear');
    const cleared = unwrap(postDelay(unwrap(postDelay(trip(), 5, 'other', T1)), 0, 'other', T2));
    const again = postDelay(cleared, 0, 'other', T3);
    expect(again.ok).toBe(false);
  });

  it('refuses after the trip has ended', () => {
    let t = unwrap(startTrip(trip(), T1));
    t = unwrap(board(t, 'c1', T2));
    t = unwrap(dropOff(t, 'c1', T2));
    t = unwrap(endTrip(t, T3));
    const r = postDelay(t, 10, 'traffic', T3);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('trip_not_running');
      expect(r.error.key).toBe('delay_trip_ended');
    }
  });

  it.each([-5, 7.5, MAX_DELAY_MINUTES + 1, Number.NaN, Number.POSITIVE_INFINITY])(
    'refuses %s minutes',
    (minutes) => {
      const r = postDelay(trip(), minutes, 'traffic', T1);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error.key).toBe('delay_minutes_invalid');
        expect(r.error.params).toEqual({ max: MAX_DELAY_MINUTES });
      }
    }
  );

  it('accepts the largest delay and every offered choice', () => {
    expect(postDelay(trip(), MAX_DELAY_MINUTES, 'other', T1).ok).toBe(true);
    for (const m of DELAY_CHOICES) expect(postDelay(trip(), m, 'other', T1).ok).toBe(true);
  });

  it('refuses an unknown reason and a time without a zone', () => {
    const bad = postDelay(trip(), 10, 'aliens' as DelayReason, T1);
    expect(!bad.ok && bad.error.key).toBe('delay_reason_invalid');
    const noZone = postDelay(trip(), 10, 'traffic', '2026-12-10T06:10:00');
    expect(!noZone.ok && noZone.error.key).toBe('time_invalid');
  });
});

describe('expectedDeparture', () => {
  it('is the scheduled departure plus the delay, for a planned trip', () => {
    const t = unwrap(postDelay(trip(), 15, 'traffic', T1));
    expect(expectedDeparture(t)).toBe('2026-12-10T06:45:00+08:00');
  });

  it('crosses midnight correctly in Malaysia time', () => {
    const late = trip({ ...route, departureTime: '23:50' });
    const t = unwrap(postDelay(late, 20, 'traffic', T1));
    expect(expectedDeparture(t)).toBe('2026-12-11T00:10:00+08:00');
  });

  it('is null without a delay, without a departure time, or once the trip runs', () => {
    expect(expectedDeparture(trip())).toBeNull();
    const noTime = trip({ id: 'r1', name: 'x', direction: 'to_school', stops: route.stops });
    expect(expectedDeparture(unwrap(postDelay(noTime, 10, 'traffic', T1)))).toBeNull();
    const running = unwrap(postDelay(unwrap(startTrip(trip(), T1)), 10, 'traffic', T2));
    expect(expectedDeparture(running)).toBeNull();
  });
});

describe('canReplan with a delay notice', () => {
  it('a planned trip that parents were told about is no longer moved to another route or day', () => {
    expect(canReplan(trip())).toBe(true);
    expect(canReplan(unwrap(postDelay(trip(), 10, 'traffic', T1)))).toBe(false);
  });
});
