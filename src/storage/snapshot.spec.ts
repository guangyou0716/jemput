import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import {
  board,
  endTrip,
  HISTORY_LIMIT,
  markAbsent,
  parentNotRiding,
  postDelay,
  cancelTrip,
  startTrip,
  type Setup
} from '../domain';
import { demoSetup, demoTrip } from '../demo/demoData';
import { createIndexedDbStore, createMemoryStore, type KeyValueStore } from './kv';
import { Persistence } from './persistence';
import {
  loadSnapshot,
  parseStored,
  readSnapshot,
  saveSnapshot,
  SCHEMA_VERSION,
  serialize,
  SNAPSHOT_KEY
} from './snapshot';

const NOW = '2026-12-10T06:35:00+08:00';
const DEFAULTS = { setup: demoSetup() };
const setup = demoSetup();

function runningTrip() {
  const started = startTrip(demoTrip('2026-12-10'), NOW);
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
    expect(await loadSnapshot(make(), DEFAULTS)).toEqual({ status: 'empty' });
  });

  it('round-trips a running trip with its roll-call events', async () => {
    const store = make();
    const trip = runningTrip();
    expect(await saveSnapshot(store, { setup, trip, history: [] })).toBe(true);
    const loaded = await loadSnapshot(store, DEFAULTS);
    expect(loaded).toEqual({ status: 'loaded', snapshot: { setup, trip, history: [] } });
  });

  it('keeps a copy of corrupt data aside and reports it', async () => {
    const store = make();
    await store.set(SNAPSHOT_KEY, '{not json');
    const loaded = await loadSnapshot(store, DEFAULTS, () => 'T1');
    expect(loaded).toMatchObject({ status: 'recovered', reason: 'corrupt', backupSaved: true });
    expect(await store.get(`${SNAPSHOT_KEY}.unreadable.T1`)).toBe('{not json');
    expect(await store.get(SNAPSHOT_KEY)).toBe('{not json');
  });

  it('does not use data written by a newer format', async () => {
    const store = make();
    const raw = JSON.stringify({
      schemaVersion: SCHEMA_VERSION + 1,
      data: { trip: demoTrip('2026-12-10') }
    });
    await store.set(SNAPSHOT_KEY, raw);
    const loaded = await loadSnapshot(store, DEFAULTS, () => 'T2');
    expect(loaded).toMatchObject({ status: 'recovered', reason: 'newer_version' });
    expect(await store.get(`${SNAPSHOT_KEY}.unreadable.T2`)).toBe(raw);
  });
});

describe('stored document validation', () => {
  const good = JSON.parse(serialize({ setup, trip: runningTrip(), history: [] })) as {
    schemaVersion: number;
    data: { trip: Record<string, unknown> };
  };
  const withTrip = (patch: Record<string, unknown>) =>
    JSON.stringify({ ...good, data: { ...good.data, trip: { ...good.data.trip, ...patch } } });

  it('accepts what it writes', () => {
    expect(parseStored(JSON.stringify(good), DEFAULTS).ok).toBe(true);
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
    expect(parseStored(raw, DEFAULTS).ok).toBe(false);
  });

  it('rejects duplicate roster children and non-increasing event sequence numbers', () => {
    const trip = good.data.trip as { roster: unknown[]; events: { seq: number }[] };
    const dupRoster = [trip.roster[0], trip.roster[0]];
    expect(parseStored(withTrip({ roster: dupRoster }), DEFAULTS).ok).toBe(false);
    const events = trip.events.map((e) => ({ ...e, seq: 1 }));
    expect(events.length).toBeGreaterThan(0);
    expect(parseStored(withTrip({ events }), DEFAULTS).ok).toBe(false);
    const unknownKind = trip.events.map((e) => ({ ...e, kind: 'teleported' }));
    expect(parseStored(withTrip({ events: unknownKind }), DEFAULTS).ok).toBe(false);
  });

  it('drops unknown extra fields', () => {
    const parsed = parseStored(withTrip({ hacked: true }), DEFAULTS);
    expect(parsed.ok && 'hacked' in parsed.snapshot.trip).toBe(false);
  });
});

