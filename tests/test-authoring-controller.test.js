const test = require('node:test');
const assert = require('node:assert/strict');

const Test = require('../server/src/models/Test');
const {
  ADMIN_TEST_SELECT,
  createTest,
  getAdminTest,
  serializeAdminQuestion,
  serializeAdminTest,
  updateTest,
} = require('../server/src/controllers/testController');

const TEST_ID = '507f1f77bcf86cd7994393a1';
const QUESTION_ID = '507f1f77bcf86cd7994393a2';
const NEW_QUESTION_ID = '507f1f77bcf86cd7994393a3';
const SET_ID = '507f1f77bcf86cd7994393a4';
const SENTENCE_ID = '507f1f77bcf86cd7994393a5';
const FIELD_ID = '507f1f77bcf86cd7994393a6';

function makeStoredQuestion(overrides = {}) {
  return {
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
    ...overrides,
  };
}

function makeSubmittedQuestion(overrides = {}) {
  const question = {
    skill: 'core',
    part: 1,
    questionType: 'mcq_single',
    prompt: 'Choose the correct option.',
    options: ['am', 'is', 'are'],
    correctAnswer: 'is',
    ...overrides,
  };

  return question;
}

function makeBody(overrides = {}) {
  return {
    title: 'Mock Exam C1 (draft)',
    description: 'Authored test.',
    type: 'mock',
    targetCefr: 'C1',
    skillModules: ['core', 'reading'],
    durationMinutes: 90,
    isPublished: false,
    questions: [makeSubmittedQuestion()],
    ...overrides,
  };
}

function makeStoredTest(overrides = {}) {
  return {
    _id: TEST_ID,
    title: 'Mock Exam C1 (draft)',
    description: 'Authored test.',
    type: 'mock',
    targetCefr: 'C1',
    skillModules: ['core', 'reading'],
    durationMinutes: 90,
    isPublished: false,
    questions: [makeStoredQuestion()],
    createdAt: '2026-12-16T09:00:00.000Z',
    updatedAt: '2026-12-16T09:00:00.000Z',
    __v: 0,
    ...overrides,
  };
}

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

function stubCreate(result) {
  const calls = { count: 0, payload: null };

  Test.create = async (payload) => {
    calls.count += 1;
    calls.payload = payload;
    return result;
  };

  return calls;
}

function stubFindByIdAndUpdate(result) {
  const calls = { count: 0, filter: null, update: null, options: null, select: null, lean: 0 };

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
        calls.lean += 1;
        return result;
      },
    };
  };

  return calls;
}

function stubFindById(result) {
  const calls = { count: 0, filter: null, select: null, lean: 0 };

  Test.findById = (filter) => {
    calls.count += 1;
    calls.filter = filter;

    return {
      select(select) {
        calls.select = select;
        return this;
      },
      async lean() {
        calls.lean += 1;
        return result;
      },
    };
  };

  return calls;
}

async function withStubs(run) {
  const originals = {
    create: Test.create,
    update: Test.findByIdAndUpdate,
    find: Test.findById,
  };

  try {
    return await run();
  } finally {
    Test.create = originals.create;
    Test.findByIdAndUpdate = originals.update;
    Test.findById = originals.find;
  }
}

test('createTest rejects an invalid body before touching the database', async () => {
  await withStubs(async () => {
    const created = stubCreate(makeStoredTest());
    const response = createResponse();

    await createTest(
      {
        body: makeBody({
          questions: [makeSubmittedQuestion({ prompt: '' })],
        }),
      },
      response
    );

    assert.equal(response.statusCode, 400);
    assert.equal(response.body.error, 'Validation failed');
    assert.ok(
      response.body.details.some((detail) => detail.includes('questions[0].prompt is required'))
    );
    assert.equal(created.count, 0);
  });
});

