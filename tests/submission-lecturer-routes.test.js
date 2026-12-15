const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const SECRET = 'submission-lecturer-route-secret-at-least-32';
process.env.JWT_SECRET = SECRET;

const app = require('../server/src/app');
const Submission = require('../server/src/models/Submission');
const { signAccessToken } = require('../server/src/utils/jwt');

const STUDENT_ID = '507f1f77bcf86cd7994390e0';
const LECTURER_ID = '507f1f77bcf86cd7994390e1';
const ADMIN_ID = '507f1f77bcf86cd7994390e2';
const SUBMISSION_ID = '507f1f77bcf86cd7994390e3';
const TEST_ID = '507f1f77bcf86cd7994390e4';
const ESSAY_ID = '507f1f77bcf86cd7994390e5';

const PENDING_SUBMISSION = {
  _id: SUBMISSION_ID,
  status: 'pending_review',
  autoScore: 50,
  manualScore: null,
  totalScore: null,
  skillScores: { core: 50, reading: 0, listening: 0, writing: null, speaking: null },
  student: { _id: STUDENT_ID, name: 'Demo Student', email: 'student@aptisgo.demo' },
  test: {
    _id: TEST_ID,
    title: 'Mock Exam 1',
    type: 'mock',
    questions: [{ _id: ESSAY_ID, prompt: 'Write a notice.' }],
  },
  details: [
    {
      questionId: ESSAY_ID,
      skill: 'writing',
      part: 2,
      questionType: 'essay_text',
      submittedAnswer: 'A notice for the club.',
      mediaUrl: null,
      wordCount: 5,
      isCorrect: null,
      autoScore: 0,
      lecturerScore: null,
      lecturerFeedback: null,
    },
  ],
  createdAt: '2026-12-15T09:00:00.000Z',
  updatedAt: '2026-12-15T09:00:00.000Z',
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

function call(baseUrl, path, { method = 'GET', token, body } = {}) {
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

function stubFind(result) {
  const calls = { count: 0, filter: null };
  const original = Submission.find;

  Submission.find = (filter) => {
    calls.count += 1;
    calls.filter = filter;

    return {
      sort() {
        return this;
      },
      populate() {
        return this;
      },
      async lean() {
        return result;
      },
    };
  };

  calls.restore = () => {
    Submission.find = original;
  };

  return calls;
}

function stubFindById(result) {
  const calls = { count: 0 };
  const original = Submission.findById;

  Submission.findById = () => {
    calls.count += 1;

    return {
      populate() {
        return this;
      },
      async lean() {
        return result;
      },
    };
  };

  calls.restore = () => {
    Submission.findById = original;
  };

  return calls;
}

function stubFindOneAndUpdate(result) {
  const calls = { count: 0, filter: null, update: null };
  const original = Submission.findOneAndUpdate;

  Submission.findOneAndUpdate = (filter, update) => {
    calls.count += 1;
    calls.filter = filter;
    calls.update = update;

    return {
      populate() {
        return this;
      },
      async lean() {
        return result;
      },
    };
  };

  calls.restore = () => {
    Submission.findOneAndUpdate = original;
  };

  return calls;
}

test('GET /api/submissions/lecturer/pending requires a bearer token', async () => {
  await withServer(async (baseUrl) => {
    const response = await call(baseUrl, '/api/submissions/lecturer/pending');

    assert.equal(response.status, 401);
    assert.equal(response.headers.get('www-authenticate'), 'Bearer');
    assert.deepEqual(await response.json(), { error: 'Authentication required' });
  });
});

test('GET /api/submissions/lecturer/pending rejects a student token with 403', async () => {
  const calls = stubFind([]);

  try {
    await withServer(async (baseUrl) => {
      const response = await call(baseUrl, '/api/submissions/lecturer/pending', {
        token: tokenFor('student', STUDENT_ID),
      });

      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), { error: 'Forbidden' });
      assert.equal(calls.count, 0, 'a student must not reach the queue query');
    });
  } finally {
    calls.restore();
  }
});

test('GET /api/submissions/lecturer/pending serves lecturer and admin tokens', async () => {
  const calls = stubFind([PENDING_SUBMISSION]);

  try {
    await withServer(async (baseUrl) => {
      for (const [role, id] of [
        ['lecturer', LECTURER_ID],
        ['admin', ADMIN_ID],
      ]) {
        const response = await call(baseUrl, '/api/submissions/lecturer/pending', {
          token: tokenFor(role, id),
        });
        const body = await response.json();

        assert.equal(response.status, 200, `${role} must reach the queue`);
        assert.equal(body.count, 1);
        assert.equal(body.submissions[0].id, SUBMISSION_ID);
        assert.equal(body.submissions[0].details[0].prompt, 'Write a notice.');
      }

      assert.deepEqual(calls.filter, { status: 'pending_review' });
    });
  } finally {
    calls.restore();
  }
});

