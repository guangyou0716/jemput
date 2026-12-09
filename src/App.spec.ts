// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.vue';
import { SNAPSHOT_KEY } from './storage';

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

  it('reset demo trip is also remembered after a reload', async () => {
    const first = await mountApp();
    await first.find('[data-testid="start"]').trigger('click');
    await first.find('[data-testid="end"]').trigger('click');
    await first.find('[data-testid="reset"]').trigger('click');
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
