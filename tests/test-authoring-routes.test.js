const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const SECRET = 'test-authoring-route-secret-at-least-32';
process.env.JWT_SECRET = SECRET;

const app = require('../server/src/app');
const Test = require('../server/src/models/Test');
const { signAccessToken } = require('../server/src/utils/jwt');

const STUDENT_ID = '507f1f77bcf86cd7994394a0';
const LECTURER_ID = '507f1f77bcf86cd7994394a1';
const ADMIN_ID = '507f1f77bcf86cd7994394a2';
const TEST_ID = '507f1f77bcf86cd7994394a3';
const QUESTION_ID = '507f1f77bcf86cd7994394a4';

const STORED_TEST = {
  _id: TEST_ID,
  title: 'Mock Exam C1 (draft)',
  description: 'Authored test.',
  type: 'mock',
  targetCefr: 'C1',
  skillModules: ['core'],
  durationMinutes: 60,
  isPublished: false,
  questions: [
    {
      _id: QUESTION_ID,
      skill: 'core',
      part: 1,
      questionType: 'mcq_single',
      prompt: 'Choose the correct option.',
      contextPassage: null,
      mediaUrl: null,
      prepTimeSeconds: 0,
      recordTimeSeconds: 45,
      minWords: null,
      maxWords: null,
      options: ['am', 'is', 'are'],
      dropdownSets: [],
      sentences: [],
      formFields: [],
      correctAnswer: 'is',
    },
  ],
  createdAt: '2026-12-16T09:00:00.000Z',
  updatedAt: '2026-12-16T09:00:00.000Z',
  __v: 0,
};

