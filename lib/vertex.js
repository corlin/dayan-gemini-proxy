import { sign, timingSafeEqual } from 'node:crypto';

const oauth = 'https://oauth2.googleapis.com/token';
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
let cached;

async function accessToken(raw) {
  if (cached?.raw === raw && cached.until > Date.now()) return cached.token;
  const { client_email, private_key } = JSON.parse(raw);
  const iat = Math.floor(Date.now() / 1000);
  const claims = {
    iss: client_email, aud: oauth, iat, exp: iat + 3600,
    scope: 'https://www.googleapis.com/auth/cloud-platform',
  };
  const payload = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode(claims);
  const signature = sign('RSA-SHA256', Buffer.from(payload), private_key).toString('base64url');
  const res = await fetch(oauth, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: payload + '.' + signature,
    }),
  });
  if (!res.ok) throw new Error('OAuth failed');
  const { access_token: token, expires_in } = await res.json();
  if (!token) throw new Error('Missing token');
  cached = { raw, token, until: Date.now() + (expires_in - 120) * 1000 };
  return token;
}

export async function vertexTarget(req, path, env = process.env) {
  const match = /^\/vertex\/v1\/models\/(gemini-[a-z0-9.-]+):(generateContent|streamGenerateContent)$/.exec(path);
  if (!match || req.method !== 'POST') return { status: 404 };
  const { VERTEX_PROXY_SECRET: secret, VERTEX_SERVICE_ACCOUNT_JSON: raw, VERTEX_PROJECT_ID: project } = env;
  if (!secret || !raw || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project || '')) return { status: 503 };
  const supplied = Buffer.from(req.headers['x-dayan-vertex-secret'] || '');
  const expected = Buffer.from(secret);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return { status: 401 };
  const [, model, action] = match;
  const url = 'https://aiplatform.googleapis.com/v1/projects/' + project +
    '/locations/global/publishers/google/models/' + model + ':' + action +
    (action === 'streamGenerateContent' ? '?alt=sse' : '');
  try {
    const token = await accessToken(raw);
    return { url, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } };
  } catch {
    return { status: 502 };
  }
}
