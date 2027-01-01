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
  // These two versions are already recorded in the live migration history.
  // New or edited migrations remain blocked pending reconciliation.
  const recorded = {
    '20261230140247_admin_offer_center_summary.sql': 'c7546acb51bcd211b23ebec764b2c2c75b7eb0782cc7bed236ebf9f3854019bc',
    '20261230150139_admin_offer_cart_preview.sql': '4eb8cdb83ddd4646c91761de4ef957cf123807a5fbafca98316ef55a01db3cf2'
  };
  assert.deepEqual(files, Object.keys(recorded).sort(), 'Reconcile AppHost history and test staging before enabling migrations');
  for (const [file, hash] of Object.entries(recorded)) {
    const sql = readFileSync('supabase/migrations/' + file, 'utf8').replaceAll('\r\n', '\n');
    assert.equal(createHash('sha256').update(sql).digest('hex'), hash, file);
  }
});

test('reject duplicate, short and nested versions', () => {
  checkVersions(['20270101000001_orders.sql', '20270101000002_sales.sql']);
  assert.throws(() => checkVersions(['20270101000001_a.sql', '20270101000001_b.sql']), /Duplicate/);
  assert.throws(() => checkVersions(['20261005_a.sql']), /flat/);
  assert.throws(() => checkVersions(['nested/20270101000001_a.sql']), /flat/);
});
