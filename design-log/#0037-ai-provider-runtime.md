# Design Log #0037: Real AI Provider Runtime (AG-501)

**Ticket:** AG-501 [BE] - Real AI provider runtime: client, config, retry, health check
**Status:** Proposed
**Depends on:** #0002 (scaffold), #0006 (error handling), server app health route
**Related:** OpenAI-compatible chat completions, Gemini OpenAI compatibility, Groq, OpenRouter, local Ollama

## 1. Background

The backend has no AI runtime yet. Later tickets need one server-side client
that can call an OpenAI-compatible chat endpoint without coupling the codebase to
any single vendor. The ticket names one real provider driven by environment
variables:

- `AI_BASE_URL`
- `AI_API_KEY`
- `AI_MODEL`
- `AI_ENABLED`

and a health route:

> `GET /api/ai/health` makes a minimal real call and returns
> `{ enabled, model, reachable }`.

Gemini exposes an OpenAI-compatible endpoint under
`https://generativelanguage.googleapis.com/v1beta/openai`; Groq exposes
`https://api.groq.com/openai/v1`; OpenRouter exposes
`https://openrouter.ai/api/v1`; Ollama exposes `http://localhost:11434/v1`.
All accept `POST <base>/chat/completions` with
`Authorization: Bearer <key>` (Ollama usually needs no key), a `model`, and a
`messages` array, returning `choices[0].message.content`. Swapping providers
must be an environment change only.

## 2. Problem

1. **No shared AI client.** Every future AI feature would otherwise hand-roll
   `fetch`, headers, timeout, and error parsing differently.
2. **No env-driven configuration.** There is no safe parser for `AI_ENABLED` or
   validation for `AI_BASE_URL`/`AI_MODEL` when enabled; a misconfigured
   deployment should produce readable errors, not opaque `TypeError`s.
3. **No timeout or retry policy.** A hung provider request could hold a request
   open indefinitely; transient `429`/`5xx` responses should get one retry,
   while validation errors must not.
4. **No readable provider errors.** Raw fetch failures, non-JSON bodies, and
   provider `4xx/5xx` payloads need a stable `AiProviderError` with safe
   messages and status metadata, never exposing `AI_API_KEY`.
5. **No health signal.** Operators cannot tell whether AI is disabled, which
   model is configured, or whether the configured provider is reachable.
6. **Provider compatibility.** The client must work with any OpenAI-compatible
   base URL (cloud or local Ollama) and tolerate absent API keys for local
   providers.

## 3. Questions and Answers

**Q1. What is the configuration contract?**

A: `resolveAiConfig(env = process.env)` reads the environment lazily on each
call (so tests and deployments can change env without restarting module state):

| Env var | Rule | Default |
| --- | --- | --- |
| `AI_ENABLED` | case-insensitive `true` or `1` enables; anything else disables | disabled (`false`) |
| `AI_BASE_URL` | trimmed base URL; `http://` or `https://`; required when enabled | `''` |
| `AI_API_KEY` | trimmed optional key (local Ollama needs none); sent as `Authorization: Bearer <key>` only when non-empty | `''` |
| `AI_MODEL` | trimmed model id; required when enabled | `''` |

`timeoutMs` is fixed at `AI_TIMEOUT_MS = 20000` (20 s). There is no env override
for the ticket; tests may inject a shorter option directly.

**Q2. How is the endpoint URL built?**

A: Strip trailing slashes from `AI_BASE_URL`; if it already ends with
`/chat/completions`, use it as-is, otherwise append `/chat/completions`. So
`https://api.groq.com/openai/v1` and `https://api.groq.com/openai/v1/` both
become `https://api.groq.com/openai/v1/chat/completions`.

**Q3. What is the chat request/response?**

A: `POST <url>` with headers:

```http
Content-Type: application/json
Accept: application/json
Authorization: Bearer <AI_API_KEY>   // omitted when AI_API_KEY is empty
```

Body:

```json
{
  "model": "<AI_MODEL>",
  "messages": [{ "role": "user", "content": "Reply with OK." }]
}
```

Optional `max_tokens` and `temperature` are included only when supplied to
`chatCompletion` as options. The client validates `messages` is a non-empty
array of `{ role: system|user|assistant, content: non-empty string }`.

