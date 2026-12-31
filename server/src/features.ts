import type { MiddlewareHandler } from 'hono';
import { getUserById } from './auth.js';
import { db } from './db.js';

export const FEATURE_KEYS = ['workbench', 'compare', 'webtoken', 'runner', 'mocks', 'loadtest', 'monitors', 'soap', 'docs'] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

export interface FeatureDescriptor {
  key: FeatureKey;
  label: string;
  description: string;
  defaultEnabled: boolean;
  enforcement: 'server+ui' | 'ui';
}

export const FEATURE_CATALOG: readonly FeatureDescriptor[] = [
  {
    key: 'workbench',
    label: 'Workbench',
    description: 'Build and send HTTP requests through the local proxy, manage saved requests, history, and environments.',
    defaultEnabled: true,
    enforcement: 'server+ui',
  },
  {
    key: 'compare',
    label: 'Compare',
    description: 'Side-by-side JSON and plain-text diff comparison tool.',
    defaultEnabled: true,
    enforcement: 'ui',
  },
  {
    key: 'webtoken',
    label: 'Web Token',
    description: 'Local JWT decoder and claim timing inspector.',
    defaultEnabled: true,
    enforcement: 'ui',
  },
  {
    key: 'runner',
    label: 'Runner',
    description: 'Run multiple saved collections/requests sequentially with environment validation and JSON export.',
    defaultEnabled: true,
    enforcement: 'server+ui',
  },
  {
    key: 'mocks',
    label: 'API Mock',
    description: 'Create and serve local mock HTTP endpoints under /api/mock/<user>/<method>/<name>.',
    defaultEnabled: true,
    enforcement: 'server+ui',
  },
  {
    key: 'loadtest',
    label: 'Load Test',
    description: 'Run selected requests in parallel with bounded virtual users, duration, and live timeline metrics.',
    defaultEnabled: true,
    enforcement: 'server+ui',
  },
  {
    key: 'monitors',
    label: 'Monitors',
    description: 'Schedule lightweight session-gated health checks for saved requests with run history and sparklines.',
    defaultEnabled: true,
    enforcement: 'server+ui',
  },
  {
    key: 'soap',
    label: 'SOAP / XML',
    description: 'Build GET/POST XML and SOAP requests and safely inspect/import operations from WSDL URLs.',
    defaultEnabled: true,
    enforcement: 'server+ui',
  },
  {
    key: 'docs',
    label: 'Docs',
    description: 'Create styled personal notes and API docs with safe Markdown, tags, exports, and request links.',
    defaultEnabled: true,
    enforcement: 'server+ui',
  },
];

export const DEFAULT_FEATURE_KEYS: readonly FeatureKey[] = FEATURE_CATALOG
  .filter((entry) => entry.defaultEnabled)
  .map((entry) => entry.key);

const FEATURE_KEY_SET = new Set<string>(FEATURE_KEYS);

export function isFeatureKey(value: unknown): value is FeatureKey {
  return typeof value === 'string' && FEATURE_KEY_SET.has(value);
}

export interface FeatureSettingRow {
  key: FeatureKey;
  sortOrder: number;
  globallyEnabled: boolean;
}

/** Returns ordered feature settings including per-feature global enable state (for regular users). */
export function getFeatureSettings(): FeatureSettingRow[] {
  const rows = db
    .prepare(
      'SELECT feature_key AS featureKey, sort_order AS sortOrder, globally_enabled AS globallyEnabled FROM feature_settings ORDER BY sort_order ASC, feature_key ASC',
    )
    .all() as Array<{ featureKey: string; sortOrder: number; globallyEnabled: number }>;
  const settings: FeatureSettingRow[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (isFeatureKey(row.featureKey) && !seen.has(row.featureKey)) {
      seen.add(row.featureKey);
      settings.push({
        key: row.featureKey,
        sortOrder: row.sortOrder,
        globallyEnabled: row.globallyEnabled !== 0,
      });
    }
  }
  for (const key of FEATURE_KEYS) {
    if (!seen.has(key)) {
      settings.push({ key, sortOrder: settings.length, globallyEnabled: true });
    }
  }
  return settings;
}

/** Returns the global top-nav tab order; appends any newly registered keys at the end. */
export function getFeatureOrder(): FeatureKey[] {
  return getFeatureSettings().map((row) => row.key);
}

