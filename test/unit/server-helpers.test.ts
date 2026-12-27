import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractTemplateVariables, findMissingVariables } from '../../server/dist/auth-config.js';
import { isMockTargetUrl, percentile, summarizeLatencies } from '../../server/dist/routes/loadtest.js';
import { isSensitiveHeader, sanitizeHeaders } from '../../server/dist/security.js';

describe('server security helpers', () => {
  it('identifies sensitive headers case-insensitively', () => {
    assert.equal(isSensitiveHeader('Authorization'), true);
    assert.equal(isSensitiveHeader('cookie'), true);
    assert.equal(isSensitiveHeader('Set-Cookie'), true);
    assert.equal(isSensitiveHeader('X-API-Key'), true);
    assert.equal(isSensitiveHeader('Content-Type'), false);
  });

  it('rejects CRLF injection in headers', () => {
    const res = sanitizeHeaders({ 'X-Test': 'ok\r\nEvil: 1' });
    assert.equal(res.ok, false);
  });

  it('accepts clean headers', () => {
    const res = sanitizeHeaders({ 'Content-Type': 'application/json', 'X-Trace': 'abc-123' });
    assert.equal(res.ok, true);
  });
});

describe('template variable helpers', () => {
  it('extracts unique {{var}} names across strings', () => {
    const vars = extractTemplateVariables(['https://{{host}}/api/{{version}}', 'Bearer {{token}} {{host}}']);
    assert.deepEqual(vars.sort(), ['host', 'token', 'version']);
  });

  it('finds missing variables against available keys', () => {
    const missing = findMissingVariables(['https://{{host}}/{{missing}}'], new Set(['host']));
    assert.deepEqual(missing, ['missing']);
  });
});

describe('loadtest pure math & mock URL detection', () => {
  it('detects literal and template /api/mock URLs case-insensitively', () => {
    assert.equal(isMockTargetUrl('http://127.0.0.1:3001/api/mock/alice/get/users'), true);
    assert.equal(isMockTargetUrl('http://localhost:3001/API/MOCK/alice/get/users'), true);
    assert.equal(isMockTargetUrl('http://127.0.0.1:3001/api/mock'), true);
    assert.equal(isMockTargetUrl('{{baseUrl}}/api/mock/bob/post/items'), true);
    assert.equal(isMockTargetUrl('https://api.example.com/v1/mocks'), false);
    assert.equal(isMockTargetUrl('http://127.0.0.1:3001/api/health'), false);
  });

  it('computes percentiles and latency summary accurately', () => {
    assert.equal(percentile([], 95), 0);
    assert.equal(percentile([10, 20, 30, 40, 50], 50), 30);
    assert.equal(percentile([10, 20, 30, 40, 50], 95), 50);

    const summary = summarizeLatencies([50, 10, 30, 20, 40]);
    assert.equal(summary.min, 10);
    assert.equal(summary.max, 50);
    assert.equal(summary.avg, 30);
    assert.equal(summary.p50, 30);
    assert.deepEqual(summarizeLatencies([]), { min: 0, avg: 0, p50: 0, p95: 0, p99: 0, max: 0 });
  });
});
