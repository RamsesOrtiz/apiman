import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canonicalizeJson, computeLineDiff } from '../../client/src/utils/diff.ts';
import { decodeJwt } from '../../client/src/utils/jwt.ts';

function toBase64Url(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

describe('client diff utils', () => {
  it('canonicalizes JSON keys recursively', () => {
    const a = canonicalizeJson('{"b":2,"a":{"z":1,"y":2}}', true);
    const b = canonicalizeJson('{"a":{"y":2,"z":1},"b":2}', true);
    assert.equal(a.error, null);
    assert.equal(b.error, null);
    assert.equal(a.value, b.value);
  });

  it('returns error on invalid JSON', () => {
    const bad = canonicalizeJson('{not-json}', true);
    assert.ok(bad.error !== null);
  });

  it('detects added and removed lines', () => {
    const diff = computeLineDiff('a\nb\nc', 'a\nx\nc');
    assert.equal(diff.removed, 1);
    assert.equal(diff.added, 1);
    assert.ok(diff.left.some((r) => r.kind === 'removed' && r.text === 'b'));
    assert.ok(diff.right.some((r) => r.kind === 'added' && r.text === 'x'));
  });
});

describe('client jwt utils', () => {
  it('decodes a valid 3-segment JWT without verifying signature', () => {
    const token = `${toBase64Url({ alg: 'HS256', typ: 'JWT' })}.${toBase64Url({ sub: 'user-1', name: 'Alice' })}.sig`;
    const decoded = decodeJwt(token);
    assert.equal(decoded.ok, true);
    if (decoded.ok) {
      assert.equal((decoded.header as { alg: string }).alg, 'HS256');
      assert.equal((decoded.payload as { sub: string }).sub, 'user-1');
    }
  });

  it('rejects malformed tokens cleanly', () => {
    assert.equal(decodeJwt('not-a-jwt').ok, false);
    assert.equal(decodeJwt('a.b.c.d').ok, false);
  });
});
