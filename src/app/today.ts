import { mytDate } from '../domain';

/** Something that can tell us when the page becomes visible or focused again (document / window). */
export interface EventSource {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface TodayWatchOptions {
  /** Today's Malaysia date (YYYY-MM-DD) as the app already shows it. */
  readonly initial: string;
  /** Called with the new date when the Malaysia date changes while the app is open. */
  readonly onChange: (today: string) => void;
  /** Epoch milliseconds; the device clock by default (tests pass their own). */
  readonly now?: () => number;
  /** How often to look at the clock. */
  readonly intervalMs?: number;
  /** Checked again when these fire (a sleeping phone may pause timers): visibilitychange, focus. */
  readonly sources?: readonly EventSource[];
}

export interface TodayWatch {
  /** Looks at the clock now; calls `onChange` if the date changed. */
  check(): void;
  stop(): void;
}

/** Keeps "today" right across midnight (Malaysia time) while the app stays open. */
export function watchToday(options: TodayWatchOptions): TodayWatch {
  const now = options.now ?? (() => Date.now());
  let current = options.initial;
  const check = () => {
    const date = mytDate(now());
    if (date === current) return;
    current = date;
    options.onChange(date);
  };
  const timer = setInterval(check, options.intervalMs ?? 30_000);
  const sources = options.sources ?? [];
  for (const s of sources) {
    s.addEventListener('visibilitychange', check);
    s.addEventListener('focus', check);
  }
  return {
    check,
    stop() {
      clearInterval(timer);
      for (const s of sources) {
        s.removeEventListener('visibilitychange', check);
        s.removeEventListener('focus', check);
      }
    }
  };
}
