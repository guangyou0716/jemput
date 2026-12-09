// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.vue';
import { LOCALE_STORAGE_KEY, setLocale } from './i18n';
import { SNAPSHOT_KEY } from './storage';

async function mountApp() {
  const w = mount(App, { attachTo: document.body });
  await vi.waitFor(() => expect(w.find('[data-testid="loading"]').exists()).toBe(false));
  await flushPromises();
  return w;
}
type W = Awaited<ReturnType<typeof mountApp>>;

async function click(w: W, testId: string) {
  await w.find(`[data-testid="${testId}"]`).trigger('click');
  await flushPromises();
}

/** Demo data (names typed by the operator) is not translated; strip it before the sweep. */
const DATA = [
  'Van 1 · morning',
  'Aiman (demo)',
  'Mei Ling (demo)',
  'Bala (demo)',
  'Siti (demo)',
  'Kavin (demo)',
  'Taman Contoh',
  'Flat Sri Contoh',
  'Kampung Contoh',
  'jemput'
];
const ENGLISH =
  /\b(the|is|are|and|of|to|for|with|this|trip|child|children|route|routes|stop|stops|driver|parent|not|board|cannot|already|saved|added|please|start|end|edit|remove|save|cancel|name|add|yes|no|on|at|loading|language|morning|afternoon|school|home|undo|boarded|absent|dropped|off|riding|expected|running|ended|operator|setup|direction|departs|rename|move|earlier|later|inactive|active)\b/i;

/** Visible text plus aria-labels of the whole page, with demo data removed. */
function pageText(w: W): string {
  const el = w.element as HTMLElement;
  const labels = [...el.querySelectorAll('[aria-label]')]
    .map((n) => n.getAttribute('aria-label'))
    .join('\n');
  let text = `${el.textContent}\n${labels}`;
  for (const d of DATA) text = text.split(d).join(' ');
  // The language buttons name each language in itself (EN / English) on purpose.
  return text.replace(/EN \(English\)|\bEN\b/g, ' ');
}