Success requires `2xx`, valid JSON, and
`choices[0].message.content` as a string (or an array of text/string parts,
which is joined). `chatCompletion` resolves to the assistant content string.

**Q4. What are the timeout and retry rules?**

A: Each HTTP attempt gets its own `AbortController` timer of `20,000 ms`
(cleared in `finally`). A timeout aborts the fetch and throws a readable
`AiProviderError` (`AI provider request timed out after 20000 ms.`, code
`AI_TIMEOUT`); timeouts are not retried.

One retry is allowed only when the first attempt returns HTTP `429` or `5xx`.
The retry is immediate (no backoff sleep) and the second response is final.
`4xx` (other than 429), network errors, timeouts, and invalid responses are not
retried. Errors carry `status`, `code`, `retryable`, and `attempts`.

**Q5. What do readable errors contain?**

A: `AiProviderError extends Error` with safe, stable messages:

- disabled call → `AI provider is disabled.` (code `AI_DISABLED`)
- missing/invalid config → `AI_BASE_URL is required when AI_ENABLED is true.`,
  `AI_MODEL is required when AI_ENABLED is true.`,
  `AI_BASE_URL must be a valid http(s) URL.` (code `AI_CONFIG`)
- invalid messages → readable validation message (code `AI_INVALID_REQUEST`)
- timeout → `AI provider request timed out after <ms> ms.` (code `AI_TIMEOUT`)
- network failure → `AI provider request failed: <sanitized reason>` (code
  `AI_NETWORK`)
- HTTP 401/403 → `AI provider rejected the credentials (HTTP 401).` (code
  `AI_AUTH`)
- HTTP 429 → `AI provider rate limited the request (HTTP 429).` (code
  `AI_RATE_LIMITED`)
- HTTP 5xx → `AI provider is unavailable (HTTP 500).` (code
  `AI_UNAVAILABLE`)
- other non-2xx → `AI provider rejected the request (HTTP 400): <detail>` (code
  `AI_REQUEST_REJECTED`)
- invalid 2xx JSON/shape → `AI provider returned an invalid response.` (code
  `AI_INVALID_RESPONSE`)

Provider error detail is extracted safely from JSON (`error.message`,
`error` string, or `message`) or plain text, whitespace-collapsed and truncated
(300 chars). `AI_API_KEY` is never included in messages.

**Q6. What does `GET /api/ai/health` do?**

A: Public (no auth) `GET /api/ai/health` always returns HTTP `200` with exactly:

```json
{ "enabled": true, "model": "gemini-3.5-flash-lite", "reachable": true }
```

- When disabled: `{ enabled: false, model: <configured model or null>, reachable: false }`
  and **no provider call** is made.
- When enabled: performs a minimal real chat call
  (`messages: [{ role: 'user', content: 'Reply with OK.' }]`) through
  `chatCompletion` (so 20 s timeout, one retry on 429/5xx, and readable error
  handling apply). Success → `reachable: true`; any provider/config/network
  failure → `reachable: false`. `model` is the configured trimmed model or
  `null` when unset.

The route is unauthenticated like `/api/health`; the minimal call is the
operator signal. Rate limiting/auth can be layered later if abuse becomes a
concern.

**Q7. Does this change the app startup or existing endpoints?**

A: No. The AI runtime is lazy and optional: `AI_ENABLED=false` (or unset) is a
valid state, the server boots without any AI env vars, and all existing routes
are unchanged. `server/src/app.js` only mounts `/api/ai`.

**Q8. How is the runtime tested without real provider keys?**

A: Unit tests inject a fake `fetchImpl` (and short `timeoutMs` for timeout tests)
and assert URL, method, headers, JSON body, success parsing, retry counts,
no-retry cases, error messages, and health output. A local HTTP server test
exercises real `fetch` against an OpenAI-compatible stub endpoint (success,
500→200 retry, abort timeout) without external network access or secrets. A
final local verification runs the real app health route against a temporary
local stub provider, proving env-only switching; no real cloud key is required.

**Q9. How does swapping providers work?**

A: Only env changes:

