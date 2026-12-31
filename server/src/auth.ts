import crypto from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import process from 'node:process';
import { db } from './db.js';
import { USERS_PATH } from './paths.js';
import { hashPassword, verifyPassword } from './passwords.js';
import type { TokenResponse } from './types.js';

const MIN_SECRET_LENGTH = 16;
const DEFAULT_TTL_SECONDS = 3600;
const MIN_TTL_SECONDS = 60;
const MAX_TTL_SECONDS = 86_400;

interface TokenPayload { sub: string; iat: number; exp: number; jti: string; ver: number }
export interface User { id: string; username: string; displayName: string; email?: string | null; phone?: string | null; role: 'admin' | 'user'; isActive: number; isSystem?: number; authVersion: number }
interface StoredUser extends User { passwordHash: string }
interface ConfiguredUser { username: string; password: string; roles: string[]; displayName: string }

export class AuthConfigError extends Error {}
export class AuthUnauthorizedError extends Error {}

function secret(): string {
  const value = process.env.PROXY_TOKEN_SECRET?.trim() ?? '';
  if (value.length < MIN_SECRET_LENGTH) throw new AuthConfigError('Proxy authentication is not configured. Set PROXY_TOKEN_SECRET (at least 16 characters) in .env.');
  return value;
}
function safeEqual(a: string, b: string): boolean {
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());
}
export function tokenTtlSeconds(): number {
  const configured = process.env.PROXY_TOKEN_TTL_SECONDS;
  const parsed = Number(configured);
  return configured === undefined || configured.trim() === '' || !Number.isFinite(parsed)
    ? DEFAULT_TTL_SECONDS
    : Math.min(Math.max(Math.floor(parsed), MIN_TTL_SECONDS), MAX_TTL_SECONDS);
}
function sign(encoded: string): string { return crypto.createHmac('sha256', secret()).update(encoded).digest('base64url'); }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function validUsername(value: string): boolean { return value.length >= 1 && value.length <= 64 && /^[A-Za-z0-9._-]+$/.test(value); }
function validDisplayName(value: string): boolean { return value.trim().length >= 1 && value.trim().length <= 80; }

export function getUserById(id: string): User | undefined {
  return db.prepare('SELECT id, username, display_name AS displayName, email, phone, role, is_active AS isActive, is_system AS isSystem, auth_version AS authVersion FROM users WHERE id = ?').get(id) as User | undefined;
}
export function getUserByUsername(username: string): StoredUser | undefined {
  return db.prepare('SELECT id, username, display_name AS displayName, email, phone, role, is_active AS isActive, is_system AS isSystem, auth_version AS authVersion, password_hash AS passwordHash FROM users WHERE username = ? COLLATE NOCASE').get(username) as StoredUser | undefined;
}
export function getSystemUser(): User | undefined {
  return db.prepare('SELECT id, username, display_name AS displayName, email, phone, role, is_active AS isActive, is_system AS isSystem, auth_version AS authVersion FROM users WHERE is_system = 1 LIMIT 1').get() as User | undefined;
}
export function writeAudit(action: string, actorId: string | null = null, targetId: string | null = null, details: Record<string, unknown> = {}): void {
  db.prepare('INSERT INTO audit_events(actor_user_id, target_user_id, action, details_json, created_at) VALUES (?, ?, ?, ?, ?)').run(actorId, targetId, action, JSON.stringify(details), new Date().toISOString());
}
export function createWorkspace(userId: string, id = crypto.randomUUID()): string {
  const now = new Date().toISOString();
  db.prepare("INSERT INTO workspaces(id, owner_user_id, name, is_default, created_at, updated_at) VALUES (?, ?, 'Personal', 1, ?, ?)").run(id, userId, now, now);
  return id;
}

function loadConfiguredUsers(): ConfiguredUser[] {
  if (!existsSync(USERS_PATH)) return [];
  let data: unknown;
  try { data = JSON.parse(readFileSync(USERS_PATH, 'utf8')) as unknown; } catch { throw new AuthConfigError('The local user file could not be read as valid JSON.'); }
  if (!Array.isArray(data) || data.length === 0) throw new AuthConfigError('The local user file must contain at least one user.');
  const seen = new Set<string>();
  return data.map((entry) => {
    if (!isRecord(entry) || typeof entry.username !== 'string' || typeof entry.password !== 'string' || !Array.isArray(entry.roles) || !entry.roles.every((role) => typeof role === 'string') || (entry.displayName !== undefined && typeof entry.displayName !== 'string')) throw new AuthConfigError('The local user file contains an invalid user entry.');
    const username = entry.username.trim();
    const displayName = typeof entry.displayName === 'string' && entry.displayName.trim() ? entry.displayName.trim() : username;
    if (!validUsername(username) || !entry.password || !validDisplayName(displayName) || seen.has(username.toLowerCase())) throw new AuthConfigError('The local user file contains an invalid or duplicate username.');
    seen.add(username.toLowerCase());
    return { username, password: entry.password, roles: entry.roles as string[], displayName };
  });
}

