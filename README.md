# dayan-gemini-proxy

Ultra-lightweight, zero-dependency transparent Google Gemini API reverse proxy hosted on Vercel, with built-in **OpenAI-compatible Text-to-Image (文生图)** support, **Interactive API Documentation**, and **Real-time Performance Metrics & Request Logging**.

- **Production Endpoint**: [https://llm.hidear.app](https://llm.hidear.app)
- **Interactive API Docs (Scalar)**: [https://llm.hidear.app/docs](https://llm.hidear.app/docs)
- **Live Performance & Logs Monitor**: [https://llm.hidear.app/stats](https://llm.hidear.app/stats)
- **OpenAPI 3.1 Spec**: [https://llm.hidear.app/openapi.json](https://llm.hidear.app/openapi.json)

## Private Vertex relay

Only the private Vertex route uses server credentials. Configure Vercel with
`VERTEX_PROJECT_ID=gen-lang-client-0230689229`, `VERTEX_SERVICE_ACCOUNT_JSON`
(a dedicated service account with prediction access), and a random
`VERTEX_PROXY_SECRET` shared only with the DaYan Worker. Never place the Google
credentials in Cloudflare. Missing configuration returns 503.

POST to `/vertex/v1/models/{model}:generateContent` or
`/vertex/v1/models/{model}:streamGenerateContent` with the secret in
`x-dayan-vertex-secret`. The relay fixes the project and global endpoint,
replaces caller headers and returns the upstream JSON or SSE stream.

## Features
- **Zero Configuration**: Transparent pass-through of all headers, query parameters, and request bodies. The standard Gemini route uses caller-provided API keys.
- **US East Locked (`iad1`)**: Pinned to Washington D.C. (`iad1`) in `vercel.json` to completely bypass Google AI Studio region restrictions (`User location is not supported for the API use`).
- **Interactive API Documentation (`/docs`)**: Built-in Scalar interactive sandbox for browsing schemas, testing API requests in real-time, and copying code snippets in Python, Node.js, cURL, and Go.
- **Live Metrics Dashboard & Request Logging (`/stats`)**: Built-in in-memory Ring Buffer monitor tracking uptime, total requests, success/error rates, latency, model breakdown, and recent masked request traces.
- **Enterprise-grade Robustness**:
  - **Timeout Protection**: AbortSignal timeout (default 50s, configurable via `UPSTREAM_TIMEOUT_MS`) returning standard `504 Gateway Timeout` instead of hanging.
  - **Payload Size Guard**: Blocks oversized request bodies (>15MB) to protect against memory exhaustion (`413 Payload Too Large`).
  - **Client Abort Cleanup**: Automatically tears down upstream fetch streams when clients disconnect prematurely.
  - **Sensitive Data Masking**: All logs and metric views strictly mask API keys (e.g. `AQ.Ab8...txRw`) and client IPs (`192.168.1.***`).
  - **Optional Admin Protection**: Secure `/stats` by setting `STATS_SECRET` in environment variables.
- **OpenAI-Compatible Image Generation (`/v1/images/generations`)**: Native support for OpenAI image generation request/response format, mapped directly to Google Gemini's native image models (`gemini-3.1-flash-image` / Nano Banana 2).
- **Adaptive Image Output**: Returns Base64 (`b64_json`) and a Data URL by default. `response_format: "b64_json"` omits the duplicate Data URL for smaller responses.
- **Streaming Support**: Full Server-Sent Events (SSE) streaming support via `stream.pipe()`.
- **CORS Enabled**: Out-of-the-box preflight and cross-origin headers for universal client compatibility.

---

## Deployment to Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fcorlin%2Fdayan-gemini-proxy)

1. Click the button above or import `corlin/dayan-gemini-proxy` in your Vercel Dashboard.
2. Deploy without needing any environment variables (or optionally add `STATS_SECRET=your_admin_secret`).
3. Configure your custom domain (e.g. `llm.hidear.app`).

---

## Usage Guide

### 1. OpenAI-Compatible Image Generation (`POST /v1/images/generations`)

This endpoint allows any OpenAI-compatible client or SDK to generate images using Google Gemini's latest image generation models.

#### Supported Models (Strict Mode)
- `gemini-3.1-flash-image` (Nano Banana 2, Recommended)
- `gemini-3-pro-image` (Nano Banana Pro)
- `gemini-3.1-flash-lite-image` (Nano Banana 2 Lite)
- `gemini-2.5-flash-image` (Nano Banana)

#### Size & Aspect Ratio Mapping
- Use `image_size: "1K" | "2K" | "4K"` and `aspect_ratio` for native Gemini image controls. Default is `1K` and `1:1`.
- The legacy `size` field selects only a ratio. High-resolution responses include measured `width` and `height`; a lower-resolution image is rejected.
- Optional `image` (alias `reference_image`): one base64 data URL or an array of up to 6, sent to Gemini as input images before the prompt (image-to-image, keeping a real object such as a vase unchanged, editing). A malformed reference returns `400` instead of being ignored.
- `1024x1024` / `512x512` -> `1:1`
- `1024x1792` / `768x1344` -> `9:16`
- `1792x1024` / `1344x768` -> `16:9`
- `1024x1365` -> `3:4`
- `1365x1024` -> `4:3`

#### cURL Example
```bash
curl -X POST "https://llm.hidear.app/v1/images/generations" \
  -H "Authorization: Bearer YOUR_GEMINI_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gemini-3.1-flash-image",
    "prompt": "A cute red panda wearing astronaut suit in space, digital art",
    "size": "1024x1024"
  }'
```

#### Python OpenAI SDK Example
```python
from openai import OpenAI

client = OpenAI(
    api_key="YOUR_GEMINI_API_KEY",
    base_url="https://llm.hidear.app/v1"
)

response = client.images.generate(
    model="gemini-3.1-flash-image",
    prompt="A cozy coffee shop on a rainy evening, watercolor style",
    size="1024x1024",
    n=1
)

# Access the generated image
image_url = response.data[0].url       # data:image/png;base64,...
b64_data = response.data[0].b64_json   # Raw Base64 string
```

#### Node.js OpenAI SDK Example
```javascript
import OpenAI from 'openai';

const client = new OpenAI({
  apiKey: 'YOUR_GEMINI_API_KEY',
  baseURL: 'https://llm.hidear.app/v1',
});

const response = await client.images.generate({
  model: 'gemini-3.1-flash-image',
  prompt: 'Futuristic electric supercar on a mountain highway at sunset',
  size: '1792x1024',
});

console.log(response.data[0].url);
```

---

### 2. Gemini Native API Transparent Proxy

All Gemini native REST endpoints remain 100% transparently passed through to `generativelanguage.googleapis.com`.

#### Native Text Generation
```bash
curl -X POST "https://llm.hidear.app/v1beta/models/gemini-2.5-flash:generateContent" \
  -H "x-goog-api-key: YOUR_GEMINI_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "contents": [{"parts": [{"text": "Hello, explain quantum physics in one sentence"}]}]
  }'
```

#### Native Image Generation
```bash
curl -X POST "https://llm.hidear.app/v1beta/models/gemini-3.1-flash-image:generateContent" \
  -H "x-goog-api-key: YOUR_GEMINI_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "contents": [{
      "role": "user",
      "parts": [{"text": "Create an illustration of a cybernetic tiger"}]
    }],
    "generationConfig": {
      "responseModalities": ["IMAGE"],
      "imageConfig": {
        "aspectRatio": "16:9"
      }
    }
  }'
```

---

### 3. Live Monitoring & Stats (`GET /stats`)

- **Web Dashboard**: Open `https://llm.hidear.app/stats` in any browser for real-time visual charts and log traces.
- **JSON View**: Query `https://llm.hidear.app/stats?format=json` or pass `Accept: application/json`.
- **Admin Authentication**: If `STATS_SECRET` is set in Vercel environment variables, authenticate with `?token=YOUR_SECRET` or header `x-admin-token: YOUR_SECRET`.

---

## Quota & Billing Notice

> [!NOTE]
> Google AI Studio **Free Tier projects have a quota limit of 0 for image generation models** (`limit: 0, model: gemini-3.1-flash-image`). To generate images, your Google Cloud / AI Studio project must have a Pay-as-you-go billing account attached. When quota is 0, the proxy returns an informative `429 insufficient_quota` error.

---

## Testing

```bash
# Run unit & mock test suite (28 tests)
npm test

# Run E2E test suite against local proxy server (accepts optional API key)
npm run test:e2e
# or with custom key:
node scripts/test-images.js YOUR_API_KEY
```

## License
MIT