| Provider | `AI_BASE_URL` | `AI_API_KEY` | `AI_MODEL` example |
| --- | --- | --- | --- |
| Gemini OpenAI-compatible | `https://generativelanguage.googleapis.com/v1beta/openai` | Gemini API key | `gemini-3.5-flash-lite` |
| Groq | `https://api.groq.com/openai/v1` | Groq key | `llama-3.3-70b-versatile` |
| OpenRouter | `https://openrouter.ai/api/v1` | OpenRouter key | `openai/gpt-4o-mini` |
| Ollama (local) | `http://localhost:11434/v1` | empty (omitted header) | `llama3.1` |

No provider-specific code branch exists.

## 4. Design

### 4.1 Flow

```mermaid
sequenceDiagram
  participant C as Caller / GET /api/ai/health
  participant P as aiProvider
  participant Env as process.env
  participant Provider as OpenAI-compatible API

  C->>P: chatCompletion(messages) / checkAiHealth()
  P->>Env: resolveAiConfig()
  alt AI_ENABLED false
    P-->>C: health {enabled:false, model, reachable:false}
  else enabled
    P->>P: assert base/model + build /chat/completions
    P->>Provider: POST {model, messages} (AbortController 20s)
    Provider-->>P: 429/5xx
    P->>Provider: retry once
    Provider-->>P: 2xx choices[0].message.content
    P-->>C: content / health {enabled:true, model, reachable:true}
    Note over P: non-retryable or second failure → AiProviderError; health maps to reachable:false
  end
```

### 4.2 Files and contracts

| File | Change |
| --- | --- |
| `server/src/services/aiProvider.js` | New config resolver, `AiProviderError`, `chatCompletion`, `checkAiHealth`. |
| `server/src/controllers/aiController.js` | New `getAiHealth` handler. |
| `server/src/routes/aiRoutes.js` | New `GET /health` router. |
| `server/src/app.js` | Mount `/api/ai`. |
| `server/.env.example` | Document the four optional AI env vars with provider examples and empty key placeholder. |
| `tests/ai-provider.test.js` | Unit tests for config, request shape, parsing, retry matrix, timeout, errors, health. |
| `tests/ai-provider.integration.test.js` | Local HTTP stub provider round-trip: success, 500→200 retry, timeout abort. |
| `tests/ai-routes.test.js` | `GET /api/ai/health` disabled/enabled/reachable/unreachable, no auth, env-driven. |

### 4.3 Signatures

```js
// server/src/services/aiProvider.js
const AI_TIMEOUT_MS = 20000;
const AI_MAX_RETRIES = 1;

class AiProviderError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, status?: number, retryable?: boolean, attempts?: number }} [details]
   */
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ enabled: boolean, baseUrl: string, apiKey: string, model: string, timeoutMs: number }}
 */
function resolveAiConfig(env = process.env);

/**
 * @param {string} baseUrl
 * @returns {string}
 */
function buildChatCompletionsUrl(baseUrl);

/**
 * @param {Array<{ role: 'system' | 'user' | 'assistant', content: string }>} messages
 * @param {{
 *   env?: NodeJS.ProcessEnv,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 *   maxTokens?: number,
 *   temperature?: number
 * }} [options]
 * @returns {Promise<string>} assistant message content
 */
async function chatCompletion(messages, options = {});

/**
 * @param {{ env?: NodeJS.ProcessEnv, fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{ enabled: boolean, model: string | null, reachable: boolean }>}
 */
async function checkAiHealth(options = {});
```

### 4.4 Health route contract

| Method | Path | Auth | Success |
| --- | --- | --- | --- |
| `GET` | `/api/ai/health` | Public | `200 { enabled, model, reachable }` |

`enabled` boolean; `model` configured model string or `null`; `reachable`
boolean (`true` only when an enabled provider completed the minimal call).

## 5. Implementation Plan

TDD order; each numbered test step must fail before its implementation:

1. `tests/ai-provider.test.js` — config parsing/defaults, URL builder, request
   URL/headers/body (key and no-key Ollama case), success content string/parts,
   messages validation, disabled/config errors, timeout abort (short injected
   timeout + constant 20,000), retry matrix (`500→200`, `429→200`, double
   `500`/`429`, no retry `400`/`401`/network/timeout/invalid), readable error
   messages/status/attempts, `checkAiHealth` disabled/enabled/reachable/
   unreachable/model null, and `AI_TIMEOUT_MS === 20000`. Run red.