const VALID_BODY = {
  title: 'Mock Exam C1 (draft)',
  description: 'Authored test.',
  type: 'mock',
  targetCefr: 'C1',
  skillModules: ['core'],
  durationMinutes: 60,
  isPublished: false,
  questions: [
    {
      skill: 'core',
      part: 1,
      questionType: 'mcq_single',
      prompt: 'Choose the correct option.',
      options: ['am', 'is', 'are'],
      correctAnswer: 'is',
    },
  ],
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

function request(baseUrl, path, { method = 'GET', token, body } = {}) {
  const headers = {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function stubCreate(result) {
  const calls = { count: 0, payload: null };
  const original = Test.create;

  Test.create = async (payload) => {
    calls.count += 1;
    calls.payload = payload;
    return result;
  };

  calls.restore = () => {
    Test.create = original;
  };

  return calls;
}

function stubFindByIdAndUpdate(result) {
  const calls = { count: 0, filter: null, update: null, options: null, select: null };
  const original = Test.findByIdAndUpdate;

  Test.findByIdAndUpdate = (filter, update, options) => {
    calls.count += 1;
    calls.filter = filter;
    calls.update = update;
    calls.options = options;

    return {
      select(select) {
        calls.select = select;
        return this;
      },
      async lean() {
        return result;
      },
    };
  };

  calls.restore = () => {
    Test.findByIdAndUpdate = original;
  };

  return calls;
}

function stubFindById(result) {
  const calls = { count: 0, filter: null, select: null };
  const original = Test.findById;

  Test.findById = (filter) => {
    calls.count += 1;
    calls.filter = filter;

    return {
      select(select) {
        calls.select = select;
        return this;
      },
      async lean() {
        return result;
      },
    };
  };

  calls.restore = () => {
    Test.findById = original;
  };

  return calls;
}

test('POST /api/tests requires an admin bearer token', async () => {
  await withServer(async (baseUrl) => {
    const missing = await request(baseUrl, '/api/tests', {
      method: 'POST',
      body: VALID_BODY,
    });

    assert.equal(missing.status, 401);
    assert.equal(missing.headers.get('www-authenticate'), 'Bearer');
    assert.deepEqual(await missing.json(), { error: 'Authentication required' });

    for (const [role, id] of [
      ['student', STUDENT_ID],
      ['lecturer', LECTURER_ID],
    ]) {
      const response = await request(baseUrl, '/api/tests', {
        method: 'POST',
        token: tokenFor(role, id),
        body: VALID_BODY,
      });

      assert.equal(response.status, 403, `${role} must not create tests`);
      assert.deepEqual(await response.json(), { error: 'Forbidden' });
    }
  });
});

test('POST /api/tests rejects a question without prompt before touching MongoDB (TC10)', async () => {
  const created = stubCreate(STORED_TEST);

  try {
    await withServer(async (baseUrl) => {
      const body = {
        ...VALID_BODY,
        questions: [{ ...VALID_BODY.questions[0], prompt: '   ' }],
      };
      const response = await request(baseUrl, '/api/tests', {
        method: 'POST',
        token: tokenFor('admin', ADMIN_ID),
        body,
      });
      const payload = await response.json();

      assert.equal(response.status, 400);
      assert.equal(payload.error, 'Validation failed');
      assert.ok(
        payload.details.some((detail) => detail.includes('questions[0].prompt is required'))
      );
      assert.equal(created.count, 0);
    });
  } finally {
    created.restore();
  }
});

test('POST /api/tests creates a draft and returns the admin representation with answers', async () => {
  const created = stubCreate(STORED_TEST);

  try {
    await withServer(async (baseUrl) => {
      const response = await request(baseUrl, '/api/tests', {
        method: 'POST',
        token: tokenFor('admin', ADMIN_ID),
        body: VALID_BODY,
      });
      const payload = await response.json();

      assert.equal(response.status, 201);
      assert.equal(created.count, 1);
      assert.equal(created.payload.title, 'Mock Exam C1 (draft)');
      assert.equal(created.payload.isPublished, false);
      assert.equal(created.payload.questions[0].correctAnswer, 'is');
      assert.equal(payload.id, TEST_ID);
      assert.equal(payload.isPublished, false);
      assert.equal(payload.questionCount, 1);
      assert.equal(payload.questions[0].id, QUESTION_ID);
      assert.equal(payload.questions[0].correctAnswer, 'is');
      assert.equal('__v' in payload, false);
    });
  } finally {
    created.restore();
  }
});

test('PUT /api/tests/:id requires admin and rejects malformed ids or bodies', async () => {
  const update = stubFindByIdAndUpdate(STORED_TEST);

  try {
    await withServer(async (baseUrl) => {
      const missing = await request(baseUrl, `/api/tests/${TEST_ID}`, {
        method: 'PUT',
        body: VALID_BODY,
      });

      assert.equal(missing.status, 401);

      for (const [role, id] of [
        ['student', STUDENT_ID],
        ['lecturer', LECTURER_ID],
      ]) {
        const response = await request(baseUrl, `/api/tests/${TEST_ID}`, {
          method: 'PUT',
          token: tokenFor(role, id),
          body: VALID_BODY,
        });

        assert.equal(response.status, 403, `${role} must not update tests`);
      }

      const badId = await request(baseUrl, '/api/tests/not-an-id', {
        method: 'PUT',
        token: tokenFor('admin', ADMIN_ID),
        body: VALID_BODY,
      });

      assert.equal(badId.status, 400);
      assert.deepEqual(await badId.json(), { error: 'Invalid identifier' });

      const badBody = await request(baseUrl, `/api/tests/${TEST_ID}`, {
        method: 'PUT',
        token: tokenFor('admin', ADMIN_ID),
        body: { ...VALID_BODY, durationMinutes: 0 },
      });
      const badBodyPayload = await badBody.json();

      assert.equal(badBody.status, 400);
      assert.equal(badBodyPayload.error, 'Validation failed');
      assert.ok(badBodyPayload.details.some((detail) => detail.includes('durationMinutes')));
      assert.equal(update.count, 0);
    });
  } finally {
    update.restore();
  }
});

test('PUT /api/tests/:id returns 404 for unknown tests and 200 for admin updates', async () => {
  const missing = stubFindByIdAndUpdate(null);

  try {
    await withServer(async (baseUrl) => {
      const response = await request(baseUrl, `/api/tests/${TEST_ID}`, {
        method: 'PUT',
        token: tokenFor('admin', ADMIN_ID),
        body: VALID_BODY,
      });

      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), { error: 'Test not found' });
      assert.equal(missing.count, 1);
    });
  } finally {
    missing.restore();
  }

  const updatedStored = {
    ...STORED_TEST,
    title: 'Updated Exam',
    isPublished: true,
    updatedAt: '2026-12-16T10:00:00.000Z',
  };
  const updated = stubFindByIdAndUpdate(updatedStored);

  try {
    await withServer(async (baseUrl) => {
      const response = await request(baseUrl, `/api/tests/${TEST_ID}`, {
        method: 'PUT',
        token: tokenFor('admin', ADMIN_ID),
        body: {
          ...VALID_BODY,
          title: 'Updated Exam',
          isPublished: true,
          questions: [{ id: QUESTION_ID, ...VALID_BODY.questions[0] }],
        },
      });
      const payload = await response.json();

      assert.equal(response.status, 200);
      assert.equal(updated.count, 1);
      assert.equal(updated.filter, TEST_ID);
      assert.equal(updated.update.$set.questions[0]._id, QUESTION_ID);
      assert.equal(payload.title, 'Updated Exam');
      assert.equal(payload.isPublished, true);
      assert.equal(payload.questions[0].id, QUESTION_ID);
      assert.equal(payload.questions[0].correctAnswer, 'is');
      assert.equal(payload.updatedAt, '2026-12-16T10:00:00.000Z');
    });
  } finally {
    updated.restore();
  }
});

test('GET /api/tests/admin/:id is admin-only and returns unpublished tests with answers', async () => {
  const found = stubFindById(STORED_TEST);

  try {
    await withServer(async (baseUrl) => {
      const missing = await request(baseUrl, `/api/tests/admin/${TEST_ID}`);

      assert.equal(missing.status, 401);

      for (const [role, id] of [
        ['student', STUDENT_ID],
        ['lecturer', LECTURER_ID],
      ]) {
        const response = await request(baseUrl, `/api/tests/admin/${TEST_ID}`, {
          token: tokenFor(role, id),
        });

        assert.equal(response.status, 403, `${role} must not read admin tests`);
      }

      const invalid = await request(baseUrl, '/api/tests/admin/not-an-id', {
        token: tokenFor('admin', ADMIN_ID),
      });

      assert.equal(invalid.status, 400);
      assert.deepEqual(await invalid.json(), { error: 'Invalid identifier' });

      const response = await request(baseUrl, `/api/tests/admin/${TEST_ID}`, {
        token: tokenFor('admin', ADMIN_ID),
      });
      const payload = await response.json();

      assert.equal(response.status, 200);
      assert.equal(found.filter, TEST_ID);
      assert.match(found.select, /\+questions\.correctAnswer/);
      assert.match(found.select, /\+questions\.dropdownSets\.correctAnswer/);
      assert.equal(payload.isPublished, false);
      assert.equal(payload.questions[0].correctAnswer, 'is');
    });
  } finally {
    found.restore();
  }
});

test('GET /api/tests/admin/:id returns 404 for an unknown test', async () => {
  const missing = stubFindById(null);

  try {
    await withServer(async (baseUrl) => {
      const response = await request(baseUrl, `/api/tests/admin/${TEST_ID}`, {
        token: tokenFor('admin', ADMIN_ID),
      });

      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), { error: 'Test not found' });
    });
  } finally {
    missing.restore();
  }
});
