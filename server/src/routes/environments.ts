import crypto from 'node:crypto';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { writeAudit } from '../auth.js';
import { encryptSecret } from '../crypto.js';
import { db } from '../db.js';
import { apiError, isPlainObject, isValidName, parseBody } from './shared.js';

export function registerEnvironmentRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  api.get('/environments', (c) => {
    const uid = c.get('userId');
    const rows = db
      .prepare(
        `SELECT e.id, e.name, e.is_active AS isActive, e.created_at AS createdAt, e.updated_at AS updatedAt,
        (SELECT count(*) FROM environment_variables v WHERE v.environment_id = e.id) AS variableCount
        FROM environments e WHERE e.owner_user_id=? ORDER BY e.name COLLATE NOCASE`,
      )
      .all(uid);
    return c.json(rows);
  });

  api.post('/environments', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const body = await parseBody(c);
    if (!isPlainObject(body) || !isValidName(body.name, 80)) return apiError(c, 'Environment name must be 1–80 characters.');
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const envName = (body.name as string).trim();
    db.prepare('INSERT INTO environments(id, owner_user_id, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)').run(id, uid, envName, now, now);
    writeAudit('environment.created', uid, uid, { environmentId: id });
    return c.json({ id, name: envName, isActive: 0, variableCount: 0, createdAt: now, updatedAt: now }, 201);
  });

  api.patch('/environments/:id', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const envId = c.req.param('id');
    const current = db.prepare('SELECT id, name, is_active AS isActive FROM environments WHERE id=? AND owner_user_id=?').get(envId, uid) as
      | { id: string; name: string; isActive: number }
      | undefined;
    if (!current) return apiError(c, 'Environment not found.', 404);
    const body = await parseBody(c);
    if (!isPlainObject(body) || (body.name !== undefined && !isValidName(body.name, 80)) || (body.isActive !== undefined && typeof body.isActive !== 'boolean')) {
      return apiError(c, 'Invalid environment update.');
    }
    const nextName = body.name === undefined ? current.name : (body.name as string).trim();
    const nextActive = body.isActive === undefined ? current.isActive === 1 : body.isActive;
    const now = new Date().toISOString();
    db.transaction(() => {
      if (nextActive) {
        db.prepare('UPDATE environments SET is_active=0 WHERE owner_user_id=? AND id!=?').run(uid, envId);
      }
      db.prepare('UPDATE environments SET name=?, is_active=?, updated_at=? WHERE id=? AND owner_user_id=?').run(nextName, nextActive ? 1 : 0, now, envId, uid);
    }).immediate();
    return c.json({ ok: true });
  });

  api.delete('/environments/:id', (c) => {
    const uid = c.get('userId');
    const envId = c.req.param('id');
    const result = db.prepare('DELETE FROM environments WHERE id=? AND owner_user_id=?').run(envId, uid);
    if (!result.changes) return apiError(c, 'Environment not found.', 404);
    writeAudit('environment.deleted', uid, uid, { environmentId: envId });
    return c.json({ ok: true });
  });

  api.post('/environments/:id/duplicate', (c) => {
    const uid = c.get('userId');
    const envId = c.req.param('id');
    const source = db
      .prepare('SELECT id, name FROM environments WHERE id=? AND owner_user_id=?')
      .get(envId, uid) as { id: string; name: string } | undefined;
    if (!source) return apiError(c, 'Environment not found.', 404);

    const vars = db
      .prepare(
        'SELECT key, value_plain AS valuePlain, is_secret AS isSecret, enabled, sort_order AS sortOrder FROM environment_variables WHERE environment_id=? ORDER BY sort_order, key',
      )
      .all(envId) as Array<{
      key: string;
      valuePlain: string | null;
      isSecret: number;
      enabled: number;
      sortOrder: number;
    }>;

    const suffix = ' (copy)';
    const trimmed = source.name.trim();
    const copyName = trimmed.length + suffix.length <= 80 ? `${trimmed}${suffix}` : `${trimmed.slice(0, 80 - suffix.length).trimEnd()}${suffix}`;
    const newEnvId = crypto.randomUUID();
    const now = new Date().toISOString();

    db.transaction(() => {
      db.prepare('INSERT INTO environments(id, owner_user_id, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)').run(
        newEnvId,
        uid,
        copyName,
        now,
        now,
      );
      const insertVar = db.prepare(
        'INSERT INTO environment_variables(id, environment_id, key, value_plain, value_encrypted, is_secret, enabled, sort_order) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)',
      );
      for (const variable of vars) {
        insertVar.run(
          crypto.randomUUID(),
          newEnvId,
          variable.key,
          variable.isSecret === 1 ? null : variable.valuePlain,
          variable.isSecret,
          variable.enabled,
          variable.sortOrder,
        );
      }
      writeAudit('environment.duplicated', uid, uid, {
        sourceEnvironmentId: envId,
        environmentId: newEnvId,
        variableCount: vars.length,
        secretKeysCleared: vars.filter((v) => v.isSecret === 1).length,
      });
    }).immediate();

    return c.json({ id: newEnvId, name: copyName, isActive: 0, variableCount: vars.length, createdAt: now, updatedAt: now }, 201);
  });

  api.get('/environments/:id', (c) => {
    const uid = c.get('userId');
    const envId = c.req.param('id');
    const envRow = db.prepare('SELECT id, name, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM environments WHERE id=? AND owner_user_id=?').get(envId, uid) as
      | Record<string, unknown>
      | undefined;
    if (!envRow) return apiError(c, 'Environment not found.', 404);
    const vars = (
      db.prepare('SELECT id, key, value_plain AS valuePlain, value_encrypted AS valueEncrypted, is_secret AS isSecret, enabled, sort_order AS sortOrder FROM environment_variables WHERE environment_id=? ORDER BY sort_order, key').all(envId) as Array<{
        id: string;
        key: string;
        valuePlain: string | null;
        valueEncrypted: string | null;
        isSecret: number;
        enabled: number;
        sortOrder: number;
      }>
    ).map((row) => ({
      id: row.id,
      key: row.key,
      value: row.isSecret === 1 ? '' : (row.valuePlain ?? ''),
      hasValue: row.isSecret === 1 ? Boolean(row.valueEncrypted) : Boolean(row.valuePlain),
      isSecret: row.isSecret === 1,
      enabled: row.enabled === 1,
      sortOrder: row.sortOrder,
    }));
    return c.json({ ...envRow, variables: vars });
  });

  api.put('/environments/:id/variables', bodyLimit({ maxSize: 128 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const envId = c.req.param('id');
    if (!db.prepare('SELECT 1 FROM environments WHERE id=? AND owner_user_id=?').get(envId, uid)) {
      return apiError(c, 'Environment not found.', 404);
    }
    const body = await parseBody(c);
    if (!isPlainObject(body) || !Array.isArray(body.variables) || body.variables.length > 200) {
      return apiError(c, 'variables must be an array of at most 200 items.');
    }
    const existingRows = db.prepare('SELECT id, key, value_encrypted AS valueEncrypted, is_secret AS isSecret FROM environment_variables WHERE environment_id=?').all(envId) as Array<{
      id: string;
      key: string;
      valueEncrypted: string | null;
      isSecret: number;
    }>;
    const existingEncryptedById = new Map(existingRows.map((row) => [row.id, row.valueEncrypted]));
    const existingEncryptedByKey = new Map(existingRows.map((row) => [row.key, row.valueEncrypted]));

    const seenKeys = new Set<string>();
    const prepared: Array<{ id: string; key: string; valuePlain: string | null; valueEncrypted: string | null; isSecret: number; enabled: number; sortOrder: number }> = [];
    for (let index = 0; index < body.variables.length; index += 1) {
      const entry = body.variables[index];
      if (!isPlainObject(entry) || typeof entry.key !== 'string' || typeof entry.value !== 'string' || typeof entry.isSecret !== 'boolean' || typeof entry.enabled !== 'boolean') {
        return apiError(c, 'Invalid environment variable entry.');
      }
      const key = entry.key.trim();
      if (!key) continue;
      if (key.length > 80 || !/^[A-Za-z0-9_.-]+$/.test(key) || entry.value.length > 8192 || seenKeys.has(key)) {
        return apiError(c, `Invalid or duplicate variable key "${key}".`);
      }
      seenKeys.add(key);
      let valuePlain: string | null = null;
      let valueEncrypted: string | null = null;
      const existingId = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : undefined;
      if (entry.isSecret) {
        if (entry.value.length > 0) {
          try {
            valueEncrypted = encryptSecret(entry.value);
          } catch {
            return apiError(c, 'Encryption is not configured on the server.', 400);
          }
        } else if (entry.keepExisting === true) {
          valueEncrypted = (existingId ? existingEncryptedById.get(existingId) : undefined) ?? existingEncryptedByKey.get(key) ?? null;
        }
      } else {
        valuePlain = entry.value;
      }
      prepared.push({
        id: existingId && existingEncryptedById.has(existingId) ? existingId : crypto.randomUUID(),
        key,
        valuePlain,
        valueEncrypted,
        isSecret: entry.isSecret ? 1 : 0,
        enabled: entry.enabled ? 1 : 0,
        sortOrder: index,
      });
    }

    const now = new Date().toISOString();
    db.transaction(() => {
      db.prepare('DELETE FROM environment_variables WHERE environment_id=?').run(envId);
      const insert = db.prepare('INSERT INTO environment_variables(id, environment_id, key, value_plain, value_encrypted, is_secret, enabled, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      for (const row of prepared) {
        insert.run(row.id, envId, row.key, row.valuePlain, row.valueEncrypted, row.isSecret, row.enabled, row.sortOrder);
      }
      db.prepare('UPDATE environments SET updated_at=? WHERE id=?').run(now, envId);
      writeAudit('environment.variables_updated', uid, uid, {
        environmentId: envId,
        count: prepared.length,
        secretCount: prepared.filter((row) => row.isSecret === 1).length,
      });
    }).immediate();

    return c.json({ ok: true, count: prepared.length });
  });
}