2. Create `server/src/services/aiProvider.js`; re-run green.
3. `tests/ai-routes.test.js` — `GET /api/ai/health` env-disabled (no fetch),
   enabled success (stub fetch + assert minimal call), enabled unreachable
   (retry count), public/no-token access, exact body keys. Run red.
4. Add `aiController.js`, `aiRoutes.js`, mount in `app.js`; re-run green.
5. `tests/ai-provider.integration.test.js` — temporary local
   OpenAI-compatible HTTP server: real `fetch` success, `500 → 200` retry, and
   timeout abort with short option; cleanup server. Run green.
6. Update `server/.env.example` and `README.md` (status, TOC, AI runtime section
   + env/provider table + health, layout, tests, roadmap, design-log table).
7. Full gates: `node --test "tests/*.test.js"` with and without
   `MONGODB_TEST_URI`, `npm run test:ui`, `npm run test:jest`, `npm run lint`,
   `npm run format:check`, `npm --prefix client run build`.
8. Live verify: start a temporary local stub OpenAI-compatible server + the real
   Express app on ephemeral ports, set env vars for it, call
   `GET /api/ai/health` (disabled and enabled/reachable and retry case), then
   stop both. Document that no real cloud key was used.
9. Append `## 8. Implementation Results` to this log, commit on
   `feature/AG-501`, merge into `develop`, and push both.

## 6. Examples

### Provider swap by env only

✅ `AI_BASE_URL=https://api.groq.com/openai/v1`, `AI_MODEL=llama-3.3-70b-versatile`,
`AI_API_KEY=...` → POST
`https://api.groq.com/openai/v1/chat/completions` with Bearer header.

Then change env to `AI_BASE_URL=http://localhost:11434/v1`,
`AI_MODEL=llama3.1`, `AI_API_KEY=` → POST
`http://localhost:11434/v1/chat/completions` with no Authorization header.

Reason: same client, only env changes.

❌ Hardcoding `https://api.openai.com/v1` or `if (model.startsWith('gemini'))`.

Reason: violates one-provider/env-driven swap requirement.

### Retry matrix

✅ First response `503`, second `200` → one retry, returns content, `fetch`
called twice.

✅ First response `400` → no retry, throws readable
`AI provider rejected the request (HTTP 400)`.

❌ Retrying every failure including `401` or timeout twice.

Reason: ticket allows one retry only on `429`/`5xx`; retrying bad credentials
wastes quota and hides configuration errors.

### Timeout

✅ Provider hangs → `AbortController` fires at 20,000 ms → fetch aborts,
`AiProviderError` says timeout, health `reachable:false`.

❌ No signal/timeout; request hangs indefinitely.

Reason: operational health and future AI features must bound latency.

### Health

✅ Disabled env → `200 { enabled:false, model:null, reachable:false }`, fetch not
called.

✅ Enabled + provider replies `{ choices:[{ message:{ content:'OK' } }] }` →
`200 { enabled:true, model:'gemini-3.5-flash-lite', reachable:true }`.

❌ Health returns a stack trace or `AI_API_KEY` in the body.

Reason: health is not an error/debug dumping ground and the key is secret.

### Readable error detail

✅ Provider returns `{ "error": { "message": "API key not valid" } }` → message
`AI provider rejected the credentials (HTTP 401).`

Reason: stable classification; detail is not trusted into the message for auth
failures.

## 7. Trade-offs

- **Lazy env reading.** Tests and process env overrides work without module
  reloads; production still reads env per call (cheap string reads).
- **Optional API key.** Required for cloud providers in practice, but omitting
  it enables local Ollama with no dummy secret. A missing key for a cloud
  provider surfaces as a readable 401/403 auth error and `reachable:false`.
- **Immediate single retry.** Satisfies the ticket without delaying every
  transient failure; future hardening can add jittered backoff.
- **Fixed 20 s timeout.** Per ticket; tests inject a shorter option only for
  speed. The timeout is per attempt, not global across both attempts.
