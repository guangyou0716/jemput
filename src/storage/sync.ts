/**
 * Tells other open tabs of the app that this tab saved, so they reload the saved data instead of
 * later overwriting it with what they still hold in memory. Uses BroadcastChannel, or the
 * `storage` event of localStorage where BroadcastChannel is missing. Messages carry no data:
 * the receiving tab reads the saved document itself.
 */
export const SYNC_CHANNEL = 'jemput-sync';
export const SYNC_STORAGE_KEY = 'jemput.sync';

export interface TabSync {
  /** Call after this tab saved. Other tabs get `onOtherTabSaved`; this tab does not. */
  notifySaved(): void;
  close(): void;
}

type Channel = BroadcastChannel;

export interface TabSyncEnv {
  readonly BroadcastChannel?: (new (name: string) => Channel) | undefined;
  readonly localStorage?: Pick<Storage, 'setItem'> | undefined;
  readonly addEventListener?: (
    type: 'storage',
    listener: (e: { key: string | null }) => void
  ) => void;
  readonly removeEventListener?: (
    type: 'storage',
    listener: (e: { key: string | null }) => void
  ) => void;
}

function browserEnv(): TabSyncEnv {
  if (typeof window === 'undefined') return {};
  let storage: Storage | undefined;
  try {
    storage = window.localStorage;
  } catch {
    storage = undefined; // blocked storage
  }
  return {
    BroadcastChannel: typeof BroadcastChannel === 'undefined' ? undefined : BroadcastChannel,
    localStorage: storage,
    addEventListener: (type, l) => window.addEventListener(type, l),
    removeEventListener: (type, l) => window.removeEventListener(type, l)
  };
}

export function createTabSync(
  onOtherTabSaved: () => void,
  env: TabSyncEnv = browserEnv()
): TabSync {
  if (env.BroadcastChannel) {
    let channel: Channel | null;
    try {
      channel = new env.BroadcastChannel(SYNC_CHANNEL);
    } catch {
      channel = null;
    }
    if (channel) {
      const c = channel;
      c.onmessage = (e) => {
        if (
          typeof e.data === 'object' &&
          e.data !== null &&
          (e.data as { type?: unknown }).type === 'saved'
        ) {
          onOtherTabSaved();
        }
      };
      return {
        notifySaved: () => {
          try {
            c.postMessage({ type: 'saved' });
          } catch {
            // closed channel: nothing to tell
          }
        },
        close: () => {
          c.onmessage = null;
          c.close();
        }
      };
    }
  }
  const storage = env.localStorage;
  if (storage && env.addEventListener && env.removeEventListener) {
    let n = 0;
    const listener = (e: { key: string | null }) => {
      if (e.key === SYNC_STORAGE_KEY) onOtherTabSaved();
    };
    env.addEventListener('storage', listener);
    const remove = env.removeEventListener;
    return {
      notifySaved: () => {
        n += 1;
        try {
          // A new value each time, so the storage event fires in the other tabs.
          storage.setItem(SYNC_STORAGE_KEY, `${Date.now()}-${n}-${Math.random()}`);
        } catch {
          // storage full or blocked: other tabs are not told
        }
      },
      close: () => remove('storage', listener)
    };
  }
  return { notifySaved: () => undefined, close: () => undefined };
}
