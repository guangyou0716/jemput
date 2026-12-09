export type DomainErrorCode =
  | 'invalid_route'
  | 'invalid_date'
  | 'invalid_time'
  | 'child_not_on_route'
  | 'trip_not_planned'
  | 'trip_not_running'
  | 'unknown_child'
  | 'invalid_transition'
  | 'nothing_to_undo'
  | 'children_on_board'
  | 'invalid_child'
  | 'not_found'
  | 'duplicate'
  | 'in_use'
  | 'invalid_move'
  | 'invalid_delay'
  | 'invalid_cancel';

/**
 * A stable key for each user-facing error, so the UI can show it in the chosen language.
 * The English `message` stays for logs and tests; the UI translates `key` with `params`.
 */
export type DomainMessageKey =
  | 'time_invalid'
  | 'child_not_on_trip'
  | 'trip_ended_no_notices'
  | 'already_boarded'
  | 'already_dropped_off'
  | 'route_id_required'
  | 'route_needs_stop'
  | 'stop_needs_id_and_name'
  | 'duplicate_stop_id'
  | 'duplicate_stop_name'
  | 'child_not_on_route'
  | 'child_stop_not_on_route'
  | 'route_name_required'
  | 'stop_name_required'
  | 'child_name_required'
  | 'route_name_too_long'
  | 'stop_name_too_long'
  | 'child_name_too_long'
  | 'route_gone'
  | 'route_id_exists'
  | 'choose_direction'
  | 'route_name_exists'
  | 'departure_invalid'
  | 'cutoff_invalid'
  | 'route_has_children'
  | 'stop_id_required'
  | 'stop_id_exists'
  | 'stop_name_exists'
  | 'stop_gone'
  | 'stop_already_first'
  | 'stop_already_last'
  | 'stop_has_children'
  | 'choose_route_for_child'
  | 'choose_stop_for_child'
  | 'child_id_required'
  | 'child_id_exists'
  | 'child_gone'
  | 'trip_id_required'
  | 'trip_date_invalid'
  | 'duplicate_child_id'
  | 'trip_not_planned'
  | 'start_trip_first'
  | 'trip_ended_locked'
  | 'invalid_transition'
  | 'nothing_to_undo'
  | 'trip_not_started'
  | 'trip_already_ended'
  | 'children_still_on_board'
  | 'delay_trip_ended'
  | 'delay_minutes_invalid'
  | 'delay_reason_invalid'
  | 'delay_nothing_to_clear'
  | 'trip_cancelled_locked'
  | 'cancel_only_planned'
  | 'cancel_reason_invalid';

/** Values filled into a message. `state`, `action` and `status` are codes the UI translates. */
export type MessageParams = Readonly<Record<string, string | number>>;

export interface ChildRef {
  readonly childId: string;
  readonly name: string;
}

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  /** For `children_on_board`: the children still marked on board, in route order. */
  readonly children: readonly ChildRef[];
  readonly key: DomainMessageKey;
  readonly params: MessageParams;

  constructor(
    code: DomainErrorCode,
    message: string,
    key: DomainMessageKey,
    params: MessageParams = {},
    children: readonly ChildRef[] = []
  ) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.key = key;
    this.params = params;
    this.children = children;
  }
}

export type Result<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: DomainError };

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function err<T = never>(
  code: DomainErrorCode,
  message: string,
  key: DomainMessageKey,
  params: MessageParams = {},
  children: readonly ChildRef[] = []
): Result<T> {
  return { ok: false, error: new DomainError(code, message, key, params, children) };
}
