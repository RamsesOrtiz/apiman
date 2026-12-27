import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateAssertions, readJsonPath, type AssertionRule } from '../../server/dist/assertions.js';

describe('readJsonPath (zero-eval & prototype-pollution safe)', () => {
  it('reads nested dot and bracket paths', () => {
    const data = { ok: true, data: { items: [{ id: 42 }, { id: 99 }] } };
    assert.deepEqual(readJsonPath(data, '$.ok'), { found: true, value: true });
    assert.deepEqual(readJsonPath(data, 'data.items[1].id'), { found: true, value: 99 });
    assert.deepEqual(readJsonPath(data, 'data.items[5].id'), { found: false, value: undefined });
  });

  it('blocks prototype pollution keys', () => {
    const data = { ok: true };
    assert.equal(readJsonPath(data, '__proto__.polluted').found, false);
    assert.equal(readJsonPath(data, 'constructor.prototype').found, false);
    assert.equal(readJsonPath(data, 'prototype').found, false);
  });
});

describe('evaluateAssertions', () => {
  const sampleRes = {
    status: 200,
    timeMs: 120,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ ok: true, count: 3, user: { name: 'Alice' } }),
  };

  it('evaluates status, timeMs, header, bodyContains, and jsonPath rules', () => {
    const rules: AssertionRule[] = [
      { id: '1', target: 'status', property: null, operator: 'eq', expected: '200', enabled: true, sortOrder: 0 },
      { id: '2', target: 'timeMs', property: null, operator: 'lt', expected: '500', enabled: true, sortOrder: 1 },
      { id: '3', target: 'header', property: 'content-type', operator: 'contains', expected: 'application/json', enabled: true, sortOrder: 2 },
      { id: '4', target: 'bodyContains', property: null, operator: 'contains', expected: 'Alice', enabled: true, sortOrder: 3 },
      { id: '5', target: 'jsonPath', property: '$.ok', operator: 'eq', expected: 'true', enabled: true, sortOrder: 4 },
      { id: '6', target: 'jsonPath', property: '$.count', operator: 'gte', expected: '3', enabled: true, sortOrder: 5 },
      { id: '7', target: 'jsonPath', property: '$.missing', operator: 'exists', expected: null, enabled: true, sortOrder: 6 },
      { id: '8', target: 'status', property: null, operator: 'eq', expected: '404', enabled: false, sortOrder: 7 },
    ];
    const results = evaluateAssertions(rules, sampleRes);
    // Disabled rule #8 is skipped.
    assert.equal(results.length, 7);
    assert.equal(results.find((r) => r.id === '1')?.passed, true);
    assert.equal(results.find((r) => r.id === '2')?.passed, true);
    assert.equal(results.find((r) => r.id === '3')?.passed, true);
    assert.equal(results.find((r) => r.id === '4')?.passed, true);
    assert.equal(results.find((r) => r.id === '5')?.passed, true);
    assert.equal(results.find((r) => r.id === '6')?.passed, true);
    assert.equal(results.find((r) => r.id === '7')?.passed, false);
  });
});