describe('Persistence', () => {
  it('writes queued saves in order', async () => {
    const store = createMemoryStore();
    const p = new Persistence(store, DEFAULTS);
    const a = demoTrip('2026-12-10');
    const b = runningTrip();
    void p.save({ setup, trip: a, history: [] });
    void p.save({ setup, trip: b, history: [] });
    await p.flush();
    expect(await loadSnapshot(store, DEFAULTS)).toEqual({
      status: 'loaded',
      snapshot: { setup, trip: b, history: [] }
    });
  });

  it('stops saving when unreadable data could not be backed up', async () => {
    const inner = createMemoryStore({ [SNAPSHOT_KEY]: 'garbage' });
    const failing: KeyValueStore = {
      get: (k) => inner.get(k),
      remove: (k) => inner.remove(k),
      set: (k, v) =>
        k === SNAPSHOT_KEY ? inner.set(k, v) : Promise.reject(new Error('quota exceeded'))
    };
    const p = new Persistence(failing, DEFAULTS);
    const { result, canOverwrite } = await p.load();
    expect(result).toMatchObject({ status: 'recovered', reason: 'corrupt', backupSaved: false });
    expect(canOverwrite).toBe(false);
    expect(await p.save({ setup, trip: demoTrip('2026-12-10'), history: [] })).toBe(false);
    expect(await inner.get(SNAPSHOT_KEY)).toBe('garbage');
  });

  it('reports a failed write without throwing', async () => {
    const failing: KeyValueStore = {
      get: () => Promise.resolve(null),
      remove: () => Promise.resolve(),
      set: () => Promise.reject(new Error('quota exceeded'))
    };
    const p = new Persistence(failing, DEFAULTS);
    await p.load();
    expect(await p.save({ setup, trip: demoTrip('2026-12-10'), history: [] })).toBe(false);
  });

  it('reports storage that cannot be read', async () => {
    const failing: KeyValueStore = {
      get: () => Promise.reject(new Error('blocked')),
      remove: () => Promise.resolve(),
      set: () => Promise.resolve()
    };
    const p = new Persistence(failing, DEFAULTS);
    expect((await p.load()).result).toMatchObject({ status: 'recovered', reason: 'unreadable' });
    expect(p.canSave).toBe(false);
  });
});

describe('schema version 2 (setup + trip)', () => {
  it('migrates a version 1 document (trip only) and keeps its trip', async () => {
    const store = createMemoryStore();
    const trip = runningTrip();
    await store.set(SNAPSHOT_KEY, JSON.stringify({ schemaVersion: 1, data: { trip } }));
    expect(await loadSnapshot(store, DEFAULTS)).toEqual({
      status: 'loaded',
      snapshot: { setup: demoSetup(), trip, history: [] }
    });
  });

  it('round-trips operator setup changes', async () => {
    const store = createMemoryStore();
    const changed: Setup = {
      routes: [
        ...setup.routes,
        { id: 'r2', name: 'Van 2 · afternoon', direction: 'to_home', stops: [] }
      ],
      children: setup.children.map((c) => (c.id === 'c3' ? { ...c, active: false } : c))
    };
    await saveSnapshot(store, { setup: changed, trip: demoTrip('2026-12-10'), history: [] });
    expect(await loadSnapshot(store, DEFAULTS)).toEqual({
      status: 'loaded',
      snapshot: { setup: changed, trip: demoTrip('2026-12-10'), history: [] }
    });
  });

  it.each([
    ['setup missing', { trip: demoTrip('2026-12-10') }],
    [
      'route without stops array',
      {
        setup: { routes: [{ id: 'r', name: 'R', direction: 'to_home' }], children: [] },
        trip: demoTrip('2026-12-10')
      }
    ],
    [
      'child on a stop of another route',
      {
        setup: {
          routes: [
            { id: 'r1', name: 'A', direction: 'to_home', stops: [{ id: 'a1', name: 'A1' }] },
            { id: 'r2', name: 'B', direction: 'to_home', stops: [{ id: 'b1', name: 'B1' }] }
          ],
          children: [{ id: 'c', name: 'C', routeId: 'r1', stopId: 'b1', active: true }]
        },
        trip: demoTrip('2026-12-10')
      }
    ],
    [
      'child active not boolean',
      {
        setup: { ...setup, children: [{ ...setup.children[0], active: 'yes' }] },
        trip: demoTrip('2026-12-10')
      }
    ],
    [
      'duplicate route ids',
      {
        setup: { routes: [setup.routes[0], setup.routes[0]], children: [] },
        trip: demoTrip('2026-12-10')
      }
    ]
  ])('treats a version 2 document with %s as corrupt', async (_label, data) => {
    const store = createMemoryStore();
    await store.set(SNAPSHOT_KEY, JSON.stringify({ schemaVersion: 2, data }));
    expect(await loadSnapshot(store, DEFAULTS, () => 'T')).toMatchObject({
      status: 'recovered',
      reason: 'corrupt'
    });
  });
});

