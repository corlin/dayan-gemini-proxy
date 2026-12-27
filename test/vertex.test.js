import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable, Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import handler from '../api/index.js';

test('Vertex passes temporary credentials only to the matching Google endpoint', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(url);
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.equal(init.headers.Authorization, undefined);
      assert.equal(init.body.get('assertion'), 'a.b.c');
      assert.equal(init.body.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      return Response.json({ access_token: 'short', expires_in: 3600 });
    }
    assert.deepEqual(init.headers, { Authorization: 'Bearer short', 'Content-Type': 'application/json' });
    assert.equal(init.redirect, 'error');
    assert.equal(await new Response(init.body).text(), '{}');
    return new Response('data: OK\n\n', { headers: { 'content-type': 'text/event-stream' } });
  });
  async function request(action, token) {
    const req = Object.assign(Readable.from([Buffer.from('{}')]), {
      url: action === 'token' ? '/vertex/token' : '/vertex/v1/projects/example-project/models/gemini-3.5-flash:' + action + '?project=wrong',
      method: 'POST', headers: { authorization: token ? 'Bearer ' + token : '', cookie: 'ignore' },
    });
    let body = '';
    const res = Object.assign(new Writable({ write(chunk, _, cb) { body += chunk; cb(); } }), {
      setHeader() {}, status(code) { this.statusCode = code; return this; }, json() { this.end(); },
    });
    await handler(req, res);
    await finished(res);
    return [res.statusCode, body];
  }
  assert.equal((await request('generateContent', ''))[0], 401);
  assert.equal((await request('other', 'short'))[0], 404);
  assert.equal((await request('token', 'invalid'))[0], 400);
  assert.equal(calls.length, 0);
  assert.equal((await request('token', 'a.b.c'))[0], 200);
  assert.deepEqual(await request('streamGenerateContent', 'short'), [200, 'data: OK\n\n']);
  assert.equal((await request('generateContent', 'short'))[0], 200);
  const base = 'https://aiplatform.googleapis.com/v1/projects/example-project/locations/global/publishers/google/models/gemini-3.5-flash:';
  assert.deepEqual(calls, ['https://oauth2.googleapis.com/token', base + 'streamGenerateContent?alt=sse', base + 'generateContent']);
});
