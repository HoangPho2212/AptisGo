const test = require('node:test');
const assert = require('node:assert/strict');

const {
  AI_MAX_RETRIES,
  AI_TIMEOUT_MS,
  AiProviderError,
  buildChatCompletionsUrl,
  chatCompletion,
  checkAiHealth,
  resolveAiConfig,
} = require('../server/src/services/aiProvider');

const BASE_ENV = Object.freeze({
  AI_ENABLED: 'true',
  AI_BASE_URL: 'https://api.example.test/v1/',
  AI_API_KEY: 'test-key',
  AI_MODEL: 'test-model',
});

const MESSAGES = Object.freeze([{ role: 'user', content: 'Say hello.' }]);

function jsonResponse(body, { status = 200, statusText = '' } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function textResponse(text, { status = 400, statusText = '' } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: async () => JSON.parse(text),
    text: async () => text,
  };
}

function successResponse(content = 'OK') {
  return jsonResponse({ choices: [{ message: { content } }] });
}

function failingFetch() {
  const calls = [];

  return {
    calls,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      throw new Error('fetch should not have been called');
    },
  };
}

test('AI runtime constants pin the 20 second timeout and one retry', () => {
  assert.equal(AI_TIMEOUT_MS, 20000);
  assert.equal(AI_MAX_RETRIES, 1);
});

test('resolveAiConfig parses AI_ENABLED and trims the four env values', () => {
  assert.deepEqual(resolveAiConfig({}), {
    enabled: false,
    baseUrl: '',
    apiKey: '',
    model: '',
    timeoutMs: 20000,
  });

  for (const value of ['true', 'TRUE', '1', ' true ']) {
    assert.equal(resolveAiConfig({ AI_ENABLED: value }).enabled, true, `${value} enables`);
  }

  for (const value of ['false', 'FALSE', '0', '', 'yes', 'on', undefined]) {
    assert.equal(resolveAiConfig({ AI_ENABLED: value }).enabled, false, `${value} disables`);
  }

  assert.deepEqual(
    resolveAiConfig({
      AI_ENABLED: '1',
      AI_BASE_URL: '  https://api.example.test/v1/  ',
      AI_API_KEY: '  key  ',
      AI_MODEL: '  model-x  ',
    }),
    {
      enabled: true,
      baseUrl: 'https://api.example.test/v1/',
      apiKey: 'key',
      model: 'model-x',
      timeoutMs: 20000,
    }
  );
});

test('buildChatCompletionsUrl normalizes trailing slashes and full endpoints', () => {
  assert.equal(
    buildChatCompletionsUrl('https://api.example.test/v1'),
    'https://api.example.test/v1/chat/completions'
  );
  assert.equal(
    buildChatCompletionsUrl('https://api.example.test/v1///'),
    'https://api.example.test/v1/chat/completions'
  );
  assert.equal(
    buildChatCompletionsUrl('https://api.example.test/v1/chat/completions'),
    'https://api.example.test/v1/chat/completions'
  );
});

test('chatCompletion rejects disabled or incomplete configuration with readable errors', async () => {
  const fake = failingFetch();

  await assert.rejects(
    () => chatCompletion(MESSAGES, { env: { AI_ENABLED: 'false' }, fetchImpl: fake.fetchImpl }),
    (error) =>
      error instanceof AiProviderError &&
      error.code === 'AI_DISABLED' &&
      error.message === 'AI provider is disabled.'
  );

  await assert.rejects(
    () =>
      chatCompletion(MESSAGES, {
        env: { AI_ENABLED: 'true', AI_MODEL: 'test-model' },
        fetchImpl: fake.fetchImpl,
      }),
    (error) =>
      error instanceof AiProviderError &&
      error.code === 'AI_CONFIG' &&
      error.message === 'AI_BASE_URL is required when AI_ENABLED is true.'
  );

  await assert.rejects(
    () =>
      chatCompletion(MESSAGES, {
        env: { AI_ENABLED: 'true', AI_BASE_URL: 'https://api.example.test/v1' },
        fetchImpl: fake.fetchImpl,
      }),
    (error) =>
      error instanceof AiProviderError &&
      error.code === 'AI_CONFIG' &&
      error.message === 'AI_MODEL is required when AI_ENABLED is true.'
  );

  await assert.rejects(
    () =>
      chatCompletion(MESSAGES, {
        env: { ...BASE_ENV, AI_BASE_URL: 'ftp://api.example.test/v1' },
        fetchImpl: fake.fetchImpl,
      }),
    (error) =>
      error instanceof AiProviderError &&
      error.code === 'AI_CONFIG' &&
      error.message === 'AI_BASE_URL must be a valid http(s) URL.'
  );

  assert.equal(fake.calls.length, 0);
});

