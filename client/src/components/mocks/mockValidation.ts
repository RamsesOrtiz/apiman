import type { HttpMethod, KeyValueRow, MockEndpoint } from '../../types';
import { newRow } from '../../utils/http';

export const SLUG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
export const INVALID_HEADER_VALUE_PATTERN = /[^\x20-\x7e\x80-\xff\t]/;
export const MAX_MOCK_HEADERS = 50;
export const MAX_MOCK_HEADER_KEY_LENGTH = 256;
export const MAX_MOCK_HEADER_VALUE_LENGTH = 8192;
export const MAX_MOCK_BODY_BYTES = 512 * 1024;
export const MAX_MOCK_DELAY_MS = 5000;

export const FORBIDDEN_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'upgrade',
  'te',
  'trailer',
  'proxy-authenticate',
  'proxy-authorization',
  'x-content-type-options',
  'cache-control',
  'content-security-policy',
  'set-cookie',
]);

export interface MockDraft {
  name: string;
  method: HttpMethod;
  statusCode: string;
  delayMs: string;
  isActive: boolean;
  headers: KeyValueRow[];
  body: string;
}

export function defaultDraft(): MockDraft {
  return {
    name: '',
    method: 'GET',
    statusCode: '200',
    delayMs: '0',
    isActive: true,
    headers: [{ ...newRow(), key: 'Content-Type', value: 'application/json', enabled: true }],
    body: '{\n  "ok": true\n}',
  };
}

export function draftFromMock(mock: MockEndpoint): MockDraft {
  return {
    name: mock.name,
    method: mock.method,
    statusCode: String(mock.statusCode),
    delayMs: String(mock.delayMs),
    isActive: mock.isActive,
    headers: mock.headers.map((row) => ({ ...row, id: row.id || crypto.randomUUID() })),
    body: mock.body,
  };
}

export function isDraftEqual(a: MockDraft, b: MockDraft): boolean {
  if (
    a.name.trim() !== b.name.trim() ||
    a.method !== b.method ||
    a.statusCode.trim() !== b.statusCode.trim() ||
    a.delayMs.trim() !== b.delayMs.trim() ||
    a.isActive !== b.isActive ||
    a.body !== b.body ||
    a.headers.length !== b.headers.length
  ) {
    return false;
  }
  return a.headers.every((row, i) => {
    const other = b.headers[i]!;
    return row.key === other.key && row.value === other.value && row.enabled === other.enabled;
  });
}

export function validateDraft(draft: MockDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  const trimmedName = draft.name.trim();
  if (!trimmedName) {
    errors.name = 'Mock name is required.';
  } else if (trimmedName.length > 64 || !SLUG_PATTERN.test(trimmedName)) {
    errors.name = 'Use 1–64 letters, numbers, dots, underscores, or hyphens (start with a letter/number).';
  }

  const statusNum = Number(draft.statusCode);
  if (!draft.statusCode.trim() || !Number.isInteger(statusNum) || statusNum < 100 || statusNum > 599) {
    errors.statusCode = 'Status code must be an integer between 100 and 599.';
  }

  const delayNum = Number(draft.delayMs);
  if (draft.delayMs.trim() === '' || !Number.isInteger(delayNum) || delayNum < 0 || delayNum > MAX_MOCK_DELAY_MS) {
    errors.delayMs = `Delay must be an integer between 0 and ${MAX_MOCK_DELAY_MS} ms.`;
  }

  let declaresJson = false;
  if (draft.headers.length > MAX_MOCK_HEADERS) {
    errors.headers = `Headers must contain at most ${MAX_MOCK_HEADERS} rows.`;
  } else {
    for (let i = 0; i < draft.headers.length; i += 1) {
      const row = draft.headers[i]!;
      if (/[\r\n]/.test(row.key + row.value) || INVALID_HEADER_VALUE_PATTERN.test(row.value)) {
        errors.headers = `Header row ${i + 1} contains invalid control or non-Latin-1 characters.`;
        break;
      }
      if (row.key.length > MAX_MOCK_HEADER_KEY_LENGTH || row.value.length > MAX_MOCK_HEADER_VALUE_LENGTH) {
        errors.headers = `Header row ${i + 1} exceeds maximum length.`;
        break;
      }
      const key = row.key.trim();
      if (row.enabled && key) {
        if (!HEADER_NAME_PATTERN.test(key)) {
          errors.headers = `Header "${key}" contains invalid characters.`;
          break;
        }
        if (FORBIDDEN_HEADERS.has(key.toLowerCase())) {
          errors.headers = `Header "${key}" is managed by the server and cannot be overridden.`;
          break;
        }
        if (key.toLowerCase() === 'content-type' && /\bjson\b/i.test(row.value)) {
          declaresJson = true;
        }
      }
    }
  }

  if (new Blob([draft.body]).size > MAX_MOCK_BODY_BYTES) {
    errors.body = 'Response body must not exceed 512 KiB.';
  } else if (declaresJson && draft.body.trim()) {
    try {
      JSON.parse(draft.body);
    } catch {
      errors.body = 'Response body must be valid JSON when Content-Type is JSON.';
    }
  }

  return errors;
}
