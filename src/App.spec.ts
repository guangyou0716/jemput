// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.vue';
import { SNAPSHOT_KEY } from './storage';
import { endTrip, startTrip } from './domain';
import { demoSetup, demoTrip } from './demo/demoData';
import { setLocale } from './i18n';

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

describe('App: past trips (clock pinned)', () => {
  function pinClock(instant: string) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(instant));
  }
  afterEach(() => {
    vi.useRealTimers();
    setLocale('en');
  });

  async function runAndEnd(w: W) {
    await w.find('[data-testid="start"]').trigger('click');
    await tap(w, 'Aiman (demo)', 'Boarded');
    await tap(w, 'Aiman (demo)', 'Dropped off');
    await tap(w, 'Bala (demo)', 'Absent');
    await w.find('[data-testid="end"]').trigger('click');
    await flushPromises();
  }

  it('keeps an ended trip when the next one is planned, also after a reload', async () => {
    pinClock('2026-12-10T06:30:00+08:00');
    const w = await mountApp();
    expect(w.find('[data-testid="history-empty"]').exists()).toBe(true);
    await runAndEnd(w);
    // Still the current trip until the next one is planned.
    expect(w.findAll('[data-testid="history-item"]')).toHaveLength(0);
    await w.find('[data-testid="next-trip-form"]').trigger('submit');
    await settle();
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Not started');
    const items = w.findAll('[data-testid="history-item"]');
    expect(items).toHaveLength(1);
    const item = items[0];
    if (!item) throw new Error('no past trip');
    expect(item.find('[data-testid="history-date"]').attributes('datetime')).toBe('2026-12-10');
    expect(item.find('[data-testid="history-counts"]').text()).toBe(
      'Dropped off 1 · Absent 1 · Not riding 0'
    );
    expect(item.find('[data-testid="history-times"]').text()).toBe('Started 06:30 · ended 06:30');
    w.unmount();

    pinClock('2026-12-11T06:00:00+08:00');
    const again = await mountApp();
    const kept = again.findAll('[data-testid="history-item"]');
    expect(kept).toHaveLength(1);
    const keptItem = kept[0];
    if (!keptItem) throw new Error('no past trip after reload');
    const children = keptItem.findAll('[data-testid="history-child"]');
    expect(children.map((c) => c.find('[data-testid="history-child-state"]').text())).toEqual([
      'Dropped off',
      'Not marked',
      'Absent',
      'Not marked',
      'Not marked'
    ]);
    expect(children[0]?.text()).toContain('Boarded the van 06:30 · Dropped off 06:30');
    // Read only: the only buttons in the history export or print it; none changes data.
    const buttons = again.find('[data-testid="history"]').findAll('button');
    expect(buttons.map((b) => b.attributes('data-testid')).sort()).toEqual([
      'history-csv',
      'history-print'
    ]);
    // Shown on the parent screen too, not on operator setup.
    await again.find('[data-testid="tab-parent"]').trigger('click');
    expect(again.findAll('[data-testid="history-item"]')).toHaveLength(1);
    await again.find('[data-testid="tab-setup"]').trigger('click');
    expect(again.find('[data-testid="history"]').exists()).toBe(false);
  });

  it('keeps a cancelled trip as a past trip and shows it to parents first', async () => {
    pinClock('2026-12-10T05:45:00+08:00');
    const w = await mountApp();
    await w.find('[data-testid="cancel-reason"]').setValue('weather');
    await w.find('[data-testid="cancel-confirm"]').trigger('submit');
    await settle();
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Cancelled');
    await w.find('[data-testid="tab-parent"]').trigger('click');
    expect(w.find('[data-testid="parent-cancelled"]').text()).toContain('weather or flood');
    w.unmount();

    // Still cancelled after a reload; planning the same route again keeps the cancel in history.
    pinClock('2026-12-10T06:00:00+08:00');
    const again = await mountApp();
    expect(again.find('[data-testid="trip-status"]').text()).toBe('Cancelled');
    await again.find('[data-testid="next-trip-form"]').trigger('submit');
    await settle();
    expect(again.find('[data-testid="trip-status"]').text()).toBe('Not started');
    const items = again.findAll('[data-testid="history-item"]');
    expect(items).toHaveLength(1);
    expect(items[0]?.find('[data-testid="history-cancelled"]').text()).toBe(
      'Cancelled at 05:45: weather or flood'
    );
    expect(items[0]?.find('[data-testid="history-times"]').exists()).toBe(false);
    expect(items[0]?.findAll('[data-testid="history-child-state"]')[0]?.text()).toBe('No trip');
  });

  it('does not keep a planned trip that only moved to another route or date', async () => {
    pinClock('2026-12-10T06:00:00+08:00');
    const w = await mountApp();
    await w.find('[data-testid="next-date"]').setValue('2026-12-14');
    await w.find('[data-testid="next-trip-form"]').trigger('submit');
    await settle();
    expect(w.find('[data-testid="trip-date"]').attributes('datetime')).toBe('2026-12-14');
    expect(w.findAll('[data-testid="history-item"]')).toHaveLength(0);
  });

  it('loads data saved by increment 7 (format 2) and starts an empty history', async () => {
    pinClock('2026-12-10T06:40:00+08:00');
    const started = startTrip(demoTrip('2026-12-10'), '2026-12-10T06:30:00+08:00');
    if (!started.ok) throw new Error(started.error.message);
    const ended = endTrip(started.value, '2026-12-10T06:35:00+08:00');
    if (!ended.ok) throw new Error(ended.error.message);
    await putRaw(
      JSON.stringify({ schemaVersion: 2, data: { setup: demoSetup(), trip: ended.value } })
    );
    const w = await mountApp();
    expect(w.find('[data-testid="storage-notice"]').exists()).toBe(false);
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Ended');
    expect(w.find('[data-testid="history-empty"]').exists()).toBe(true);
    await w.find('[data-testid="next-trip-form"]').trigger('submit');
    await settle();
    expect(w.findAll('[data-testid="history-item"]')).toHaveLength(1);
  });

  it('shows past trips in the chosen language', async () => {
    pinClock('2026-12-10T06:30:00+08:00');
    const w = await mountApp();
    await runAndEnd(w);
    await w.find('[data-testid="next-trip-form"]').trigger('submit');
    await settle();
    setLocale('ms');
    await flushPromises();
    expect(w.find('#history-title').text()).toBe('Perjalanan lepas');
    expect(w.find('[data-testid="history-date"]').text()).toBe('Khamis, 10 Disember 2026');
    expect(w.find('[data-testid="history-counts"]').text()).toBe(
      'Diturunkan 1 · Tidak hadir 1 · Tidak naik 0'
    );
    setLocale('zh');
    await flushPromises();
    expect(w.find('#history-title').text()).toBe('过往行程');
    expect(w.find('[data-testid="history-counts"]').text()).toBe('已下车 1 · 缺席 1 · 不乘车 0');
  });
});

