import type { HttpMethod, KeyValueRow, ProxyAuthConfig } from '../types';
import { methods } from './http';

const TEMPLATE_VAR_PATTERN = /\{\{\s*[A-Za-z0-9_.-]+\s*\}\}/;
const URL_SCHEME_PATTERN = /^([a-z][a-z0-9+.-]*):/i;
/** Characters that a backslash escapes inside bash double quotes; any other backslash stays literal. */
const DOUBLE_QUOTE_ESCAPABLE = new Set(['"', '\\', '$', '`']);

export interface ParsedCurlRequest {
  method: HttpMethod;
  url: string;
  headers: KeyValueRow[];
  auth: ProxyAuthConfig;
  body: string;
}

function tokenize(command: string): string[] {
  const cleaned = command.replace(/\\\r?\n/g, ' ').trim();
  const tokens: string[] = [];
  let current = '';
  let quote: "'" | '"' | null = null;
  let escaping = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i]!;
    if (escaping) {
      current += ch;
      escaping = false;
      continue;
    }
    if (quote === "'") {
      if (ch === "'") quote = null;
      else current += ch;
      continue;
    }
    if (ch === '\\') {
      if (quote === '"') {
        const next = cleaned[i + 1];
        if (next !== undefined && DOUBLE_QUOTE_ESCAPABLE.has(next)) {
          current += next;
          i += 1;
        } else {
          current += ch;
        }
        continue;
      }
      escaping = true;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') quote = null;
      else current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }

  if (quote !== null) {
    throw new Error('Unclosed quote in cURL command.');
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

export function parseCurl(input: string): { ok: true; request: ParsedCurlRequest } | { ok: false; error: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste a cURL command to import.' };
  }

  let tokens: string[];
  try {
    tokens = tokenize(trimmed);
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : 'Could not parse cURL command.' };
  }

  if (tokens.length === 0 || tokens[0]?.toLowerCase() !== 'curl') {
    return { ok: false, error: 'Command must start with "curl".' };
  }

  let method: HttpMethod | null = null;
  let url = '';
  const headers: KeyValueRow[] = [];
  let auth: ProxyAuthConfig = { type: 'none' };
  const bodyParts: string[] = [];

  for (let i = 1; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (token === '-X' || token === '--request') {
      const next = tokens[++i]?.toUpperCase();
      if (!next || !(methods as string[]).includes(next)) {
        return { ok: false, error: `Unsupported HTTP method: ${next ?? '(missing)'}.` };
      }
      method = next as HttpMethod;
    } else if (token === '--url') {
      url = tokens[++i] ?? '';
    } else if (token === '-H' || token === '--header') {
      const raw = tokens[++i] ?? '';
      const colon = raw.indexOf(':');
      if (colon > 0) {
        const key = raw.slice(0, colon).trim();
        const value = raw.slice(colon + 1).trim();
        if (key.toLowerCase() === 'authorization' && /^Bearer\s+/i.test(value)) {
          auth = { type: 'bearer', token: value.replace(/^Bearer\s+/i, '').trim() };
        } else if (key.toLowerCase() === 'authorization' && /^Basic\s+/i.test(value)) {
          const encoded = value.replace(/^Basic\s+/i, '').trim();
          try {
            const decoded = atob(encoded);
            const sep = decoded.indexOf(':');
            if (sep >= 0) {
              auth = { type: 'basic', username: decoded.slice(0, sep), password: decoded.slice(sep + 1) };
            } else {
              headers.push({ id: crypto.randomUUID(), key, value, enabled: true });
            }
          } catch {
            headers.push({ id: crypto.randomUUID(), key, value, enabled: true });
          }
        } else {
          headers.push({ id: crypto.randomUUID(), key, value, enabled: true });
        }
      }
    } else if (token === '-u' || token === '--user') {
      const creds = tokens[++i] ?? '';
      const sep = creds.indexOf(':');
      if (sep >= 0) {
        auth = { type: 'basic', username: creds.slice(0, sep), password: creds.slice(sep + 1) };
      } else {
        auth = { type: 'basic', username: creds, password: '' };
      }
    } else if (token === '-d' || token === '--data' || token === '--data-raw' || token === '--data-binary') {
      bodyParts.push(tokens[++i] ?? '');
    } else if (token === '-G' || token === '--get') {
      method = 'GET';
    } else if (token === '-I' || token === '--head') {
      method = 'HEAD';
    } else if (!token.startsWith('-') && !url) {
      url = token;
    }
  }

  if (!url) {
    return { ok: false, error: 'No URL found in cURL command.' };
  }

  if (TEMPLATE_VAR_PATTERN.test(url)) {
    // Templated URLs such as {{baseUrl}}/users are resolved server-side; only reject explicit non-HTTP schemes.
    const scheme = URL_SCHEME_PATTERN.exec(url)?.[1]?.toLowerCase();
    if (scheme && scheme !== 'http' && scheme !== 'https') {
      return { ok: false, error: 'Only HTTP and HTTPS URLs are supported.' };
    }
  } else {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, error: 'Only HTTP and HTTPS URLs are supported.' };
      }
    } catch {
      return { ok: false, error: 'Invalid URL in cURL command.' };
    }
  }

  const body = bodyParts.join('&');
  const resolvedMethod: HttpMethod = method ?? (body ? 'POST' : 'GET');

  return {
    ok: true,
    request: { method: resolvedMethod, url, headers, auth, body },
  };
}

function shellEscape(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function toCurl(options: {
  method: HttpMethod;
  url: string;
  headers: KeyValueRow[];
  auth: ProxyAuthConfig;
  body: string;
  redactSecrets?: boolean;
}): string {
  const redact = options.redactSecrets ?? true;
  const sensitiveHeader = /^(authorization|proxy-authorization|cookie|x-api-key)$/i;
  const parts: string[] = ['curl'];

  if (options.method !== 'GET') {
    parts.push('-X', options.method);
  }
  parts.push(shellEscape(options.url.trim()));

  for (const row of options.headers) {
    const key = row.key.trim();
    if (!row.enabled || !key) continue;
    const value = redact && sensitiveHeader.test(key) ? '[REDACTED]' : row.value;
    parts.push('-H', shellEscape(`${key}: ${value}`));
  }

  if (options.auth.type === 'bearer' && options.auth.token) {
    const token = redact ? '[REDACTED]' : options.auth.token;
    parts.push('-H', shellEscape(`Authorization: Bearer ${token}`));
  } else if (options.auth.type === 'basic' && (options.auth.username || options.auth.password)) {
    const pass = redact ? '[REDACTED]' : options.auth.password;
    parts.push('-u', shellEscape(`${options.auth.username}:${pass}`));
  } else if (options.auth.type === 'api-key' && options.auth.headerName.trim()) {
    const value = redact ? '[REDACTED]' : options.auth.value;
    parts.push('-H', shellEscape(`${options.auth.headerName.trim()}: ${value}`));
  }

  if (options.body && options.method !== 'GET' && options.method !== 'HEAD') {
    parts.push('-d', shellEscape(options.body));
  }

  return parts.join(' \\\n  ');
}
