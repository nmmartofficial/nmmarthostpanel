import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const sqlFiles = dir => readdirSync(dir, { recursive: true })
  .filter(name => /\.sql$/i.test(name)).map(name => name.replaceAll('\\', '/')).sort();

function checkVersions(names) {
  const versions = new Set();
  for (const name of names) {
    const match = /^(\d{14})_[a-z][a-z0-9_]*\.sql$/.exec(name);
    assert.ok(match, 'Expected a flat YYYYMMDDHHMMSS_name.sql file: ' + name);
    assert.ok(!versions.has(match[1]), 'Duplicate version ' + match[1]);
    versions.add(match[1]);
  }
}

test('legacy SQL and nested POS definitions remain intact', () => {
  const dir = 'supabase/legacy-sql';
  const inventory = JSON.parse(readFileSync(dir + '/inventory.json', 'utf8'));
  assert.equal(Object.keys(inventory).length, 24);
  assert.deepEqual(sqlFiles(dir), Object.keys(inventory).sort());
  for (const [file, expected] of Object.entries(inventory)) {
    const sql = readFileSync(dir + '/' + file, 'utf8').replaceAll('\r\n', '\n');
    assert.equal(createHash('sha256').update(sql).digest('hex'), expected, file);
  }
});

test('hold new SQL until the live migration history is reconciled', () => {
  const files = sqlFiles('supabase/migrations');
  checkVersions(files);
  assert.deepEqual(files, [], 'Reconcile AppHost history and test staging before enabling migrations');
});

test('reject duplicate, short and nested versions', () => {
  checkVersions(['20270101000001_orders.sql', '20270101000002_sales.sql']);
  assert.throws(() => checkVersions(['20270101000001_a.sql', '20270101000001_b.sql']), /Duplicate/);
  assert.throws(() => checkVersions(['20261005_a.sql']), /flat/);
  assert.throws(() => checkVersions(['nested/20270101000001_a.sql']), /flat/);
});
