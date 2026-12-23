import type { HttpMethod, KeyValueRow, ProxyAuthConfig, ProxyResponse } from '../types';

export const methods: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export const methodStyles: Record<HttpMethod, string> = {
  GET: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  POST: 'bg-sky-500/15 text-sky-300 ring-sky-400/25',
  PUT: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  PATCH: 'bg-violet-500/15 text-violet-300 ring-violet-400/25',
  DELETE: 'bg-rose-500/15 text-rose-300 ring-rose-400/25',
  HEAD: 'bg-slate-500/20 text-slate-200 ring-slate-400/25',
  OPTIONS: 'bg-indigo-500/15 text-indigo-300 ring-indigo-400/25',
};

export const DEFAULT_URL = 'https://httpbin.org/get';
export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
export const sendShortcutLabel = isMac ? '⌘ ↵' : 'Ctrl ↵';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readProxyResponse(value: unknown): ProxyResponse {
  if (!isRecord(value)) {
    throw new Error('The proxy returned an invalid response.');
  }

  const headers: Record<string, string> = {};
  if (isRecord(value.headers)) {
    for (const [name, headerValue] of Object.entries(value.headers)) {
      if (typeof headerValue === 'string') headers[name] = headerValue;
    }
  }

  return {
    status: typeof value.status === 'number' ? value.status : 0,
    statusText: typeof value.statusText === 'string' ? value.statusText : '',
    timeMs: typeof value.timeMs === 'number' ? value.timeMs : 0,
    sizeBytes: typeof value.sizeBytes === 'number' ? value.sizeBytes : 0,
    headers,
    body: typeof value.body === 'string'
      ? value.body
      : value.body == null
        ? ''
        : JSON.stringify(value.body, null, 2),
  };
}

export function newRow(): KeyValueRow {
  return { id: crypto.randomUUID(), key: '', value: '', enabled: true };
}

export function defaultHeaders(): KeyValueRow[] {
  return [{ id: crypto.randomUUID(), key: 'Accept', value: 'application/json', enabled: true }];
}

export function buildRequestFingerprint(values: {
  method: HttpMethod;
  url: string;
  headers: KeyValueRow[];
  auth?: ProxyAuthConfig;
  body: string;
  allowPrivateNetwork: boolean;
}): string {
  return JSON.stringify([
    values.method,
    values.url,
    values.headers.map((row) => [row.key, row.value, row.enabled]),
    values.auth ?? { type: 'none' },
    values.body,
    values.allowPrivateNetwork,
  ]);
}

export const DEFAULT_REQUEST_SNAPSHOT = buildRequestFingerprint({
  method: 'GET',
  url: DEFAULT_URL,
  headers: defaultHeaders(),
  auth: { type: 'none' },
  body: '',
  allowPrivateNetwork: false,
});

export function prettyBody(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body) as unknown, null, 2);
  } catch {
    return body;
  }
}

export function formatSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

export function statusMeta(status: number): { label: string; className: string } {
  if (status >= 500) return { label: 'Server error', className: 'text-rose-200 bg-rose-500/15 ring-rose-400/30' };
  if (status >= 400) return { label: 'Client error', className: 'text-amber-200 bg-amber-500/15 ring-amber-400/30' };
  if (status >= 300) return { label: 'Redirect', className: 'text-sky-200 bg-sky-500/15 ring-sky-400/30' };
  if (status >= 200) return { label: 'Success', className: 'text-emerald-200 bg-emerald-500/15 ring-emerald-400/30' };
  return { label: 'Informational', className: 'text-slate-200 bg-slate-500/20 ring-slate-400/30' };
}

export function splitUrl(value: string): { host: string; path: string } {
  try {
    const parsed = new URL(value);
    return { host: parsed.host, path: `${parsed.pathname}${parsed.search}` || '/' };
  } catch {
    return { host: '', path: value };
  }
}

export function splitQuery(value: string): { base: string; query: string; hash: string } {
  const hashIndex = value.indexOf('#');
  const hash = hashIndex >= 0 ? value.slice(hashIndex) : '';
  const beforeHash = hashIndex >= 0 ? value.slice(0, hashIndex) : value;
  const queryIndex = beforeHash.indexOf('?');
  return queryIndex >= 0
    ? { base: beforeHash.slice(0, queryIndex), query: beforeHash.slice(queryIndex + 1), hash }
    : { base: beforeHash, query: '', hash };
}

export function paramsFromUrl(value: string, current: KeyValueRow[]): KeyValueRow[] {
  const { query } = splitQuery(value);
  const enabledCurrent = current.filter((row) => row.enabled && row.key.trim());
  const fromUrl = query
    ? Array.from(new URLSearchParams(query), ([key, rowValue], index) => ({
        id: enabledCurrent[index]?.id ?? crypto.randomUUID(),
        key,
        value: rowValue,
        enabled: true,
      }))
    : [];
  const tableOnly = current.filter((row) => !row.enabled || !row.key.trim());
  return [...fromUrl, ...tableOnly];
}

export function urlWithParams(value: string, rows: KeyValueRow[]): string {
  const { base, hash } = splitQuery(value);
  const search = new URLSearchParams();
  for (const row of rows) {
    if (row.enabled && row.key.trim()) search.append(row.key, row.value);
  }
  const query = search.toString();
  return `${base}${query ? `?${query}` : ''}${hash}`;
}
