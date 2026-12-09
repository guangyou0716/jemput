import {
  HISTORY_LIMIT,
  isCalendarDate,
  normalizeHistory,
  isInstant,
  type Child,
  type Direction,
  type Route,
  type Setup,
  type Stop,
  isClockTime,
  isCutoffMinutes,
  type ParentNotice,
  type DelayNotice,
  isDelayMinutes,
  isDelayReason,
  isCancelReason,
  isFinished,
  type RollCallEvent,
  type RollCallKind,
  type RosterEntry,
  type Trip,
  type TripStatus,
  type CancelReason
} from '../domain';
import type { KeyValueStore } from './kv';

/**
 * Version of the stored document format. Bump it when the shape changes and add a migration below.
 * 1: { trip } (increment 3a). 2: { setup: { routes, children }, trip } (increment 3b).
 * 3: { setup, trip, history: Trip[] } (increment 8: past trips, newest first).
 * 4: same shape; a trip may carry `delayNotices` (increment 10). Bumped so an older build treats
 *    such data as newer (copied aside, not saved over) instead of silently dropping the notices.
 * 5: same shape; a trip may be `cancelled` (with `cancelledAt` + `cancelReason`) and past trips may
 *    be cancelled ones (increment 12). Bumped for the same reason as 4.
 */
export const SCHEMA_VERSION = 5;
export const SNAPSHOT_KEY = 'snapshot';

/** Everything the app keeps on the device. */
export interface Snapshot {
  /** Routes (with ordered stops) and children managed on the operator setup screen. */
  readonly setup: Setup;
  readonly trip: Trip;
  /**
   * Past (ended) trips, newest first, at most `HISTORY_LIMIT`. Read-only: nothing changes them
   * after they are archived.
   */
  readonly history: readonly Trip[];
}

interface StoredDocument {
  readonly schemaVersion: number;
  readonly data: unknown;
}

export type LoadResult =
  | { readonly status: 'empty' }
  | { readonly status: 'loaded'; readonly snapshot: Snapshot }
  /** Stored data could not be used; the raw text was copied aside and the app starts fresh. */
  | {
      readonly status: 'recovered';
      readonly reason: 'corrupt' | 'newer_version' | 'unreadable';
      readonly message: string;
      /** Stable key so the UI can show `message` in the chosen language. */
      readonly key: StorageMessageKey;
      readonly params?: { readonly version: number };
      /** False if the unreadable data could not be copied aside; callers must then not overwrite it. */
      readonly backupSaved: boolean;
    };

export type StorageMessageKey =
  | 'not_json'
  | 'unknown_format'
  | 'invalid_version'
  | 'newer_version'
  | 'no_migration'
  | 'damaged'
  | 'unreadable';

type ParseOutcome =
  | { ok: true; snapshot: Snapshot }
  | {
      ok: false;
      reason: 'corrupt' | 'newer_version';
      message: string;
      key: StorageMessageKey;
      params?: { version: number };
    };

const DIRECTIONS: readonly Direction[] = ['to_school', 'to_home'];
const STATUSES: readonly TripStatus[] = ['planned', 'running', 'ended', 'cancelled'];
const KINDS: readonly RollCallKind[] = ['boarded', 'dropped_off', 'absent', 'not_riding', 'undo'];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

function isString(v: unknown): v is string {
  return typeof v === 'string';
}

function parseRosterEntry(v: unknown): RosterEntry | null {
  if (!isRecord(v)) return null;
  const { childId, name, stopId, stopIndex } = v;
  if (!isNonEmptyString(childId) || !isString(name) || !isNonEmptyString(stopId)) return null;
  if (typeof stopIndex !== 'number' || !Number.isInteger(stopIndex) || stopIndex < 0) return null;
  return { childId, name, stopId, stopIndex };
}

function parseEvent(v: unknown): RollCallEvent | null {
  if (!isRecord(v)) return null;
  const { seq, childId, kind, at } = v;
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1) return null;
  if (!isNonEmptyString(childId) || !isString(at) || !isInstant(at)) return null;
  if (!KINDS.includes(kind as RollCallKind)) return null;
  return { seq, childId, kind: kind as RollCallKind, at };
}

