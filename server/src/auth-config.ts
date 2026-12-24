import { db } from './db.js';
import { decryptSecret, encryptSecret } from './crypto.js';
import type { ExecuteRequest, ProxyAuthConfig } from './types.js';

const CONTROL_CHAR_REGEX = /[\r\n\0]/;
const HEADER_NAME_REGEX = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const VARIABLE_PATTERN = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateAuthConfig(
  value: unknown,
): { ok: true; auth: ProxyAuthConfig } | { ok: false; reason: string } {
  if (value === undefined || value === null) {
    return { ok: true, auth: { type: 'none' } };
  }
  if (!isRecord(value) || typeof value.type !== 'string') {
    return { ok: false, reason: 'Invalid auth configuration.' };
  }

  if (value.type === 'none') {
    return { ok: true, auth: { type: 'none' } };
  }

  if (value.type === 'bearer') {
    if (typeof value.token !== 'string' || value.token.length > 8192 || CONTROL_CHAR_REGEX.test(value.token)) {
      return { ok: false, reason: 'Bearer token must be a string up to 8192 characters without control characters.' };
    }
    return { ok: true, auth: { type: 'bearer', token: value.token } };
  }

  if (value.type === 'basic') {
    if (
      typeof value.username !== 'string' || value.username.length > 1024 || CONTROL_CHAR_REGEX.test(value.username) ||
      typeof value.password !== 'string' || value.password.length > 4096 || CONTROL_CHAR_REGEX.test(value.password)
    ) {
      return { ok: false, reason: 'Basic auth credentials are invalid or contain control characters.' };
    }
    return { ok: true, auth: { type: 'basic', username: value.username, password: value.password } };
  }

  if (value.type === 'api-key') {
    const headerName = typeof value.headerName === 'string' ? value.headerName.trim() : '';
    const headerNameWithoutVars = headerName.replace(VARIABLE_PATTERN, 'X');
    if (
      !headerName || headerName.length > 1024 ||
      CONTROL_CHAR_REGEX.test(headerName) ||
      !HEADER_NAME_REGEX.test(headerNameWithoutVars) ||
      typeof value.value !== 'string' || value.value.length > 8192 || CONTROL_CHAR_REGEX.test(value.value)
    ) {
      return { ok: false, reason: 'API key header name or value is invalid.' };
    }
    return { ok: true, auth: { type: 'api-key', headerName, value: value.value } };
  }

  return { ok: false, reason: 'Unsupported auth type.' };
}

export function encryptAuthConfig(auth: ProxyAuthConfig | undefined): string | null {
  if (!auth || auth.type === 'none') return null;
  return encryptSecret(JSON.stringify(auth));
}

export function decryptAuthConfig(
  encrypted: string | null | undefined,
): { auth: ProxyAuthConfig; authDecryptError?: true } {
  if (!encrypted) return { auth: { type: 'none' } };
  try {
    const parsed: unknown = JSON.parse(decryptSecret(encrypted));
    const check = validateAuthConfig(parsed);
    if (!check.ok) return { auth: { type: 'none' }, authDecryptError: true };
    return { auth: check.auth };
  } catch {
    return { auth: { type: 'none' }, authDecryptError: true };
  }
}

export function redactAuthConfig(auth: ProxyAuthConfig): ProxyAuthConfig {
  if (auth.type === 'bearer') return { type: 'bearer', token: auth.token ? '[REDACTED]' : '' };
  if (auth.type === 'basic') return { type: 'basic', username: auth.username, password: auth.password ? '[REDACTED]' : '' };
  if (auth.type === 'api-key') return { type: 'api-key', headerName: auth.headerName, value: auth.value ? '[REDACTED]' : '' };
  return { type: 'none' };
}