/** Opens every screen and the edit forms, returning the text seen on each. */
async function tour(w: W): Promise<string[]> {
  const seen: string[] = [];
  seen.push(pageText(w));
  await click(w, 'start');
  await w.find('button[aria-label$="Aiman (demo)"]').trigger('click');
  await flushPromises();
  // Delay notice: the driver's panel, form and "sent" message, then the parent's banner.
  await w.find('[data-testid="delay-form"]').trigger('submit');
  await flushPromises();
  seen.push(pageText(w));
  await click(w, 'tab-parent');
  seen.push(pageText(w));
  await click(w, 'tab-driver');
  await click(w, 'delay-clear');
  seen.push(pageText(w));
  await click(w, 'end');
  seen.push(pageText(w));
  await click(w, 'tab-parent');
  seen.push(pageText(w));
  // Cancel: plan the next trip, cancel it (driver + parent), then plan again so it is a past trip.
  // (The end above was refused: Aiman is still on board. Drop him off and end the trip.)
  await click(w, 'tab-driver');
  await w.findAll('button[aria-label$="Aiman (demo)"]')[0]!.trigger('click');
  await click(w, 'end');
  await w.find('[data-testid="next-trip-form"]').trigger('submit');
  await flushPromises();
  await w.find('[data-testid="cancel-confirm"]').trigger('submit');
  await flushPromises();
  seen.push(pageText(w));
  await click(w, 'tab-parent');
  seen.push(pageText(w));
  await click(w, 'tab-driver');
  await w.find('[data-testid="next-trip-form"]').trigger('submit');
  await flushPromises();
  seen.push(pageText(w));
  await click(w, 'tab-setup');
  await click(w, 'remove-route');
  seen.push(pageText(w));
  await click(w, 'edit-route');
  await w.find('[data-testid^="stop-"] .btn:not(.btn--icon):not(.btn--danger)').trigger('click');
  await w.find('[data-testid^="child-"] .btn').trigger('click');
  await flushPromises();
  seen.push(pageText(w));
  await w.find('#new-stop-name').setValue('Taman Contoh');
  await w.find('[data-testid="add-stop"]').trigger('submit');
  await flushPromises();
  seen.push(pageText(w));
  return seen;
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});
afterEach(() => {
  vi.unstubAllGlobals();
  setLocale('en');
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('App: languages', () => {
  it('switches EN → BM → 中文, marks the pressed button and sets <html lang>', async () => {
    const w = await mountApp();
    expect(w.find('[data-testid="tab-driver"]').text()).toBe('Driver');
    expect(w.find('[data-testid="lang-en"]').attributes('aria-pressed')).toBe('true');
    await click(w, 'lang-ms');
    expect(w.find('[data-testid="tab-driver"]').text()).toBe('Pemandu');
    expect(w.find('[data-testid="tab-setup"]').text()).toBe('Tetapan pengendali');
    expect(w.find('[data-testid="lang-ms"]').attributes('aria-pressed')).toBe('true');
    expect(w.find('[data-testid="lang-en"]').attributes('aria-pressed')).toBe('false');
    expect(document.documentElement.lang).toBe('ms');
    await click(w, 'lang-zh');
    expect(w.find('[data-testid="trip-status"]').text()).toBe('未开始');
    expect(document.documentElement.lang).toBe('zh-Hans');
  });

  it('remembers the language after a reload', async () => {
    const first = await mountApp();
    await click(first, 'lang-zh');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('zh');
    first.unmount();
    // A reload re-detects the language from storage.
    vi.resetModules();
    const fresh = await import('./i18n');
    expect(fresh.locale.value).toBe('zh');
  });

  it('a message already on screen follows a later language switch', async () => {
    const w = await mountApp();
    await click(w, 'start');
    expect(w.find('[data-testid="message"]').text()).toBe('Trip started.');
    await click(w, 'lang-ms');
    expect(w.find('[data-testid="message"]').text()).toBe('Perjalanan bermula.');
    await click(w, 'tab-setup');
    await w.find('#new-stop-name').setValue('Taman Contoh');
    await w.find('[data-testid="add-stop"]').trigger('submit');
    await flushPromises();
    expect(w.find('[data-testid="setup-message"]').text()).toBe(
      '"Taman Contoh" sudah menjadi perhentian di Van 1 · morning.'
    );
    await click(w, 'lang-zh');
    expect(w.find('[data-testid="setup-message"]').text()).toBe(
      '“Taman Contoh”已经是 Van 1 · morning 上的站点。'
    );
  });

  it('the storage notice is translated too', async () => {
    await new Promise<void>((resolve) => {
      const req = indexedDB.open('jemput', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => {
        const tx = req.result.transaction('kv', 'readwrite');
        tx.objectStore('kv').put('{broken', SNAPSHOT_KEY);
        tx.oncomplete = () => resolve();
      };
    });
    setLocale('ms');
    const w = await mountApp();
    expect(w.find('[data-testid="storage-notice"]').text()).toContain(
      'Data tersimpan bukan JSON yang sah.'
    );
  });

  it.each(['ms', 'zh'] as const)('no English is left on any screen in %s (sweep)', async (l) => {
    setLocale(l);
    const w = await mountApp();
    const screens = await tour(w);
    expect(screens).toHaveLength(12);
    screens.forEach((text, i) => {
      const hit = text.match(ENGLISH);
      expect(
        hit?.[0] ?? null,
        `screen ${i}: ${hit ? text.slice(Math.max(0, (hit.index ?? 0) - 40), (hit.index ?? 0) + 40) : ''}`
      ).toBeNull();
    });
  });

  it('the sweep does catch English (control: same tour in English)', async () => {
    const w = await mountApp();
    const screens = await tour(w);
    for (const text of screens) expect(text).toMatch(ENGLISH);
  });
});
