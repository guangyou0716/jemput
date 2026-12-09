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
  | 'invalid_move';

export interface ChildRef {
  readonly childId: string;
  readonly name: string;
}

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  /** For `children_on_board`: the children still marked on board, in route order. */
  readonly children: readonly ChildRef[];

  constructor(code: DomainErrorCode, message: string, children: readonly ChildRef[] = []) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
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
  children: readonly ChildRef[] = []
): Result<T> {
  return { ok: false, error: new DomainError(code, message, children) };
}