export function loadEnvironmentMap(userId: string, environmentId: string | null): Map<string, string> {
  const vars = new Map<string, string>();
  if (!environmentId) return vars;
  const envRow = db
    .prepare('SELECT id FROM environments WHERE id = ? AND owner_user_id = ? LIMIT 1')
    .get(environmentId, userId) as { id: string } | undefined;
  if (!envRow) return vars;

  const rows = db
    .prepare(
      'SELECT key, value_plain AS valuePlain, value_encrypted AS valueEncrypted, is_secret AS isSecret FROM environment_variables WHERE environment_id = ? AND enabled = 1 ORDER BY sort_order, key',
    )
    .all(envRow.id) as Array<{
      key: string;
      valuePlain: string | null;
      valueEncrypted: string | null;
      isSecret: number;
    }>;

  for (const row of rows) {
    if (row.isSecret === 1) {
      if (row.valueEncrypted) {
        try {
          vars.set(row.key, decryptSecret(row.valueEncrypted));
        } catch {
          /* Leave unresolved if key cannot decrypt this secret. */
        }
      }
    } else if (row.valuePlain !== null) {
      vars.set(row.key, row.valuePlain);
    }
  }

  return vars;
}

export function loadActiveEnvironmentMap(userId: string): Map<string, string> {
  const envRow = db
    .prepare('SELECT id FROM environments WHERE owner_user_id = ? AND is_active = 1 LIMIT 1')
    .get(userId) as { id: string } | undefined;
  return loadEnvironmentMap(userId, envRow?.id ?? null);
}

/** Extracts unique `{{varName}}` tokens referenced across one or more strings. */
export function extractTemplateVariables(inputs: readonly string[]): string[] {
  const found = new Set<string>();
  for (const input of inputs) {
    if (!input || !input.includes('{{')) continue;
    const regex = new RegExp(VARIABLE_PATTERN.source, 'g');
    let match: RegExpExecArray | null;
    while ((match = regex.exec(input)) !== null) {
      if (match[1]) found.add(match[1]);
    }
  }
  return [...found];
}

export function findMissingVariables(inputs: readonly string[], availableKeys: ReadonlySet<string>): string[] {
  return extractTemplateVariables(inputs).filter((name) => !availableKeys.has(name));
}

export function substituteVariables(input: string, vars: Map<string, string>): string {
  if (!input || vars.size === 0 || !input.includes('{{')) return input;
  return input.replace(VARIABLE_PATTERN, (match, name: string) => {
    const replacement = vars.get(name);
    return replacement !== undefined ? replacement : match;
  });
}

export function applyEnvironmentToPayload(payload: ExecuteRequest, vars: Map<string, string>): ExecuteRequest {
  if (vars.size === 0) return payload;

  const resolvedHeaders: Record<string, string> = {};
  if (payload.headers) {
    for (const [k, v] of Object.entries(payload.headers)) {
      resolvedHeaders[substituteVariables(k, vars)] = substituteVariables(v, vars);
    }
  }

  let resolvedAuth: ProxyAuthConfig | undefined = payload.auth;
  if (payload.auth) {
    if (payload.auth.type === 'bearer') {
      resolvedAuth = { type: 'bearer', token: substituteVariables(payload.auth.token, vars) };
    } else if (payload.auth.type === 'basic') {
      resolvedAuth = {
        type: 'basic',
        username: substituteVariables(payload.auth.username, vars),
        password: substituteVariables(payload.auth.password, vars),
      };
    } else if (payload.auth.type === 'api-key') {
      resolvedAuth = {
        type: 'api-key',
        headerName: substituteVariables(payload.auth.headerName, vars),
        value: substituteVariables(payload.auth.value, vars),
      };
    }
  }

  return {
    ...payload,
    url: typeof payload.url === 'string' ? substituteVariables(payload.url, vars) : payload.url,
    headers: resolvedHeaders,
    body: typeof payload.body === 'string' ? substituteVariables(payload.body, vars) : payload.body,
    auth: resolvedAuth,
  };
}

export function substituteRequestPayload(payload: ExecuteRequest, userId: string): ExecuteRequest {
  return applyEnvironmentToPayload(payload, loadActiveEnvironmentMap(userId));
}
