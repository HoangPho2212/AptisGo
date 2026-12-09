const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const SECRET = 'test-list-route-secret-at-least-32-characters';
process.env.JWT_SECRET = SECRET;

const app = require('../server/src/app');
const Test = require('../server/src/models/Test');
const { signAccessToken } = require('../server/src/utils/jwt');

const STUDENT_ID = '507f1f77bcf86cd7994390c1';
const LECTURER_ID = '507f1f77bcf86cd7994390c2';
const ADMIN_ID = '507f1f77bcf86cd7994390c3';
const MOCK_ID = '507f1f77bcf86cd7994390c4';
const PRACTICE_ID = '507f1f77bcf86cd7994390c5';

const STORED_LIST = [
  {
    _id: PRACTICE_ID,
    title: 'Practice Booster B1 (demo)',
    description: 'Four objective items.',
    type: 'practice',
    targetCefr: 'B1',
    skillModules: ['core', 'reading'],
    durationMinutes: 20,
    questions: [{ _id: '507f1f77bcf86cd7994390c6' }],
  },
  {
    _id: MOCK_ID,
    title: 'Mock Exam B2 (demo)',
    description: 'Eight items covering every renderer.',
    type: 'mock',
    targetCefr: 'B2',
    skillModules: ['core', 'reading', 'listening', 'writing', 'speaking'],
    durationMinutes: 40,
    questions: [{ _id: '507f1f77bcf86cd7994390c7' }, { _id: '507f1f77bcf86cd7994390c8' }],
  },
];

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

function stubFind(result) {
  const calls = { filter: null, find: 0 };
  const originalFind = Test.find;

  Test.find = (filter) => {
    calls.find += 1;
    calls.filter = filter;

    return {
      select() {
        return this;
      },
      sort() {
        return this;
      },
      async lean() {
        return result;
      },
    };
  };

  calls.restore = () => {
    Test.find = originalFind;
  };

  return calls;
}

test('GET /api/tests requires a bearer token', async () => {
  await withServer(async (baseUrl) => {
    for (const url of ['/api/tests', '/api/tests?type=mock']) {
      const response = await fetch(`${baseUrl}${url}`);

      assert.equal(response.status, 401);
      assert.equal(response.headers.get('www-authenticate'), 'Bearer');
      assert.deepEqual(await response.json(), { error: 'Authentication required' });
    }
  });
});

test('GET /api/tests rejects lecturer and admin roles', async () => {
  await withServer(async (baseUrl) => {
    for (const [role, id] of [
      ['lecturer', LECTURER_ID],
      ['admin', ADMIN_ID],
    ]) {
      const response = await fetch(`${baseUrl}/api/tests`, {
        headers: { Authorization: `Bearer ${tokenFor(role, id)}` },
      });

      assert.equal(response.status, 403, `${role} must not browse student tests`);
      assert.deepEqual(await response.json(), { error: 'Forbidden' });
    }
  });
});

test('GET /api/tests rejects an unknown type before any lookup', async () => {
  const calls = stubFind([]);

  try {
    await withServer(async (baseUrl) => {
      for (const url of ['/api/tests?type=essay', '/api/tests?type=', '/api/tests?type=Mock']) {
        const response = await fetch(`${baseUrl}${url}`, {
          headers: { Authorization: `Bearer ${tokenFor('student', STUDENT_ID)}` },
        });

        assert.equal(response.status, 400, `${url} must be rejected`);
        assert.deepEqual(await response.json(), {
          error: 'Validation failed',
          details: [
            'type must be one of: diagnostic, mock, practice (placement is an alias for diagnostic)',
          ],
        });
      }

      assert.equal(calls.find, 0, 'invalid queries must never reach MongoDB');
    });
  } finally {
    calls.restore();
  }
});

test('GET /api/tests serves the published list with the filter applied', async () => {
  const calls = stubFind([STORED_LIST[1]]);

  try {
    await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/tests?type=mock`, {
        headers: { Authorization: `Bearer ${tokenFor('student', STUDENT_ID)}` },
      });
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.deepEqual(calls.filter, { type: 'mock', isPublished: true });
      assert.equal(calls.find, 1);
      assert.equal(body.count, 1);
      assert.deepEqual(
        body.tests.map((item) => item.id),
        [MOCK_ID]
      );
      assert.deepEqual(Object.keys(body.tests[0]).sort(), [
        'description',
        'durationMinutes',
        'id',
        'questionCount',
        'skillModules',
        'targetCefr',
        'title',
        'type',
      ]);
      assert.equal(JSON.stringify(body).includes('correctAnswer'), false);
      assert.equal(JSON.stringify(body).includes('questions'), false);

      const trailing = await fetch(`${baseUrl}/api/tests/`, {
        headers: { Authorization: `Bearer ${tokenFor('student', STUDENT_ID)}` },
      });
      assert.equal(trailing.status, 200);
    });
  } finally {
    calls.restore();
  }
});

test('GET /api/tests/placement and /api/tests/:id keep their handlers', async () => {
  const originalFindOne = Test.findOne;

  Test.findOne = () => ({
    select() {
      return this;
    },
    sort() {
      return this;
    },
    async lean() {
      return null;
    },
  });

  try {
    await withServer(async (baseUrl) => {
      const placement = await fetch(`${baseUrl}/api/tests/placement`, {
        headers: { Authorization: `Bearer ${tokenFor('student', STUDENT_ID)}` },
      });

      assert.equal(placement.status, 404);
      assert.deepEqual(await placement.json(), { error: 'Placement test not found' });

      const detail = await fetch(`${baseUrl}/api/tests/abc`, {
        headers: { Authorization: `Bearer ${tokenFor('student', STUDENT_ID)}` },
      });

      assert.equal(detail.status, 400);
      assert.deepEqual(await detail.json(), { error: 'Invalid identifier' });
    });
  } finally {
    Test.findOne = originalFindOne;
  }
});
