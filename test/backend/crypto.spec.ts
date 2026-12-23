import { expect, test } from '@playwright/test';
import {
  CryptoConfigError,
  CryptoDecryptError,
  decryptSecret,
  encryptSecret,
} from '../../server/src/crypto.js';

const TEST_KEY = 'unit-test-data-key-at-least-32-bytes-long!';
const OTHER_KEY = 'another-completely-different-key-32-bytes!';

test.describe('Field-level AES-256-GCM Encryption', () => {
  test('CRYPTO-01: round-trips plaintext with unique random IVs per encryption', () => {
    const first = encryptSecret('Bearer super-secret-value', TEST_KEY);
    const second = encryptSecret('Bearer super-secret-value', TEST_KEY);

    expect(first).toMatch(/^v1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);
    expect(second).not.toBe(first);
    expect(first).not.toContain('super-secret-value');
    expect(decryptSecret(first, TEST_KEY)).toBe('Bearer super-secret-value');
    expect(decryptSecret(second, TEST_KEY)).toBe('Bearer super-secret-value');
  });

  test('CRYPTO-02: rejects tampered envelopes, wrong keys, invalid formats, and missing keys', () => {
    const envelope = encryptSecret('secret-payload', TEST_KEY);
    const [prefix, iv, tag, cipher] = envelope.split(':');
    const cipherBytes = Buffer.from(cipher!, 'base64url');
    cipherBytes[0] = (cipherBytes[0] ?? 0) ^ 0xff;
    const tamperedCipher = `${prefix}:${iv}:${tag}:${cipherBytes.toString('base64url')}`;

    expect(() => decryptSecret(tamperedCipher, TEST_KEY)).toThrow(CryptoDecryptError);
    expect(() => decryptSecret(envelope, OTHER_KEY)).toThrow(CryptoDecryptError);
    expect(() => decryptSecret('v2:bad:envelope:format', TEST_KEY)).toThrow(CryptoDecryptError);
    expect(() => encryptSecret('data', '')).toThrow(CryptoConfigError);
    expect(() => encryptSecret('data', 'too-short')).toThrow(CryptoConfigError);
  });
});
