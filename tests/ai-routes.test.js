const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const app = require('../server/src/app');

const REAL_FETCH = globalThis.fetch;
const AI_ENV_KEYS = ['AI_ENABLED', 'AI_BASE_URL', 'AI_API_KEY', 'AI_MODEL'];

async function withServer(run) {
  const server = app.listen(0, '127.0.0.1');

  try {
    await once(server, 'listening');
    const { port } = server.address();
    return await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

async function withAiEnv(values, run) {
  const saved = {};
  const originalFetch = globalThis.fetch;

  for (const key of AI_ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }

  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) {
      process.env[key] = value;
    }
  }

  try {
    return await run();
  } finally {
    for (const key of AI_ENV_KEYS) {
      if (saved[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }

    globalThis.fetch = originalFetch;
  }
}

async function getHealth(baseUrl) {
  const response = await REAL_FETCH(`${baseUrl}/api/ai/health`);

  return { status: response.status, body: await response.json() };
}

function jsonResponse(body, { status = 200 } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

test('GET /api/ai/health is public and reports disabled without calling a provider', async () => {
  await withAiEnv({}, async () => {
    let calls = 0;

    globalThis.fetch = async () => {
      calls += 1;
      throw new Error('provider must not be called while disabled');
    };

    await withServer(async (baseUrl) => {
      const response = await getHealth(baseUrl);

      assert.equal(response.status, 200);
      assert.deepEqual(response.body, { enabled: false, model: null, reachable: false });
      assert.deepEqual(Object.keys(response.body).sort(), ['enabled', 'model', 'reachable']);
      assert.equal(calls, 0);
    });
  });
});

test('GET /api/ai/health reports the configured model while disabled', async () => {
  await withAiEnv({ AI_ENABLED: 'false', AI_MODEL: ' offline-model ' }, async () => {
    await withServer(async (baseUrl) => {
      const response = await getHealth(baseUrl);

      assert.equal(response.status, 200);
      assert.deepEqual(response.body, {
        enabled: false,
        model: 'offline-model',
        reachable: false,
      });
    });
  });
});

test('GET /api/ai/health makes a minimal real call and reports reachability', async () => {
  const env = {
    AI_ENABLED: 'true',
    AI_BASE_URL: 'http://provider.example.test/v1/',
    AI_API_KEY: 'route-test-key',
    AI_MODEL: 'route-model',
  };

  await withAiEnv(env, async () => {
    let captured;

    globalThis.fetch = async (url, init) => {
      captured = { url, init };
      return jsonResponse({ choices: [{ message: { content: 'OK' } }] });
    };

    await withServer(async (baseUrl) => {
      const response = await getHealth(baseUrl);

      assert.equal(response.status, 200);
      assert.deepEqual(response.body, {
        enabled: true,
        model: 'route-model',
        reachable: true,
      });
      assert.deepEqual(Object.keys(response.body).sort(), ['enabled', 'model', 'reachable']);
      assert.equal(captured.url, 'http://provider.example.test/v1/chat/completions');
      assert.equal(captured.init.method, 'POST');
      assert.equal(captured.init.headers.Authorization, 'Bearer route-test-key');
      assert.equal(captured.init.headers['Content-Type'], 'application/json');

      const requestBody = JSON.parse(captured.init.body);

      assert.equal(requestBody.model, 'route-model');
      assert.equal(Array.isArray(requestBody.messages), true);
      assert.equal(requestBody.messages.length, 1);
      assert.equal(requestBody.messages[0].role, 'user');
    });
  });
});

test('GET /api/ai/health retries once and reports unreachable without exposing errors', async () => {
  const env = {
    AI_ENABLED: '1',
    AI_BASE_URL: 'http://provider.example.test/v1',
    AI_API_KEY: 'route-test-key',
    AI_MODEL: 'route-model',
  };

  await withAiEnv(env, async () => {
    let calls = 0;

    globalThis.fetch = async () => {
      calls += 1;
      return jsonResponse({ error: { message: 'upstream exploded' } }, { status: 503 });
    };

    await withServer(async (baseUrl) => {
      const response = await getHealth(baseUrl);

      assert.equal(response.status, 200);
      assert.deepEqual(response.body, {
        enabled: true,
        model: 'route-model',
        reachable: false,
      });
      assert.equal(JSON.stringify(response.body).includes('upstream'), false);
      assert.equal(calls, 2, 'health uses the one-retry policy');
    });
  });
});

test('GET /api/ai/health reports unreachable for incomplete enabled configuration', async () => {
  await withAiEnv({ AI_ENABLED: 'true', AI_MODEL: 'only-model' }, async () => {
    let calls = 0;

    globalThis.fetch = async () => {
      calls += 1;
      return jsonResponse({ choices: [{ message: { content: 'OK' } }] });
    };

    await withServer(async (baseUrl) => {
      const response = await getHealth(baseUrl);

      assert.equal(response.status, 200);
      assert.deepEqual(response.body, {
        enabled: true,
        model: 'only-model',
        reachable: false,
      });
      assert.equal(calls, 0);
    });
  });
});
