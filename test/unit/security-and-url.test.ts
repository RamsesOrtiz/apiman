import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractMappedIpv4, isPrivateIpv4, isPrivateIpv6, validateTargetUrl } from '../../server/dist/security.js';
import { validateAuthConfig } from '../../server/dist/auth-config.js';
import { paramsFromUrl, splitQuery, urlWithParams } from '../../client/src/utils/http.ts';

describe('server security URL & IP classification', () => {
  it('extracts dotted-quad and hex IPv4-mapped IPv6 addresses', () => {
    assert.equal(extractMappedIpv4('::ffff:127.0.0.1'), '127.0.0.1');
    assert.equal(extractMappedIpv4('::ffff:7f00:0001'), '127.0.0.1');
    assert.equal(extractMappedIpv4('::1'), null);
  });

  it('classifies private/loopback/link-local IPv4 and IPv6 addresses', () => {
    assert.equal(isPrivateIpv4('127.0.0.1'), true);
    assert.equal(isPrivateIpv4('10.0.0.5'), true);
    assert.equal(isPrivateIpv4('192.168.1.10'), true);
    assert.equal(isPrivateIpv4('169.254.169.254'), true);
    assert.equal(isPrivateIpv4('8.8.8.8'), false);

    assert.equal(isPrivateIpv6('::1'), true);
    assert.equal(isPrivateIpv6('fe80::1'), true);
    assert.equal(isPrivateIpv6('fc00::1'), true);
    assert.equal(isPrivateIpv6('::ffff:169.254.169.254'), true);
    assert.equal(isPrivateIpv6('2001:4860:4860::8888'), false);
  });

  it('blocks non-http protocols, metadata hosts, and unpermitted private hosts', () => {
    assert.equal(validateTargetUrl('file:///etc/passwd', false).ok, false);
    assert.equal(validateTargetUrl('http://169.254.169.254/latest/meta-data', true).ok, false);
    assert.equal(validateTargetUrl('http://localhost:3001/api/health', false).ok, false);
    assert.equal(validateTargetUrl('http://localhost:3001/api/health', true).ok, true);
    assert.equal(validateTargetUrl('https://example.com/api', false).ok, true);
  });
});

describe('client URL & Params synchronization', () => {
  it('splits query and hash segments accurately', () => {
    assert.deepEqual(splitQuery('https://example.com/items?a=1&b=2#top'), {
      base: 'https://example.com/items',
      query: 'a=1&b=2',
      hash: '#top',
    });
  });

  it('synchronizes URL query parameters while preserving disabled table rows', () => {
    const disabled = { id: 'd1', key: 'debug', value: 'true', enabled: false };
    const rows = paramsFromUrl('https://example.com/search?q=apiman&page=2', [disabled]);
    assert.equal(rows.length, 3);
    assert.equal(rows[0]?.key, 'q');
    assert.equal(rows[1]?.value, '2');
    assert.equal(rows[2]?.id, 'd1');
    assert.equal(urlWithParams('https://example.com/search#results', rows), 'https://example.com/search?q=apiman&page=2#results');
  });
});

describe('server auth config validation', () => {
  it('accepts none, bearer, basic, and api-key with template variables', () => {
    assert.deepEqual(validateAuthConfig(undefined), { ok: true, auth: { type: 'none' } });
    assert.equal(validateAuthConfig({ type: 'bearer', token: '{{TOKEN}}' }).ok, true);
    assert.equal(validateAuthConfig({ type: 'basic', username: 'alice', password: 'secret' }).ok, true);
    assert.equal(validateAuthConfig({ type: 'api-key', headerName: 'X-Api-Key', value: '{{KEY}}' }).ok, true);
  });

  it('rejects control characters, invalid header names, and unsupported auth types', () => {
    assert.equal(validateAuthConfig({ type: 'bearer', token: 'bad\r\ntoken' }).ok, false);
    assert.equal(validateAuthConfig({ type: 'api-key', headerName: 'Bad Header', value: 'v' }).ok, false);
    assert.equal(validateAuthConfig({ type: 'digest' }).ok, false);
  });
});
