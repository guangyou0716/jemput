// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addStop,
  board,
  createRoute,
  endTrip,
  moveStop,
  planTrip,
  removeStop,
  startTrip,
  type Setup,
  type Trip
} from '../domain';
import manifestEn from '../../public/manifest.webmanifest?raw';
import manifestMs from '../../public/manifest.ms.webmanifest?raw';
import manifestZh from '../../public/manifest.zh.webmanifest?raw';
import { en } from './en';
import {
  CATALOGS,
  detectLocale,
  errorText,
  formatDate,
  joinNames,
  locale,
  LOCALE_STORAGE_KEY,
  LOCALES,
  MANIFEST_HREF,
  setLocale,
  storageText,
  t
} from './index';

afterEach(() => {
  vi.unstubAllGlobals();
  setLocale('en');
  localStorage.clear();
});

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** English words that must not appear in BM text (UI chrome, not user data). */
const ENGLISH_WORDS =
  /\b(the|is|are|and|of|to|for|with|this|trip|child|children|route|routes|stop|stops|driver|parent|parents|not|board|cannot|already|saved|added|removed|please|start|end|edit|remove|save|cancel|name|add|yes|no|on|at|by|loading|language|morning|afternoon|school|home)\b/i;
/** ASCII words allowed in Chinese text: product name and technical formats. */
const ZH_ASCII_ALLOWED = new Set(['jemput', 'JSON', 'ISO', 'ID', 'HH', 'MM', 'YYYY', 'DD', 'CSV']);

function fill(text: string): string {
  return text.replace(/\{\w+\}/g, '');
}

describe('catalogs', () => {
  const keys = Object.keys(en).sort();

  it.each(LOCALES)('%s has exactly the English keys, all non-empty', (l) => {
    expect(Object.keys(CATALOGS[l]).sort()).toEqual(keys);
    for (const k of keys) expect(CATALOGS[l][k as keyof typeof en].trim(), k).not.toBe('');
  });

  it.each(['ms', 'zh'] as const)('%s uses the same placeholders as English', (l) => {
    for (const k of keys) {
      const key = k as keyof typeof en;
      expect(placeholders(CATALOGS[l][key]), `${l} ${k}`).toEqual(placeholders(en[key]));
    }
  });

  it('BM has no leftover English', () => {
    const same = keys.filter((k) => CATALOGS.ms[k as keyof typeof en] === en[k as keyof typeof en]);
    expect(same.sort()).toEqual(['list.sep', 'setup.toggle_label']);
    for (const k of keys) {
      expect(fill(CATALOGS.ms[k as keyof typeof en]), `ms ${k}`).not.toMatch(ENGLISH_WORDS);
    }
  });

  it('Chinese has no leftover English', () => {
    for (const k of keys) {
      const words = fill(CATALOGS.zh[k as keyof typeof en]).match(/[A-Za-z]+/g) ?? [];
      expect(
        words.filter((w) => !ZH_ASCII_ALLOWED.has(w)),
        `zh ${k}`
      ).toEqual([]);
    }
  });
});

describe('t()', () => {
  it('fills placeholders and leaves unknown ones visible', () => {
    expect(t('driver.boarded_label', { name: 'Aiman (demo)' })).toBe('Boarded: Aiman (demo)');
    expect(t('driver.boarded_label')).toBe('Boarded: {name}');
  });

  it('uses the singular text for n = 1 in English', () => {
    expect(t('setup.stop_count', { n: 1 })).toBe('1 stop');
    expect(t('setup.stop_count', { n: 3 })).toBe('3 stops');
    setLocale('ms');
    expect(t('setup.stop_count', { n: 1 })).toBe('1 perhentian');
    expect(t('setup.stop_count', { n: 3 })).toBe('3 perhentian');
  });

  it('follows the current language', () => {
    setLocale('zh');
    expect(t('tab.driver')).toBe('司机');
    setLocale('ms');
    expect(t('tab.driver')).toBe('Pemandu');
  });

  it('joins names with the language list separator', () => {
    expect(joinNames(['A', 'B'])).toBe('A, B');
    setLocale('zh');
    expect(joinNames(['A', 'B'])).toBe('A、B');
  });
});

