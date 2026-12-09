import { ref } from 'vue';
import type { DomainError, DomainMessageKey, MessageParams } from '../domain';
import type { StorageMessageKey } from '../storage';
import { en, type MessageKey } from './en';
import { ms } from './ms';
import { zh } from './zh';

export type { MessageKey } from './en';

export type Locale = 'en' | 'ms' | 'zh';

export const LOCALES: readonly Locale[] = ['en', 'ms', 'zh'];

export const CATALOGS: Record<Locale, Record<MessageKey, string>> = { en, ms, zh };

/** Short name on the switcher button, written in its own language. */
export const LOCALE_SHORT: Record<Locale, string> = { en: 'EN', ms: 'BM', zh: '中文' };
/** Full name (accessible name of the switcher button), written in its own language. */
export const LOCALE_NAME: Record<Locale, string> = {
  en: 'English',
  ms: 'Bahasa Melayu',
  zh: '简体中文'
};
/** BCP 47 tag for `<html lang>` and for `lang` on the switcher buttons. */
export const HTML_LANG: Record<Locale, string> = { en: 'en', ms: 'ms', zh: 'zh-Hans' };

export const LOCALE_STORAGE_KEY = 'jemput.locale';

// Compile-time checks: every domain and storage message has an English text (so also BM/ZH).
type MissingDomain = Exclude<`err.${DomainMessageKey}`, MessageKey>;
type MissingStorage = Exclude<`storage.${StorageMessageKey}`, MessageKey>;
const allCovered: [MissingDomain, MissingStorage] extends [never, never] ? true : false = true;
void allCovered;

function isLocale(v: unknown): v is Locale {
  return typeof v === 'string' && (LOCALES as readonly string[]).includes(v);
}

/** Saved choice first, then the browser language (ms/zh), else English. */
export function detectLocale(): Locale {
  try {
    const saved = globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    // Storage can be blocked (privacy mode); fall through to the browser language.
  }
  const langs = globalThis.navigator?.languages ?? [globalThis.navigator?.language ?? ''];
  for (const l of langs) {
    const base = (l ?? '').toLowerCase().split('-')[0];
    if (base === 'ms') return 'ms';
    if (base === 'zh') return 'zh';
    if (base === 'en') return 'en';
  }
  return 'en';
}

/** The current UI language (reactive: everything rendered with `t()` follows it). */
export const locale = ref<Locale>(detectLocale());

/**
 * Web app manifest per language (in `public/`), so the name of the installed app follows the
 * language the user picked. All three share one `id` and `start_url`: it is the same app.
 */
export const MANIFEST_HREF: Record<Locale, string> = {
  en: './manifest.webmanifest',
  ms: './manifest.ms.webmanifest',
  zh: './manifest.zh.webmanifest'
};

/** Updates `<html lang>`, the page title and the manifest link to match the current language. */
export function applyDocumentLocale(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = HTML_LANG[locale.value];
  document.title = t('app.title');
  const manifest = document.querySelector('link[rel="manifest"]');
  if (manifest && manifest.getAttribute('href') !== MANIFEST_HREF[locale.value]) {
    manifest.setAttribute('href', MANIFEST_HREF[locale.value]);
  }
}

/** Switches the language and remembers the choice on this device. */
export function setLocale(next: Locale): void {
  locale.value = next;
  try {
    globalThis.localStorage?.setItem(LOCALE_STORAGE_KEY, next);
  } catch {
    // Not saved (storage blocked); the choice still applies until reload.
  }
  applyDocumentLocale();
}

/**
 * Translates `key` in the current language, filling `{param}` placeholders. If `params.n` is 1
 * and the catalog has `<key>_one`, that text is used (English singular; other languages repeat).
 */
export function t(key: MessageKey, params: MessageParams = {}): string {
  const catalog = CATALOGS[locale.value];
  const oneKey = `${key}_one` as MessageKey;
  const text = params.n === 1 && oneKey in catalog ? catalog[oneKey] : catalog[key];
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole
  );
}

/** Joins names with the language's list separator (", " or "、"). */
export function joinNames(names: readonly string[]): string {
  return names.join(t('list.sep'));
}

const TRANSLATED_PARAMS = ['state', 'action', 'status'] as const;

/** A domain error in the current language (codes such as `state` become words). */
export function errorText(error: DomainError): string {
  const key = `err.${error.key}` as MessageKey;
  if (!(key in CATALOGS.en)) return error.message;
  const params: Record<string, string | number> = { ...error.params };
  for (const p of TRANSLATED_PARAMS) {
    const v = params[p];
    if (typeof v === 'string' && `term.${v}` in CATALOGS.en)
      params[p] = t(`term.${v}` as MessageKey);
  }
  if (error.children.length > 0) params.names = joinNames(error.children.map((c) => c.name));
  return t(key, params);
}

/** A storage recovery message in the current language. */
export function storageText(key: StorageMessageKey, params?: { readonly version: number }): string {
  return t(`storage.${key}`, params ?? {});
}

/** HH:MM in Malaysia time (24-hour clock in every language). */
export function hhmm(instant: string): string {
  return new Date(instant).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kuala_Lumpur'
  });
}

/** Locale tag for dates: Malaysian English, Malay (Malaysia), Simplified Chinese. */
export const DATE_LOCALE: Record<Locale, string> = { en: 'en-MY', ms: 'ms-MY', zh: 'zh-CN' };

/**
 * A stored trip date (YYYY-MM-DD) for display in the current language, e.g.
 * "Thursday, 10 December 2026" / "Khamis, 10 Disember 2026" / "2026年12月10日星期四".
 * The date is a calendar day, so it is formatted at UTC midnight (no time-zone shift).
 * Anything that is not YYYY-MM-DD is shown as it is.
 */
export function formatDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return date;
  return new Intl.DateTimeFormat(DATE_LOCALE[locale.value], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(d);
}
