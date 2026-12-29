import process from 'node:process';
import type { Context } from 'hono';
import { db } from '../db.js';

export interface KV {
  key: string;
  value: string;
  enabled: boolean;
}

export type ApiContext = Context<{ Variables: { userId: string } }>;
export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 429;

export async function parseBody(c: { req: { json: <T>() => Promise<T> } }): Promise<unknown> {
  try {
    return await c.req.json<unknown>();
  } catch {
    return null;
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isValidName(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= max;
}

export function validHeaders(value: unknown): value is KV[] {
  return (
    Array.isArray(value) &&
    value.length <= 100 &&
    value.every(
      (row) =>
        isPlainObject(row) &&
        typeof row.key === 'string' &&
        typeof row.value === 'string' &&
        typeof row.enabled === 'boolean' &&
        row.key.length <= 1024 &&
        row.value.length <= 8192 &&
        !/[\r\n]/.test(row.key + row.value),
    )
  );
}

export function jsonHeaders(headers: unknown): string | undefined {
  return validHeaders(headers)
    ? JSON.stringify(headers.map(({ key, value, enabled }) => ({ key, value, enabled })))
    : undefined;
}

export function apiError(c: ApiContext, message: string, status: ErrorStatus = 400) {
  c.header('Cache-Control', 'no-store');
  return c.json({ error: message }, status);
}

export function existsOwnedWorkspace(id: string, userId: string): boolean {
  return !!db.prepare('SELECT 1 FROM workspaces WHERE id=? AND owner_user_id=?').get(id, userId);
}

export function historyLimit(): number {
  const parsed = Number(process.env.APIMAN_HISTORY_LIMIT);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 100);
  return Math.min(1000, Math.max(10, value));
}

export function runnerMaxRequests(): number {
  const parsed = Number(process.env.APIMAN_RUNNER_MAX_REQUESTS);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 10);
  return Math.min(100, Math.max(1, value));
}

export function runnerMaxIterations(): number {
  const parsed = Number(process.env.APIMAN_RUNNER_MAX_ITERATIONS);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 10);
  return Math.min(50, Math.max(1, value));
}

export function runnerMaxDelayMs(): number {
  const parsed = Number(process.env.APIMAN_RUNNER_MAX_DELAY_MS);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 10_000);
  return Math.min(60_000, Math.max(0, value));
}

export function runnerMaxTotalExecutions(): number {
  const parsed = Number(process.env.APIMAN_RUNNER_MAX_TOTAL_EXECUTIONS);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 50);
  return Math.min(200, Math.max(1, value));
}

export function mocksLimitPerUser(): number {
  const parsed = Number(process.env.APIMAN_MOCKS_MAX_PER_USER);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 5);
  return Math.min(100, Math.max(1, value));
}

export function mockRateLimitMax(): number {
  const parsed = Number(process.env.APIMAN_MOCK_RATE_LIMIT_MAX);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 60);
  return Math.min(10_000, Math.max(1, value));
}

export function mockRateLimitWindowMs(): number {
  const parsed = Number(process.env.APIMAN_MOCK_RATE_LIMIT_WINDOW_MS);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 60_000);
  return Math.min(3_600_000, Math.max(1000, value));
}

export function loadtestMaxVus(): number {
  const parsed = Number(process.env.APIMAN_LOADTEST_MAX_VUS);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 10);
  return Math.min(20, Math.max(1, value));
}

export function loadtestDefaultVus(): number {
  const max = loadtestMaxVus();
  const parsed = Number(process.env.APIMAN_LOADTEST_DEFAULT_VUS);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 2);
  return Math.min(max, Math.max(1, value));
}

export function loadtestMaxDurationSec(): number {
  const parsed = Number(process.env.APIMAN_LOADTEST_MAX_DURATION_SEC);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 60);
  return Math.min(120, Math.max(5, value));
}

export function loadtestDefaultDurationSec(): number {
  const max = loadtestMaxDurationSec();
  const parsed = Number(process.env.APIMAN_LOADTEST_DEFAULT_DURATION_SEC);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 10);
  return Math.min(max, Math.max(1, value));
}

export function loadtestMaxRequests(): number {
  const parsed = Number(process.env.APIMAN_LOADTEST_MAX_REQUESTS);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 5);
  return Math.min(20, Math.max(1, value));
}

export function loadtestMinDelayMs(): number {
  const parsed = Number(process.env.APIMAN_LOADTEST_MIN_DELAY_MS);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 50);
  return Math.min(5000, Math.max(0, value));
}

export function ticketsMaxOpenPerUser(): number {
  const parsed = Number(process.env.APIMAN_TICKETS_MAX_OPEN_PER_USER);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 5);
  return Math.min(50, Math.max(1, value));
}

export function monitorsMaxPerUser(): number {
  const parsed = Number(process.env.APIMAN_MONITORS_MAX_PER_USER);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 5);
  return Math.min(20, Math.max(1, value));
}

export function monitorsMinIntervalSec(): number {
  const parsed = Number(process.env.APIMAN_MONITORS_MIN_INTERVAL_SEC);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 60);
  return Math.min(3600, Math.max(30, value));
}

export function docsMaxPerUser(): number {
  const parsed = Number(process.env.APIMAN_DOCS_MAX_PER_USER);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 100);
  return Math.min(500, Math.max(10, value));
}
