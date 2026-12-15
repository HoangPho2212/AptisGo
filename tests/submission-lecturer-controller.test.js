const test = require('node:test');
const assert = require('node:assert/strict');

const Submission = require('../server/src/models/Submission');
const User = require('../server/src/models/User');
const {
  PENDING_QUEUE_SORT,
  gradeSubmission,
  listPendingSubmissions,
  serializeLecturerSubmission,
} = require('../server/src/controllers/submissionController');

const STUDENT_ID = '507f1f77bcf86cd7994390d0';
const TEST_ID = '507f1f77bcf86cd7994390d1';
const MCQ_ID = '507f1f77bcf86cd7994390d2';
const READING_ID = '507f1f77bcf86cd7994390d3';
const LISTENING_ID = '507f1f77bcf86cd7994390d4';
const ESSAY_ID = '507f1f77bcf86cd7994390d5';
const AUDIO_ID = '507f1f77bcf86cd7994390d6';
const SUBMISSION_ID = '507f1f77bcf86cd7994390d7';
const UNKNOWN_ID = '507f1f77bcf86cd7994390d9';

function makeDetail(overrides) {
  return {
    questionId: MCQ_ID,
    skill: 'core',
    part: 1,
    questionType: 'mcq_single',
    submittedAnswer: 1,
    mediaUrl: null,
    wordCount: 0,
    isCorrect: true,
    autoScore: 1,
    lecturerScore: null,
    lecturerFeedback: null,
    ...overrides,
  };
}

function makeSubmission(overrides = {}) {
  const details = overrides.details ?? [
    makeDetail({}),
    makeDetail({
      questionId: ESSAY_ID,
      skill: 'writing',
      part: 4,
      questionType: 'essay_text',
      submittedAnswer: 'Dear Sir, I am writing about evening classes.',
      wordCount: 8,
      isCorrect: null,
      autoScore: 0,
    }),
    makeDetail({
      questionId: AUDIO_ID,
      skill: 'speaking',
      part: 1,
      questionType: 'audio_record',
      submittedAnswer: null,
      mediaUrl: '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm',
      isCorrect: null,
      autoScore: 0,
    }),
  ];

  return {
    _id: SUBMISSION_ID,
    status: 'pending_review',
    autoScore: 125,
    manualScore: null,
    totalScore: null,
    skillScores: { core: 50, reading: 50, listening: 25, writing: null, speaking: null },
    student: { _id: STUDENT_ID, name: 'Demo Student', email: 'student@aptisgo.demo' },
    test: {
      _id: TEST_ID,
      title: 'Mock Exam B2 (demo)',
      type: 'mock',
      questions: [
        { _id: MCQ_ID, prompt: 'Choose the correct option.' },
        { _id: ESSAY_ID, prompt: 'Write an email to a language school.' },
        { _id: AUDIO_ID, prompt: 'Describe the picture and explain what the people are doing.' },
      ],
    },
    details,
    createdAt: '2026-12-15T09:00:00.000Z',
    updatedAt: '2026-12-15T09:00:00.000Z',
    __v: 0,
    ...overrides,
  };
}