describe('parent notices and schedule in storage', () => {
  it('round-trips the schedule and late parent notices', async () => {
    const store = createMemoryStore();
    const late = parentNotRiding(runningTrip(), 'c2', '2026-12-10T06:50:00+08:00');
    if (!late.ok) throw new Error(late.error.message);
    expect(late.value.outcome).toBe('late_notice');
    const scheduledSetup: Setup = {
      ...setup,
      routes: setup.routes.map((r) => ({ ...r, departureTime: '06:30', cutoffMinutes: 45 }))
    };
    await saveSnapshot(store, { setup: scheduledSetup, trip: late.value.trip, history: [] });
    const loaded = await loadSnapshot(store, DEFAULTS);
    expect(loaded).toEqual({
      status: 'loaded',
      snapshot: { setup: scheduledSetup, trip: late.value.trip, history: [] }
    });
  });

  it.each([
    ['bad departure time', { departureTime: '6:30' }],
    ['departure out of range', { departureTime: '24:00' }],
    ['cut-off not a number', { cutoffMinutes: '30' }],
    ['cut-off too large', { cutoffMinutes: 999 }],
    ['notices not an array', { parentNotices: {} }],
    ['notice without time', { parentNotices: [{ childId: 'c1' }] }]
  ])('treats a trip with %s as corrupt', async (_label, patch) => {
    const store = createMemoryStore();
    const doc = {
      schemaVersion: 2,
      data: { setup, trip: { ...demoTrip('2026-12-10'), ...patch } }
    };
    await store.set(SNAPSHOT_KEY, JSON.stringify(doc));
    expect(await loadSnapshot(store, DEFAULTS, () => 'T')).toMatchObject({
      status: 'recovered',
      reason: 'corrupt'
    });
  });
});

/** A demo trip on `date` that started 06:30 and ended 07:10 MYT. */
function endedTrip(date: string) {
  const t = startTrip(demoTrip(date), `${date}T06:30:00+08:00`);
  if (!t.ok) throw new Error(t.error.message);
  const e = endTrip(t.value, `${date}T07:10:00+08:00`);
  if (!e.ok) throw new Error(e.error.message);
  return e.value;
}

