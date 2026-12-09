import { describe, expect, it } from 'vitest';
import { demoTrip } from '../demo/demoData';
import { archiveTrip, HISTORY_LIMIT, normalizeHistory, sameRecordedTrip } from './history';
import { board, dropOff, endTrip, startTrip } from './trip';
import type { Trip } from './model';

function must(r: { ok: true; value: Trip } | { ok: false; error: Error }): Trip {
  if (!r.ok) throw r.error;
  return r.value;
}

/** An ended demo trip on `date`, started and ended at the given Malaysia times. */
function ended(date: string, start = '06:30', end = '07:10'): Trip {
  let t = must(startTrip(demoTrip(date), `${date}T${start}:00+08:00`));
  t = must(board(t, 'c1', `${date}T${start}:30+08:00`));
  t = must(dropOff(t, 'c1', `${date}T${end}:00+08:00`));
  return must(endTrip(t, `${date}T${end}:30+08:00`));
}

describe('archiveTrip', () => {
  it('keeps an ended trip, newest first', () => {
    const a = ended('2026-12-08');
    const b = ended('2026-12-09');
    const h = archiveTrip(archiveTrip([], a), b);
    expect(h.map((t) => t.date)).toEqual(['2026-12-09', '2026-12-08']);
  });

  it('ignores trips that have not ended and returns the same array', () => {
    const h: Trip[] = [ended('2026-12-08')];
    const planned = demoTrip('2026-12-10');
    const running = must(startTrip(planned, '2026-12-10T06:30:00+08:00'));
    expect(archiveTrip(h, planned)).toBe(h);
    expect(archiveTrip(h, running)).toBe(h);
  });

  it('does not add the same recorded trip twice', () => {
    const a = ended('2026-12-08');
    const h = archiveTrip([], a);
    expect(archiveTrip(h, { ...a })).toBe(h);
  });

  it('keeps two trips with the same id that were run at different times (same route, same day)', () => {
    const first = ended('2026-12-10', '06:30', '07:10');
    const second = ended('2026-12-10', '13:00', '13:40');
    expect(first.id).toBe(second.id);
    expect(sameRecordedTrip(first, second)).toBe(false);
    const h = archiveTrip(archiveTrip([], first), second);
    expect(h.map((t) => t.endedAt)).toEqual([second.endedAt, first.endedAt]);
  });

  it('orders by trip date, not by when it was archived', () => {
    const later = ended('2026-12-14');
    const earlier = ended('2026-12-10');
    const h = archiveTrip(archiveTrip([], later), earlier);
    expect(h.map((t) => t.date)).toEqual(['2026-12-14', '2026-12-10']);
  });

  it(`keeps at most ${HISTORY_LIMIT} trips, dropping the oldest`, () => {
    let h: readonly Trip[] = [];
    for (let d = 1; d <= HISTORY_LIMIT + 5; d++) {
      const day = new Date(Date.UTC(2026, 10, d)).toISOString().slice(0, 10);
      h = archiveTrip(h, ended(day));
    }
    expect(h).toHaveLength(HISTORY_LIMIT);
    expect(h[0]?.date).toBe('2026-12-05');
    expect(h.at(-1)?.date).toBe('2026-11-06');
  });

  it('does not change the history it was given', () => {
    const h: Trip[] = [ended('2026-12-08')];
    const copy = [...h];
    archiveTrip(h, ended('2026-12-09'));
    expect(h).toEqual(copy);
  });
});

describe('normalizeHistory', () => {
  it('sorts newest first, removes repeats and applies the limit', () => {
    const a = ended('2026-12-08');
    const b = ended('2026-12-09');
    const c = ended('2026-12-10');
    expect(normalizeHistory([a, c, b, { ...c }]).map((t) => t.date)).toEqual([
      '2026-12-10',
      '2026-12-09',
      '2026-12-08'
    ]);
    expect(normalizeHistory([a, b, c], 2).map((t) => t.date)).toEqual(['2026-12-10', '2026-12-09']);
    expect(normalizeHistory([a], 0)).toEqual([]);
  });

  it('compares end times as instants when offsets differ', () => {
    const morning = ended('2026-12-10', '06:30', '07:10');
    // 13:40 Malaysia time written in UTC sorts after 07:10:30+08:00.
    const afternoon = { ...ended('2026-12-10', '13:00', '13:40'), endedAt: '2026-12-10T05:40:30Z' };
    expect(normalizeHistory([morning, afternoon]).map((t) => t.endedAt)).toEqual([
      afternoon.endedAt,
      morning.endedAt
    ]);
  });
});
