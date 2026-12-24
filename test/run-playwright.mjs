import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const scope = process.argv[2];
const extraArgs = process.argv.slice(3);
if (scope !== 'api' && scope !== 'ui') {
  throw new Error('Pass either "api" or "ui" as the test scope.');
}

function cleanUiDatabases() {
  const dir = path.join(root, 'tmp', 'playwright', 'ui');
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && /^apiman-ui-\d+\.db(?:-(?:wal|shm|journal))?$/.test(entry.name)) {
      try { rmSync(path.join(dir, entry.name), { force: true }); } catch { /* best-effort cleanup */ }
    }
  }
}

try {
  const result = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/playwright/cli.js'), 'test', '--config=playwright.config.ts', `--project=${scope}`, ...extraArgs],
    { cwd: root, env: { ...process.env, APIMAN_TEST_SCOPE: scope }, stdio: 'inherit' },
  );

  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (scope === 'ui') cleanUiDatabases();
}