describe('language choice', () => {
  it('setLocale remembers the choice and updates <html lang> and the title', () => {
    setLocale('ms');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ms');
    expect(document.documentElement.lang).toBe('ms');
    expect(document.title).toBe('jemput · semakan kehadiran van sekolah');
    setLocale('zh');
    expect(document.documentElement.lang).toBe('zh-Hans');
    expect(document.title).toBe('jemput · 校车点名');
    expect(locale.value).toBe('zh');
  });

  it('points the manifest link at the manifest of the chosen language', () => {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = './manifest.webmanifest';
    document.head.append(link);
    try {
      setLocale('ms');
      expect(link.getAttribute('href')).toBe('./manifest.ms.webmanifest');
      setLocale('zh');
      expect(link.getAttribute('href')).toBe('./manifest.zh.webmanifest');
      setLocale('en');
      expect(link.getAttribute('href')).toBe('./manifest.webmanifest');
      expect(Object.keys(MANIFEST_HREF).sort()).toEqual([...LOCALES].sort());
    } finally {
      link.remove();
    }
  });

  it('the manifests name the app as the page title does, and share one app id', () => {
    const raw: Record<string, string> = {
      './manifest.webmanifest': manifestEn,
      './manifest.ms.webmanifest': manifestMs,
      './manifest.zh.webmanifest': manifestZh
    };
    const ids = new Set<string>();
    for (const l of LOCALES) {
      const text = raw[MANIFEST_HREF[l]];
      if (text === undefined) throw new Error(`no manifest file for ${l}`);
      const m = JSON.parse(text) as Record<string, unknown>;
      expect(m.name).toBe(CATALOGS[l]['app.title']);
      expect(m.short_name).toBe('jemput');
      expect(m.start_url).toBe('./');
      ids.add(String(m.id));
    }
    expect([...ids]).toEqual(['./']);
  });

  it('detectLocale prefers the saved choice, then the browser language, else English', () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'zh');
    expect(detectLocale()).toBe('zh');
    localStorage.setItem(LOCALE_STORAGE_KEY, 'fr');
    vi.stubGlobal('navigator', { languages: ['ms-MY', 'en'] });
    expect(detectLocale()).toBe('ms');
    vi.stubGlobal('navigator', { languages: ['zh-CN'] });
    expect(detectLocale()).toBe('zh');
    vi.stubGlobal('navigator', { languages: ['fr-FR', 'de'] });
    expect(detectLocale()).toBe('en');
  });

  it('still works when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      }
    });
    vi.stubGlobal('navigator', { languages: ['ms'] });
    expect(detectLocale()).toBe('ms');
    expect(() => setLocale('zh')).not.toThrow();
    expect(locale.value).toBe('zh');
  });
});

function demo(): { setup: Setup; trip: Trip } {
  const route = createRoute({
    id: 'r1',
    name: 'Van 1',
    direction: 'to_school',
    stops: [
      { id: 's1', name: 'Taman Contoh' },
      { id: 's2', name: 'Flat Contoh' }
    ]
  });
  if (!route.ok) throw new Error(route.error.message);
  const children = [
    { id: 'c1', name: 'Aiman (demo)', routeId: 'r1', stopId: 's1', active: true },
    { id: 'c2', name: 'Bala (demo)', routeId: 'r1', stopId: 's1', active: true }
  ];
  const trip = planTrip({ id: 't1', route: route.value, date: '2026-12-10', children });
  if (!trip.ok) throw new Error(trip.error.message);
  return { setup: { routes: [route.value], children }, trip: trip.value };
}

const AT = '2026-12-10T06:30:00+08:00';

