import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createHandler, authorize } from './nm-sahayak-local.js';
import { NM_SAHAYAK_MODEL } from '../src/utils/nmSahayak.js';

const input = { instruction: 'Blue button', currentTheme: { primaryColor: '#FF0000' } };
async function request({ body = input, method = 'POST', url = '/api/propose', auth = 'Bearer test-session',
  origin = 'http://localhost:5200', canUse = async () => true, ask } = {}) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    headers: { authorization: auth, origin }, method, url
  });
  const res = {
    setHeader(key, value) { this[key] = value; },
    writeHead(status) { this.status = status; },
    end(value) { this.body = value && JSON.parse(value); }
  };
  await createHandler({ canUse, ask: ask || (async () => { throw new Error('offline'); }) })(req, res);
  return res;
}

test('health checks the configured model and handles offline Ollama', async () => {
  const health = { method: 'GET', url: '/health' };
  assert.equal((await request(health)).body.available, false);
  for (const name of ['other', NM_SAHAYAK_MODEL]) {
    const result = await request({ ...health, ask: async () => ({ models: [{ name }] }) });
    assert.equal(result.body.available, name === NM_SAHAYAK_MODEL);
  }
});

test('origin, preflight, session and admin checks', async () => {
  assert.equal((await request({ origin: 'https://example.org' })).status, 403);
  const preflight = await request({ method: 'OPTIONS', auth: '' });
  assert.equal(preflight.status, 204);
  assert.equal(preflight['Access-Control-Allow-Origin'], 'http://localhost:5200');
  assert.equal((await request({ auth: '' })).status, 401);
  assert.equal((await request({ canUse: async () => false })).status, 403);
  assert.equal(await authorize('test-session', {}), false);
});

test('input and model output must pass the theme validators', async () => {
  for (const body of [{}, { ...input, instruction: 'x'.repeat(1201) }, { ...input, currentTheme: { invalid: 1 } }]) {
    assert.equal((await request({ body })).status, 400);
  }
  assert.equal((await request({ body: { instruction: 'x'.repeat(33000) } })).status, 413);
  assert.equal((await request({ ask: async () => ({ response: '{}' }) })).status, 502);
});

test('returns validated proposal without forwarding credentials to Ollama', async () => {
  const proposal = { scope: 'theme', summary: 'Blue', rationale: 'Requested', clarifyingQuestion: null,
    changes: { primaryColor: '#0000FF' } };
  let sent;
  const result = await request({ ask: async (path, payload) => {
    sent = { path, payload };
    return { response: JSON.stringify(proposal) };
  } });
  assert.equal(sent.path, 'generate');
  assert.deepEqual(JSON.parse(sent.payload.prompt), input);
  assert.ok(!JSON.stringify(sent).includes('test-session'));
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, proposal);
});
