import { describe, expect, it } from 'vitest';
import { demoTrip } from '../demo/demoData';
import { board, dropOff, endTrip, markAbsent, markNotRiding, startTrip, undoLast } from './trip';
import { tripReport } from './report';
import type { Result } from './errors';

function must<T>(r: Result<T>): T {
  if (!r.ok) throw r.error;
  return r.value;
}
const at = (hhmm: string) => `2026-12-10T${hhmm}:00+08:00`;

describe('tripReport', () => {
  it('lists every child in route order with final state and step times', () => {
    let t = must(markNotRiding(demoTrip('2026-12-10'), 'c5', at('05:40')));
    t = must(startTrip(t, at('06:30')));
    t = must(board(t, 'c1', at('06:32')));
    t = must(markAbsent(t, 'c2', at('06:33')));
    t = must(board(t, 'c3', at('06:40')));
    t = must(dropOff(t, 'c1', at('07:05')));
    t = must(dropOff(t, 'c3', at('07:06')));
    t = must(endTrip(t, at('07:10')));
    expect(tripReport(t)).toEqual([
      {
        childId: 'c1',
        name: 'Aiman (demo)',
        stopId: 's1',
        state: 'dropped_off',
        boardedAt: at('06:32'),
        droppedOffAt: at('07:05')
      },
      {
        childId: 'c2',
        name: 'Mei Ling (demo)',
        stopId: 's1',
        state: 'absent',
        absentAt: at('06:33')
      },
      {
        childId: 'c3',
        name: 'Bala (demo)',
        stopId: 's2',
        state: 'dropped_off',
        boardedAt: at('06:40'),
        droppedOffAt: at('07:06')
      },
      { childId: 'c4', name: 'Siti (demo)', stopId: 's2', state: 'expected' },
      {
        childId: 'c5',
        name: 'Kavin (demo)',
        stopId: 's3',
        state: 'not_riding',
        notRidingAt: at('05:40')
      }
    ]);
  });

  it('undone steps do not count; absent then boarded keeps both times', () => {
    let t = must(startTrip(demoTrip('2026-12-10'), at('06:30')));
    t = must(board(t, 'c1', at('06:31')));
    t = must(undoLast(t, 'c1', at('06:32')));
    t = must(markAbsent(t, 'c2', at('06:33')));
    t = must(board(t, 'c2', at('06:45')));
    const [c1, c2] = tripReport(t);
    expect(c1).toEqual({ childId: 'c1', name: 'Aiman (demo)', stopId: 's1', state: 'expected' });
    expect(c2).toMatchObject({ state: 'boarded', absentAt: at('06:33'), boardedAt: at('06:45') });
  });
});