describe('schema version 3 (past trips)', () => {
  it('migrates a version 2 document (setup + trip) with an empty history', async () => {
    const store = createMemoryStore();
    const trip = runningTrip();
    await store.set(SNAPSHOT_KEY, JSON.stringify({ schemaVersion: 2, data: { setup, trip } }));
    expect(await loadSnapshot(store, DEFAULTS)).toEqual({
      status: 'loaded',
      snapshot: { setup, trip, history: [] }
    });
  });

  it('migrates a version 1 document all the way to the current version', () => {
    const trip = runningTrip();
    const parsed = parseStored(JSON.stringify({ schemaVersion: 1, data: { trip } }), DEFAULTS);
    expect(parsed).toEqual({ ok: true, snapshot: { setup: demoSetup(), trip, history: [] } });
  });

  it('round-trips past trips and writes the current format (5)', async () => {
    const store = createMemoryStore();
    const history = [endedTrip('2026-12-09'), endedTrip('2026-12-08')];
    await saveSnapshot(store, { setup, trip: demoTrip('2026-12-10'), history });
    const raw = JSON.parse((await store.get(SNAPSHOT_KEY)) ?? '{}') as { schemaVersion: number };
    expect(raw.schemaVersion).toBe(5);
    expect(SCHEMA_VERSION).toBe(5);
    expect(await loadSnapshot(store, DEFAULTS)).toEqual({
      status: 'loaded',
      snapshot: { setup, trip: demoTrip('2026-12-10'), history }
    });
  });

  it('puts stored past trips in order and keeps at most the limit', () => {
    const many = Array.from({ length: HISTORY_LIMIT + 3 }, (_, i) =>
      endedTrip(new Date(Date.UTC(2026, 10, i + 1)).toISOString().slice(0, 10))
    );
    const doc = { schemaVersion: 3, data: { setup, trip: demoTrip('2026-12-10'), history: many } };
    const parsed = parseStored(JSON.stringify(doc), DEFAULTS);
    if (!parsed.ok) throw new Error(parsed.message);
    expect(parsed.snapshot.history).toHaveLength(HISTORY_LIMIT);
    expect(parsed.snapshot.history[0]?.date).toBe('2026-12-03');
  });

  it.each([
    ['history missing', undefined],
    ['history not an array', {}],
    ['a past trip that has not ended', [demoTrip('2026-12-09')]],
    ['a damaged past trip', [{ id: 'x' }]]
  ])('treats a version 3 document with %s as corrupt', (_label, history) => {
    const doc = { schemaVersion: 3, data: { setup, trip: demoTrip('2026-12-10'), history } };
    expect(parseStored(JSON.stringify(doc), DEFAULTS)).toMatchObject({ ok: false, key: 'damaged' });
  });
});

describe('delay notices in storage (format 4)', () => {
  function delayedTrip() {
    const r = postDelay(demoTrip('2026-12-10'), 15, 'traffic', '2026-12-10T06:20:00+08:00');
    if (!r.ok) throw new Error(r.error.message);
    return r.value;
  }

  it('round-trips a trip with delay notices', async () => {
    const store = createMemoryStore();
    const trip = delayedTrip();
    await saveSnapshot(store, { setup, trip, history: [] });
    expect(await loadSnapshot(store, DEFAULTS)).toEqual({
      status: 'loaded',
      snapshot: { setup, trip, history: [] }
    });
  });

  it('reads a format 3 document unchanged (no delay notices)', () => {
    const trip = runningTrip();
    const doc = { schemaVersion: 3, data: { setup, trip, history: [] } };
    expect(parseStored(JSON.stringify(doc), DEFAULTS)).toEqual({
      ok: true,
      snapshot: { setup, trip, history: [] }
    });
  });

  it.each([
    ['not an array', {}],
    [
      'minutes out of range',
      [{ minutes: 121, reason: 'traffic', at: '2026-12-10T06:20:00+08:00' }]
    ],
    ['minutes not whole', [{ minutes: 7.5, reason: 'traffic', at: '2026-12-10T06:20:00+08:00' }]],
    ['unknown reason', [{ minutes: 10, reason: 'aliens', at: '2026-12-10T06:20:00+08:00' }]],
    ['time without a zone', [{ minutes: 10, reason: 'traffic', at: '2026-12-10T06:20:00' }]]
  ])('treats delay notices that are %s as damaged', (_label, delayNotices) => {
    const trip = { ...demoTrip('2026-12-10'), delayNotices };
    const doc = { schemaVersion: 4, data: { setup, trip, history: [] } };
    expect(parseStored(JSON.stringify(doc), DEFAULTS)).toMatchObject({ ok: false, key: 'damaged' });
  });
});

