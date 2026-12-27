import { decryptAuthConfig, extractTemplateVariables } from '../auth-config.js';
import { db } from '../db.js';
import type { HttpMethod, ProxyAuthConfig } from '../types.js';
import { isPlainObject, type KV } from './shared.js';

export interface SavedExecutionRow {
  id: string;
  collectionId: string | null;
  name: string;
  method: HttpMethod;
  url: string;
  headersJson: string;
  body: string;
  allowPrivateNetwork: number;
  authEncrypted: string | null;
  sortOrder: number;
}

export interface LoadedExecutionTarget {
  row: SavedExecutionRow;
  headers: KV[];
  auth: ProxyAuthConfig;
  authDecryptError: boolean;
}

export function parseStoredHeaders(headersJson: string): KV[] {
  try {
    const parsed: unknown = JSON.parse(headersJson);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (row): row is KV =>
          isPlainObject(row) &&
          typeof row.key === 'string' &&
          typeof row.value === 'string' &&
          typeof row.enabled === 'boolean',
      );
    }
  } catch {
    /* ignore malformed stored JSON */
  }
  return [];
}

export function collectRequestStrings(
  url: string,
  headers: KV[],
  body: string,
  auth: ProxyAuthConfig,
): string[] {
  const strings: string[] = [url, body];
  for (const row of headers) {
    if (row.enabled) strings.push(row.key, row.value);
  }
  if (auth.type === 'bearer') strings.push(auth.token);
  else if (auth.type === 'basic') strings.push(auth.username, auth.password);
  else if (auth.type === 'api-key') strings.push(auth.headerName, auth.value);
  return strings;
}

export function headersRecordFromKv(headers: KV[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const row of headers) {
    if (row.enabled && row.key.trim()) {
      result[row.key.trim()] = row.value;
    }
  }
  return result;
}

export function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal?.aborted);
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function loadExecutionCatalog(uid: string) {
  const workspace = db
    .prepare('SELECT id FROM workspaces WHERE owner_user_id=? ORDER BY is_default DESC, created_at LIMIT 1')
    .get(uid) as { id: string } | undefined;

  const collections = workspace
    ? (db
        .prepare('SELECT id, name, sort_order AS sortOrder FROM collections WHERE workspace_id=? ORDER BY sort_order, name')
        .all(workspace.id) as Array<{ id: string; name: string; sortOrder: number }>)
    : [];

  const requestRows = workspace
    ? (db
        .prepare(
          `SELECT id, collection_id AS collectionId, name, method, url, headers_json AS headersJson,
          body, allow_private_network AS allowPrivateNetwork, auth_encrypted AS authEncrypted, sort_order AS sortOrder
          FROM saved_requests WHERE workspace_id=? ORDER BY sort_order, name`,
        )
        .all(workspace.id) as SavedExecutionRow[])
    : [];

  const requests = requestRows.map((row) => {
    const headers = parseStoredHeaders(row.headersJson);
    const { auth } = decryptAuthConfig(row.authEncrypted);
    const requiredVariables = extractTemplateVariables(collectRequestStrings(row.url, headers, row.body, auth));
    return {
      id: row.id,
      collectionId: row.collectionId,
      name: row.name,
      method: row.method,
      url: row.url,
      sortOrder: row.sortOrder,
      requiredVariables,
    };
  });

  const envRows = db
    .prepare('SELECT id, name, is_active AS isActive FROM environments WHERE owner_user_id=? ORDER BY name COLLATE NOCASE')
    .all(uid) as Array<{ id: string; name: string; isActive: number }>;

  const environments = envRows.map((env) => {
    const vars = db
      .prepare('SELECT key FROM environment_variables WHERE environment_id=? AND enabled=1 ORDER BY sort_order, key')
      .all(env.id) as Array<{ key: string }>;
    return {
      id: env.id,
      name: env.name,
      isActive: env.isActive,
      variableKeys: vars.map((v) => v.key),
    };
  });

  return { collections, requests, environments };
}

export function loadOwnedSavedRequests(
  uid: string,
  uniqueIds: readonly string[],
): Map<string, LoadedExecutionTarget> | null {
  const loadedById = new Map<string, LoadedExecutionTarget>();
  for (const id of uniqueIds) {
    const row = db
      .prepare(
        `SELECT r.id, r.collection_id AS collectionId, r.name, r.method, r.url, r.headers_json AS headersJson,
        r.body, r.allow_private_network AS allowPrivateNetwork, r.auth_encrypted AS authEncrypted, r.sort_order AS sortOrder
        FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id
        WHERE r.id=? AND w.owner_user_id=?`,
      )
      .get(id, uid) as SavedExecutionRow | undefined;
    if (!row) return null;
    const decoded = decryptAuthConfig(row.authEncrypted);
    loadedById.set(id, {
      row,
      headers: parseStoredHeaders(row.headersJson),
      auth: decoded.auth,
      authDecryptError: Boolean(decoded.authDecryptError),
    });
  }
  return loadedById;
}
