import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Loads environment variables from `.env` in the current working directory
 * or parent monorepo root without overriding already-set process.env values.
 */
export function loadLocalEnv(): void {
  const filePath = path.join(REPO_ROOT, '.env');
  if (fs.existsSync(filePath)) process.loadEnvFile(filePath);
}
