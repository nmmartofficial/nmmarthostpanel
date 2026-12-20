import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('web app icons and Android entry agree with the deployed route', () => {
  const manifest = JSON.parse(readFileSync('public/manifest.json'));
  const config = JSON.parse(readFileSync('capacitor.config.json'));
  const url = new URL(config.server.url);
  assert.equal(url.protocol, 'https:');
  assert.equal(url.pathname + url.search, manifest.start_url);
  for (const size of [192,512]) {
    const icon = manifest.icons.find(i => i.sizes === size+'x'+size);
    const png = readFileSync('public'+icon.src);
    assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16),size);
    assert.equal(png.readUInt32BE(20),size);
  }
});

test('worker activation preserves unrelated and future caches', async () => {
  const events = {};
  const removed = [];
  runInNewContext(readFileSync('public/sw.js','utf8'), {
    self: {addEventListener: (name,fn) => { events[name] = fn; }, clients:{claim(){}}},
    caches: {keys:async()=>['other','nm-mart-v3','nm-mart-v4'], delete:key=>removed.push(key)}
  });
  let done;
  events.activate({waitUntil(promise){ done=promise; }});
  await done;
  assert.deepEqual(removed,['nm-mart-v3']);
});

test('Android launcher identity and HTTPS settings match the admin app', () => {
  const config = JSON.parse(readFileSync('capacitor.config.json'));
  const gradle = readFileSync('android/app/build.gradle','utf8');
  const activity = readFileSync('android/app/src/main/java/in/nmmart/orders/MainActivity.java','utf8');
  const manifest = readFileSync('android/app/src/main/AndroidManifest.xml','utf8');
  assert.equal(config.appId, 'in.nmmart.orders');
  assert.equal(gradle.match(/applicationId\s+"([^"]+)"/)?.[1], config.appId);
  assert.equal(gradle.match(/namespace\s*=\s*"([^"]+)"/)?.[1], config.appId);
  assert.ok(activity.includes('package ' + config.appId + ';'));
  assert.ok(manifest.includes('android:name=".MainActivity"'));
  assert.ok(manifest.includes('android.intent.category.LAUNCHER'));
  assert.equal(config.server.url, 'https://admin.nmmart.in/orders?mode=app');
  assert.equal(config.server.cleartext, false);
  assert.equal(config.android.allowMixedContent, false);
});