describe('cancelled trips in storage (format 5)', () => {
  const AT = '2026-12-10T06:05:00+08:00';
  function cancelled(date = '2026-12-10') {
    const r = cancelTrip(demoTrip(date), 'school_holiday', AT);
    if (!r.ok) throw new Error(r.error.message);
    return r.value;
  }

  it('round-trips a cancelled current trip and cancelled past trips', async () => {
    const store = createMemoryStore();
    const history = [cancelled('2026-12-09'), endedTrip('2026-12-08')];
    await saveSnapshot(store, { setup, trip: cancelled(), history });
    expect(await loadSnapshot(store, DEFAULTS)).toEqual({
      status: 'loaded',
      snapshot: { setup, trip: cancelled(), history }
    });
  });

  it('reads a format 4 document unchanged (no cancelled trips)', () => {
    const trip = runningTrip();
    const history = [endedTrip('2026-12-09')];
    const doc = { schemaVersion: 4, data: { setup, trip, history } };
    expect(parseStored(JSON.stringify(doc), DEFAULTS)).toEqual({
      ok: true,
      snapshot: { setup, trip, history }
    });
  });

  it.each([
    ['cancelled without a time', { cancelledAt: undefined }],
    ['cancelled with a time without a zone', { cancelledAt: '2026-12-10T06:05:00' }],
    ['cancelled without a reason', { cancelReason: undefined }],
    ['cancelled with an unknown reason', { cancelReason: 'aliens' }],
    ['cancelled after it started', { startedAt: AT }],
    ['cancelled and ended', { endedAt: AT }],
    ['not cancelled but with a cancel time', { status: 'planned' }],
    ['not cancelled but with a reason', { status: 'ended', cancelledAt: undefined }]
  ])('treats a trip %s as damaged', (_label, change) => {
    const trip = { ...cancelled(), ...change };
    const doc = { schemaVersion: 5, data: { setup, trip, history: [] } };
    expect(parseStored(JSON.stringify(doc), DEFAULTS)).toMatchObject({ ok: false, key: 'damaged' });
  });
});

describe('reading what another tab saved', () => {
  it('reads without keeping copies aside, and reports unusable data', async () => {
    const store = createMemoryStore();
    expect(await readSnapshot(store, DEFAULTS)).toEqual({ status: 'empty' });
    await saveSnapshot(store, { setup, trip: runningTrip(), history: [] });
    expect(await readSnapshot(store, DEFAULTS)).toEqual({
      status: 'loaded',
      snapshot: { setup, trip: runningTrip(), history: [] }
    });
    const newer = JSON.stringify({ schemaVersion: SCHEMA_VERSION + 1, data: {} });
    await store.set(SNAPSHOT_KEY, newer);
    expect(await readSnapshot(store, DEFAULTS)).toEqual({
      status: 'unusable',
      key: 'newer_version'
    });
    await store.set(SNAPSHOT_KEY, '{oops');
    expect(await readSnapshot(store, DEFAULTS)).toEqual({ status: 'unusable', key: 'not_json' });
    // No backup keys were written.
    expect(await store.get(`${SNAPSHOT_KEY}.unreadable.T`)).toBeNull();
  });

  it('Persistence.readLatest waits for its own saves and stops saving over unusable data', async () => {
    const store = createMemoryStore();
    const p = new Persistence(store, DEFAULTS);
    await p.load();
    void p.save({ setup, trip: runningTrip(), history: [] });
    const latest = await p.readLatest();
    expect(latest.status).toBe('loaded');
    const newer = JSON.stringify({ schemaVersion: SCHEMA_VERSION + 1, data: {} });
    await store.set(SNAPSHOT_KEY, newer);
    expect((await p.readLatest()).status).toBe('unusable');
    expect(p.canSave).toBe(false);
    expect(await p.save({ setup, trip: demoTrip('2026-12-10'), history: [] })).toBe(false);
    expect(await store.get(SNAPSHOT_KEY)).toBe(newer);
  });
});
