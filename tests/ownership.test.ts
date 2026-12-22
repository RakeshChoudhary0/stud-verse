import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OwnershipError,
  assertSameOwner,
  canWriteOwnedRecord,
  isUuid,
  ownershipScopeKey,
  resolveOwnedRowId,
} from '../server/ownership.js';

const OWNER = 'anon-owner-1111';
const OTHER = 'anon-other-2222';
const ROW_ID = '11111111-2222-3333-4444-555555555555';

test('assertSameOwner allows the real owner and a new row', () => {
  assert.doesNotThrow(() => assertSameOwner(OWNER, OWNER));
  assert.doesNotThrow(() => assertSameOwner(null, OWNER));
  assert.doesNotThrow(() => assertSameOwner(undefined, OWNER));
});

test('assertSameOwner blocks takeover of another session row with 403', () => {
  assert.throws(
    () => assertSameOwner(OTHER, OWNER),
    (err: unknown) => err instanceof OwnershipError && err.statusCode === 403
  );
});

test('canWriteOwnedRecord only allows owner or empty rows', () => {
  assert.equal(canWriteOwnedRecord(OWNER, OWNER), true);
  assert.equal(canWriteOwnedRecord(OWNER, null), true);
  assert.equal(canWriteOwnedRecord(OWNER, OTHER), false);
});

test('resolveOwnedRowId keeps an owned UUID and drops non-UUID or foreign IDs', () => {
  assert.equal(resolveOwnedRowId(OWNER, ROW_ID, OWNER), ROW_ID);
  assert.equal(resolveOwnedRowId(OWNER, 'ws_not-a-uuid', OWNER), undefined);
  assert.equal(resolveOwnedRowId(OWNER, ROW_ID, null), ROW_ID);
  assert.throws(() => resolveOwnedRowId(OWNER, ROW_ID, OTHER), OwnershipError);
});

test('uuid helper and scope keys are strict', () => {
  assert.equal(isUuid(ROW_ID), true);
  assert.equal(isUuid('plan-1'), false);
  assert.equal(isUuid(123), false);
  assert.notEqual(ownershipScopeKey(OWNER, ROW_ID), ownershipScopeKey(OTHER, ROW_ID));
});
