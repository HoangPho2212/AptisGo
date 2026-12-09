const test = require('node:test');
const assert = require('node:assert/strict');

const Test = require('../server/src/models/Test');
const {
  TEST_LIST_PROJECTION,
  TEST_LIST_SORT,
  listTests,
  serializeTestSummary,
} = require('../server/src/controllers/testController');

const PRACTICE_ID = '507f1f77bcf86cd7994390b1';
const MOCK_ID = '507f1f77bcf86cd7994390b2';
const DIAGNOSTIC_ID = '507f1f77bcf86cd7994390b3';

const STORED_TESTS = [
  {
    _id: PRACTICE_ID,
    title: 'Practice Booster B1 (demo)',
    description: 'Four objective items.',
    type: 'practice',
    targetCefr: 'B1',
    skillModules: ['core', 'reading'],
    durationMinutes: 20,
    isPublished: true,
    createdAt: new Date('2026-01-03T00:00:00.000Z'),
    updatedAt: new Date('2026-01-03T00:00:00.000Z'),
    __v: 0,
    questions: [{ _id: '507f1f77bcf86cd7994390b4' }, { _id: '507f1f77bcf86cd7994390b5' }],
  },
  {
    _id: MOCK_ID,
    title: 'Mock Exam B2 (demo)',
    description: 'Eight items covering every renderer.',
    type: 'mock',
    targetCefr: 'B2',
    skillModules: ['core', 'reading', 'listening', 'writing', 'speaking'],
    durationMinutes: 40,
    isPublished: true,
    createdAt: new Date('2026-01-02T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    __v: 0,
    questions: [{ _id: '507f1f77bcf86cd7994390b6' }],
  },
];

const DIAGNOSTIC_TEST = {
  _id: DIAGNOSTIC_ID,
  title: 'Placement Diagnostic (demo)',
  type: 'diagnostic',
  targetCefr: 'B2',
  skillModules: ['core', 'reading', 'listening', 'writing', 'speaking'],
  durationMinutes: 25,
  isPublished: true,
  questions: [{ _id: '507f1f77bcf86cd7994390b7' }],
};

function createResponse() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

/**
 * Replace `Test.find` with a chainable stub and record the query it received.
 *
 * @param {object[]} result
 */
function stubFind(result) {
  const calls = { filter: null, projection: null, sort: null, find: 0 };

  Test.find = (filter) => {
    calls.find += 1;
    calls.filter = filter;

    return {
      select(projection) {
        calls.projection = projection;
        return this;
      },
      sort(sort) {
        calls.sort = sort;
        return this;
      },
      async lean() {
        return result;
      },
    };
  };

  return calls;
}

async function withStub(result, run) {
  const originalFind = Test.find;

  try {
    return await run(stubFind(result));
  } finally {
    Test.find = originalFind;
  }
}

test('listTests rejects an unknown type before touching the database', async () => {
  await withStub([], async (calls) => {
    const response = createResponse();
    await listTests({ query: { type: 'essay' } }, response);

    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.body, {
      error: 'Validation failed',
      details: [
        'type must be one of: diagnostic, mock, practice (placement is an alias for diagnostic)',
      ],
    });
    assert.equal(calls.find, 0, 'invalid query values must never reach MongoDB');
  });
});

test('listTests rejects a repeated type parameter before touching the database', async () => {
  await withStub([], async (calls) => {
    const response = createResponse();
    await listTests({ query: { type: ['mock', 'practice'] } }, response);

    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.body, {
      error: 'Validation failed',
      details: ['type must be a single value'],
    });
    assert.equal(calls.find, 0);
  });
});

test('listTests lists every published test with a summary projection', async () => {
  await withStub(STORED_TESTS, async (calls) => {
    const response = createResponse();
    await listTests({ query: {} }, response);

    assert.deepEqual(calls.filter, { isPublished: true });
    assert.equal(calls.projection, TEST_LIST_PROJECTION);
    assert.deepEqual(calls.sort, TEST_LIST_SORT);
    assert.equal(calls.find, 1, 'one query must be enough');

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.count, 2);
    assert.deepEqual(
      response.body.tests.map((item) => item.id),
      [PRACTICE_ID, MOCK_ID]
    );
    assert.equal(response.body.tests[0].questionCount, 2);
    assert.equal(response.body.tests[1].questionCount, 1);
    assert.equal(response.body.tests[0].questions, undefined);
    assert.equal(response.body.tests[0].isPublished, undefined);
  });
});

test('listTests filters by the canonical type', async () => {
  await withStub([STORED_TESTS[1]], async (calls) => {
    const response = createResponse();
    await listTests({ query: { type: 'mock' } }, response);

    assert.deepEqual(calls.filter, { type: 'mock', isPublished: true });
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.count, 1);
    assert.equal(response.body.tests[0].type, 'mock');
  });
});

test('listTests maps the placement alias to diagnostic in the query', async () => {
  await withStub([DIAGNOSTIC_TEST], async (calls) => {
    const response = createResponse();
    await listTests({ query: { type: 'placement' } }, response);

    assert.deepEqual(calls.filter, { type: 'diagnostic', isPublished: true });
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.tests[0].type, 'diagnostic');
    assert.equal(response.body.tests[0].questionCount, 1);
  });
});

test('listTests answers an empty list when nothing matches', async () => {
  await withStub([], async () => {
    const response = createResponse();
    await listTests({ query: { type: 'practice' } }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { tests: [], count: 0 });
  });
});

test('listTests hides questions, answers, and internal fields at every depth', async () => {
  const withAnswerKeys = [
    {
      ...STORED_TESTS[1],
      questions: [
        {
          _id: '507f1f77bcf86cd7994390b8',
          prompt: 'Choose the correct option.',
          options: ['am', 'is', 'are'],
          correctAnswer: 'is',
          dropdownSets: [
            {
              _id: '507f1f77bcf86cd7994390b9',
              prompt: 'The library ___ at 6 p.m.',
              correctAnswer: 'closes',
            },
          ],
        },
      ],
    },
  ];

  await withStub(withAnswerKeys, async () => {
    const response = createResponse();
    await listTests({ query: {} }, response);

    const serialized = JSON.stringify(response.body);

    assert.equal(serialized.includes('correctAnswer'), false);
    assert.equal(serialized.includes('dropdownSets'), false);
    assert.equal(serialized.includes('"questions"'), false);
    assert.equal(serialized.includes('"isPublished"'), false);
    assert.equal(serialized.includes('"createdAt"'), false);
    assert.equal(serialized.includes('"updatedAt"'), false);
    assert.equal(serialized.includes('"__v"'), false);
    assert.equal(serialized.includes('"_id"'), false);
    assert.equal(response.body.tests[0].questionCount, 1);
  });
});

test('serializeTestSummary defaults missing optional fields without inventing data', () => {
  const summary = serializeTestSummary({
    _id: DIAGNOSTIC_ID,
    title: 'Placement Diagnostic (demo)',
    type: 'diagnostic',
    targetCefr: 'B2',
    durationMinutes: 25,
  });

  assert.deepEqual(summary, {
    id: DIAGNOSTIC_ID,
    title: 'Placement Diagnostic (demo)',
    description: null,
    type: 'diagnostic',
    targetCefr: 'B2',
    skillModules: [],
    durationMinutes: 25,
    questionCount: 0,
  });
});

test('test list constants pin the projection and deterministic order', () => {
  assert.match(TEST_LIST_PROJECTION, /questions\._id/);
  assert.equal(TEST_LIST_PROJECTION.includes('correctAnswer'), false);
  assert.deepEqual(TEST_LIST_SORT, { createdAt: -1, _id: -1 });
});
