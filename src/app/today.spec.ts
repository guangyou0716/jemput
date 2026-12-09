import { afterEach, describe, expect, it, vi } from 'vitest';
import { watchToday, type EventSource } from './today';

function fakeSource() {
  const listeners = new Map<string, Set<() => void>>();
  const source: EventSource & { fire(type: string): void; count(): number } = {
    addEventListener: (type, l) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)?.add(l);
    },
    removeEventListener: (type, l) => {
      listeners.get(type)?.delete(l);
    },
    fire: (type) => {
      for (const l of listeners.get(type) ?? []) l();
    },
    count: () => [...listeners.values()].reduce((n, s) => n + s.size, 0)
  };
  return source;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('watchToday', () => {
  it('reports the new Malaysia date once the clock passes midnight', () => {
    vi.useFakeTimers();
    // 23:59:40 on Thursday 10 Dec in Malaysia (15:59:40 UTC).
    vi.setSystemTime(new Date('2026-12-10T23:59:40+08:00'));
    const onChange = vi.fn();
    const w = watchToday({ initial: '2026-12-10', onChange, intervalMs: 10_000 });
    vi.advanceTimersByTime(10_000);
    expect(onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000); // 00:00:00
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('2026-12-11');
    vi.advanceTimersByTime(60_000);
    expect(onChange).toHaveBeenCalledTimes(1);
    w.stop();
  });

  it('uses Malaysia time, not UTC midnight', () => {
    let now = Date.parse('2026-12-10T23:30:00Z'); // 07:30 on 11 Dec in Malaysia
    const onChange = vi.fn();
    const w = watchToday({ initial: '2026-12-11', onChange, now: () => now });
    now = Date.parse('2026-12-11T00:30:00Z'); // UTC date changed, Malaysia still 11 Dec
    w.check();
    expect(onChange).not.toHaveBeenCalled();
    now = Date.parse('2026-12-11T16:00:00Z'); // 00:00 on 12 Dec in Malaysia
    w.check();
    expect(onChange).toHaveBeenCalledWith('2026-12-12');
    w.stop();
  });

  it('checks again when the page becomes visible or focused (timers may sleep)', () => {
    let now = Date.parse('2026-12-10T22:00:00+08:00');
    const source = fakeSource();
    const onChange = vi.fn();
    const w = watchToday({
      initial: '2026-12-10',
      onChange,
      now: () => now,
      intervalMs: 3_600_000,
      sources: [source]
    });
    now = Date.parse('2026-12-11T06:15:00+08:00');
    source.fire('visibilitychange');
    expect(onChange).toHaveBeenCalledWith('2026-12-11');
    now = Date.parse('2026-12-12T06:15:00+08:00');
    source.fire('focus');
    expect(onChange).toHaveBeenLastCalledWith('2026-12-12');
    w.stop();
    expect(source.count()).toBe(0);
  });

  it('stops looking at the clock after stop()', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T23:59:50+08:00'));
    const onChange = vi.fn();
    const w = watchToday({ initial: '2026-12-10', onChange, intervalMs: 5_000 });
    w.stop();
    vi.advanceTimersByTime(60_000);
    expect(onChange).not.toHaveBeenCalled();
  });
});
