import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const scope = process.argv[2];
if (scope !== 'api' && scope !== 'ui') {
  throw new Error('Pass either "api" or "ui" as the test scope.');
}

const result = spawnSync(
  process.execPath,
  [path.join(root, 'node_modules/playwright/cli.js'), 'test', '--config=playwright.config.ts', `--project=${scope}`],
  { cwd: root, env: { ...process.env, APIMAN_TEST_SCOPE: scope }, stdio: 'inherit' },
);

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
