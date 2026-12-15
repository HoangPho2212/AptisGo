const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const SECRET = 'student-history-route-secret-at-least-32';
process.env.JWT_SECRET = SECRET;

const app = require('../server/src/app');
const Submission = require('../server/src/models/Submission');
const User = require('../server/src/models/User');
const { signAccessToken } = require('../server/src/utils/jwt');

const STUDENT_ID = '507f1f77bcf86cd7994391a0';
const OTHER_STUDENT_ID = '507f1f77bcf86cd7994391a1';
const LECTURER_ID = '507f1f77bcf86cd7994391a2';
const ADMIN_ID = '507f1f77bcf86cd7994391a3';
const TEST_ID = '507f1f77bcf86cd7994391a4';
const ESSAY_ID = '507f1f77bcf86cd7994391a5';
const SUBMISSION_ID = '507f1f77bcf86cd7994391a6';

const STORED_SUBMISSION = {
  _id: SUBMISSION_ID,
  status: 'completed',
  autoScore: 50,
  manualScore: 40,
  totalScore: 90,
  skillScores: { core: 50, reading: 0, listening: 0, writing: 40, speaking: null },
  student: STUDENT_ID,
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
      lecturerScore: 40,
      lecturerFeedback: 'Good structure.',
    },
  ],
  createdAt: '2026-12-15T09:00:00.000Z',
  updatedAt: '2026-12-15T09:30:00.000Z',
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

function getHistory(baseUrl, token, query = '') {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  return fetch(`${baseUrl}/api/submissions/student/history${query}`, { headers });
}

function stubFind(submissions) {
  const calls = { count: 0, filter: null, sort: null };
  const original = Submission.find;

  Submission.find = (filter) => {
    calls.count += 1;
    calls.filter = filter;

    return {
      sort(sort) {
        calls.sort = sort;
        return this;
      },
      populate() {
        return this;
      },
      async lean() {
        return submissions;
      },
    };
  };

  calls.restore = () => {
    Submission.find = original;
  };

  return calls;
}

function stubUser(user) {
  const calls = { count: 0, filter: null, select: null };
  const original = User.findById;

  User.findById = (filter) => {
    calls.count += 1;
    calls.filter = filter;

    return {
      select(select) {
        calls.select = select;
        return this;
      },
      async lean() {
        return user;
      },
    };
  };

  calls.restore = () => {
    User.findById = original;
  };

  return calls;
}

test('GET /api/submissions/student/history requires a bearer token', async () => {
  await withServer(async (baseUrl) => {
    const response = await getHistory(baseUrl);

    assert.equal(response.status, 401);
    assert.equal(response.headers.get('www-authenticate'), 'Bearer');
    assert.deepEqual(await response.json(), { error: 'Authentication required' });
  });
});

test('GET /api/submissions/student/history rejects lecturer and admin roles', async () => {
  const submissions = stubFind([]);
  const users = stubUser({ currentLevel: 'B2' });

  try {
    await withServer(async (baseUrl) => {
      for (const [role, id] of [
        ['lecturer', LECTURER_ID],
        ['admin', ADMIN_ID],
      ]) {
        const response = await getHistory(baseUrl, tokenFor(role, id));

        assert.equal(response.status, 403, `${role} must not read student history`);
        assert.deepEqual(await response.json(), { error: 'Forbidden' });
      }

      assert.equal(submissions.count, 0);
      assert.equal(users.count, 0);
    });
  } finally {
    submissions.restore();
    users.restore();
  }
});

test('GET /api/submissions/student/history serves the student own newest-first history', async () => {
  const submissions = stubFind([STORED_SUBMISSION]);
  const users = stubUser({ currentLevel: 'B2' });

  try {
    await withServer(async (baseUrl) => {
      const response = await getHistory(
        baseUrl,
        tokenFor('student', STUDENT_ID),
        `?student=${OTHER_STUDENT_ID}&email=other@example.edu`
      );
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.deepEqual(submissions.filter, { student: STUDENT_ID });
      assert.deepEqual(submissions.sort, { createdAt: -1, _id: -1 });
      assert.equal(users.filter, STUDENT_ID);
      assert.equal(users.select, 'currentLevel');
      assert.equal(body.count, 1);
      assert.equal(body.currentLevel, 'B2');
      assert.equal(body.submissions[0].id, SUBMISSION_ID);
      assert.equal(body.submissions[0].details[0].prompt, 'Write a notice.');
      assert.equal(body.submissions[0].details[0].lecturerFeedback, 'Good structure.');
      assert.equal(JSON.stringify(body).includes('submittedAnswer'), false);
    });
  } finally {
    submissions.restore();
    users.restore();
  }
});

test('GET /api/submissions/student/history returns an empty envelope', async () => {
  const submissions = stubFind([]);
  const users = stubUser({ currentLevel: 'UNTESTED' });

  try {
    await withServer(async (baseUrl) => {
      const response = await getHistory(baseUrl, tokenFor('student', STUDENT_ID));
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.deepEqual(body, { submissions: [], count: 0, currentLevel: 'UNTESTED' });
    });
  } finally {
    submissions.restore();
    users.restore();
  }
});
