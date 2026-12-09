/**
 * A tiny async key-value store for strings. The app persists its data through this interface, so the
 * storage engine (IndexedDB in the browser, memory in tests) can be swapped without touching callers.
 */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** In-memory store for tests and for browsers where IndexedDB cannot be used. */
export function createMemoryStore(initial: Record<string, string> = {}): KeyValueStore {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    get: (key) => Promise.resolve(data.has(key) ? (data.get(key) as string) : null),
    set: (key, value) => {
      data.set(key, value);
      return Promise.resolve();
    },
    remove: (key) => {
      data.delete(key);
      return Promise.resolve();
    }
  };
}

export const DB_NAME = 'jemput';
export const DB_VERSION = 1;
export const KV_STORE = 'kv';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function openDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV_STORE)) db.createObjectStore(KV_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

/**
 * IndexedDB-backed store. The database is opened lazily on first use and reopened if the connection
 * closes (for example when another tab upgrades the database).
 */
export function createIndexedDbStore(factory: IDBFactory, name = DB_NAME): KeyValueStore {
  let dbPromise: Promise<IDBDatabase> | null = null;

  function db(): Promise<IDBDatabase> {
    if (!dbPromise) {
      const p = openDatabase(factory, name).then((opened) => {
        opened.onclose = () => {
          if (dbPromise === p) dbPromise = null;
        };
        opened.onversionchange = () => {
          opened.close();
          if (dbPromise === p) dbPromise = null;
        };
        return opened;
      });
      p.catch(() => {
        if (dbPromise === p) dbPromise = null;
      });
      dbPromise = p;
    }
    return dbPromise;
  }

  async function run<T>(
    mode: IDBTransactionMode,
    op: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> {
    const database = await db();
    const tx = database.transaction(KV_STORE, mode);
    const result = await request(op(tx.objectStore(KV_STORE)));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    });
    return result;
  }

  return {
    async get(key) {
      const value = await run('readonly', (s) => s.get(key));
      return typeof value === 'string' ? value : null;
    },
    async set(key, value) {
      await run('readwrite', (s) => s.put(value, key));
    },
    async remove(key) {
      await run('readwrite', (s) => s.delete(key));
    }
  };
}
