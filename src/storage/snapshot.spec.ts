import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { board, markAbsent, startTrip } from '../domain';
import { demoTrip } from '../demo/demoData';
import { createIndexedDbStore, createMemoryStore, type KeyValueStore } from './kv';
import { Persistence } from './persistence';
import {
  loadSnapshot,
  parseStored,
  saveSnapshot,
  SCHEMA_VERSION,
  serialize,
  SNAPSHOT_KEY
} from './snapshot';

const NOW = '2026-12-10T06:35:00+08:00';

function runningTrip() {
  const started = startTrip(demoTrip(), NOW);
  if (!started.ok) throw new Error(started.error.message);
  const boarded = board(started.value, 'c1', '2026-12-10T06:40:00+08:00');
  if (!boarded.ok) throw new Error(boarded.error.message);
  const absent = markAbsent(boarded.value, 'c3', '2026-12-10T06:41:00+08:00');
  if (!absent.ok) throw new Error(absent.error.message);
  return absent.value;
}

const stores: [string, () => KeyValueStore][] = [
  ['memory', () => createMemoryStore()],
  ['IndexedDB', () => createIndexedDbStore(new IDBFactory())]
];

describe.each(stores)('snapshot storage (%s)', (_name, make) => {
  it('is empty on a fresh device', async () => {
    expect(await loadSnapshot(make())).toEqual({ status: 'empty' });
  });

  it('round-trips a running trip with its roll-call events', async () => {
    const store = make();
    const trip = runningTrip();
    expect(await saveSnapshot(store, { trip })).toBe(true);
    const loaded = await loadSnapshot(store);
    expect(loaded).toEqual({ status: 'loaded', snapshot: { trip } });
  });

  it('keeps a copy of corrupt data aside and reports it', async () => {
    const store = make();
    await store.set(SNAPSHOT_KEY, '{not json');
    const loaded = await loadSnapshot(store, () => 'T1');
    expect(loaded).toMatchObject({ status: 'recovered', reason: 'corrupt', backupSaved: true });
    expect(await store.get(`${SNAPSHOT_KEY}.unreadable.T1`)).toBe('{not json');
    expect(await store.get(SNAPSHOT_KEY)).toBe('{not json');
  });

  it('does not use data written by a newer format', async () => {
    const store = make();
    const raw = JSON.stringify({ schemaVersion: SCHEMA_VERSION + 1, data: { trip: demoTrip() } });
    await store.set(SNAPSHOT_KEY, raw);
    const loaded = await loadSnapshot(store, () => 'T2');
    expect(loaded).toMatchObject({ status: 'recovered', reason: 'newer_version' });
    expect(await store.get(`${SNAPSHOT_KEY}.unreadable.T2`)).toBe(raw);
  });
});

describe('stored document validation', () => {
  const good = JSON.parse(serialize({ trip: runningTrip() })) as {
    schemaVersion: number;
    data: { trip: Record<string, unknown> };
  };
  const withTrip = (patch: Record<string, unknown>) =>
    JSON.stringify({ ...good, data: { trip: { ...good.data.trip, ...patch } } });

  it('accepts what it writes', () => {
    expect(parseStored(JSON.stringify(good)).ok).toBe(true);
  });

  it.each([
    ['not an object', '[]'],
    ['missing version', JSON.stringify({ data: {} })],
    ['version 0', JSON.stringify({ schemaVersion: 0, data: {} })],
    ['fractional version', JSON.stringify({ schemaVersion: 1.5, data: {} })],
    ['trip is a string', JSON.stringify({ schemaVersion: 1, data: { trip: 'x' } })],
    ['bad direction', withTrip({ direction: 'sideways' })],
    ['bad status', withTrip({ status: 'paused' })],
    ['impossible date', withTrip({ date: '2026-02-30' })],
    ['bad startedAt', withTrip({ startedAt: '2026-12-10T24:00:00+08:00' })],
    ['roster not an array', withTrip({ roster: {} })],
    ['events not an array', withTrip({ events: null })]
  ])('rejects %s', (_label, raw) => {
    expect(parseStored(raw).ok).toBe(false);
  });

  it('rejects duplicate roster children and non-increasing event sequence numbers', () => {
    const trip = good.data.trip as { roster: unknown[]; events: { seq: number }[] };
    const dupRoster = [trip.roster[0], trip.roster[0]];
    expect(parseStored(withTrip({ roster: dupRoster })).ok).toBe(false);
    const events = trip.events.map((e) => ({ ...e, seq: 1 }));
    expect(events.length).toBeGreaterThan(0);
    expect(parseStored(withTrip({ events })).ok).toBe(false);
    const unknownKind = trip.events.map((e) => ({ ...e, kind: 'teleported' }));
    expect(parseStored(withTrip({ events: unknownKind })).ok).toBe(false);
  });

  it('drops unknown extra fields', () => {
    const parsed = parseStored(withTrip({ hacked: true }));
    expect(parsed.ok && 'hacked' in parsed.snapshot.trip).toBe(false);
  });
});

describe('Persistence', () => {
  it('writes queued saves in order', async () => {
    const store = createMemoryStore();
    const p = new Persistence(store);
    const a = demoTrip();
    const b = runningTrip();
    void p.save({ trip: a });
    void p.save({ trip: b });
    await p.flush();
    expect(await loadSnapshot(store)).toEqual({ status: 'loaded', snapshot: { trip: b } });
  });

  it('stops saving when unreadable data could not be backed up', async () => {
    const inner = createMemoryStore({ [SNAPSHOT_KEY]: 'garbage' });
    const failing: KeyValueStore = {
      get: (k) => inner.get(k),
      remove: (k) => inner.remove(k),
      set: (k, v) =>
        k === SNAPSHOT_KEY ? inner.set(k, v) : Promise.reject(new Error('quota exceeded'))
    };
    const p = new Persistence(failing);
    const { result, canOverwrite } = await p.load();
    expect(result).toMatchObject({ status: 'recovered', reason: 'corrupt', backupSaved: false });
    expect(canOverwrite).toBe(false);
    expect(await p.save({ trip: demoTrip() })).toBe(false);
    expect(await inner.get(SNAPSHOT_KEY)).toBe('garbage');
  });

  it('reports a failed write without throwing', async () => {
    const failing: KeyValueStore = {
      get: () => Promise.resolve(null),
      remove: () => Promise.resolve(),
      set: () => Promise.reject(new Error('quota exceeded'))
    };
    const p = new Persistence(failing);
    await p.load();
    expect(await p.save({ trip: demoTrip() })).toBe(false);
  });

  it('reports storage that cannot be read', async () => {
    const failing: KeyValueStore = {
      get: () => Promise.reject(new Error('blocked')),
      remove: () => Promise.resolve(),
      set: () => Promise.resolve()
    };
    const p = new Persistence(failing);
    expect((await p.load()).result).toMatchObject({ status: 'recovered', reason: 'unreadable' });
    expect(p.canSave).toBe(false);
  });
});