export async function initializeSystemUser(): Promise<void> {
  const existing = db.prepare('SELECT id FROM users WHERE is_system = 1 LIMIT 1').get();
  if (existing) return;
  const sysPassword = process.env.APIMAN_SYSTEM_PASSWORD ?? '';
  if (!sysPassword) return;
  const sysUsername = (process.env.APIMAN_SYSTEM_USER?.trim() || 'systemuser');
  const sysEmail = (process.env.APIMAN_SYSTEM_EMAIL?.trim() || 'system@apiman.com').toLowerCase();
  if (!validUsername(sysUsername) || sysPassword.length < 8 || sysPassword.length > 256) {
    throw new AuthConfigError('System user credentials are invalid (APIMAN_SYSTEM_PASSWORD must be 8–256 chars).');
  }
  if (db.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE').get(sysUsername)) return;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(sysPassword);
  db.transaction(() => {
    db.prepare(
      "INSERT INTO users(id, username, display_name, email, password_hash, role, is_system, created_at, updated_at) VALUES (?, ?, 'System', ?, ?, 'admin', 1, ?, ?)",
    ).run(id, sysUsername, sysEmail, passwordHash, now, now);
    createWorkspace(id);
    writeAudit('users.bootstrap_system', null, id);
  }).immediate();
}

export async function initializeUsers(): Promise<void> {
  const count = (db.prepare('SELECT count(*) AS count FROM users').get() as { count: number }).count;
  if (count > 0) {
    await initializeSystemUser();
    return;
  }
  const importAllowed = process.env.APIMAN_USERS_IMPORT?.toLowerCase() !== 'off';
  if (importAllowed && existsSync(USERS_PATH)) {
    const entries = loadConfiguredUsers();
    const users = entries.filter((entry) => entry.roles.includes('admin') || entry.roles.includes('user'));
    if (users.length === 0) throw new AuthConfigError('The local user file contains no accounts with an allowed role.');
    for (const entry of entries) if (!entry.roles.includes('admin') && !entry.roles.includes('user')) console.warn(`Skipped user ${entry.username}: no allowed role.`);
    const prepared = await Promise.all(users.map(async (entry) => ({ ...entry, role: entry.roles.includes('admin') ? 'admin' as const : 'user' as const, passwordHash: await hashPassword(entry.password) })));
    db.transaction(() => {
      for (const entry of prepared) {
        const id = crypto.randomUUID(); const now = new Date().toISOString();
        db.prepare('INSERT INTO users(id, username, display_name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, entry.username, entry.displayName, entry.passwordHash, entry.role, now, now);
        createWorkspace(id);
        if (entry.password.length < 8) console.warn(`Imported ${entry.username} with a password shorter than 8 characters; reset it in APIman.`);
      }
      writeAudit('users.migrated_from_json', null, null, { count: prepared.length });
    }).immediate();
    console.info(`Imported ${prepared.length} users into the SQLite database. Verify sign-in, then delete local-data/ and rotate passwords that were stored in plaintext.`);
    return;
  }
  const username = process.env.PROXY_AUTH_USER?.trim() ?? '';
  const password = process.env.PROXY_AUTH_PASSWORD ?? '';
  if (username && password) {
    if (!validUsername(username) || password.length < 8 || password.length > 256) throw new AuthConfigError('Bootstrap credentials are invalid. Username must be 1–64 letters, digits, dots, underscores, or hyphens; password must be 8–256 characters.');
    const id = crypto.randomUUID(); const now = new Date().toISOString(); const passwordHash = await hashPassword(password);
    db.transaction(() => {
      db.prepare("INSERT INTO users(id, username, display_name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, 'admin', ?, ?)").run(id, username, username, passwordHash, now, now);
      createWorkspace(id);
      writeAudit('users.bootstrap_admin', null, id);
    }).immediate();
  }
  await initializeSystemUser();
}

/** Throws `AuthConfigError` when the token-signing secret is missing or too short. */
export function assertTokenSecretConfigured(): void {
  secret();
}

/** Verifies credentials and returns the active user (without the password hash). */
export async function authenticateCredentials(username: string, password: string): Promise<User> {
  const userCount = (db.prepare('SELECT count(*) AS count FROM users').get() as { count: number }).count;
  if (userCount === 0) throw new AuthConfigError('No users configured. Set PROXY_AUTH_USER and PROXY_AUTH_PASSWORD for first-run admin bootstrap.');
  const account = getUserByUsername(username.trim());
  const passwordOk = await verifyPassword(password, account?.passwordHash);
  if (!account || account.isActive !== 1 || !passwordOk) throw new AuthUnauthorizedError('Invalid username or password.');
  return { id: account.id, username: account.username, displayName: account.displayName, role: account.role, isActive: account.isActive, authVersion: account.authVersion };
}

export async function issueBearerToken(username: string, password: string): Promise<TokenResponse> {
  const account = await authenticateCredentials(username, password);
  const expiresIn = tokenTtlSeconds(); const now = Math.floor(Date.now() / 1000);
  const payload: TokenPayload = { sub: account.id, iat: now, exp: now + expiresIn, jti: crypto.randomUUID(), ver: account.authVersion };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return { token: `${encoded}.${sign(encoded)}`, tokenType: 'Bearer', expiresIn };
}

export function verifyBearerHeader(authHeader: string | undefined): { user: User; claims: TokenPayload } {
  if (!authHeader?.startsWith('Bearer ')) throw new AuthUnauthorizedError('Missing or invalid Authorization header.');
  const token = authHeader.slice(7).trim(); const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) throw new AuthUnauthorizedError('Malformed bearer token.');
  const encoded = token.slice(0, dot); const signature = token.slice(dot + 1);
  if (!safeEqual(signature, sign(encoded))) throw new AuthUnauthorizedError('Invalid bearer token signature.');
  let claims: TokenPayload;
  try { claims = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload; } catch { throw new AuthUnauthorizedError('Malformed bearer token payload.'); }
  if (!claims || typeof claims.sub !== 'string' || typeof claims.exp !== 'number' || typeof claims.ver !== 'number' || claims.exp <= Math.floor(Date.now() / 1000)) throw new AuthUnauthorizedError('Bearer token is invalid or has expired.');
  const user = getUserById(claims.sub);
  if (!user || user.isActive !== 1 || user.authVersion !== claims.ver) throw new AuthUnauthorizedError('Bearer token has been revoked.');
  return { user, claims };
}
