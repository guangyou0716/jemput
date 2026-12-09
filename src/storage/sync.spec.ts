import { describe, expect, it, vi } from 'vitest';
import { createTabSync, SYNC_STORAGE_KEY, type TabSyncEnv } from './sync';

const tick = () => new Promise((r) => setTimeout(r, 20));

describe('createTabSync (BroadcastChannel)', () => {
  it('tells the other tabs, not the tab that saved', async () => {
    const a = vi.fn();
    const b = vi.fn();
    const env: TabSyncEnv = { BroadcastChannel };
    const tabA = createTabSync(a, env);
    const tabB = createTabSync(b, env);
    tabA.notifySaved();
    await tick();
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
    tabA.close();
    tabB.close();
  });

  it('ignores unrelated messages on the channel and stops after close()', async () => {
    const b = vi.fn();
    const tabB = createTabSync(b, { BroadcastChannel });
    const other = new BroadcastChannel('jemput-sync');
    other.postMessage('hello');
    other.postMessage({ type: 'something-else' });
    await tick();
    expect(b).not.toHaveBeenCalled();
    tabB.close();
    other.postMessage({ type: 'saved' });
    await tick();
    expect(b).not.toHaveBeenCalled();
    other.close();
  });
});

describe('createTabSync (storage event fallback)', () => {
  function fakeEnv() {
    const listeners = new Set<(e: { key: string | null }) => void>();
    const setItem = vi.fn<(key: string, value: string) => void>();
    const env: TabSyncEnv = {
      localStorage: { setItem },
      addEventListener: (_t, l) => listeners.add(l),
      removeEventListener: (_t, l) => listeners.delete(l)
    };
    const fire = (key: string | null) => {
      for (const l of listeners) l({ key });
    };
    return { env, setItem, fire, size: () => listeners.size };
  }

  it('writes a new value each save and reacts only to its own key', () => {
    const { env, setItem, fire, size } = fakeEnv();
    const cb = vi.fn();
    const sync = createTabSync(cb, env);
    sync.notifySaved();
    sync.notifySaved();
    expect(setItem).toHaveBeenCalledTimes(2);
    expect(setItem.mock.calls[0]?.[0]).toBe(SYNC_STORAGE_KEY);
    expect(setItem.mock.calls[0]?.[1]).not.toBe(setItem.mock.calls[1]?.[1]);
    fire('jemput.locale');
    expect(cb).not.toHaveBeenCalled();
    fire(SYNC_STORAGE_KEY);
    expect(cb).toHaveBeenCalledTimes(1);
    sync.close();
    expect(size()).toBe(0);
  });

  it('does not throw when storage refuses the write', () => {
    const { env } = fakeEnv();
    const failing: TabSyncEnv = {
      ...env,
      localStorage: {
        setItem: () => {
          throw new Error('QuotaExceededError');
        }
      }
    };
    expect(() => createTabSync(() => undefined, failing).notifySaved()).not.toThrow();
  });

  it('does nothing without BroadcastChannel or storage', () => {
    const sync = createTabSync(() => undefined, {});
    expect(() => {
      sync.notifySaved();
      sync.close();
    }).not.toThrow();
  });
});
