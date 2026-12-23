import crypto from 'node:crypto';
import process from 'node:process';
import { db } from './db.js';

export const SESSION_COOKIE = 'apiman_session';
const DEFAULT_UI_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];
const configuredOrigins = (process.env.APIMAN_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
export const ALLOWED_UI_ORIGINS: readonly string[] = configuredOrigins.length > 0 ? configuredOrigins : DEFAULT_UI_ORIGINS;
export const LOCAL_UI_CLIENT_HEADER = 'local-ui';

export interface SessionRecord {
  id: string;
  expiresAt: number;
  lastSeenAt: number;
  userId: string;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  isActive: number;
}

export function hashSessionId(rawId: string): string {
  return crypto.createHash('sha256').update(rawId).digest('hex');
}

/** Reads the raw `apiman_session` cookie value from a Cookie header. */
export function readSessionId(cookieHeader: string | undefined): string | undefined {
  const prefix = `${SESSION_COOKIE}=`;
  const value = cookieHeader
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
  return value || undefined;
}

export function isLocalUiRequest(origin: string | undefined, clientHeader: string | undefined): boolean {
  return typeof origin === 'string' && ALLOWED_UI_ORIGINS.includes(origin) && clientHeader === LOCAL_UI_CLIENT_HEADER;
}

export function findSession(rawId: string | undefined): SessionRecord | undefined {
  if (!rawId) return undefined;
  return db.prepare(`SELECT s.id, s.expires_at AS expiresAt, s.last_seen_at AS lastSeenAt,
    u.id AS userId, u.username, u.display_name AS displayName, u.role, u.is_active AS isActive
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`).get(hashSessionId(rawId)) as SessionRecord | undefined;
}

export function deleteSession(rawId: string): void {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(hashSessionId(rawId));
}

/**
 * Resolves a valid, active session from a raw cookie value. Expired or disabled
 * sessions are deleted, and `last_seen_at` is refreshed at most once a minute.
 */
export function resolveActiveSession(rawId: string | undefined, now = Date.now()): SessionRecord | undefined {
  const session = findSession(rawId);
  if (!session || session.expiresAt <= now || session.isActive !== 1) {
    if (rawId) deleteSession(rawId);
    return undefined;
  }
  if (now - session.lastSeenAt >= 60_000) {
    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(now, session.id);
  }
  return session;
}
