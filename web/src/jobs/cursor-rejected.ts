import { ApiError } from '../services/api';

/**
 * A cursor the current server process cannot accept means the list snapshot is
 * stale and the client must restart from its first page.
 *
 * - 409 `CURSOR_RESTART_REQUIRED`: the signed payload expired or belongs to a
 *   retired cursor version.
 * - 400 `VALIDATION_ERROR` with a `cursor` field error: the signature was made
 *   by a previous process (or is otherwise invalid), so the server rejects it
 *   before it can read the payload.
 *
 * Both answers are the same instruction, so every intervention read shares one
 * predicate instead of drifting per hook.
 */
export function cursorRejected(error: unknown) {
  if (!(error instanceof ApiError)) return false;
  const fields = error.details?.fieldErrors;
  return error.code === 'CURSOR_RESTART_REQUIRED'
    || (error.code === 'VALIDATION_ERROR' && fields != null
      && typeof fields === 'object' && 'cursor' in fields);
}