function optionalInstant(v: unknown): { ok: true; value?: string } | { ok: false } {
  if (v === undefined) return { ok: true };
  if (isString(v) && isInstant(v)) return { ok: true, value: v };
  return { ok: false };
}

/** Validates a stored trip and returns a clean copy (unknown extra fields are dropped). */
export function parseTrip(v: unknown): Trip | null {
  if (!isRecord(v)) return null;
  const { id, routeId, routeName, direction, date, status, roster, events } = v;
  if (!isNonEmptyString(id) || !isNonEmptyString(routeId) || !isString(routeName)) return null;
  if (!DIRECTIONS.includes(direction as Direction)) return null;
  if (!isString(date) || !isCalendarDate(date)) return null;
  if (!STATUSES.includes(status as TripStatus)) return null;
  if (!Array.isArray(roster) || !Array.isArray(events)) return null;

  const parsedRoster: RosterEntry[] = [];
  const childIds = new Set<string>();
  for (const r of roster) {
    const entry = parseRosterEntry(r);
    if (!entry || childIds.has(entry.childId)) return null;
    childIds.add(entry.childId);
    parsedRoster.push(entry);
  }

  const parsedEvents: RollCallEvent[] = [];
  let lastSeq = 0;
  for (const e of events) {
    const event = parseEvent(e);
    // Sequence numbers must strictly increase so the log replays in the recorded order.
    if (!event || event.seq <= lastSeq) return null;
    lastSeq = event.seq;
    parsedEvents.push(event);
  }

  const startedAt = optionalInstant(v.startedAt);
  const endedAt = optionalInstant(v.endedAt);
  const cancelledAt = optionalInstant(v.cancelledAt);
  if (!startedAt.ok || !endedAt.ok || !cancelledAt.ok) return null;
  // A cancelled trip never started, and says when and why it was cancelled; no other trip does.
  let cancel: { cancelledAt: string; cancelReason: CancelReason } | undefined;
  if (status === 'cancelled') {
    if (cancelledAt.value === undefined || !isCancelReason(v.cancelReason)) return null;
    if (startedAt.value !== undefined || endedAt.value !== undefined) return null;
    cancel = { cancelledAt: cancelledAt.value, cancelReason: v.cancelReason };
  } else if (cancelledAt.value !== undefined || v.cancelReason !== undefined) {
    return null;
  }

  const trip: Trip = {
    id,
    routeId,
    routeName,
    direction: direction as Direction,
    date,
    status: status as TripStatus,
    roster: parsedRoster,
    events: parsedEvents,
    ...(startedAt.value !== undefined ? { startedAt: startedAt.value } : {}),
    ...(endedAt.value !== undefined ? { endedAt: endedAt.value } : {}),
    ...(cancel ?? {})
  };
  const schedule = parseSchedule(v);
  if (!schedule) return null;
  let notices: ParentNotice[] | undefined;
  if (v.parentNotices !== undefined) {
    if (!Array.isArray(v.parentNotices)) return null;
    notices = [];
    for (const n of v.parentNotices) {
      if (!isRecord(n) || !isNonEmptyString(n.childId) || !isString(n.at) || !isInstant(n.at)) {
        return null;
      }
      notices.push({ childId: n.childId, at: n.at });
    }
  }
  let delays: DelayNotice[] | undefined;
  if (v.delayNotices !== undefined) {
    if (!Array.isArray(v.delayNotices)) return null;
    delays = [];
    for (const d of v.delayNotices) {
      if (
        !isRecord(d) ||
        !isDelayMinutes(d.minutes) ||
        !isDelayReason(d.reason) ||
        !isString(d.at) ||
        !isInstant(d.at)
      ) {
        return null;
      }
      delays.push({ minutes: d.minutes, reason: d.reason, at: d.at });
    }
  }
  return {
    ...trip,
    ...schedule,
    ...(notices !== undefined ? { parentNotices: notices } : {}),
    ...(delays !== undefined ? { delayNotices: delays } : {})
  };
}

function parseStop(v: unknown): Stop | null {
  if (!isRecord(v)) return null;
  const { id, name } = v;
  if (!isNonEmptyString(id) || !isString(name)) return null;
  return { id, name };
}