- **String content return.** Keeps the client simple for future features;
  callers needing raw metadata can be extended later. The health check only
  needs success/failure.
- **Public health endpoint.** Matches `/api/health` and avoids needing an admin
  token for probes, at the cost of a tiny provider call per probe; later rate
  limiting/auth can wrap it.
- **No provider-specific SDK.** Native global `fetch` avoids dependencies and
  works identically with Gemini/Groq/OpenRouter/Ollama OpenAI-compatible APIs.

## 8. Implementation Results

### Delivered

- `server/src/services/aiProvider.js`:
  - `AI_TIMEOUT_MS = 20000`, `AI_MAX_RETRIES = 1`, `AiProviderError`,
  - lazy `resolveAiConfig(env)` parsing `AI_ENABLED` (`true`/`1`),
    `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`,
  - `buildChatCompletionsUrl`, `chatCompletion(messages, options)`, and
    `checkAiHealth(options)`,
  - OpenAI-compatible POST with Bearer header only when key is present, per-attempt
    `AbortController` timeout, one immediate retry for 429/5xx, non-retry for
    other 4xx/network/timeout/invalid responses, safe truncated error details,
    string or content-parts response parsing.
- `server/src/controllers/aiController.js`: `getAiHealth`.
- `server/src/routes/aiRoutes.js` + `server/src/app.js`: public
  `GET /api/ai/health` mounted at `/api/ai`, always returning
  `{ enabled, model, reachable }`.
- `server/.env.example`: documented the four optional AI variables with
  Gemini/Groq/OpenRouter/Ollama base URL examples and empty key placeholder.
- Tests: `tests/ai-provider.test.js` (15),
  `tests/ai-routes.test.js` (5), and
  `tests/ai-provider.integration.test.js` (1, real local HTTP stub provider).
- README status, TOC, AI provider runtime section, env setup note, layout, testing
  table, docs table, and roadmap updated.

### Deviations from the plan

- No functional deviations from the designed Contract.
- `buildChatCompletionsUrl` also treats a base URL already ending in
  `/chat/completions` as final, which is more tolerant than appending blindly and
  does not affect provider base URLs.
- The timeout is per attempt (20,000 ms each, as designed) and tests inject a
  short `timeoutMs` only for fast abort verification; production always uses the
  exported 20,000 ms constant.
- Live verification used a temporary local OpenAI-compatible stub HTTP server
  with a dummy key because no real cloud provider key was available in this
  environment. The real `fetch` path, retry, timeout abort, and provider header
  contract are covered by the local-HTTP integration test and live health check.
- The health endpoint is public, matching `/api/health`; it does not expose error
  details, API keys, or provider payloads.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Node tests, no DB | `node --test "tests/*.test.js"` | 416 passed, 20 skipped, 0 failed (436 total) |
| Node tests, local DB | `$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"; npm test` | 436/436 passed |
| UI tests | `npm run test:ui` | 288/288 passed (22 files) |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | 467.46 kB JS / 138.20 kB gzip |

Focused runs: `ai-provider` 15/15, `ai-routes` 5/5,
`ai-provider.integration` 1/1.

### Live verification

A temporary local stub OpenAI-compatible HTTP server plus the real Express app
(ephemeral ports, temporary env values, dummy key) exercised the health route:

```text
disabled: status=200 body={"enabled":false,"model":null,"reachable":false} providerCalls=0
enabled: status=200 body={"enabled":true,"model":"stub-model","reachable":true} providerCalls=1
  url=/v1/chat/completions authHeaderPresent=true model=stub-model messages=1
retry: status=200 body={"enabled":true,"model":"stub-model","reachable":true} providerCalls=2
unreachable: status=200 body={"enabled":true,"model":"stub-model","reachable":false} providerCalls=2
```

Both temporary servers were stopped and no env values, tokens, or keys were
printed or committed. Swapping providers requires only the four `AI_*` env
values.

### Remaining

- Real cloud provider verification (Gemini/Groq/OpenRouter key or a running
  Ollama instance) remains an operator check when credentials are available.
- Future AI features can build on `chatCompletion`; rate limiting/authentication
  for the public health route can be added later if needed.
