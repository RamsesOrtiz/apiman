import { spawnSync } from 'node:child_process';

const result = spawnSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR'], { encoding: 'utf8' });
if (result.error || result.status !== 0) {
  process.stderr.write('Could not inspect staged files.\n');
  process.exit(1);
}

const staged = result.stdout.split(/\r?\n/).filter(Boolean).map((file) => file.replace(/\\/g, '/'));
const blocked = staged.filter((file) => {
  if (file === '.env.example' || file === 'tmp/.gitkeep' || file === '.gemini/settings.json') return false;
  return /(^|\/)(?:\.env(?:\.[^/]+)?|local-data\/users\.json|db\/backups\/|[^/]+\.(?:db(?:-(?:wal|shm|journal))?|sqlite(?:3)?(?:-[^/]*)?)(?:$|\/)|[^/]+\.tmp$)/i.test(file)
    || /(^|\/)node_modules\//.test(file)
    || /(^|\/)dist\//.test(file)
    || /(^|\/)test-results\//.test(file)
    || /(^|\/)playwright-report\//.test(file)
    || /(^|\/)screenshots\//.test(file)
    || (file.startsWith('tmp/') && file !== 'tmp/.gitkeep')
    || (file.startsWith('.gemini/') && file !== '.gemini/settings.json');
});

if (blocked.length) {
  process.stderr.write(`Blocked sensitive or generated staged files:\n${blocked.map((file) => `- ${file}`).join('\n')}\n`);
  process.exit(1);
}
process.stdout.write('Staged file safety check passed.\n');