test('chatCompletion sends the OpenAI-compatible request and returns assistant content', async () => {
  let captured;

  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return successResponse('Hello there');
  };

  const content = await chatCompletion(MESSAGES, { env: BASE_ENV, fetchImpl });

  assert.equal(content, 'Hello there');
  assert.equal(captured.url, 'https://api.example.test/v1/chat/completions');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers['Content-Type'], 'application/json');
  assert.equal(captured.init.headers.Accept, 'application/json');
  assert.equal(captured.init.headers.Authorization, 'Bearer test-key');
  assert.ok(captured.init.signal, 'an AbortSignal is passed to fetch');
  assert.deepEqual(JSON.parse(captured.init.body), {
    model: 'test-model',
    messages: MESSAGES,
  });
});

test('chatCompletion works without an API key for local Ollama and optional generation parameters', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return successResponse('local');
  };
  const env = {
    AI_ENABLED: 'true',
    AI_BASE_URL: 'http://localhost:11434/v1',
    AI_API_KEY: '',
    AI_MODEL: 'llama3.1',
  };

  const content = await chatCompletion(MESSAGES, {
    env,
    fetchImpl,
    maxTokens: 12,
    temperature: 0.2,
  });

  assert.equal(content, 'local');
  assert.equal(captured.url, 'http://localhost:11434/v1/chat/completions');
  assert.equal('Authorization' in captured.init.headers, false);
  assert.deepEqual(JSON.parse(captured.init.body), {
    model: 'llama3.1',
    messages: MESSAGES,
    max_tokens: 12,
    temperature: 0.2,
  });
});

test('chatCompletion joins array content parts and accepts empty string content', async () => {
  const partsFetch = async () =>
    jsonResponse({
      choices: [
        {
          message: {
            content: [{ type: 'text', text: 'Hel' }, { type: 'text', text: 'lo' }, '!'],
          },
        },
      ],
    });

  assert.equal(await chatCompletion(MESSAGES, { env: BASE_ENV, fetchImpl: partsFetch }), 'Hello!');

  const emptyFetch = async () => successResponse('');
  assert.equal(await chatCompletion(MESSAGES, { env: BASE_ENV, fetchImpl: emptyFetch }), '');
});

test('chatCompletion validates messages before sending a request', async () => {
  const fake = failingFetch();

  for (const messages of [
    undefined,
    [],
    'hello',
    [{ role: 'user', content: '' }],
    [{ role: 'user', content: '   ' }],
    [{ role: 'tool', content: 'hi' }],
    [{ role: 'user', content: 42 }],
    [{ content: 'hi' }],
  ]) {
    await assert.rejects(
      () => chatCompletion(messages, { env: BASE_ENV, fetchImpl: fake.fetchImpl }),
      (error) => error instanceof AiProviderError && error.code === 'AI_INVALID_REQUEST',
      String(JSON.stringify(messages))
    );
  }

  assert.equal(fake.calls.length, 0);
});