describe('errorText', () => {
  it('translates domain errors and their state/action words', () => {
    const { trip } = demo();
    const r = board(trip, 'c1', AT);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(errorText(r.error)).toBe('Start the trip before recording the roll call.');
    expect(errorText(r.error)).toBe(r.error.message);
    setLocale('ms');
    expect(errorText(r.error)).toBe('Mulakan perjalanan sebelum merekod kehadiran.');
  });

  it('lists children still on board with the language separator (zh)', () => {
    const { trip } = demo();
    let t1 = startTrip(trip, AT);
    if (!t1.ok) throw new Error();
    t1 = board(t1.value, 'c1', AT);
    if (!t1.ok) throw new Error();
    t1 = board(t1.value, 'c2', AT);
    if (!t1.ok) throw new Error();
    const r = endTrip(t1.value, AT);
    if (r.ok) throw new Error('should refuse');
    expect(errorText(r.error)).toBe(r.error.message);
    setLocale('zh');
    expect(errorText(r.error)).toBe(
      '不能结束行程：仍有 2 个孩子在车上（Aiman (demo)、Bala (demo)）。请检查车内。'
    );
  });

  it('translates the state words inside invalid-transition errors', () => {
    const { trip } = demo();
    const started = startTrip(trip, AT);
    if (!started.ok) throw new Error();
    const boarded = board(started.value, 'c1', AT);
    if (!boarded.ok) throw new Error();
    const r = board(boarded.value, 'c1', AT);
    if (r.ok) throw new Error('should refuse');
    expect(errorText(r.error)).toBe('Aiman (demo) is boarded; cannot mark boarded.');
    setLocale('zh');
    expect(errorText(r.error)).toBe('Aiman (demo) 当前为已上车，不能标记为已上车。');
    setLocale('ms');
    expect(errorText(r.error)).toBe(
      'Aiman (demo) berstatus "naik van"; tidak boleh ditanda "naik van".'
    );
  });

  it('matches the English domain message for setup errors (singular and plural)', () => {
    const { setup } = demo();
    const first = moveStop(setup, 'r1', 's1', 'up');
    const dup = addStop(setup, 'r1', { id: 's9', name: 'taman contoh' });
    const inUse = removeStop(setup, 'r1', 's1');
    for (const r of [first, dup, inUse]) {
      if (r.ok) throw new Error('should refuse');
      expect(errorText(r.error)).toBe(r.error.message);
    }
    if (inUse.ok) return;
    setLocale('ms');
    expect(errorText(inUse.error)).toBe(
      'Taman Contoh masih ada 2 kanak-kanak. Alihkan mereka ke perhentian lain dahulu.'
    );
  });

  it('falls back to the English message for an unknown key', () => {
    const fake = { key: 'nope', params: {}, children: [], message: 'English only' };
    expect(errorText(fake as never)).toBe('English only');
  });
});

describe('storageText', () => {
  it('translates recovery messages with their format number', () => {
    expect(storageText('newer_version', { version: 9 })).toBe(
      'Saved data was written by a newer version of jemput (format 9).'
    );
    setLocale('zh');
    expect(storageText('not_json')).toBe('已保存的数据不是有效的 JSON。');
  });
});

describe('formatDate', () => {
  it.each([
    ['en', 'Thursday, 10 December 2026'],
    ['ms', 'Khamis, 10 Disember 2026'],
    ['zh', '2026年12月10日星期四']
  ] as const)('%s shows the stored ISO date in its own words', (l, text) => {
    setLocale(l);
    expect(formatDate('2026-12-10')).toBe(text);
  });

  it('shows the calendar day itself whatever the device time zone (no UTC shift)', () => {
    setLocale('en');
    expect(formatDate('2027-01-01')).toBe('Friday, 1 January 2027');
    expect(formatDate('2028-02-29')).toBe('Tuesday, 29 February 2028');
  });

  it('leaves anything that is not YYYY-MM-DD as it is', () => {
    expect(formatDate('')).toBe('');
    expect(formatDate('10/12/2026')).toBe('10/12/2026');
  });
});