/** Returns the set of features globally enabled for regular (non-admin) users. */
export function getGloballyEnabledFeatures(): Set<FeatureKey> {
  const enabled = new Set<FeatureKey>();
  for (const row of getFeatureSettings()) {
    if (row.globallyEnabled) enabled.add(row.key);
  }
  return enabled;
}

/** Persists a complete ordering of FEATURE_KEYS and optional global enable flags inside the caller's transaction. */
export function replaceFeatureSettings(
  orderedKeys: readonly FeatureKey[],
  globallyEnabledMap?: Partial<Record<FeatureKey, boolean>>,
): void {
  const now = new Date().toISOString();
  const currentMap = new Map(getFeatureSettings().map((r) => [r.key, r.globallyEnabled]));
  const upsert = db.prepare(
    `INSERT INTO feature_settings (feature_key, sort_order, globally_enabled, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(feature_key) DO UPDATE SET
       sort_order = excluded.sort_order,
       globally_enabled = excluded.globally_enabled,
       updated_at = excluded.updated_at`,
  );
  orderedKeys.forEach((key, idx) => {
    const enabled = globallyEnabledMap && globallyEnabledMap[key] !== undefined
      ? globallyEnabledMap[key]!
      : (currentMap.get(key) ?? true);
    upsert.run(key, idx, enabled ? 1 : 0, now);
  });
}

export function replaceFeatureOrder(orderedKeys: readonly FeatureKey[]): void {
  replaceFeatureSettings(orderedKeys);
}

/** Returns granted features for a user; administrators always retain every feature. */
export function getUserFeatures(userId: string, role?: 'admin' | 'user'): FeatureKey[] {
  const effectiveRole = role ?? getUserById(userId)?.role;
  if (effectiveRole === 'admin') return [...FEATURE_KEYS];
  const rows = db
    .prepare('SELECT feature_key AS featureKey FROM user_feature_access WHERE user_id = ?')
    .all(userId) as Array<{ featureKey: string }>;
  const granted = new Set(rows.map((row) => row.featureKey));
  const globalEnabled = getGloballyEnabledFeatures();
  return FEATURE_KEYS.filter((key) => granted.has(key) && globalEnabled.has(key));
}

export function userHasFeature(userId: string, key: FeatureKey, role?: 'admin' | 'user'): boolean {
  const effectiveRole = role ?? getUserById(userId)?.role;
  if (effectiveRole === 'admin') return true;
  if (!getGloballyEnabledFeatures().has(key)) return false;
  const row = db
    .prepare('SELECT 1 FROM user_feature_access WHERE user_id = ? AND feature_key = ?')
    .get(userId, key);
  return Boolean(row);
}

/** Replaces a user's granted feature keys inside the caller's transaction. Returns `{ granted, revoked }`. */
export function replaceUserFeatures(
  targetUserId: string,
  nextKeys: readonly FeatureKey[],
  actorUserId: string | null,
): { granted: FeatureKey[]; revoked: FeatureKey[] } {
  const current = new Set(getUserFeatures(targetUserId, 'user'));
  const next = new Set(nextKeys);
  const granted = FEATURE_KEYS.filter((key) => next.has(key) && !current.has(key));
  const revoked = FEATURE_KEYS.filter((key) => current.has(key) && !next.has(key));

  const now = new Date().toISOString();
  db.prepare('DELETE FROM user_feature_access WHERE user_id = ?').run(targetUserId);
  const insert = db.prepare(
    'INSERT INTO user_feature_access(user_id, feature_key, granted_by, updated_at) VALUES (?, ?, ?, ?)',
  );
  for (const key of FEATURE_KEYS) {
    if (next.has(key)) {
      insert.run(targetUserId, key, actorUserId, now);
    }
  }
  return { granted, revoked };
}

/** Hono middleware enforcing a registered feature key for authenticated data routes. */
export function requireFeature(key: FeatureKey): MiddlewareHandler<{ Variables: { userId: string } }> {
  return async (c, next) => {
    const uid = c.get('userId');
    if (!uid || !userHasFeature(uid, key)) {
      c.header('Cache-Control', 'no-store');
      return c.json({ error: `Feature access required: ${key}.` }, 403);
    }
    await next();
  };
}
