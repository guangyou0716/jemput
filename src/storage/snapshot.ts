import {
  isCalendarDate,
  isInstant,
  type Direction,
  type RollCallEvent,
  type RollCallKind,
  type RosterEntry,
  type Trip,
  type TripStatus
} from '../domain';
import type { KeyValueStore } from './kv';

/** Version of the stored document format. Bump it when the shape changes and add a migration below. */
export const SCHEMA_VERSION = 1;
export const SNAPSHOT_KEY = 'snapshot';

/** Everything the app keeps on the device. */
export interface Snapshot {
  readonly trip: Trip;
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
      /** False if the unreadable data could not be copied aside; callers must then not overwrite it. */
      readonly backupSaved: boolean;
    };

type ParseOutcome =
  | { ok: true; snapshot: Snapshot }
  | { ok: false; reason: 'corrupt' | 'newer_version'; message: string };

const DIRECTIONS: readonly Direction[] = ['to_school', 'to_home'];
const STATUSES: readonly TripStatus[] = ['planned', 'running', 'ended'];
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
  if (!startedAt.ok || !endedAt.ok) return null;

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
    ...(endedAt.value !== undefined ? { endedAt: endedAt.value } : {})
  };
  return trip;
}

function parseV1(data: unknown): Snapshot | null {
  if (!isRecord(data)) return null;
  const trip = parseTrip(data.trip);
  return trip ? { trip } : null;
}

/** Migrations from version N to N + 1, keyed by N. None yet (version 1 is the first format). */
const MIGRATIONS: Record<number, (data: unknown) => unknown> = {};

export function parseStored(raw: string): ParseOutcome {
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'corrupt', message: 'Saved data is not valid JSON.' };
  }
  if (!isRecord(doc) || typeof doc.schemaVersion !== 'number' || !('data' in doc)) {
    return { ok: false, reason: 'corrupt', message: 'Saved data has an unknown format.' };
  }
  let version = doc.schemaVersion;
  if (!Number.isInteger(version) || version < 1) {
    return { ok: false, reason: 'corrupt', message: 'Saved data has an invalid version.' };
  }
  if (version > SCHEMA_VERSION) {
    return {
      ok: false,
      reason: 'newer_version',
      message: `Saved data was written by a newer version of jemput (format ${version}).`
    };
  }
  let data: unknown = doc.data;
  while (version < SCHEMA_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) {
      return { ok: false, reason: 'corrupt', message: `No migration from format ${version}.` };
    }
    data = migrate(data);
    version += 1;
  }
  const snapshot = parseV1(data);
  if (!snapshot) {
    return { ok: false, reason: 'corrupt', message: 'Saved trip data is damaged.' };
  }
  return { ok: true, snapshot };
}

export function serialize(snapshot: Snapshot): string {
  const doc: StoredDocument = { schemaVersion: SCHEMA_VERSION, data: { trip: snapshot.trip } };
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
      backupSaved: false
    };
  }
  if (raw === null) return { status: 'empty' };
  const parsed = parseStored(raw);
  if (parsed.ok) return { status: 'loaded', snapshot: parsed.snapshot };
  let backupSaved = true;
  try {
    await store.set(backupKey(now), raw);
  } catch {
    backupSaved = false;
  }
  return { status: 'recovered', reason: parsed.reason, message: parsed.message, backupSaved };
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
