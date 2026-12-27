const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const SECRET = 'question-generator-route-secret-at-least-32';
process.env.JWT_SECRET = SECRET;

const app = require('../server/src/app');
const { signAccessToken } = require('../server/src/utils/jwt');

const REAL_FETCH = globalThis.fetch;
const AI_KEYS = ['AI_ENABLED', 'AI_BASE_URL', 'AI_API_KEY', 'AI_MODEL'];
const STUDENT_ID = '507f1f77bcf86cd799439b0a';
const LECTURER_ID = '507f1f77bcf86cd799439b0b';
const ADMIN_ID = '507f1f77bcf86cd799439b0c';

const VALID_REQUEST = {
  skill: 'core',
  part: 1,
  questionType: 'mcq_single',
  cefr: 'B2',
  topic: 'second conditional',
  count: 2,
};

const VALID_QUESTION_ONE = {
  skill: 'core',
  part: 1,
  questionType: 'mcq_single',
  prompt: 'Choose the correct option: If I ___ more time, I would travel.',
  contextPassage: null,
  options: ['had', 'have', 'will have'],
  correctAnswer: 0,
};

const VALID_QUESTION_TWO = {
  ...VALID_QUESTION_ONE,
  prompt: 'Choose the correct option: If she ___ earlier, she would catch the bus.',
  options: ['left', 'leaves', 'will leave'],
  correctAnswer: 0,
};

const INVALID_QUESTION = {
  ...VALID_QUESTION_ONE,
  prompt: 'Invalid index question.',
  correctAnswer: 9,
};

const ENABLED_ENV = {
  AI_ENABLED: 'true',
  AI_BASE_URL: 'http://provider.example.test/v1',
  AI_API_KEY: 'generator-route-key',
  AI_MODEL: 'generator-route-model',
};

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

function tokenFor(role, id) {
  return signAccessToken({ _id: id, role }, { secret: SECRET });
}

