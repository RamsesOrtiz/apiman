import path from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { loadLocalEnv } from './env.js';

loadLocalEnv();

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MIGRATIONS_DIR = path.join(REPO_ROOT, 'db', 'config', 'migrations');
export const DB_PATH = path.resolve(REPO_ROOT, process.env.APIMAN_DB_PATH?.trim() || 'db/apiman.db');
export const USERS_PATH = path.resolve(REPO_ROOT, process.env.APIMAN_USERS_FILE?.trim() || 'local-data/users.json');

export function repoPath(...parts: string[]): string {
  return path.join(REPO_ROOT, ...parts);
}
