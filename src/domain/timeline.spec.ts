import { describe, expect, it } from 'vitest';
import { demoTrip } from '../demo/demoData';
import { board, dropOff, endTrip, markAbsent, markNotRiding, startTrip, undoLast } from './trip';
import { childTimeline } from './timeline';
import type { Trip } from './model';

const at = (hhmm: string) => `2026-12-10T${hhmm}:00+08:00`;

function must(r: { ok: true; value: Trip } | { ok: false; error: Error }): Trip {
  if (!r.ok) throw r.error;
  return r.value;
}

describe('childTimeline', () => {
  it('is empty for a planned trip with nothing recorded and for an unknown child', () => {
    const t = demoTrip('2026-12-10');
    expect(childTimeline(t, 'c1')).toEqual([]);
    expect(childTimeline(must(startTrip(t, at('06:30'))), 'nobody')).toEqual([]);
  });

  it('lists trip start, boarded, dropped off and trip end in time order', () => {
    let t = must(startTrip(demoTrip('2026-12-10'), at('06:30')));
    t = must(board(t, 'c1', at('06:34')));
    t = must(markAbsent(t, 'c3', at('06:40')));
    t = must(dropOff(t, 'c1', at('07:05')));
    t = must(endTrip(t, at('07:10')));
    expect(childTimeline(t, 'c1')).toEqual([
      { kind: 'trip_started', at: at('06:30') },
      { kind: 'boarded', at: at('06:34') },
      { kind: 'dropped_off', at: at('07:05') },
      { kind: 'trip_ended', at: at('07:10') }
    ]);
    expect(childTimeline(t, 'c3').map((e) => e.kind)).toEqual([
      'trip_started',
      'absent',
      'trip_ended'
    ]);
  });

  it('an undone event is not shown, the same as in the roll call', () => {
    let t = must(startTrip(demoTrip('2026-12-10'), at('06:30')));
    t = must(board(t, 'c2', at('06:31')));
    t = must(undoLast(t, 'c2', at('06:32')));
    t = must(markAbsent(t, 'c2', at('06:33')));
    t = must(undoLast(t, 'c2', at('06:34')));
    t = must(board(t, 'c2', at('06:35')));
    expect(childTimeline(t, 'c2')).toEqual([
      { kind: 'trip_started', at: at('06:30') },
      { kind: 'boarded', at: at('06:35') }
    ]);
  });

  it("a parent's 'not riding' before the start comes first; Z and +08:00 compare as instants", () => {
    let t = must(markNotRiding(demoTrip('2026-12-10'), 'c5', '2026-12-09T21:50:00Z')); // 05:50 MYT
    t = must(startTrip(t, at('06:30')));
    expect(childTimeline(t, 'c5')).toEqual([
      { kind: 'not_riding', at: '2026-12-09T21:50:00Z' },
      { kind: 'trip_started', at: at('06:30') }
    ]);
  });

  it('keeps start, child events, end order at the same instant', () => {
    let t = must(startTrip(demoTrip('2026-12-10'), at('06:30')));
    t = must(board(t, 'c1', at('06:30')));
    t = must(dropOff(t, 'c1', at('06:30')));
    t = must(endTrip(t, at('06:30')));
    expect(childTimeline(t, 'c1').map((e) => e.kind)).toEqual([
      'trip_started',
      'boarded',
      'dropped_off',
      'trip_ended'
    ]);
  });
});