/** Validates a stored route. Unlike `createRoute`, a route with no stops yet is allowed (setup in progress). */
export function parseRoute(v: unknown): Route | null {
  if (!isRecord(v)) return null;
  const { id, name, direction, stops } = v;
  if (!isNonEmptyString(id) || !isString(name)) return null;
  if (!DIRECTIONS.includes(direction as Direction) || !Array.isArray(stops)) return null;
  const parsed: Stop[] = [];
  const ids = new Set<string>();
  for (const s of stops) {
    const stop = parseStop(s);
    if (!stop || ids.has(stop.id)) return null;
    ids.add(stop.id);
    parsed.push(stop);
  }
  const schedule = parseSchedule(v);
  if (!schedule) return null;
  return { id, name, direction: direction as Direction, stops: parsed, ...schedule };
}

type Schedule = { departureTime?: string; cutoffMinutes?: number };

/** Optional departure time (HH:MM) and cut-off minutes; absent is fine, invalid is corrupt. */
function parseSchedule(v: Record<string, unknown>): Schedule | null {
  const out: Schedule = {};
  if (v.departureTime !== undefined) {
    if (!isString(v.departureTime) || !isClockTime(v.departureTime)) return null;
    out.departureTime = v.departureTime;
  }
  if (v.cutoffMinutes !== undefined) {
    if (typeof v.cutoffMinutes !== 'number' || !isCutoffMinutes(v.cutoffMinutes)) return null;
    out.cutoffMinutes = v.cutoffMinutes;
  }
  return out;
}

export function parseChild(v: unknown): Child | null {
  if (!isRecord(v)) return null;
  const { id, name, routeId, stopId, active } = v;
  if (!isNonEmptyString(id) || !isString(name)) return null;
  if (!isNonEmptyString(routeId) || !isNonEmptyString(stopId) || typeof active !== 'boolean') {
    return null;
  }
  return { id, name, routeId, stopId, active };
}

function parseSetup(v: unknown): Setup | null {
  if (!isRecord(v) || !Array.isArray(v.routes) || !Array.isArray(v.children)) return null;
  const routes: Route[] = [];
  const routeIds = new Set<string>();
  const stopIds = new Set<string>();
  for (const r of v.routes) {
    const route = parseRoute(r);
    if (!route || routeIds.has(route.id)) return null;
    routeIds.add(route.id);
    for (const s of route.stops) {
      if (stopIds.has(s.id)) return null;
      stopIds.add(s.id);
    }
    routes.push(route);
  }
  const children: Child[] = [];
  const childIds = new Set<string>();
  for (const c of v.children) {
    const child = parseChild(c);
    if (!child || childIds.has(child.id)) return null;
    childIds.add(child.id);
    // A child must be on an existing route at one of that route's stops.
    const route = routes.find((r) => r.id === child.routeId);
    if (!route || !route.stops.some((s) => s.id === child.stopId)) return null;
    children.push(child);
  }
  return { routes, children };
}

/** Past trips: every entry must be a valid ended or cancelled trip. Stored order and size are normalised. */
function parseHistory(v: unknown): Trip[] | null {
  if (!Array.isArray(v)) return null;
  const out: Trip[] = [];
  for (const h of v) {
    const trip = parseTrip(h);
    if (!trip || !isFinished(trip)) return null;
    out.push(trip);
  }
  return normalizeHistory(out, HISTORY_LIMIT);
}

function parseCurrent(data: unknown): Snapshot | null {
  if (!isRecord(data)) return null;
  const trip = parseTrip(data.trip);
  const setup = parseSetup(data.setup);
  const history = parseHistory(data.history);
  return trip && setup && history ? { setup, trip, history } : null;
}

export interface Defaults {
  readonly setup: Setup;
}

/**
 * Migrations from version N to N + 1, keyed by N. Version 1 stored only the trip; the setup it
 * belonged to is the demo setup. Version 2 had no past trips: the history starts empty.
 * Version 3 had no delay notices and version 4 no cancelled trips: nothing to change.
 */
const MIGRATIONS: Record<number, (data: unknown, defaults: Defaults) => unknown> = {
  1: (data, defaults) => (isRecord(data) ? { setup: defaults.setup, trip: data.trip } : data),
  2: (data) => (isRecord(data) ? { setup: data.setup, trip: data.trip, history: [] } : data),
  3: (data) => data,
  4: (data) => data
};

