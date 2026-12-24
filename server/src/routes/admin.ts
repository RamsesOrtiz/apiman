import crypto from 'node:crypto';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createWorkspace, getUserById, writeAudit } from '../auth.js';
import { db } from '../db.js';
import {
  DEFAULT_FEATURE_KEYS,
  FEATURE_CATALOG,
  getUserFeatures,
  isFeatureKey,
  replaceUserFeatures,
  type FeatureKey,
} from '../features.js';
import { hashPassword } from '../passwords.js';
import { apiError, isPlainObject, isValidName, parseBody } from './shared.js';

export function registerAdminRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  api.use('/admin/*', async (c, next) => {
    const current = getUserById(c.get('userId'));
    if (current?.role !== 'admin') return apiError(c, 'Administrator access required.', 403);
    await next();
  });

  api.get('/admin/audit', (c) => {
    const parsedPage = Number(c.req.query('page') ?? '1');
    const page = Number.isFinite(parsedPage) ? Math.max(1, Math.floor(parsedPage)) : 1;
    const parsedLimit = Number(c.req.query('limit') ?? '25');
    const limit = Number.isFinite(parsedLimit) ? Math.min(100, Math.max(1, Math.floor(parsedLimit))) : 25;
    const rawAction = c.req.query('action')?.trim() ?? '';
    const hasAction = rawAction.length > 0 && rawAction.length <= 64;

    const total = hasAction
      ? (db.prepare('SELECT count(*) AS count FROM audit_events WHERE action = ?').get(rawAction) as { count: number }).count
      : (db.prepare('SELECT count(*) AS count FROM audit_events').get() as { count: number }).count;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;

    const baseSelect = `SELECT
        a.id,
        a.action,
        a.actor_user_id AS actorUserId,
        actor.username AS actorUsername,
        a.target_user_id AS targetUserId,
        target.username AS targetUsername,
        a.details_json AS detailsJson,
        a.created_at AS createdAt
      FROM audit_events a
      LEFT JOIN users actor ON actor.id = a.actor_user_id
      LEFT JOIN users target ON target.id = a.target_user_id`;

    const rows = (
      hasAction
        ? db.prepare(`${baseSelect} WHERE a.action = ? ORDER BY a.id DESC LIMIT ? OFFSET ?`).all(rawAction, limit, offset)
        : db.prepare(`${baseSelect} ORDER BY a.id DESC LIMIT ? OFFSET ?`).all(limit, offset)
    ) as Array<{
      id: number;
      action: string;
      actorUserId: string | null;
      actorUsername: string | null;
      targetUserId: string | null;
      targetUsername: string | null;
      detailsJson: string;
      createdAt: string;
    }>;

    const items = rows.map(({ detailsJson, ...rest }) => {
      let details: Record<string, unknown> = {};
      try {
        const parsed: unknown = JSON.parse(detailsJson);
        if (isPlainObject(parsed)) details = parsed;
      } catch {
        details = {};
      }
      return { ...rest, details };
    });

    return c.json({ items, page, limit, total, totalPages });
  });

  api.get('/admin/features', (c) => c.json(FEATURE_CATALOG));

  api.get('/admin/users', (c) => {
    const rows = db
      .prepare(
        'SELECT id, username, display_name AS displayName, role, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM users ORDER BY username COLLATE NOCASE',
      )
      .all() as Array<{
      id: string;
      username: string;
      displayName: string;
      role: 'admin' | 'user';
      isActive: number;
      createdAt: string;
      updatedAt: string;
    }>;
    return c.json(rows.map((user) => ({ ...user, features: getUserFeatures(user.id, user.role) })));
  });

  api.post('/admin/users', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      !isValidName(body.username, 64) ||
      !/^[A-Za-z0-9._-]+$/.test((body.username as string).trim()) ||
      !isValidName(body.displayName, 80) ||
      typeof body.password !== 'string' ||
      body.password.length < 8 ||
      body.password.length > 256 ||
      typeof body.role !== 'string' ||
      !['admin', 'user'].includes(body.role)
    ) {
      return apiError(c, 'Invalid user. Check the username, display name, password length, and role.');
    }
    const username = (body.username as string).trim();
    const displayName = (body.displayName as string).trim();
    let initialFeatures: FeatureKey[] = [...DEFAULT_FEATURE_KEYS];
    if (body.features !== undefined) {
      if (!Array.isArray(body.features) || !body.features.every(isFeatureKey)) {
        return apiError(c, 'Invalid feature key list.');
      }
      initialFeatures = [...new Set(body.features)];
    }
    if (db.prepare('SELECT 1 FROM users WHERE username=? COLLATE NOCASE').get(username)) {
      return apiError(c, 'Username already exists.', 409);
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = await hashPassword(body.password);
    try {
      db.transaction(() => {
        db.prepare(
          'INSERT INTO users(id, username, display_name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).run(id, username, displayName, passwordHash, body.role, now, now);
        createWorkspace(id);
        replaceUserFeatures(id, body.role === 'admin' ? [...DEFAULT_FEATURE_KEYS] : initialFeatures, c.get('userId'));
        writeAudit('user.created', c.get('userId'), id, { role: body.role });
      }).immediate();
    } catch {
      return apiError(c, 'Could not create user.', 409);
    }
    return c.json(
      { id, username, displayName, role: body.role, isActive: 1, features: getUserFeatures(id, body.role as 'admin' | 'user'), createdAt: now, updatedAt: now },
      201,
    );
  });

  api.put('/admin/users/:id/features', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const targetId = c.req.param('id');
    const actorId = c.get('userId');
    const target = getUserById(targetId);
    if (!target) return apiError(c, 'User not found.', 404);
    if (actorId === targetId) {
      return apiError(c, 'You cannot modify your own feature access.', 409);
    }
    if (target.role === 'admin') {
      return apiError(c, 'Administrators always retain access to all features.', 409);
    }
    const body = await parseBody(c);
    if (!isPlainObject(body) || !Array.isArray(body.features) || !body.features.every(isFeatureKey)) {
      return apiError(c, 'features must be an array of valid feature keys.');
    }
    const uniqueKeys = [...new Set(body.features)];
    if (uniqueKeys.length !== body.features.length) {
      return apiError(c, 'features must not contain duplicate keys.');
    }
    const result = db.transaction(() => {
      const diff = replaceUserFeatures(targetId, uniqueKeys, actorId);
      if (diff.revoked.length > 0) {
        db.prepare('UPDATE users SET auth_version=auth_version+1, updated_at=? WHERE id=?').run(
          new Date().toISOString(),
          targetId,
        );
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(targetId);
      }
      writeAudit('user.features_updated', actorId, targetId, {
        granted: diff.granted,
        revoked: diff.revoked,
      });
      return diff;
    }).immediate();

    return c.json({ ok: true, features: getUserFeatures(targetId, target.role), ...result });
  });

  api.patch('/admin/users/:id', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const targetId = c.req.param('id');
    const actorId = c.get('userId');
    const target = getUserById(targetId);
    if (!target) return apiError(c, 'User not found.', 404);
    if (actorId === targetId) {
      return apiError(c, 'You cannot modify your own account here. Only another administrator can update it.', 409);
    }
    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      (body.displayName !== undefined && !isValidName(body.displayName, 80)) ||
      (body.role !== undefined && (typeof body.role !== 'string' || !['admin', 'user'].includes(body.role))) ||
      (body.isActive !== undefined && typeof body.isActive !== 'boolean')
    ) {
      return apiError(c, 'Invalid user update.');
    }
    const nextRole = (body.role as 'admin' | 'user' | undefined) ?? target.role;
    const nextActive = (body.isActive as boolean | undefined) ?? target.isActive === 1;
    try {
      db.transaction(() => {
        if (target.role === 'admin' && target.isActive === 1 && (nextRole !== 'admin' || !nextActive)) {
          const activeAdmins = (
            db.prepare("SELECT count(*) AS count FROM users WHERE role='admin' AND is_active=1").get() as { count: number }
          ).count;
          if (activeAdmins <= 1) throw new Error('last-admin');
        }
        const changedAuth = nextRole !== target.role || nextActive !== (target.isActive === 1);
        db.prepare(
          'UPDATE users SET display_name=COALESCE(?, display_name), role=?, is_active=?, auth_version=auth_version+?, updated_at=? WHERE id=?',
        ).run(
          body.displayName === undefined ? null : (body.displayName as string).trim(),
          nextRole,
          nextActive ? 1 : 0,
          changedAuth ? 1 : 0,
          new Date().toISOString(),
          targetId,
        );
        if (changedAuth) db.prepare('DELETE FROM sessions WHERE user_id=?').run(targetId);
        writeAudit('user.updated', actorId, targetId, { role: nextRole, isActive: nextActive });
      }).immediate();
    } catch (cause) {
      if (cause instanceof Error && cause.message === 'last-admin') {
        return apiError(c, 'The last active administrator cannot be demoted or disabled.', 409);
      }
      return apiError(c, 'Could not update user.');
    }
    return c.json({ ok: true });
  });

  api.post('/admin/users/:id/password', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const targetId = c.req.param('id');
    const actorId = c.get('userId');
    if (!getUserById(targetId)) return apiError(c, 'User not found.', 404);
    if (actorId === targetId) {
      return apiError(c, 'You cannot reset your own password here. Use Change password in your account menu.', 409);
    }
    const body = await parseBody(c);
    if (!isPlainObject(body) || typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 256) {
      return apiError(c, 'Password must be 8–256 characters.');
    }
    const passwordHash = await hashPassword(body.password);
    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash=?, auth_version=auth_version+1, updated_at=? WHERE id=?').run(
        passwordHash,
        new Date().toISOString(),
        targetId,
      );
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(targetId);
      writeAudit('user.password_reset', c.get('userId'), targetId);
    }).immediate();
    return c.json({ ok: true });
  });

  api.delete('/admin/users/:id', (c) => {
    const targetId = c.req.param('id');
    const target = getUserById(targetId);
    if (!target) return apiError(c, 'User not found.', 404);
    const actorId = c.get('userId');
    if (actorId === targetId) return apiError(c, 'You cannot delete your own account.', 409);
    try {
      db.transaction(() => {
        if (target.role === 'admin' && target.isActive === 1) {
          const count = (
            db.prepare("SELECT count(*) AS count FROM users WHERE role='admin' AND is_active=1").get() as { count: number }
          ).count;
          if (count <= 1) throw new Error('last-admin');
        }
        writeAudit('user.deleted', actorId, targetId);
        db.prepare('DELETE FROM users WHERE id=?').run(targetId);
      }).immediate();
    } catch (cause) {
      if (cause instanceof Error && cause.message === 'last-admin') {
        return apiError(c, 'The last active administrator cannot be deleted.', 409);
      }
      return apiError(c, 'Could not delete user.');
    }
    return c.json({ ok: true });
  });
}
