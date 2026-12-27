// Stateless relay. The caller signs assertions and caches tokens in Cloudflare.
export function vertexTarget(req, path) {
  if (req.method !== 'POST') return { status: 405 };
  const authorization = req.headers.authorization || '';
  if (!/^Bearer [^\s]+$/.test(authorization)) return { status: 401 };

  if (path === '/vertex/token') {
    const assertion = authorization.slice(7);
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(assertion)) return { status: 400 };
    return {
      url: 'https://oauth2.googleapis.com/token',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    };
  }

  const match = /^\/vertex\/v1\/projects\/([a-z][a-z0-9-]{4,28}[a-z0-9])\/models\/(gemini-[a-z0-9.-]+):(generateContent|streamGenerateContent)$/.exec(path);
  if (!match) return { status: 404 };
  const [, project, model, action] = match;
  const url = 'https://aiplatform.googleapis.com/v1/projects/' + project +
    '/locations/global/publishers/google/models/' + model + ':' + action +
    (action === 'streamGenerateContent' ? '?alt=sse' : '');
  return { url, headers: { Authorization: authorization, 'Content-Type': 'application/json' } };
}
