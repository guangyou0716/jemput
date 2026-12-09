import { describe, expect, it } from 'vitest';
import { demoSetup, demoTrip } from '../demo/demoData';
import { canReplan, markNotRiding, mytDate, planNextTrip, startTrip, tripId } from './index';

describe('mytDate (today in Malaysia time)', () => {
  it.each([
    ['2026-12-09T15:59:59.999Z', '2026-12-09'],
    ['2026-12-09T16:00:00Z', '2026-12-10'],
    ['2026-12-10T00:00:00+08:00', '2026-12-10'],
    ['2026-12-10T23:59:00+08:00', '2026-12-10'],
    ['2026-12-31T16:00:00Z', '2027-01-01'],
    ['2028-02-28T16:30:00Z', '2028-02-29']
  ])('%s -> %s', (instant, date) => {
    expect(mytDate(Date.parse(instant))).toBe(date);
  });
});

describe('planNextTrip', () => {
  it('plans a fresh trip for the route and date with the current children', () => {
    const r = planNextTrip(demoSetup(), 'demo-route', '2026-12-11');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({
      id: tripId('demo-route', '2026-12-11'),
      date: '2026-12-11',
      status: 'planned',
      departureTime: '06:30',
      cutoffMinutes: 30,
      events: []
    });
    expect(r.value.roster).toHaveLength(5);
  });

  it('refuses an unknown route and a date that is not real', () => {
    const gone = planNextTrip(demoSetup(), 'nope', '2026-12-11');
    expect(gone.ok || gone.error.key).toBe('route_gone');
    for (const bad of ['', '2026-02-30', '10/12/2026']) {
      const r = planNextTrip(demoSetup(), 'demo-route', bad);
      expect(r.ok || r.error.key).toBe('trip_date_invalid');
    }
  });
});

describe('canReplan', () => {
  const AT = '2026-12-10T05:00:00+08:00';
  it('only a planned trip with nothing recorded can move to another route or date', () => {
    const planned = demoTrip('2026-12-10');
    expect(canReplan(planned)).toBe(true);
    const noted = markNotRiding(planned, 'c1', AT);
    expect(noted.ok && canReplan(noted.value)).toBe(false);
    const started = startTrip(planned, AT);
    expect(started.ok && canReplan(started.value)).toBe(false);
    expect(canReplan({ ...planned, parentNotices: [{ childId: 'c1', at: AT }] })).toBe(false);
  });
});