function makeDiagnosticSubmission(overrides = {}) {
  return makeSubmission({
    autoScore: 140,
    skillScores: { core: 50, reading: 50, listening: 40, writing: null, speaking: null },
    details: [
      makeDetail({}),
      makeDetail({
        questionId: READING_ID,
        skill: 'reading',
        part: 1,
        questionType: 'dropdown_cloze',
        submittedAnswer: { '507f1f77bcf86cd7994390da': 0 },
        isCorrect: true,
        autoScore: 1,
      }),
      makeDetail({
        questionId: LISTENING_ID,
        skill: 'listening',
        part: 1,
        questionType: 'mcq_single',
        submittedAnswer: 1,
        isCorrect: true,
        autoScore: 1,
      }),
      makeDetail({
        questionId: ESSAY_ID,
        skill: 'writing',
        part: 1,
        questionType: 'essay_text',
        submittedAnswer: 'A message to my tutor.',
        wordCount: 5,
        isCorrect: null,
        autoScore: 0,
      }),
      makeDetail({
        questionId: AUDIO_ID,
        skill: 'speaking',
        part: 1,
        questionType: 'audio_record',
        submittedAnswer: null,
        mediaUrl: '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm',
        isCorrect: null,
        autoScore: 0,
      }),
    ],
    test: {
      _id: TEST_ID,
      title: 'Placement Diagnostic (demo)',
      type: 'diagnostic',
      questions: [
        { _id: MCQ_ID, prompt: 'Core prompt' },
        { _id: READING_ID, prompt: 'Reading prompt' },
        { _id: LISTENING_ID, prompt: 'Listening prompt' },
        { _id: ESSAY_ID, prompt: 'Writing prompt' },
        { _id: AUDIO_ID, prompt: 'Speaking prompt' },
      ],
    },
    ...overrides,
  });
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

function stubFind(result) {
  const calls = { filter: null, sort: null, populates: [], lean: 0 };

  Submission.find = (filter) => {
    calls.filter = filter;

    return {
      sort(sort) {
        calls.sort = sort;
        return this;
      },
      populate(path, select) {
        calls.populates.push([path, select]);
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

function stubFindById(result, calls = { count: 0, populates: [] }) {
  Submission.findById = () => {
    calls.count += 1;

    return {
      populate(path, select) {
        calls.populates.push([path, select]);
        return this;
      },
      async lean() {
        return result;
      },
    };
  };

  return calls;
}

function stubFindOneAndUpdate(result) {
  const calls = { filter: null, update: null, options: null, count: 0, populates: [] };

  Submission.findOneAndUpdate = (filter, update, options) => {
    calls.count += 1;
    calls.filter = filter;
    calls.update = update;
    calls.options = options;

    return {
      populate(path, select) {
        calls.populates.push([path, select]);
        return this;
      },
      async lean() {
        return result;
      },
    };
  };

  return calls;
}

function stubUserUpdate(currentLevel = 'B2') {
  const calls = { filter: null, update: null, options: null, count: 0 };

  User.findByIdAndUpdate = async (filter, update, options) => {
    calls.count += 1;
    calls.filter = filter;
    calls.update = update;
    calls.options = options;

    return {
      _id: STUDENT_ID,
      currentLevel,
      toJSON() {
        return { id: STUDENT_ID, currentLevel };
      },
    };
  };

  return calls;
}

function requestFor(overrides = {}) {
  return {
    params: { id: SUBMISSION_ID },
    body: { grades: [] },
    ...overrides,
  };
}

async function withStubs(run) {
  const originals = {
    find: Submission.find,
    findById: Submission.findById,
    findOneAndUpdate: Submission.findOneAndUpdate,
    userUpdate: User.findByIdAndUpdate,
  };

  try {
    return await run();
  } finally {
    Submission.find = originals.find;
    Submission.findById = originals.findById;
    Submission.findOneAndUpdate = originals.findOneAndUpdate;
    User.findByIdAndUpdate = originals.userUpdate;
  }
}

test('listPendingSubmissions queries pending_review in FIFO order with populated refs', async () => {
  await withStubs(async () => {
    const calls = stubFind([makeSubmission()]);
    const response = createResponse();

    await listPendingSubmissions({}, response);

    assert.deepEqual(calls.filter, { status: 'pending_review' });
    assert.deepEqual(calls.sort, PENDING_QUEUE_SORT);
    assert.deepEqual(calls.sort, { createdAt: 1, _id: 1 });
    assert.deepEqual(calls.populates, [
      ['student', 'name email'],
      ['test', 'title type questions._id questions.prompt'],
    ]);
    assert.equal(calls.lean, 1);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.count, 1);
  });
});

test('listPendingSubmissions returns an allowlisted queue entry with prompts and counts', async () => {
  await withStubs(async () => {
    stubFind([makeSubmission()]);
    const response = createResponse();

    await listPendingSubmissions({}, response);

    const entry = response.body.submissions[0];

    assert.deepEqual(Object.keys(entry).sort(), [
      'answeredCount',
      'autoScore',
      'createdAt',
      'details',
      'id',
      'manualScore',
      'questionCount',
      'skillScores',
      'status',
      'student',
      'test',
      'totalScore',
      'updatedAt',
    ]);
    assert.equal(entry.id, SUBMISSION_ID);
    assert.equal(entry.status, 'pending_review');
    assert.deepEqual(entry.student, {
      id: STUDENT_ID,
      name: 'Demo Student',
      email: 'student@aptisgo.demo',
    });
    assert.deepEqual(entry.test, { id: TEST_ID, title: 'Mock Exam B2 (demo)', type: 'mock' });
    assert.equal(entry.autoScore, 125);
    assert.equal(entry.manualScore, null);
    assert.equal(entry.totalScore, null);
    assert.equal(entry.questionCount, 3);
    assert.equal(entry.answeredCount, 3);
    assert.equal(entry.details.length, 3);
    assert.equal(entry.details[1].prompt, 'Write an email to a language school.');
    assert.equal(entry.details[1].submittedAnswer, 'Dear Sir, I am writing about evening classes.');
    assert.equal(
      entry.details[2].prompt,
      'Describe the picture and explain what the people are doing.'
    );
    assert.equal(
      entry.details[2].mediaUrl,
      '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm'
    );
    assert.equal(entry.details[0].isCorrect, true);
    assert.equal(entry.details[1].isCorrect, null);
    assert.equal(JSON.stringify(response.body).includes('__v'), false);
    assert.equal(JSON.stringify(response.body).includes('correctAnswer'), false);
  });
});

test('listPendingSubmissions returns an empty queue envelope', async () => {
  await withStubs(async () => {
    stubFind([]);
    const response = createResponse();

    await listPendingSubmissions({}, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { submissions: [], count: 0 });
  });
});

test('serializeLecturerSubmission tolerates unpopulated references', () => {
  const serialized = serializeLecturerSubmission({
    _id: SUBMISSION_ID,
    status: 'pending_review',
    student: STUDENT_ID,
    test: TEST_ID,
    skillScores: {},
    details: [],
    createdAt: '2026-12-15T09:00:00.000Z',
  });

  assert.deepEqual(serialized.student, { id: STUDENT_ID, name: null, email: null });
  assert.deepEqual(serialized.test, { id: TEST_ID, title: null, type: null });
  assert.equal(serialized.updatedAt, '2026-12-15T09:00:00.000Z');
  assert.equal(serialized.questionCount, 0);
  assert.equal(serialized.answeredCount, 0);
});

test('gradeSubmission rejects a malformed id before any database call', async () => {
  await withStubs(async () => {
    const calls = stubFindById(makeSubmission());
    const response = createResponse();

    await gradeSubmission(requestFor({ params: { id: 'abc' } }), response);

    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.body, { error: 'Invalid identifier' });
    assert.equal(calls.count, 0);
  });
});

test('gradeSubmission rejects an invalid body before any database call', async () => {
  await withStubs(async () => {
    const calls = stubFindById(makeSubmission());
    const response = createResponse();

    await gradeSubmission(requestFor({ body: { grades: [] } }), response);

    assert.equal(response.statusCode, 400);
    assert.equal(response.body.error, 'Validation failed');
    assert.ok(response.body.details.some((detail) => detail.includes('grades')));
    assert.equal(calls.count, 0);
  });
});

test('gradeSubmission returns 404 for an unknown submission', async () => {
  await withStubs(async () => {
    stubFindById(null);
    const update = stubFindOneAndUpdate(null);
    const response = createResponse();

    await gradeSubmission(
      requestFor({
        body: {
          grades: [{ questionId: ESSAY_ID, lecturerScore: 38, lecturerFeedback: 'Good.' }],
        },
      }),
      response
    );

    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.body, { error: 'Submission not found' });
    assert.equal(update.count, 0);
  });
});

test('gradeSubmission returns 409 for submissions that are not pending review', async () => {
  await withStubs(async () => {
    for (const status of ['completed', 'in_progress']) {
      stubFindById(makeSubmission({ status }));
      const update = stubFindOneAndUpdate(null);
      const response = createResponse();

      await gradeSubmission(
        requestFor({
          body: {
            grades: [
              { questionId: ESSAY_ID, lecturerScore: 38, lecturerFeedback: null },
              { questionId: AUDIO_ID, lecturerScore: 44, lecturerFeedback: null },
            ],
          },
        }),
        response
      );

      assert.equal(response.statusCode, 409, `${status} must conflict`);
      assert.deepEqual(response.body, { error: 'Submission is not pending review' });
      assert.equal(update.count, 0);
    }
  });
});

test('gradeSubmission rejects grades that do not cover every manual detail', async () => {
  await withStubs(async () => {
    stubFindById(makeSubmission());
    const update = stubFindOneAndUpdate(null);
    const response = createResponse();

    await gradeSubmission(
      requestFor({
        body: {
          grades: [{ questionId: ESSAY_ID, lecturerScore: 38, lecturerFeedback: 'Good.' }],
        },
      }),
      response
    );

    assert.equal(response.statusCode, 400);
    assert.equal(response.body.error, 'Validation failed');
    assert.ok(response.body.details.some((detail) => detail.includes(AUDIO_ID)));
    assert.equal(update.count, 0);
  });
});

test('gradeSubmission rejects grades for auto-marked questions', async () => {
  await withStubs(async () => {
    stubFindById(makeSubmission());
    const update = stubFindOneAndUpdate(null);
    const response = createResponse();

    await gradeSubmission(
      requestFor({
        body: {
          grades: [
            { questionId: MCQ_ID, lecturerScore: 10, lecturerFeedback: null },
            { questionId: ESSAY_ID, lecturerScore: 38, lecturerFeedback: null },
            { questionId: AUDIO_ID, lecturerScore: 44, lecturerFeedback: null },
          ],
        },
      }),
      response
    );

    assert.equal(response.statusCode, 400);
    assert.ok(response.body.details.some((detail) => detail.includes('not a manual question')));
    assert.equal(update.count, 0);
  });
});

test('gradeSubmission rejects grades for question ids outside the submission', async () => {
  await withStubs(async () => {
    stubFindById(makeSubmission());
    const update = stubFindOneAndUpdate(null);
    const response = createResponse();

    await gradeSubmission(
      requestFor({
        body: {
          grades: [
            { questionId: UNKNOWN_ID, lecturerScore: 20, lecturerFeedback: null },
            { questionId: ESSAY_ID, lecturerScore: 38, lecturerFeedback: null },
            { questionId: AUDIO_ID, lecturerScore: 44, lecturerFeedback: null },
          ],
        },
      }),
      response
    );

    assert.equal(response.statusCode, 400);
    assert.ok(response.body.details.some((detail) => detail.includes(UNKNOWN_ID)));
    assert.equal(update.count, 0);
  });
});

test('gradeSubmission persists the completed scores and returns the updated submission', async () => {
  await withStubs(async () => {
    const pending = makeSubmission();
    const updated = makeSubmission({
      status: 'completed',
      manualScore: 82,
      totalScore: 157,
      skillScores: { core: 50, reading: 50, listening: 25, writing: 38, speaking: 44 },
      details: [
        makeDetail({}),
        makeDetail({
          questionId: ESSAY_ID,
          skill: 'writing',
          part: 4,
          questionType: 'essay_text',
          submittedAnswer: 'Dear Sir, I am writing about evening classes.',
          wordCount: 8,
          isCorrect: null,
          autoScore: 0,
          lecturerScore: 38,
          lecturerFeedback: 'Clear structure.',
        }),
        makeDetail({
          questionId: AUDIO_ID,
          skill: 'speaking',
          part: 1,
          questionType: 'audio_record',
          submittedAnswer: null,
          mediaUrl: '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm',
          isCorrect: null,
          autoScore: 0,
          lecturerScore: 44,
          lecturerFeedback: null,
        }),
      ],
      updatedAt: '2026-12-15T10:00:00.000Z',
    });
    const read = stubFindById(pending);
    const update = stubFindOneAndUpdate(updated);
    const userUpdate = stubUserUpdate();
    const response = createResponse();

    await gradeSubmission(
      requestFor({
        body: {
          grades: [
            { questionId: ESSAY_ID, lecturerScore: 38, lecturerFeedback: '  Clear structure.  ' },
            { questionId: AUDIO_ID, lecturerScore: 44 },
          ],
          status: 'completed',
          totalScore: 200,
        },
      }),
      response
    );

    assert.equal(read.count, 1);
    assert.deepEqual(update.filter, { _id: SUBMISSION_ID, status: 'pending_review' });
    assert.deepEqual(update.options, { returnDocument: 'after', runValidators: true });
    assert.deepEqual(update.update.$set.status, 'completed');
    assert.deepEqual(update.update.$set.skillScores, {
      core: 50,
      reading: 50,
      listening: 25,
      writing: 38,
      speaking: 44,
    });
    assert.equal(update.update.$set.manualScore, 82);
    assert.equal(update.update.$set.totalScore, 157);
    assert.equal(update.update.$set.details[1].lecturerScore, 38);
    assert.equal(update.update.$set.details[1].lecturerFeedback, 'Clear structure.');
    assert.equal(update.update.$set.details[2].lecturerScore, 44);
    assert.equal(update.update.$set.details[2].lecturerFeedback, null);
    assert.equal(update.update.$set.details[0].lecturerScore, null);
    assert.equal(userUpdate.count, 0, 'a mock must not change the CEFR baseline');
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.status, 'completed');
    assert.equal(response.body.manualScore, 82);
    assert.equal(response.body.totalScore, 157);
    assert.equal(response.body.details[1].lecturerFeedback, 'Clear structure.');
    assert.equal(response.body.cefr, null);
    assert.equal(response.body.currentLevel, null);
  });
});

test('gradeSubmission answers 409 when another request completed the submission first', async () => {
  await withStubs(async () => {
    stubFindById(makeSubmission());
    stubFindOneAndUpdate(null);
    const userUpdate = stubUserUpdate();
    const response = createResponse();

    await gradeSubmission(
      requestFor({
        body: {
          grades: [
            { questionId: ESSAY_ID, lecturerScore: 38, lecturerFeedback: null },
            { questionId: AUDIO_ID, lecturerScore: 44, lecturerFeedback: null },
          ],
        },
      }),
      response
    );

    assert.equal(response.statusCode, 409);
    assert.deepEqual(response.body, { error: 'Submission is not pending review' });
    assert.equal(userUpdate.count, 0);
  });
});

test('gradeSubmission evaluates a fully assessed diagnostic and updates currentLevel', async () => {
  await withStubs(async () => {
    const pending = makeDiagnosticSubmission();
    const updated = makeDiagnosticSubmission({
      status: 'completed',
      manualScore: 82,
      totalScore: 172,
      skillScores: { core: 50, reading: 50, listening: 40, writing: 38, speaking: 44 },
    });
    const userUpdate = stubUserUpdate('B2');

    stubFindById(pending);
    stubFindOneAndUpdate(updated);
    const response = createResponse();

    await gradeSubmission(
      requestFor({
        body: {
          grades: [
            { questionId: ESSAY_ID, lecturerScore: 38, lecturerFeedback: 'Good.' },
            { questionId: AUDIO_ID, lecturerScore: 44, lecturerFeedback: 'Fluent.' },
          ],
        },
      }),
      response
    );

    assert.equal(response.statusCode, 200);
    assert.equal(userUpdate.count, 1);
    assert.equal(userUpdate.filter, STUDENT_ID);
    assert.deepEqual(userUpdate.update, { $set: { currentLevel: 'B2' } });
    assert.equal(userUpdate.options.returnDocument, 'after');
    assert.equal(userUpdate.options.runValidators, true);

    assert.equal(response.body.status, 'completed');
    assert.equal(response.body.totalScore, 172);
    assert.equal(response.body.cefr.scaledTotal, 172);
    assert.equal(response.body.cefr.finalCefr, 'B2');
    assert.equal(response.body.currentLevel, 'B2');
  });
});

test('gradeSubmission skips full CEFR evaluation when a diagnostic lacks a CEFR skill', async () => {
  await withStubs(async () => {
    const pending = makeDiagnosticSubmission({
      details: [
        makeDetail({
          questionId: READING_ID,
          skill: 'reading',
          part: 1,
          questionType: 'dropdown_cloze',
        }),
        makeDetail({
          questionId: LISTENING_ID,
          skill: 'listening',
          part: 1,
          questionType: 'mcq_single',
        }),
        makeDetail({
          questionId: ESSAY_ID,
          skill: 'writing',
          part: 1,
          questionType: 'essay_text',
          submittedAnswer: 'A short message.',
          isCorrect: null,
          autoScore: 0,
        }),
      ],
    });
    const updated = {
      ...pending,
      status: 'completed',
      manualScore: 38,
      totalScore: 128,
      skillScores: { core: 50, reading: 50, listening: 40, writing: 38, speaking: null },
    };
    const userUpdate = stubUserUpdate('');
    stubFindById(pending);
    stubFindOneAndUpdate(updated);
    const response = createResponse();

    await gradeSubmission(
      requestFor({
        body: {
          grades: [{ questionId: ESSAY_ID, lecturerScore: 38, lecturerFeedback: null }],
        },
      }),
      response
    );

    assert.equal(response.statusCode, 200);
    assert.equal(userUpdate.count, 0, 'a partial diagnostic must keep its provisional baseline');
    assert.equal(response.body.cefr, null);
    assert.equal(response.body.currentLevel, null);
  });
});