test('PATCH /api/submissions/:id/grade requires a bearer token', async () => {
  await withServer(async (baseUrl) => {
    const response = await call(baseUrl, `/api/submissions/${SUBMISSION_ID}/grade`, {
      method: 'PATCH',
      body: { grades: [] },
    });

    assert.equal(response.status, 401);
    assert.equal(response.headers.get('www-authenticate'), 'Bearer');
    assert.deepEqual(await response.json(), { error: 'Authentication required' });
  });
});

test('PATCH /api/submissions/:id/grade rejects a student token with 403', async () => {
  const calls = stubFindById(PENDING_SUBMISSION);

  try {
    await withServer(async (baseUrl) => {
      const response = await call(baseUrl, `/api/submissions/${SUBMISSION_ID}/grade`, {
        method: 'PATCH',
        token: tokenFor('student', STUDENT_ID),
        body: {
          grades: [{ questionId: ESSAY_ID, lecturerScore: 40, lecturerFeedback: 'Good.' }],
        },
      });

      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), { error: 'Forbidden' });
      assert.equal(calls.count, 0, 'a student must not reach the grade handler');
    });
  } finally {
    calls.restore();
  }
});

test('PATCH /api/submissions/:id/grade validates the id before the body or database', async () => {
  const calls = stubFindById(PENDING_SUBMISSION);

  try {
    await withServer(async (baseUrl) => {
      const response = await call(baseUrl, '/api/submissions/not-an-id/grade', {
        method: 'PATCH',
        token: tokenFor('admin', ADMIN_ID),
        body: { grades: [] },
      });

      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: 'Invalid identifier' });
      assert.equal(calls.count, 0);
    });
  } finally {
    calls.restore();
  }
});

test('PATCH /api/submissions/:id/grade validates the body before a database read', async () => {
  const calls = stubFindById(PENDING_SUBMISSION);

  try {
    await withServer(async (baseUrl) => {
      const response = await call(baseUrl, `/api/submissions/${SUBMISSION_ID}/grade`, {
        method: 'PATCH',
        token: tokenFor('lecturer', LECTURER_ID),
        body: { grades: [{ questionId: ESSAY_ID, lecturerScore: 51 }] },
      });
      const body = await response.json();

      assert.equal(response.status, 400);
      assert.equal(body.error, 'Validation failed');
      assert.ok(body.details.some((detail) => detail.includes('lecturerScore')));
      assert.equal(calls.count, 0);
    });
  } finally {
    calls.restore();
  }
});

test('PATCH /api/submissions/:id/grade returns 404 for an unknown submission', async () => {
  const reads = stubFindById(null);
  const update = stubFindOneAndUpdate(null);

  try {
    await withServer(async (baseUrl) => {
      const response = await call(baseUrl, `/api/submissions/${SUBMISSION_ID}/grade`, {
        method: 'PATCH',
        token: tokenFor('lecturer', LECTURER_ID),
        body: {
          grades: [{ questionId: ESSAY_ID, lecturerScore: 40, lecturerFeedback: 'Good.' }],
        },
      });

      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), { error: 'Submission not found' });
      assert.equal(reads.count, 1);
      assert.equal(update.count, 0);
    });
  } finally {
    reads.restore();
    update.restore();
  }
});

test('PATCH /api/submissions/:id/grade completes a pending submission over HTTP', async () => {
  const updated = {
    ...PENDING_SUBMISSION,
    status: 'completed',
    manualScore: 40,
    totalScore: 40,
    skillScores: { core: 50, reading: 0, listening: 0, writing: 40, speaking: null },
    details: [
      {
        ...PENDING_SUBMISSION.details[0],
        lecturerScore: 40,
        lecturerFeedback: 'Good.',
      },
    ],
    updatedAt: '2026-12-15T10:00:00.000Z',
  };
  const reads = stubFindById(PENDING_SUBMISSION);
  const update = stubFindOneAndUpdate(updated);

  try {
    await withServer(async (baseUrl) => {
      const response = await call(baseUrl, `/api/submissions/${SUBMISSION_ID}/grade`, {
        method: 'PATCH',
        token: tokenFor('lecturer', LECTURER_ID),
        body: {
          grades: [{ questionId: ESSAY_ID, lecturerScore: 40, lecturerFeedback: 'Good.' }],
        },
      });
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(reads.count, 1);
      assert.equal(update.count, 1);
      assert.deepEqual(update.filter, { _id: SUBMISSION_ID, status: 'pending_review' });
      assert.equal(body.status, 'completed');
      assert.equal(body.manualScore, 40);
      assert.equal(body.totalScore, 40);
      assert.equal(body.details[0].lecturerScore, 40);
      assert.equal(body.details[0].lecturerFeedback, 'Good.');
      assert.equal(body.cefr, null);
      assert.equal(body.currentLevel, null);
    });
  } finally {
    reads.restore();
    update.restore();
  }
});