test('chatCompletion retries once on 500 and 429 when the retry succeeds', async () => {
  for (const firstStatus of [500, 503, 429]) {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;

      if (calls === 1) {
        return jsonResponse({ error: { message: 'temporary' } }, { status: firstStatus });
      }

      return successResponse('recovered');
    };

    const content = await chatCompletion(MESSAGES, { env: BASE_ENV, fetchImpl });

    assert.equal(content, 'recovered', `status ${firstStatus} must retry`);
    assert.equal(calls, 2);
  }
});

test('chatCompletion stops after one retry on repeated 429/5xx and exposes readable errors', async () => {
  for (const [status, code, messagePattern] of [
    [500, 'AI_UNAVAILABLE', /AI provider is unavailable \(HTTP 500\)/],
    [503, 'AI_UNAVAILABLE', /AI provider is unavailable \(HTTP 503\)/],
    [429, 'AI_RATE_LIMITED', /AI provider rate limited the request \(HTTP 429\)/],
  ]) {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return jsonResponse({ error: { message: 'provider says busy' } }, { status });
    };

    await assert.rejects(
      () => chatCompletion(MESSAGES, { env: BASE_ENV, fetchImpl }),
      (error) =>
        error instanceof AiProviderError &&
        error.code === code &&
        error.status === status &&
        error.retryable === true &&
        error.attempts === 2 &&
        messagePattern.test(error.message)
    );

    assert.equal(calls, 2, `status ${status} must stop after one retry`);
  }
});

test('chatCompletion does not retry 4xx, auth failures, network errors, or invalid responses', async () => {
  for (const [status, code, messagePattern] of [
    [400, 'AI_REQUEST_REJECTED', /AI provider rejected the request \(HTTP 400\): invalid model/],
    [404, 'AI_REQUEST_REJECTED', /AI provider rejected the request \(HTTP 404\)/],
    [401, 'AI_AUTH', /AI provider rejected the credentials \(HTTP 401\)/],
    [403, 'AI_AUTH', /AI provider rejected the credentials \(HTTP 403\)/],
  ]) {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return jsonResponse(
        { error: { message: status === 400 ? 'invalid model' : 'API key not valid' } },
        { status }
      );
    };

    await assert.rejects(
      () => chatCompletion(MESSAGES, { env: BASE_ENV, fetchImpl }),
      (error) => {
        assert.ok(error instanceof AiProviderError);
        assert.equal(error.code, code);
        assert.equal(error.status, status);
        assert.equal(error.retryable, false);
        assert.equal(error.attempts, 1);
        assert.match(error.message, messagePattern);

        if (status === 401 || status === 403) {
          assert.equal(
            error.message.includes('API key not valid'),
            false,
            'auth errors omit detail'
          );
        }

        return true;
      }
    );

    assert.equal(calls, 1, `status ${status} must not retry`);
  }

  let networkCalls = 0;
  const networkFetch = async () => {
    networkCalls += 1;
    throw new Error('socket hang up');
  };

  await assert.rejects(
    () => chatCompletion(MESSAGES, { env: BASE_ENV, fetchImpl: networkFetch }),
    (error) =>
      error instanceof AiProviderError &&
      error.code === 'AI_NETWORK' &&
      error.retryable === false &&
      error.attempts === 1 &&
      /AI provider request failed: socket hang up/.test(error.message)
  );
  assert.equal(networkCalls, 1);

  let invalidCalls = 0;
  const invalidFetch = async () => {
    invalidCalls += 1;
    return {
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('bad json');
      },
      text: async () => 'not json',
    };
  };

  await assert.rejects(
    () => chatCompletion(MESSAGES, { env: BASE_ENV, fetchImpl: invalidFetch }),
    (error) =>
      error instanceof AiProviderError &&
      error.code === 'AI_INVALID_RESPONSE' &&
      error.retryable === false &&
      error.attempts === 1 &&
      error.message === 'AI provider returned an invalid response.'
  );
  assert.equal(invalidCalls, 1);

  const missingChoices = async () => jsonResponse({ choices: [] });

  await assert.rejects(
    () => chatCompletion(MESSAGES, { env: BASE_ENV, fetchImpl: missingChoices }),
    (error) =>
      error instanceof AiProviderError &&
      error.code === 'AI_INVALID_RESPONSE' &&
      error.message === 'AI provider returned an invalid response.'
  );
});

