// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.vue';
import { SNAPSHOT_KEY } from './storage';
import { startTrip } from './domain';
import { demoTrip } from './demo/demoData';

async function mountApp() {
  const w = mount(App);
  await vi.waitFor(() => expect(w.find('[data-testid="loading"]').exists()).toBe(false));
  await flushPromises();
  return w;
}

type W = Awaited<ReturnType<typeof mountApp>>;

async function tap(w: W, name: string, action: string) {
  const b = w.findAll('button').find((x) => x.attributes('aria-label') === `${action}: ${name}`);
  if (!b) throw new Error(`no "${action}" button for ${name}`);
  await b.trigger('click');
  await flushPromises();
}

function state(w: W, name: string) {
  const li = w.findAll('li.child').find((x) => x.find('.child__name').text() === name);
  return li?.find('.child__state').text();
}

async function settle() {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 10));
}

async function idbKeys(): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('jemput', 1);
    req.onsuccess = () => {
      const g = req.result.transaction('kv', 'readonly').objectStore('kv').getAllKeys();
      g.onsuccess = () => resolve(g.result.map(String));
    };
    req.onerror = () => reject(req.error);
  });
}

async function putRaw(value: string) {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('jemput', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => {
      const tx = req.result.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
  });
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App persistence', () => {
  it('restores the trip and its roll call after a reload', async () => {
    const first = await mountApp();
    await first.find('[data-testid="start"]').trigger('click');
    await tap(first, 'Aiman (demo)', 'Boarded');
    await tap(first, 'Bala (demo)', 'Absent');
    await settle();
    first.unmount();

    const again = await mountApp();
    expect(again.find('[data-testid="trip-status"]').text()).toBe('Running');
    expect(state(again, 'Aiman (demo)')).toBe('On board');
    expect(state(again, 'Bala (demo)')).toBe('Absent');
    expect(again.find('[data-testid="storage-notice"]').exists()).toBe(false);
  });

  it('the next trip is also remembered after a reload', async () => {
    const first = await mountApp();
    await first.find('[data-testid="start"]').trigger('click');
    await first.find('[data-testid="end"]').trigger('click');
    await first.find('[data-testid="next-trip-form"]').trigger('submit');
    await settle();
    first.unmount();

    const again = await mountApp();
    expect(again.find('[data-testid="trip-status"]').text()).toBe('Not started');
  });

  it('loads the demo trip and keeps a copy when saved data is corrupt', async () => {
    await putRaw('{broken');
    const w = await mountApp();
    expect(w.find('[data-testid="storage-notice"]').text()).toContain('not valid JSON');
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Not started');
    const keys = await idbKeys();
    expect(keys).toContain(SNAPSHOT_KEY);
    expect(keys.some((k) => k.startsWith(`${SNAPSHOT_KEY}.unreadable.`))).toBe(true);
  });

  it('warns when saved data comes from a newer format', async () => {
    await putRaw(JSON.stringify({ schemaVersion: 99, data: {} }));
    const w = await mountApp();
    expect(w.find('[data-testid="storage-notice"]').text()).toContain('newer version');
  });
});

