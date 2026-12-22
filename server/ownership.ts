/**
 * Ownership guards for records written with client-supplied IDs.
 *
 * A row is "owned" by the anonymous session ID stored in its
 * `anonymous_session_id` column. A write that carries an existing row ID is
 * only allowed when the existing row belongs to the same caller. This closes
 * the upsert takeover where a caller sends another user's UUID or session ID.
 */

export class OwnershipError extends Error {
  statusCode = 403;
  constructor(message = 'Forbidden: this record belongs to another session.') {
    super(message);
    this.name = 'OwnershipError';
  }
}

/** Throw a 403 when an existing row exists and has a different owner. */
export function assertSameOwner(
  existingOwner: string | null | undefined,
  anonId: string
): void {
  if (existingOwner !== null && existingOwner !== undefined && existingOwner !== anonId) {
    throw new OwnershipError();
  }
}

/** True when a caller may write the record with this existing owner. */
export function canWriteOwnedRecord(
  anonId: string,
  existingOwner: string | null | undefined
): boolean {
  return existingOwner === null || existingOwner === undefined || existingOwner === anonId;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/**
 * Decide which row ID to send to Supabase. Client UUIDs are kept (so the
 * client and the cloud stay in sync), but only after the caller proved it owns
 * that row. Non-UUID IDs are dropped so the database assigns a fresh UUID.
 */
export function resolveOwnedRowId(
  anonId: string,
  requestedId: string | undefined,
  existingOwner: string | null | undefined
): string | undefined {
  if (!isUuid(requestedId)) return undefined;
  assertSameOwner(existingOwner, anonId);
  return requestedId;
}

/** A simple per-scope key so callers can never write across sessions. */
export function ownershipScopeKey(anonId: string, id: string): string {
  return `${anonId}::${id}`;
}
