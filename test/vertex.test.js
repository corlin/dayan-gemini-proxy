import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { Readable, Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import handler from '../api/index.js';

test('Vertex relay authenticates, pins project and streams without forwarding caller credentials', async t => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const env = {
    VERTEX_PROJECT_ID: 'example-project', VERTEX_PROXY_SECRET: 'relay-test',
    VERTEX_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'test@example.org', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    }),
  };
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key];
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
    process.env[key] = value;
  }
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(url);
    if (url === 'https://oauth2.googleapis.com/token') {
      const [header, payload, sig] = init.body.get('assertion').split('.');
      assert.ok(verify('RSA-SHA256', Buffer.from(header + '.' + payload), publicKey, Buffer.from(sig, 'base64url')));
      return Response.json({ access_token: 'short', expires_in: 3600 });
    }
    assert.deepEqual(init.headers, { Authorization: 'Bearer short', 'Content-Type': 'application/json' });
    assert.equal(init.redirect, 'error');
    assert.equal(await new Response(init.body).text(), '{}');
    return new Response('data: OK\n\n', { headers: { 'content-type': 'text/event-stream' } });
  });
  async function request(action, secret) {
    const req = Object.assign(Readable.from([Buffer.from('{}')]), {
      url: '/vertex/v1/models/gemini-3.5-flash:' + action + '?project=wrong',
      method: 'POST', headers: { 'x-dayan-vertex-secret': secret, authorization: 'wrong' },
    });
    let body = '';
    const res = Object.assign(new Writable({ write(chunk, _, cb) { body += chunk; cb(); } }), {
      setHeader() {}, status(code) { this.statusCode = code; return this; }, json() { this.end(); },
    });
    await handler(req, res);
    await finished(res);
    return [res.statusCode, body];
  }
  assert.equal((await request('generateContent', 'bad'))[0], 401);
  assert.equal((await request('other', 'relay-test'))[0], 404);
  assert.equal(calls.length, 0);
  assert.deepEqual(await request('streamGenerateContent', 'relay-test'), [200, 'data: OK\n\n']);
  assert.equal((await request('generateContent', 'relay-test'))[0], 200);
  const base = 'https://aiplatform.googleapis.com/v1/projects/example-project/locations/global/publishers/google/models/gemini-3.5-flash:';
  assert.deepEqual(calls, ['https://oauth2.googleapis.com/token', base + 'streamGenerateContent?alt=sse', base + 'generateContent']);
});
