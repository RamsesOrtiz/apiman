import process from 'node:process';
import { db } from './db.js';

const DEFAULT_WINDOW_MS = 15 * 60_000;
const MIN_WINDOW_MS = 1_000;
const MAX_WINDOW_MS = 24 * 60 * 60_000;
const DEFAULT_MAX_ATTEMPTS = 5;
const MIN_MAX_ATTEMPTS = 1;
const MAX_MAX_ATTEMPTS = 100;

interface ThrottleRow {
  failCount: number;
  firstFailedAt: number;
  lastFailedAt: number;
  blockedUntil: number | null;
}

interface ThrottleRule {
  key: string;
  limit: number;
}

export interface ThrottleCheck {
  allowed: boolean;
  retryAfterSeconds: number;
}

function getWindowMs(): number {
  const raw = Number(process.env.APIMAN_LOGIN_WINDOW_MS);
  if (!Number.isFinite(raw)) return DEFAULT_WINDOW_MS;
  return Math.min(MAX_WINDOW_MS, Math.max(MIN_WINDOW_MS, Math.floor(raw)));
}

function getMaxAttempts(): number {
  const raw = Number(process.env.APIMAN_LOGIN_MAX_ATTEMPTS);
  if (!Number.isFinite(raw)) return DEFAULT_MAX_ATTEMPTS;
  return Math.min(MAX_MAX_ATTEMPTS, Math.max(MIN_MAX_ATTEMPTS, Math.floor(raw)));
}

function resolveClientIp(forwardedForHeader: string | undefined): string {
  const trustProxy = process.env.APIMAN_TRUST_PROXY?.toLowerCase() === 'true';
  if (!trustProxy) return 'local';
  const candidate = forwardedForHeader?.split(',')[0]?.trim();
  return candidate ? candidate.slice(0, 64) : 'local';
}

function getRules(username: string, forwardedForHeader: string | undefined): ThrottleRule[] {
  const normalizedUser = username.trim().toLowerCase();
  const ip = resolveClientIp(forwardedForHeader);
  const maxAttempts = getMaxAttempts();
  return [
    { key: `user-ip:${normalizedUser}|${ip}`, limit: maxAttempts },
    { key: `user:${normalizedUser}`, limit: Math.max(maxAttempts * 3, 15) },
    { key: `ip:${ip}`, limit: Math.max(maxAttempts * 4, 20) },
  ];
}

function checkRule(key: string, limit: number, windowMs: number, now: number): number {
  const row = db.prepare(
    'SELECT fail_count AS failCount, first_failed_at AS firstFailedAt, last_failed_at AS lastFailedAt, blocked_until AS blockedUntil FROM login_attempts WHERE key = ?',
  ).get(key) as ThrottleRow | undefined;
  if (!row) return 0;
  if (row.blockedUntil !== null && row.blockedUntil > now) return row.blockedUntil;
  if (now - row.firstFailedAt < windowMs && row.failCount >= limit) return row.firstFailedAt + windowMs;
  return 0;
}

function recordRuleFailure(key: string, limit: number, windowMs: number, now: number): void {
  const row = db.prepare(
    'SELECT fail_count AS failCount, first_failed_at AS firstFailedAt, blocked_until AS blockedUntil FROM login_attempts WHERE key = ?',
  ).get(key) as { failCount: number; firstFailedAt: number; blockedUntil: number | null } | undefined;
  const inWindow = row !== undefined && now - row.firstFailedAt < windowMs;
  const failCount = inWindow ? row.failCount + 1 : 1;
  const firstFailedAt = inWindow ? row.firstFailedAt : now;
  const existingBlock = row?.blockedUntil !== null && row?.blockedUntil !== undefined && row.blockedUntil > now
    ? row.blockedUntil
    : null;
  const blockedUntil = failCount >= limit
    ? Math.max(existingBlock ?? 0, now + windowMs)
    : existingBlock;

  db.prepare(`
    INSERT INTO login_attempts(key, fail_count, first_failed_at, last_failed_at, blocked_until)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      fail_count = excluded.fail_count,
      first_failed_at = excluded.first_failed_at,
      last_failed_at = excluded.last_failed_at,
      blocked_until = excluded.blocked_until
  `).run(key, failCount, firstFailedAt, now, blockedUntil);
}

export function checkLoginThrottle(
  username: string,
  forwardedForHeader: string | undefined,
  now = Date.now(),
): ThrottleCheck {
  const windowMs = getWindowMs();
  const rules = getRules(username, forwardedForHeader);

  let maxBlockedUntil = 0;
  for (const rule of rules) {
    const blockedUntil = checkRule(rule.key, rule.limit, windowMs, now);
    if (blockedUntil > maxBlockedUntil) maxBlockedUntil = blockedUntil;
  }

  if (maxBlockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((maxBlockedUntil - now) / 1000)),
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordLoginFailure(
  username: string,
  forwardedForHeader: string | undefined,
  now = Date.now(),
): void {
  const windowMs = getWindowMs();
  const rules = getRules(username, forwardedForHeader);

  db.transaction(() => {
    for (const rule of rules) {
      recordRuleFailure(rule.key, rule.limit, windowMs, now);
    }
  }).immediate();
}

export function clearLoginFailures(
  username: string,
  forwardedForHeader: string | undefined,
): void {
  const rules = getRules(username, forwardedForHeader);
  const remove = db.prepare('DELETE FROM login_attempts WHERE key = ?');
  db.transaction(() => {
    // Clear per-(user, ip) and per-user counters; keep per-ip spray counter intact.
    remove.run(rules[0]!.key);
    remove.run(rules[1]!.key);
  }).immediate();
}

export function pruneLoginAttempts(now = Date.now()): void {
  const cutoff = now - getWindowMs();
  db.prepare(
    'DELETE FROM login_attempts WHERE (blocked_until IS NULL OR blocked_until <= ?) AND last_failed_at <= ?',
  ).run(now, cutoff);
}

function passwordChangeKey(userId: string): string {
  return `pwchange:${userId}`;
}

export function checkPasswordChangeThrottle(userId: string, now = Date.now()): ThrottleCheck {
  const blockedUntil = checkRule(passwordChangeKey(userId), getMaxAttempts(), getWindowMs(), now);
  if (blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((blockedUntil - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordPasswordChangeFailure(userId: string, now = Date.now()): void {
  const windowMs = getWindowMs();
  const limit = getMaxAttempts();
  const key = passwordChangeKey(userId);
  db.transaction(() => {
    recordRuleFailure(key, limit, windowMs, now);
  }).immediate();
}

export function clearPasswordChangeFailures(userId: string): void {
  db.prepare('DELETE FROM login_attempts WHERE key = ?').run(passwordChangeKey(userId));
}
