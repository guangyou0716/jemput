import { describe, expect, it } from 'vitest';
import { demoTrip } from '../demo/demoData';
import {
  archiveTrip,
  board,
  canReplan,
  CANCEL_REASONS,
  cancelTrip,
  endTrip,
  isCancelReason,
  markAbsent,
  normalizeHistory,
  parentNotRiding,
  postDelay,
  sameRecordedTrip,
  startTrip,
  summarize,
  undoLast,
  type CancelReason,
  type Result,
  type Trip
} from './index';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
}

const DATE = '2026-12-10';
const AT = '2026-12-10T05:50:00+08:00';
const LATER = '2026-12-10T06:10:00+08:00';

function cancelled(reason: CancelReason = 'school_holiday', trip: Trip = demoTrip(DATE)): Trip {
  return unwrap(cancelTrip(trip, reason, AT));
}

describe('cancelTrip', () => {
  it('cancels a planned trip with a time and a reason, without changing the input', () => {
    const planned = demoTrip(DATE);
    const before = JSON.stringify(planned);
    const t = cancelled('vehicle', planned);
    expect(t).toMatchObject({ status: 'cancelled', cancelledAt: AT, cancelReason: 'vehicle' });
    expect(t.startedAt).toBeUndefined();
    expect(t.events).toEqual([]);
    expect(JSON.stringify(planned)).toBe(before);
  });

  it.each(CANCEL_REASONS.map((r) => [r]))('accepts the reason %s', (reason) => {
    expect(cancelled(reason).cancelReason).toBe(reason);
  });

  it('keeps what parents and the driver already sent (not riding, delay notices)', () => {
    let t = unwrap(parentNotRiding(demoTrip(DATE), 'c1', '2026-12-10T05:00:00+08:00')).trip;
    t = unwrap(postDelay(t, 15, 'weather', '2026-12-10T05:30:00+08:00'));
    const c = cancelled('weather', t);
    expect(c.events).toEqual(t.events);
    expect(c.delayNotices).toEqual(t.delayNotices);
    expect(summarize(c).notRiding).toBe(1);
  });

  it('refuses a running trip: children may be on board, so it is ended through the roll call', () => {
    const running = unwrap(board(unwrap(startTrip(demoTrip(DATE), AT)), 'c1', AT));
    const r = cancelTrip(running, 'other', LATER);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.key).toBe('cancel_only_planned');
  });

  it('refuses an ended trip and a trip already cancelled', () => {
    const ended = unwrap(endTrip(unwrap(startTrip(demoTrip(DATE), AT)), LATER));
    const r1 = cancelTrip(ended, 'other', LATER);
    expect(!r1.ok && r1.error.key).toBe('cancel_only_planned');
    const r2 = cancelTrip(cancelled(), 'other', LATER);
    expect(!r2.ok && r2.error.key).toBe('trip_cancelled_locked');
  });

  it('refuses an unknown reason and a time without a zone', () => {
    const r1 = cancelTrip(demoTrip(DATE), 'aliens' as CancelReason, AT);
    expect(!r1.ok && r1.error.key).toBe('cancel_reason_invalid');
    const r2 = cancelTrip(demoTrip(DATE), 'other', '2026-12-10T05:50:00');
    expect(!r2.ok && r2.error.key).toBe('time_invalid');
  });

  it('isCancelReason only accepts the listed reasons', () => {
    expect(CANCEL_REASONS.every(isCancelReason)).toBe(true);
    for (const v of ['', 'holiday', 'OTHER', 1, null, undefined])
      expect(isCancelReason(v)).toBe(false);
  });
});

describe('a cancelled trip is locked', () => {
  const locked = 'trip_cancelled_locked';

  it.each([
    ['start', (t: Trip) => startTrip(t, LATER)],
    ['end', (t: Trip) => endTrip(t, LATER)],
    ['board', (t: Trip) => board(t, 'c1', LATER)],
    ['mark absent', (t: Trip) => markAbsent(t, 'c1', LATER)],
    ['undo', (t: Trip) => undoLast(t, 'c1', LATER)],
    ['send a delay', (t: Trip) => postDelay(t, 10, 'traffic', LATER)],
    ['parent not riding', (t: Trip) => parentNotRiding(t, 'c2', LATER)]
  ])('refuses to %s', (_label, action) => {
    const r = action(cancelled()) as Result<unknown>;
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.key).toBe(locked);
  });

  it('undo is refused even when a parent "not riding" was recorded before the cancel', () => {
    const t = unwrap(parentNotRiding(demoTrip(DATE), 'c1', '2026-12-10T05:00:00+08:00')).trip;
    const r = undoLast(cancelled('other', t), 'c1', LATER);
    expect(!r.ok && r.error.key).toBe(locked);
  });

  it('cannot be re-planned in place and cannot be ended', () => {
    const c = cancelled();
    expect(canReplan(c)).toBe(false);
    expect(summarize(c).canEnd).toBe(false);
  });
});

describe('cancelled trips in the history', () => {
  it('archives a cancelled trip', () => {
    const c = cancelled();
    expect(archiveTrip([], c)).toEqual([c]);
  });

  it('keeps a cancelled trip and the same route planned again that day as two past trips', () => {
    const c = cancelled();
    let again = unwrap(startTrip(demoTrip(DATE), '2026-12-10T07:00:00+08:00'));
    again = unwrap(endTrip(again, '2026-12-10T07:40:00+08:00'));
    expect(again.id).toBe(c.id);
    expect(sameRecordedTrip(c, again)).toBe(false);
    const h = archiveTrip(archiveTrip([], c), again);
    // Same date: the later finish (ended 07:40) comes before the cancel at 05:50.
    expect(h.map((t) => t.status)).toEqual(['ended', 'cancelled']);
    expect(archiveTrip(h, c)).toBe(h);
  });

  it('orders by the cancel time when there is no end time', () => {
    const early = cancelled();
    const late = unwrap(cancelTrip(demoTrip(DATE), 'other', LATER));
    expect(normalizeHistory([early, late]).map((t) => t.cancelledAt)).toEqual([LATER, AT]);
  });
});