describe('App: operator setup', () => {
  it('keeps operator setup changes after a reload', async () => {
    const first = await mountApp();
    await first.find('[data-testid="tab-setup"]').trigger('click');
    await first.find('#new-stop-name').setValue('Padang Contoh');
    await first.find('[data-testid="add-stop"]').trigger('submit');
    await first.find('#new-child-name').setValue('Devi (demo)');
    await first.find('[data-testid="add-child"]').trigger('submit');
    await settle();
    first.unmount();

    const again = await mountApp();
    await again.find('[data-testid="tab-setup"]').trigger('click');
    expect(again.findAll('li.stop .stop__name').map((s) => s.text())).toContain('4. Padang Contoh');
    expect(again.findAll('.child__name').map((c) => c.text())).toContain('Devi (demo)');
  });

  it('uses the current setup for the next trip', async () => {
    const w = await mountApp();
    await w.find('[data-testid="start"]').trigger('click');
    await w.find('[data-testid="end"]').trigger('click');
    await w.find('[data-testid="tab-setup"]').trigger('click');
    await w.find('#new-child-name').setValue('Devi (demo)');
    await w.find('[data-testid="add-child"]').trigger('submit');
    await w.find('[data-testid="tab-driver"]').trigger('click');
    // The existing (ended) trip keeps its snapshot.
    expect(w.findAll('.child__name').map((c) => c.text())).not.toContain('Devi (demo)');
    await w.find('[data-testid="next-trip-form"]').trigger('submit');
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Not started');
    expect(w.findAll('.child__name').map((c) => c.text())).toContain('Devi (demo)');
  });

  it('loads a trip saved by increment 3a (format 1) with the demo setup', async () => {
    const started = startTrip(demoTrip('2026-12-10'), '2026-12-10T06:30:00+08:00');
    if (!started.ok) throw new Error(started.error.message);
    await putRaw(JSON.stringify({ schemaVersion: 1, data: { trip: started.value } }));
    const w = await mountApp();
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Running');
    expect(w.find('[data-testid="storage-notice"]').exists()).toBe(false);
    await w.find('[data-testid="tab-setup"]').trigger('click');
    expect(w.findAll('li.stop .stop__name')).toHaveLength(3);
  });
});

describe("App: today's trip (clock pinned)", () => {
  /** Only Date is faked: IndexedDB and Vue still use real timers. */
  function pinClock(instant: string) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(instant));
  }
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens on the trip for today in Malaysia time, not the UTC date', async () => {
    // 00:30 on 10 Dec in Malaysia is still 9 Dec in UTC.
    pinClock('2026-12-09T16:30:00Z');
    const w = await mountApp();
    expect(w.find('[data-testid="trip-date"]').attributes('datetime')).toBe('2026-12-10');
    expect(w.find('[data-testid="trip-today"]').exists()).toBe(true);
    await w.find('[data-testid="tab-parent"]').trigger('click');
    expect(w.find('[data-testid="parent-trip-date"]').text()).toBe('Thursday, 10 December 2026');
    expect(w.find('[data-testid="parent-trip-today"]').exists()).toBe(true);
    // The date and the "(Today)" label are separated by a space on both screens.
    expect(w.find('[data-testid="parent-trip-date"]').element.parentElement?.textContent).toMatch(
      /2026 \(Today\) · /
    );
    await w.find('[data-testid="tab-driver"]').trigger('click');
    expect(w.find('[data-testid="trip-date"]').element.parentElement?.textContent).toMatch(
      /2026 \(Today\) · /
    );
  });

  it("parent 'not riding' changes today's list before the cut-off", async () => {
    pinClock('2026-12-10T05:00:00+08:00');
    const w = await mountApp();
    await w.find('[data-testid="tab-parent"]').trigger('click');
    const b = w
      .findAll('button')
      .find((x) => x.attributes('aria-label') === 'Not riding today: Aiman (demo)');
    await b?.trigger('click');
    await flushPromises();
    expect(w.find('[data-testid="parent-message"]').text()).toContain('noted');
  });

  it('moves a saved trip from an earlier day to today only when nothing was recorded on it', async () => {
    pinClock('2026-12-08T07:00:00+08:00');
    const first = await mountApp();
    await first.find('[data-testid="next-trip-form"]').trigger('submit');
    await settle();
    first.unmount();

    pinClock('2026-12-10T07:00:00+08:00');
    const again = await mountApp();
    expect(again.find('[data-testid="trip-date"]').attributes('datetime')).toBe('2026-12-10');
    await again.find('[data-testid="start"]').trigger('click');
    await settle();
    again.unmount();

    // A started trip is kept on its own day.
    pinClock('2026-12-11T07:00:00+08:00');
    const later = await mountApp();
    expect(later.find('[data-testid="trip-date"]').attributes('datetime')).toBe('2026-12-10');
    expect(later.find('[data-testid="trip-status"]').text()).toBe('Running');
    expect(later.find('[data-testid="trip-today"]').exists()).toBe(false);
  });
});
