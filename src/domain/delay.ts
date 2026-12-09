import { err, ok, type Result } from './errors';
import type { DelayNotice, DelayReason, Trip } from './model';
import { toMytInstant, tripCutoff } from './parent';
import { isInstant } from './trip';

export const DELAY_REASONS: readonly DelayReason[] = ['traffic', 'weather', 'vehicle', 'other'];
/** Choices offered on the driver screen, in minutes. */
export const DELAY_CHOICES: readonly number[] = [5, 10, 15, 20, 30, 45, 60];
export const MAX_DELAY_MINUTES = 120;

/** True for a whole number of minutes from 0 (back on schedule) to MAX_DELAY_MINUTES. */
export function isDelayMinutes(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_DELAY_MINUTES
  );
}

export function isDelayReason(value: unknown): value is DelayReason {
  return typeof value === 'string' && (DELAY_REASONS as readonly string[]).includes(value);
}

/** The latest delay notice of a trip (also a "back on schedule" one), or null when none was sent. */
export function latestDelay(trip: Trip): DelayNotice | null {
  return trip.delayNotices?.at(-1) ?? null;
}

/** The delay in force: the latest notice when it says the van is late, else null. */
export function currentDelay(trip: Trip): DelayNotice | null {
  const latest = latestDelay(trip);
  return latest !== null && latest.minutes > 0 ? latest : null;
}

/**
 * Expected departure of a planned trip with a scheduled departure and a delay in force
 * (departure + delay minutes) as a Malaysia-time ISO instant; null otherwise.
 */
export function expectedDeparture(trip: Trip): string | null {
  if (trip.status !== 'planned') return null;
  const delay = currentDelay(trip);
  const cutoff = tripCutoff(trip);
  if (delay === null || cutoff === null) return null;
  return toMytInstant(Date.parse(cutoff.departureAt) + delay.minutes * 60_000);
}

/**
 * Driver: tell the parents of this trip that the van is running about `minutes` late, or (with 0)
 * that it is back on schedule. Allowed while the trip is planned or running; the roll call is not
 * changed. Refused after the trip has ended or was cancelled, for minutes outside 0..MAX_DELAY_MINUTES, for an
 * unknown reason, and for "back on schedule" when no delay is in force.
 */
export function postDelay(
  trip: Trip,
  minutes: number,
  reason: DelayReason,
  at: string
): Result<Trip> {
  if (!isInstant(at)) {
    return err(
      'invalid_time',
      `Time must be an ISO 8601 instant with a zone, got "${at}".`,
      'time_invalid',
      { at }
    );
  }
  if (trip.status === 'ended') {
    return err(
      'trip_not_running',
      'This trip has ended; a delay notice can no longer be sent.',
      'delay_trip_ended'
    );
  }
  if (trip.status === 'cancelled') {
    return err(
      'trip_not_running',
      'This trip was cancelled; it can no longer change.',
      'trip_cancelled_locked'
    );
  }
  if (!isDelayMinutes(minutes)) {
    return err(
      'invalid_delay',
      `Delay must be a whole number of minutes from 0 to ${MAX_DELAY_MINUTES}.`,
      'delay_minutes_invalid',
      { max: MAX_DELAY_MINUTES }
    );
  }
  if (!isDelayReason(reason)) {
    return err('invalid_delay', 'Choose a reason for the delay.', 'delay_reason_invalid');
  }
  if (minutes === 0 && currentDelay(trip) === null) {
    return err(
      'invalid_delay',
      'No delay has been sent for this trip, so there is nothing to clear.',
      'delay_nothing_to_clear'
    );
  }
  const notice: DelayNotice = { minutes, reason: minutes === 0 ? 'other' : reason, at };
  return ok({ ...trip, delayNotices: [...(trip.delayNotices ?? []), notice] });
}