test('createTest writes the normalized allowlisted document and returns admin answers', async () => {
  await withStubs(async () => {
    const stored = makeStoredTest({
      title: 'Mock Exam C1',
      description: null,
      targetCefr: 'B2',
      skillModules: ['core'],
      isPublished: true,
      questions: [
        makeStoredQuestion({ _id: QUESTION_ID }),
        makeStoredQuestion({
          _id: NEW_QUESTION_ID,
          skill: 'reading',
          part: 2,
          questionType: 'dropdown_match',
          prompt: 'Match the places.',
          options: [],
          correctAnswer: null,
          dropdownSets: [
            {
              _id: SET_ID,
              prompt: 'Borrow books',
              options: ['Library', 'Airport'],
              correctAnswer: 'Library',
            },
          ],
        }),
      ],
    });
    const created = stubCreate(stored);
    const response = createResponse();

    await createTest(
      {
        body: {
          title: '  Mock Exam C1  ',
          description: '   ',
          type: 'mock',
          durationMinutes: 60,
          id: 'client-owned',
          __v: 9,
          questions: [
            {
              id: QUESTION_ID,
              ...makeSubmittedQuestion(),
              __v: 4,
              unknown: 'ignored',
            },
            {
              skill: 'reading',
              part: 2,
              questionType: 'dropdown_match',
              prompt: 'Match the places.',
              dropdownSets: [
                {
                  prompt: 'Borrow books',
                  options: ['Library', 'Airport'],
                  correctAnswer: 'Library',
                },
              ],
            },
          ],
        },
      },
      response
    );

    assert.equal(response.statusCode, 201);
    assert.equal(created.count, 1);
    assert.equal(created.payload.title, 'Mock Exam C1');
    assert.equal(created.payload.description, null);
    assert.equal(created.payload.type, 'mock');
    assert.equal(created.payload.targetCefr, 'B2');
    assert.deepEqual(created.payload.skillModules, []);
    assert.equal(created.payload.durationMinutes, 60);
    assert.equal(created.payload.isPublished, true);
    assert.equal(created.payload.id, undefined);
    assert.equal(created.payload.__v, undefined);
    assert.equal(created.payload.questions[0]._id, QUESTION_ID);
    assert.equal(created.payload.questions[0].id, undefined);
    assert.equal(created.payload.questions[0].__v, undefined);
    assert.equal(created.payload.questions[0].unknown, undefined);
    assert.equal(created.payload.questions[0].correctAnswer, 'is');
    assert.equal(created.payload.questions[1]._id, undefined);
    assert.equal(created.payload.questions[1].dropdownSets[0].correctAnswer, 'Library');

    assert.equal(response.body.id, TEST_ID);
    assert.equal(response.body.questionCount, 2);
    assert.equal(response.body.questions[0].id, QUESTION_ID);
    assert.equal(response.body.questions[0].correctAnswer, 'is');
    assert.equal(response.body.questions[1].dropdownSets[0].id, SET_ID);
    assert.equal(response.body.questions[1].dropdownSets[0].correctAnswer, 'Library');
    assert.equal(response.body.createdAt, '2026-12-16T09:00:00.000Z');
    assert.equal('__v' in response.body, false);
  });
});

test('updateTest rejects a malformed id before body or database access', async () => {
  await withStubs(async () => {
    const updated = stubFindByIdAndUpdate(makeStoredTest());
    const response = createResponse();

    await updateTest({ params: { id: 'abc' }, body: { invalid: true } }, response);

    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.body, { error: 'Invalid identifier' });
    assert.equal(updated.count, 0);
  });
});

test('updateTest rejects an invalid body before the database write', async () => {
  await withStubs(async () => {
    const updated = stubFindByIdAndUpdate(makeStoredTest());
    const response = createResponse();

    await updateTest(
      {
        params: { id: TEST_ID },
        body: makeBody({ questions: [makeSubmittedQuestion({ prompt: undefined })] }),
      },
      response
    );

    assert.equal(response.statusCode, 400);
    assert.equal(response.body.error, 'Validation failed');
    assert.ok(response.body.details.some((detail) => detail.includes('prompt is required')));
    assert.equal(updated.count, 0);
  });
});

test('updateTest returns 404 for an unknown test', async () => {
  await withStubs(async () => {
    const updated = stubFindByIdAndUpdate(null);
    const response = createResponse();

    await updateTest({ params: { id: TEST_ID }, body: makeBody() }, response);

    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.body, { error: 'Test not found' });
    assert.equal(updated.count, 1);
  });
});