test('chatCompletion extracts plain-text provider error detail safely', async () => {
  const fetchImpl = async () =>
    textResponse('  invalid   request\nbody from provider  ', { status: 422 });

  await assert.rejects(
    () => chatCompletion(MESSAGES, { env: BASE_ENV, fetchImpl }),
    (error) =>
      error instanceof AiProviderError &&
      error.code === 'AI_REQUEST_REJECTED' &&
      error.status === 422 &&
      error.message ===
        'AI provider rejected the request (HTTP 422): invalid request body from provider'
  );
});

test('chatCompletion aborts a hanging request and reports a readable timeout', async () => {
  let calls = 0;
  const fetchImpl = (url, init) => {
    calls += 1;

    return new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
      });
    });
  };

  await assert.rejects(
    () => chatCompletion(MESSAGES, { env: BASE_ENV, fetchImpl, timeoutMs: 20 }),
    (error) =>
      error instanceof AiProviderError &&
      error.code === 'AI_TIMEOUT' &&
      error.retryable === false &&
      error.attempts === 1 &&
      error.message === 'AI provider request timed out after 20 ms.'
  );
  assert.equal(calls, 1, 'timeouts are not retried');
});

test('checkAiHealth skips the network when disabled and returns the configured model', async () => {
  const fake = failingFetch();

  assert.deepEqual(
    await checkAiHealth({
      env: { AI_ENABLED: 'false', AI_MODEL: 'configured-model' },
      fetchImpl: fake.fetchImpl,
    }),
    { enabled: false, model: 'configured-model', reachable: false }
  );

  assert.deepEqual(await checkAiHealth({ env: { AI_ENABLED: '0' }, fetchImpl: fake.fetchImpl }), {
    enabled: false,
    model: null,
    reachable: false,
  });
  assert.equal(fake.calls.length, 0);
});

test('checkAiHealth makes a minimal real call and reports reachable or unreachable', async () => {
  let captured;
  const healthyFetch = async (url, init) => {
    captured = { url, init };
    return successResponse('OK');
  };

  assert.deepEqual(await checkAiHealth({ env: BASE_ENV, fetchImpl: healthyFetch }), {
    enabled: true,
    model: 'test-model',
    reachable: true,
  });
  assert.equal(captured.url, 'https://api.example.test/v1/chat/completions');

  const body = JSON.parse(captured.init.body);

  assert.equal(body.model, 'test-model');
  assert.equal(Array.isArray(body.messages), true);
  assert.equal(body.messages.length, 1);
  assert.equal(body.messages[0].role, 'user');
  assert.equal(typeof body.messages[0].content, 'string');
  assert.ok(body.messages[0].content.length > 0);

  let calls = 0;
  const unhealthyFetch = async () => {
    calls += 1;
    return jsonResponse({ error: { message: 'down' } }, { status: 503 });
  };

  assert.deepEqual(await checkAiHealth({ env: BASE_ENV, fetchImpl: unhealthyFetch }), {
    enabled: true,
    model: 'test-model',
    reachable: false,
  });
  assert.equal(calls, 2, 'health uses the one-retry policy');

  const brokenConfig = failingFetch();

  assert.deepEqual(
    await checkAiHealth({
      env: { AI_ENABLED: 'true', AI_MODEL: 'only-model' },
      fetchImpl: brokenConfig.fetchImpl,
    }),
    { enabled: true, model: 'only-model', reachable: false }
  );
  assert.equal(brokenConfig.calls.length, 0);
});
