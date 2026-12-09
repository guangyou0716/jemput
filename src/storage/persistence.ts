import { createIndexedDbStore, createMemoryStore, type KeyValueStore } from './kv';
import {
  loadSnapshot,
  readSnapshot,
  saveSnapshot,
  type Defaults,
  type LoadResult,
  type ReadResult,
  type Snapshot
} from './snapshot';

export interface LoadedState {
  readonly result: LoadResult;
  /** False when saved data could not be backed up; the app must not overwrite it. */
  readonly canOverwrite: boolean;
}

/**
 * Keeps one snapshot on the device. Saves are queued so they are written in the order they were
 * requested (a slow earlier write can never overwrite a later one).
 */
export class Persistence {
  private queue: Promise<unknown> = Promise.resolve();
  private writable = true;

  constructor(
    private readonly store: KeyValueStore,
    /** Used when migrating older stored formats (e.g. format 1 had no setup). */
    private readonly defaults: Defaults
  ) {}

  /** Loads once. After unreadable data that could not be backed up, saving is switched off. */
  async load(now?: () => string): Promise<LoadedState> {
    const result = await (now
      ? loadSnapshot(this.store, this.defaults, now)
      : loadSnapshot(this.store, this.defaults));
    const canOverwrite = result.status !== 'recovered' || result.backupSaved;
    this.writable = canOverwrite;
    return { result, canOverwrite };
  }

  get canSave(): boolean {
    return this.writable;
  }

  /** Queues a save. Resolves true if it was written. */
  save(snapshot: Snapshot): Promise<boolean> {
    if (!this.writable) return Promise.resolve(false);
    const next = this.queue.then(() => saveSnapshot(this.store, snapshot));
    this.queue = next.catch(() => undefined);
    return next;
  }

  /**
   * Another tab saved: waits for this tab's own queued saves, then reads what is stored now.
   * If the stored data cannot be used (e.g. a newer version wrote it), saving is switched off so
   * this tab never overwrites it; the user is asked to reload.
   */
  async readLatest(): Promise<ReadResult> {
    await this.flush();
    const result = await readSnapshot(this.store, this.defaults);
    if (result.status === 'unusable') this.writable = false;
    return result;
  }

  /** Waits until all queued saves have finished. */
  flush(): Promise<void> {
    return this.queue.then(() => undefined);
  }
}

/** Uses IndexedDB when the browser offers it, otherwise an in-memory store (no persistence). */
export function createBrowserStore(): { store: KeyValueStore; persistent: boolean } {
  try {
    if (typeof indexedDB !== 'undefined' && indexedDB !== null) {
      return { store: createIndexedDbStore(indexedDB), persistent: true };
    }
  } catch {
    // Some browsers throw when accessing indexedDB (private mode, blocked storage).
  }
  return { store: createMemoryStore(), persistent: false };
}
