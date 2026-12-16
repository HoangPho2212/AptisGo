const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');

const {
  AiProviderError,
  chatCompletion,
  checkAiHealth,
} = require('../server/src/services/aiProvider');

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

test('AI provider integration: real fetch round-trip, retry, health, and timeout abort', async (t) => {
  let mode = 'success';
  let requests = [];
  let delayTimer;

  const server = http.createServer((request, response) => {
    let raw = '';
    const chunks = [];

    request.on('data', (chunk) => {
      raw += chunk;
      chunks.push(chunk);
    });
    request.on('end', () => {
      requests.push({
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: raw ? JSON.parse(raw) : null,
      });

      if (mode === 'success') {
        sendJson(response, 200, { choices: [{ message: { content: 'OK' } }] });
        return;
      }

      if (mode === 'retry') {
        if (requests.length === 1) {
          sendJson(response, 500, { error: { message: 'try again' } });
        } else {
          sendJson(response, 200, { choices: [{ message: { content: 'RECOVERED' } }] });
        }
        return;
      }

      if (mode === 'timeout') {
        delayTimer = setTimeout(() => {
          try {
            sendJson(response, 200, { choices: [{ message: { content: 'LATE' } }] });
          } catch {
            // The client already aborted; the socket may be closed.
          }
        }, 250);
      }
    });
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(async () => {
    clearTimeout(delayTimer);
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });

  const { port } = server.address();
  const env = {
    AI_ENABLED: 'true',
    AI_BASE_URL: `http://127.0.0.1:${port}/v1`,
    AI_API_KEY: 'integration-key',
    AI_MODEL: 'local-test-model',
  };
  const messages = [{ role: 'user', content: 'Say OK.' }];

  const content = await chatCompletion(messages, { env });

  assert.equal(content, 'OK');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].url, '/v1/chat/completions');
  assert.equal(requests[0].headers.authorization, 'Bearer integration-key');
  assert.equal(requests[0].headers['content-type'], 'application/json');
  assert.deepEqual(requests[0].body, { model: 'local-test-model', messages });

  requests = [];
  mode = 'retry';
  assert.equal(await chatCompletion(messages, { env }), 'RECOVERED');
  assert.equal(requests.length, 2);

  requests = [];
  mode = 'success';
  assert.deepEqual(await checkAiHealth({ env }), {
    enabled: true,
    model: 'local-test-model',
    reachable: true,
  });
  assert.equal(requests.length, 1);

  requests = [];
  mode = 'timeout';

  await assert.rejects(
    () => chatCompletion(messages, { env, timeoutMs: 50 }),
    (error) =>
      error instanceof AiProviderError &&
      error.code === 'AI_TIMEOUT' &&
      error.attempts === 1 &&
      /timed out after 50 ms/.test(error.message)
  );
  assert.equal(requests.length, 1);

  requests = [];
  mode = 'success';
  const noKeyEnv = { ...env, AI_API_KEY: '' };
  assert.equal(await chatCompletion(messages, { env: noKeyEnv }), 'OK');
  assert.equal('authorization' in requests[0].headers, false);
});
