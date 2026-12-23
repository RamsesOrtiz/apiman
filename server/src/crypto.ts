import crypto from 'node:crypto';
import process from 'node:process';

const ENVELOPE_PREFIX = 'v1';
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const KEY_BYTES = 32;
const MIN_PASSPHRASE_LENGTH = 16;
const HKDF_SALT = Buffer.from('apiman-field-encryption-v1', 'utf8');
const HKDF_INFO = Buffer.from('aes-256-gcm-data-key', 'utf8');

export class CryptoConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CryptoConfigError';
  }
}

export class CryptoDecryptError extends Error {
  constructor(message = 'Encrypted data could not be decrypted.') {
    super(message);
    this.name = 'CryptoDecryptError';
  }
}

function deriveDataKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new CryptoConfigError('Field encryption is not configured. Set APIMAN_DATA_KEY in .env.');
  }

  // 64-char hex string -> exact 32-byte key
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }

  // Base64 or Base64URL decoding to exact 32 bytes
  if (/^[A-Za-z0-9+/=_-]+$/.test(trimmed)) {
    const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (normalized.length % 4)) % 4;
    const decoded = Buffer.from(normalized + '='.repeat(padLength), 'base64');
    if (decoded.length === KEY_BYTES) {
      return decoded;
    }
  }

  if (trimmed.length < MIN_PASSPHRASE_LENGTH) {
    throw new CryptoConfigError(
      'APIMAN_DATA_KEY must be a 32-byte base64/hex key or a passphrase of at least 16 characters.',
    );
  }

  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(trimmed, 'utf8'), HKDF_SALT, HKDF_INFO, KEY_BYTES));
}

function getKey(overrideKey?: string): Buffer {
  const source = overrideKey ?? process.env.APIMAN_DATA_KEY ?? '';
  return deriveDataKey(source);
}

export function isDataKeyConfigured(): boolean {
  try {
    getKey();
    return true;
  } catch {
    return false;
  }
}

export function encryptSecret(plaintext: string, overrideKey?: string): string {
  const key = getKey(overrideKey);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [
    ENVELOPE_PREFIX,
    iv.toString('base64url'),
    authTag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join(':');
}

export function decryptSecret(envelope: string, overrideKey?: string): string {
  const key = getKey(overrideKey);
  const parts = envelope.split(':');
  if (parts.length !== 4 || parts[0] !== ENVELOPE_PREFIX || !parts[1] || !parts[2] || parts[3] === undefined) {
    throw new CryptoDecryptError('Encrypted data has an invalid format.');
  }

  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const authTag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
      throw new CryptoDecryptError('Encrypted data has invalid parameters.');
    }

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString('utf8');
  } catch (cause) {
    if (cause instanceof CryptoDecryptError) throw cause;
    throw new CryptoDecryptError();
  }
}
