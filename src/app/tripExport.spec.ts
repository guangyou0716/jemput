// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { demoRouteValue, demoTrip } from '../demo/demoData';
import { board, cancelTrip, dropOff, endTrip, markAbsent, startTrip, type Result } from '../domain';
import { setLocale } from '../i18n';
import { downloadText, tripCsv, tripCsvFileName } from './tripExport';

function must<T>(r: Result<T>): T {
  if (!r.ok) throw r.error;
  return r.value;
}
const at = (hhmm: string) => `2026-12-10T${hhmm}:00+08:00`;
const stopNames = Object.fromEntries(demoRouteValue.stops.map((s) => [s.id, s.name]));

function ended() {
  let t = must(startTrip(demoTrip('2026-12-10'), at('06:30')));
  t = must(board(t, 'c1', at('06:32')));
  t = must(markAbsent(t, 'c2', at('06:33')));
  t = must(dropOff(t, 'c1', at('07:05')));
  return must(endTrip(t, at('07:10')));
}

afterEach(() => {
  setLocale('en');
  vi.restoreAllMocks();
});

describe('tripCsv', () => {
  it('has the trip header lines and one row per child (English)', () => {
    const lines = tripCsv(ended(), stopNames)
      .replace(/^\uFEFF/, '')
      .split('\r\n');
    expect(lines.slice(0, 9)).toEqual([
      'Route,Van 1 · morning',
      'Date,2026-12-10',
      'Started,06:30',
      'Ended,07:10',
      'Dropped off,1',
      'Absent,1',
      'Not riding,0',
      '',
      'Child,Stop,Final state,Boarded at,Dropped off at,Marked absent at,Not riding (parent) at'
    ]);
    expect(lines[9]).toBe('Aiman (demo),Taman Contoh,Dropped off,06:32,07:05,,');
    expect(lines[10]).toBe('Mei Ling (demo),Taman Contoh,Absent,,,06:33,');
    expect(lines[11]).toBe('Bala (demo),Flat Sri Contoh,Not marked,,,,');
    expect(lines).toHaveLength(15); // 9 header lines + 5 children + final empty after CRLF
  });

  it('follows the language (BM, 中文)', () => {
    setLocale('ms');
    expect(tripCsv(ended(), stopNames)).toContain(
      'Kanak-kanak,Perhentian,Status akhir,Naik pada,Diturunkan pada'
    );
    setLocale('zh');
    const zh = tripCsv(ended(), stopNames);
    expect(zh).toContain('孩子,站点,最终状态,上车时间,下车时间,标记缺席时间,不乘车（家长）时间');
    expect(zh).toContain('路线,Van 1 · morning');
  });

  it('neutralises names that look like spreadsheet formulas', () => {
    const t = ended();
    const evil = {
      ...t,
      roster: t.roster.map((r, i) => (i === 0 ? { ...r, name: '=HYPERLINK("x")' } : r))
    };
    expect(tripCsv(evil, stopNames)).toContain(`"'=HYPERLINK(""x"")",Taman Contoh`);
  });
});

describe('tripCsvFileName', () => {
  it('uses the date, a safe route id and the start time', () => {
    expect(tripCsvFileName(ended())).toBe('jemput-2026-12-10-demo-route-0630.csv');
    expect(tripCsvFileName({ ...ended(), routeId: '../a b/c' })).toBe(
      'jemput-2026-12-10--a-b-c-0630.csv'
    );
  });
});

describe('downloadText', () => {
  it('clicks a hidden download link with a Blob URL and revokes it afterwards', () => {
    vi.useFakeTimers();
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const clicks: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      clicks.push(this);
    });
    downloadText('f.csv', 'a,b');
    expect(create).toHaveBeenCalledTimes(1);
    expect(clicks[0]?.download).toBe('f.csv');
    expect(clicks[0]?.getAttribute('href')).toBe('blob:x');
    expect(document.querySelector('a[download]')).toBeNull();
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(revoke).toHaveBeenCalledWith('blob:x');
    vi.useRealTimers();
  });
});

describe('tripCsv: cancelled trip', () => {
  it('adds when and why it was cancelled, in the language', () => {
    const c = must(cancelTrip(demoTrip('2026-12-10'), 'school_holiday', at('05:45')));
    const lines = tripCsv(c, stopNames)
      .replace(/^\uFEFF/, '')
      .split('\r\n');
    expect(lines.slice(0, 6)).toEqual([
      'Route,Van 1 · morning',
      'Date,2026-12-10',
      'Started,',
      'Ended,',
      'Cancelled at,05:45',
      'Cancel reason,school holiday or school closed'
    ]);
    expect(lines[11]).toBe('Aiman (demo),Taman Contoh,No trip,,,,');
    expect(tripCsvFileName(c)).toBe('jemput-2026-12-10-demo-route.csv');
    setLocale('ms');
    expect(tripCsv(c, stopNames)).toContain('Sebab pembatalan,cuti sekolah atau sekolah ditutup');
  });

  it('has no cancel lines for an ended trip', () => {
    expect(tripCsv(ended(), stopNames)).not.toContain('Cancel');
  });
});
