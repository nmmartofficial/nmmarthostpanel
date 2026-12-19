import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const required = JSON.parse(readFileSync(new URL('./tests.json', import.meta.url), 'utf8'));
const missing = [...required, 'scripts/nm-sahayak-local.js'].filter(path => !existsSync(path));
if (missing.length) {
  console.error('Missing required files:', missing.join(', '));
  process.exit(1);
}

const discovered = ['src', 'scripts'].flatMap(root =>
  readdirSync(root, { recursive: true })
    .filter(path => /\.test\.[cm]?js$/.test(path))
    .map(path => root + '/' + path.replaceAll('\\', '/'))
);
const files = [...new Set([...required, ...discovered])].sort();
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