test('updateTest replaces the test, preserves supplied question ids, and returns answers', async () => {
  await withStubs(async () => {
    const stored = makeStoredTest({
      title: 'Updated title',
      targetCefr: 'B1',
      skillModules: ['core', 'speaking'],
      durationMinutes: 45,
      isPublished: true,
      updatedAt: '2026-12-16T10:00:00.000Z',
      questions: [
        makeStoredQuestion({
          _id: QUESTION_ID,
          prompt: 'Edited prompt.',
          correctAnswer: 'are',
        }),
        makeStoredQuestion({
          _id: NEW_QUESTION_ID,
          skill: 'speaking',
          part: 1,
          questionType: 'audio_record',
          prompt: 'Speak about your day.',
          options: [],
          correctAnswer: null,
          recordTimeSeconds: 30,
        }),
      ],
    });
    const updated = stubFindByIdAndUpdate(stored);
    const response = createResponse();

    await updateTest(
      {
        params: { id: TEST_ID },
        body: {
          title: 'Updated title',
          description: 'Updated description.',
          type: 'mock',
          targetCefr: 'B1',
          skillModules: ['core', 'speaking'],
          durationMinutes: 45,
          isPublished: true,
          questions: [
            {
              id: QUESTION_ID,
              ...makeSubmittedQuestion({
                prompt: 'Edited prompt.',
                options: ['was', 'were', 'are'],
                correctAnswer: 'are',
              }),
            },
            {
              skill: 'speaking',
              part: 1,
              questionType: 'audio_record',
              prompt: 'Speak about your day.',
              recordTimeSeconds: 30,
            },
          ],
        },
      },
      response
    );

    assert.equal(response.statusCode, 200);
    assert.equal(updated.count, 1);
    assert.equal(updated.filter, TEST_ID);
    assert.deepEqual(updated.options, { returnDocument: 'after', runValidators: true });
    assert.equal(updated.select, ADMIN_TEST_SELECT);
    assert.equal(updated.lean, 1);

    const set = updated.update.$set;

    assert.equal(set.title, 'Updated title');
    assert.equal(set.description, 'Updated description.');
    assert.equal(set.type, 'mock');
    assert.equal(set.targetCefr, 'B1');
    assert.deepEqual(set.skillModules, ['core', 'speaking']);
    assert.equal(set.durationMinutes, 45);
    assert.equal(set.isPublished, true);
    assert.equal(set.questions[0]._id, QUESTION_ID);
    assert.equal(set.questions[0].id, undefined);
    assert.equal(set.questions[0].correctAnswer, 'are');
    assert.equal(set.questions[1]._id, undefined);
    assert.equal(set.questions[1].correctAnswer, undefined);
    assert.equal(set.createdAt, undefined);
    assert.equal(set.updatedAt, undefined);

    assert.equal(response.body.title, 'Updated title');
    assert.equal(response.body.questionCount, 2);
    assert.equal(response.body.questions[0].id, QUESTION_ID);
    assert.equal(response.body.questions[0].correctAnswer, 'are');
    assert.equal(response.body.questions[1].recordTimeSeconds, 30);
    assert.equal(response.body.createdAt, '2026-12-16T09:00:00.000Z');
    assert.equal(response.body.updatedAt, '2026-12-16T10:00:00.000Z');
  });
});

test('getAdminTest validates the id, allows unpublished tests, and selects answer keys', async () => {
  await withStubs(async () => {
    const invalid = stubFindById(makeStoredTest());
    const invalidResponse = createResponse();

    await getAdminTest({ params: { id: 'abc' } }, invalidResponse);

    assert.equal(invalidResponse.statusCode, 400);
    assert.deepEqual(invalidResponse.body, { error: 'Invalid identifier' });
    assert.equal(invalid.count, 0);

    const missing = stubFindById(null);
    const missingResponse = createResponse();

    await getAdminTest({ params: { id: TEST_ID } }, missingResponse);

    assert.equal(missingResponse.statusCode, 404);
    assert.deepEqual(missingResponse.body, { error: 'Test not found' });
    assert.equal(missing.select, ADMIN_TEST_SELECT);

    const found = stubFindById(makeStoredTest({ isPublished: false }));
    const response = createResponse();

    await getAdminTest({ params: { id: TEST_ID } }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(found.filter, TEST_ID);
    assert.equal(found.select, ADMIN_TEST_SELECT);
    assert.equal(response.body.isPublished, false);
    assert.equal(response.body.questions[0].correctAnswer, 'is');
  });
});

test('serializeAdminQuestion keeps sentence and form-field ids with defaults', () => {
  const question = serializeAdminQuestion({
    _id: QUESTION_ID,
    skill: 'core',
    part: 2,
    questionType: 'sentence_order',
    prompt: 'Order these.',
    sentences: [{ _id: SENTENCE_ID, order: 1, text: 'First.' }],
    formFields: [{ _id: FIELD_ID, fieldId: 'name', label: 'Name' }],
  });

  assert.deepEqual(question.sentences, [
    { id: SENTENCE_ID, order: 1, text: 'First.', isFixed: false },
  ]);
  assert.deepEqual(question.formFields, [
    { id: FIELD_ID, fieldId: 'name', label: 'Name', minWords: 1, maxWords: 5 },
  ]);
});

test('serializeAdminQuestion and serializeAdminTest apply defaults for sparse documents', () => {
  const question = serializeAdminQuestion({ prompt: 'Sparse prompt.' });

  assert.deepEqual(question, {
    id: null,
    skill: undefined,
    part: undefined,
    questionType: undefined,
    prompt: 'Sparse prompt.',
    contextPassage: null,
    mediaUrl: null,
    prepTimeSeconds: 0,
    recordTimeSeconds: 45,
    minWords: null,
    maxWords: null,
    options: [],
    dropdownSets: [],
    sentences: [],
    formFields: [],
    correctAnswer: null,
  });

  const serialized = serializeAdminTest({
    _id: TEST_ID,
    title: 'Sparse test',
    type: 'practice',
    durationMinutes: 10,
    questions: [],
    createdAt: '2026-12-16T09:00:00.000Z',
  });

  assert.deepEqual(serialized, {
    id: TEST_ID,
    title: 'Sparse test',
    description: null,
    type: 'practice',
    targetCefr: 'B2',
    skillModules: [],
    durationMinutes: 10,
    isPublished: false,
    questionCount: 0,
    questions: [],
    createdAt: '2026-12-16T09:00:00.000Z',
    updatedAt: '2026-12-16T09:00:00.000Z',
  });
});