function postQuestions(baseUrl, { token, body }) {
  const headers = { 'Content-Type': 'application/json' };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return REAL_FETCH(`${baseUrl}/api/ai/questions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

function providerReply(content) {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => ({ choices: [{ message: { content } }] }),
    text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
  };
}

function providerError(status, message) {
  return {
    ok: false,
    status,
    statusText: String(status),
    json: async () => ({ error: { message } }),
    text: async () => JSON.stringify({ error: { message } }),
  };
}

async function withProviderEnv(envValues, fetchImpl, run) {
  const savedEnv = {};
  const savedFetch = globalThis.fetch;

  for (const key of AI_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }

  for (const [key, value] of Object.entries(envValues)) {
    if (value !== undefined) {
      process.env[key] = value;
    }
  }

  if (fetchImpl) {
    globalThis.fetch = fetchImpl;
  }

  try {
    return await run();
  } finally {
    for (const key of AI_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }

    globalThis.fetch = savedFetch;
  }
}

test('POST /api/ai/questions is admin-only', async () => {
  await withProviderEnv(ENABLED_ENV, null, async () => {
    let calls = 0;

    globalThis.fetch = async () => {
      calls += 1;
      return providerReply('[]');
    };

    await withServer(async (baseUrl) => {
      const missing = await postQuestions(baseUrl, { body: VALID_REQUEST });

      assert.equal(missing.status, 401);

      for (const [role, id] of [
        ['student', STUDENT_ID],
        ['lecturer', LECTURER_ID],
      ]) {
        const response = await postQuestions(baseUrl, {
          token: tokenFor(role, id),
          body: VALID_REQUEST,
        });

        assert.equal(response.status, 403, `${role} must be rejected`);
        assert.deepEqual(await response.json(), { error: 'Forbidden' });
      }
    });

    assert.equal(calls, 0);
  });
});

test('POST /api/ai/questions validates the body before calling the provider', async () => {
  await withProviderEnv(ENABLED_ENV, null, async () => {
    let calls = 0;

    globalThis.fetch = async () => {
      calls += 1;
      return providerReply('[]');
    };

    await withServer(async (baseUrl) => {
      const response = await postQuestions(baseUrl, {
        token: tokenFor('admin', ADMIN_ID),
        body: { ...VALID_REQUEST, count: 11, topic: '   ' },
      });
      const body = await response.json();

      assert.equal(response.status, 400);
      assert.equal(body.error, 'Validation failed');
      assert.ok(body.details.some((detail) => detail.includes('count')));
      assert.ok(body.details.some((detail) => detail.includes('topic')));
    });

    assert.equal(calls, 0);
  });
});

test('POST /api/ai/questions returns valid generated questions and dropped count', async () => {
  const calls = [];

  await withProviderEnv(
    ENABLED_ENV,
    async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      return providerReply(JSON.stringify([VALID_QUESTION_ONE, VALID_QUESTION_TWO]));
    },
    async () => {
      await withServer(async (baseUrl) => {
        const response = await postQuestions(baseUrl, {
          token: tokenFor('admin', ADMIN_ID),
          body: VALID_REQUEST,
        });
        const body = await response.json();

        assert.equal(response.status, 200);
        assert.deepEqual(body, {
          questions: [VALID_QUESTION_ONE, VALID_QUESTION_TWO],
          dropped: 0,
        });
        assert.deepEqual(Object.keys(body).sort(), ['dropped', 'questions']);
      });
    }
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://provider.example.test/v1/chat/completions');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer generator-route-key');
  assert.equal(calls[0].body.model, 'generator-route-model');
  assert.equal(calls[0].body.messages.length, 2);
  assert.match(calls[0].body.messages[1].content, /second conditional/);
  assert.match(calls[0].body.messages[1].content, /"correctAnswer"/);
  assert.match(calls[0].body.messages[1].content, /"options"/);
  assert.match(calls[0].body.messages[1].content, /mcq_single/);
  assert.match(calls[0].body.messages[1].content, /B2/);
  assert.match(calls[0].body.messages[1].content, /0-based/i);
});

test('POST /api/ai/questions drops invalid items and retries once', async () => {
  let calls = 0;

  await withProviderEnv(
    ENABLED_ENV,
    async () => {
      calls += 1;

      return calls === 1
        ? providerReply(JSON.stringify([VALID_QUESTION_ONE, INVALID_QUESTION]))
        : providerReply(JSON.stringify([VALID_QUESTION_TWO]));
    },
    async () => {
      await withServer(async (baseUrl) => {
        const response = await postQuestions(baseUrl, {
          token: tokenFor('admin', ADMIN_ID),
          body: VALID_REQUEST,
        });
        const body = await response.json();

        assert.equal(response.status, 200);
        assert.deepEqual(body, {
          questions: [VALID_QUESTION_ONE, VALID_QUESTION_TWO],
          dropped: 1,
        });
      });
    }
  );

  assert.equal(calls, 2);
});

test('POST /api/ai/questions retries a malformed provider output once', async () => {
  let calls = 0;

  await withProviderEnv(
    ENABLED_ENV,
    async () => {
      calls += 1;

      return calls === 1
        ? providerReply('not valid json')
        : providerReply(JSON.stringify([VALID_QUESTION_ONE]));
    },
    async () => {
      await withServer(async (baseUrl) => {
        const response = await postQuestions(baseUrl, {
          token: tokenFor('admin', ADMIN_ID),
          body: { ...VALID_REQUEST, count: 1 },
        });
        const body = await response.json();

        assert.equal(response.status, 200);
        assert.deepEqual(body, { questions: [VALID_QUESTION_ONE], dropped: 1 });
      });
    }
  );

  assert.equal(calls, 2);
});

test('POST /api/ai/questions returns a readable 503 when the provider fails', async () => {
  let calls = 0;

  await withProviderEnv(
    ENABLED_ENV,
    async () => {
      calls += 1;
      return providerError(400, 'model does not exist');
    },
    async () => {
      await withServer(async (baseUrl) => {
        const response = await postQuestions(baseUrl, {
          token: tokenFor('admin', ADMIN_ID),
          body: VALID_REQUEST,
        });
        const body = await response.json();

        assert.equal(response.status, 503);
        assert.equal(body.error, 'AI provider is unavailable');
        assert.ok(Array.isArray(body.details));
        assert.ok(body.details.some((detail) => detail.includes('HTTP 400')));
        assert.equal(JSON.stringify(body).includes('generator-route-key'), false);
      });
    }
  );

  assert.equal(calls, 1);
});

test('POST /api/ai/questions returns a readable 503 when AI is disabled', async () => {
  let calls = 0;

  await withProviderEnv(
    { AI_ENABLED: 'false', AI_MODEL: 'configured-model' },
    async () => {
      calls += 1;
      return providerReply('[]');
    },
    async () => {
      await withServer(async (baseUrl) => {
        const response = await postQuestions(baseUrl, {
          token: tokenFor('admin', ADMIN_ID),
          body: VALID_REQUEST,
        });
        const body = await response.json();

        assert.equal(response.status, 503);
        assert.equal(body.error, 'AI provider is unavailable');
        assert.ok(body.details.some((detail) => detail.includes('disabled')));
      });
    }
  );

  assert.equal(calls, 0);
});