export function parseStored(raw: string, defaults: Defaults): ParseOutcome {
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      reason: 'corrupt',
      message: 'Saved data is not valid JSON.',
      key: 'not_json'
    };
  }
  if (!isRecord(doc) || typeof doc.schemaVersion !== 'number' || !('data' in doc)) {
    return {
      ok: false,
      reason: 'corrupt',
      message: 'Saved data has an unknown format.',
      key: 'unknown_format'
    };
  }
  let version = doc.schemaVersion;
  if (!Number.isInteger(version) || version < 1) {
    return {
      ok: false,
      reason: 'corrupt',
      message: 'Saved data has an invalid version.',
      key: 'invalid_version'
    };
  }
  if (version > SCHEMA_VERSION) {
    return {
      ok: false,
      reason: 'newer_version',
      message: `Saved data was written by a newer version of jemput (format ${version}).`,
      key: 'newer_version',
      params: { version }
    };
  }
  let data: unknown = doc.data;
  while (version < SCHEMA_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) {
      return {
        ok: false,
        reason: 'corrupt',
        message: `No migration from format ${version}.`,
        key: 'no_migration',
        params: { version }
      };
    }
    data = migrate(data, defaults);
    version += 1;
  }
  const snapshot = parseCurrent(data);
  if (!snapshot) {
    return { ok: false, reason: 'corrupt', message: 'Saved data is damaged.', key: 'damaged' };
  }
  return { ok: true, snapshot };
}

export function serialize(snapshot: Snapshot): string {
  const doc: StoredDocument = {
    schemaVersion: SCHEMA_VERSION,
    data: { setup: snapshot.setup, trip: snapshot.trip, history: snapshot.history }
  };
  return JSON.stringify(doc);
}

function backupKey(now: () => string): string {
  return `${SNAPSHOT_KEY}.unreadable.${now()}`;
}

/**
 * Loads the saved snapshot. Corrupt or newer-format data is never deleted: it is copied to a
 * backup key so it can be inspected, and the caller starts from fresh demo data.
 */
export async function loadSnapshot(
  store: KeyValueStore,
  defaults: Defaults,
  now: () => string = () => new Date().toISOString()
): Promise<LoadResult> {
  let raw: string | null;
  try {
    raw = await store.get(SNAPSHOT_KEY);
  } catch {
    return {
      status: 'recovered',
      reason: 'unreadable',
      message: 'Saved data on this device could not be opened.',
      key: 'unreadable',
      backupSaved: false
    };
  }
  if (raw === null) return { status: 'empty' };
  const parsed = parseStored(raw, defaults);
  if (parsed.ok) return { status: 'loaded', snapshot: parsed.snapshot };
  let backupSaved = true;
  try {
    await store.set(backupKey(now), raw);
  } catch {
    backupSaved = false;
  }
  return {
    status: 'recovered',
    reason: parsed.reason,
    message: parsed.message,
    key: parsed.key,
    ...(parsed.params ? { params: parsed.params } : {}),
    backupSaved
  };
}

export type ReadResult =
  | { readonly status: 'empty' }
  | { readonly status: 'loaded'; readonly snapshot: Snapshot }
  /** Saved data could not be read or used (for example written by a newer version). Nothing is changed. */
  | { readonly status: 'unusable'; readonly key: StorageMessageKey };

/**
 * Reads the saved snapshot without side effects (no backup copy). Used to pick up what another
 * open tab saved; the first load of a session uses `loadSnapshot`, which keeps unreadable data aside.
 */
export async function readSnapshot(store: KeyValueStore, defaults: Defaults): Promise<ReadResult> {
  let raw: string | null;
  try {
    raw = await store.get(SNAPSHOT_KEY);
  } catch {
    return { status: 'unusable', key: 'unreadable' };
  }
  if (raw === null) return { status: 'empty' };
  const parsed = parseStored(raw, defaults);
  return parsed.ok
    ? { status: 'loaded', snapshot: parsed.snapshot }
    : { status: 'unusable', key: parsed.key };
}

/** Saves the snapshot. Returns false (never throws) if the device refused to store it. */
export async function saveSnapshot(store: KeyValueStore, snapshot: Snapshot): Promise<boolean> {
  try {
    await store.set(SNAPSHOT_KEY, serialize(snapshot));
    return true;
  } catch {
    return false;
  }
}