describe('App: two tabs and midnight', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Waits until a condition holds (the other tab reacts asynchronously). */
  async function until(check: () => void) {
    await vi.waitFor(check, { timeout: 2000, interval: 10 });
    await flushPromises();
  }

  it('a second tab shows what the first tab saved and does not overwrite it', async () => {
    const tabA = await mountApp();
    const tabB = await mountApp();
    await tabA.find('[data-testid="start"]').trigger('click');
    await tap(tabA, 'Aiman (demo)', 'Boarded');
    await until(() => expect(state(tabB, 'Aiman (demo)')).toBe('On board'));
    expect(tabB.find('[data-testid="trip-status"]').text()).toBe('Running');
    expect(tabB.find('[data-testid="storage-notice"]').text()).toBe(
      'Updated with changes saved in another tab.'
    );

    // Now tab B records something; tab A follows, and nothing from A is lost.
    await tap(tabB, 'Bala (demo)', 'Absent');
    await until(() => expect(state(tabA, 'Bala (demo)')).toBe('Absent'));
    expect(state(tabA, 'Aiman (demo)')).toBe('On board');
    // B's own change cleared its "updated" notice.
    expect(tabB.find('[data-testid="storage-notice"]').exists()).toBe(false);
    await settle();
    tabA.unmount();
    tabB.unmount();

    const reopened = await mountApp();
    expect(state(reopened, 'Aiman (demo)')).toBe('On board');
    expect(state(reopened, 'Bala (demo)')).toBe('Absent');
  });

  it('operator setup changes reach the other tab', async () => {
    const tabA = await mountApp();
    const tabB = await mountApp();
    await tabA.find('[data-testid="tab-setup"]').trigger('click');
    await tabB.find('[data-testid="tab-setup"]').trigger('click');
    await tabA.find('#new-child-name').setValue('Devi (demo)');
    await tabA.find('[data-testid="add-child"]').trigger('submit');
    await flushPromises();
    await until(() =>
      expect(tabB.findAll('.child__name').map((c) => c.text())).toContain('Devi (demo)')
    );
    tabA.unmount();
    tabB.unmount();
  });

  it('stops saving when another tab saved data it cannot use (a newer version)', async () => {
    const tab = await mountApp();
    const newer = JSON.stringify({ schemaVersion: 99, data: {} });
    await putRaw(newer);
    const other = new BroadcastChannel('jemput-sync');
    other.postMessage({ type: 'saved' });
    await until(() =>
      expect(tab.find('[data-testid="storage-notice"]').text()).toContain('cannot use')
    );
    await tab.find('[data-testid="start"]').trigger('click');
    await settle();
    other.close();
    tab.unmount();
    // The newer data was not overwritten.
    const again = await mountApp();
    expect(again.find('[data-testid="storage-notice"]').text()).toContain('newer version');
  });

  it("moves today's untouched trip to the new day at midnight while the app is open", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T23:59:50+08:00'));
    const w = await mountApp();
    expect(w.find('[data-testid="trip-date"]').attributes('datetime')).toBe('2026-12-10');
    vi.setSystemTime(new Date('2026-12-11T00:00:05+08:00'));
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    expect(w.find('[data-testid="trip-date"]').attributes('datetime')).toBe('2026-12-11');
    expect(w.find('[data-testid="trip-today"]').exists()).toBe(true);
    w.unmount();
  });

  it('keeps a running trip on its own day at midnight, without the (Today) label', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T23:50:00+08:00'));
    const w = await mountApp();
    await w.find('[data-testid="start"]').trigger('click');
    await flushPromises();
    vi.setSystemTime(new Date('2026-12-11T00:01:00+08:00'));
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expect(w.find('[data-testid="trip-date"]').attributes('datetime')).toBe('2026-12-10');
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Running');
    expect(w.find('[data-testid="trip-today"]').exists()).toBe(false);
    w.unmount();
  });
});
