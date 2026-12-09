import { isInstant } from './trip';
import { err, ok, type Result } from './errors';
import type { CancelReason, Trip } from './model';

/** Reasons a driver or operator can give for cancelling a trip, in the order they are offered. */
export const CANCEL_REASONS: readonly CancelReason[] = [
  'school_holiday',
  'vehicle',
  'weather',
  'other'
];

export function isCancelReason(value: unknown): value is CancelReason {
  return typeof value === 'string' && (CANCEL_REASONS as readonly string[]).includes(value);
}

/**
 * Cancels a trip that has not started (school closed, van off the road, flood...). The parents of
 * the trip see that the van is not coming; the trip is kept as it is (parent "not riding" and
 * delay notices stay) and goes to the past trips when the next one is planned. Nothing can be
 * recorded on a cancelled trip and it cannot be started; if it is needed after all, the driver
 * plans the trip again. A running trip cannot be cancelled: children may be on board, so it must
 * be ended through the roll call ("no child left on the van").
 */
export function cancelTrip(trip: Trip, reason: CancelReason, at: string): Result<Trip> {
  if (!isInstant(at)) {
    return err(
      'invalid_time',
      `Time must be an ISO 8601 instant with a zone, got "${at}".`,
      'time_invalid',
      { at }
    );
  }
  if (trip.status === 'cancelled') {
    return err('trip_not_planned', 'This trip was already cancelled.', 'trip_cancelled_locked');
  }
  if (trip.status !== 'planned') {
    return err(
      'trip_not_planned',
      'Only a trip that has not started can be cancelled.',
      'cancel_only_planned'
    );
  }
  if (!isCancelReason(reason)) {
    return err(
      'invalid_cancel',
      'Choose a reason for cancelling the trip.',
      'cancel_reason_invalid'
    );
  }
  return ok({ ...trip, status: 'cancelled', cancelledAt: at, cancelReason: reason });
}
