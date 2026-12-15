const test = require('node:test');
const assert = require('node:assert/strict');

const Submission = require('../server/src/models/Submission');
const User = require('../server/src/models/User');
const {
  HISTORY_SORT,
  getStudentHistory,
  serializeStudentHistoryDetail,
  serializeStudentHistorySubmission,
} = require('../server/src/controllers/submissionController');

const STUDENT_ID = '507f1f77bcf86cd7994390f0';
const TEST_ID = '507f1f77bcf86cd7994390f1';
const CORE_ID = '507f1f77bcf86cd7994390f2';
const ESSAY_ID = '507f1f77bcf86cd7994390f3';
const AUDIO_ID = '507f1f77bcf86cd7994390f4';
const SUBMISSION_ID = '507f1f77bcf86cd7994390f5';

function makeSubmission(overrides = {}) {
  return {
    _id: SUBMISSION_ID,
    status: 'completed',
    autoScore: 88,
    manualScore: 82,
    totalScore: 120,
    skillScores: { core: 50, reading: 13, listening: 25, writing: 38, speaking: 44 },
    student: STUDENT_ID,
    test: {
      _id: TEST_ID,
      title: 'Mock Exam B2 (demo)',
      type: 'mock',
      questions: [
        { _id: CORE_ID, prompt: 'Choose the correct option.' },
        { _id: ESSAY_ID, prompt: 'Write an email to a language school.' },
        { _id: AUDIO_ID, prompt: 'Describe the picture.' },
      ],
    },
    details: [
      {
        questionId: CORE_ID,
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
      },
      {
        questionId: ESSAY_ID,
        skill: 'writing',
        part: 4,
        questionType: 'essay_text',
        submittedAnswer: 'Dear Sir, I am writing about evening classes.',
        mediaUrl: null,
        wordCount: 8,
        isCorrect: null,
        autoScore: 0,
        lecturerScore: 38,
        lecturerFeedback: 'Clear structure; add a closing line.',
      },
      {
        questionId: AUDIO_ID,
        skill: 'speaking',
        part: 2,
        questionType: 'audio_record',
        submittedAnswer: null,
        mediaUrl: '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm',
        wordCount: 0,
        isCorrect: null,
        autoScore: 0,
        lecturerScore: 44,
        lecturerFeedback: 'Fluent delivery.',
      },
    ],
    createdAt: '2026-12-15T09:00:00.000Z',
    updatedAt: '2026-12-15T09:30:00.000Z',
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

function stubSubmissionFind(result) {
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

function stubUserFind(user) {
  const calls = { filter: null, select: null, lean: 0 };

  User.findById = (filter) => {
    calls.filter = filter;

    return {
      select(select) {
        calls.select = select;
        return this;
      },
      async lean() {
        calls.lean += 1;
        return user;
      },
    };
  };

  return calls;
}

async function withStubs(run) {
  const originals = { find: Submission.find, userFind: User.findById };

  try {
    return await run();
  } finally {
    Submission.find = originals.find;
    User.findById = originals.userFind;
  }
}

test('getStudentHistory scopes to the authenticated student and loads newest first', async () => {
  await withStubs(async () => {
    const findCalls = stubSubmissionFind([makeSubmission()]);
    const userCalls = stubUserFind({ currentLevel: 'B2' });
    const response = createResponse();

    await getStudentHistory({ user: { id: STUDENT_ID, role: 'student' } }, response);

    assert.deepEqual(findCalls.filter, { student: STUDENT_ID });
    assert.deepEqual(findCalls.sort, HISTORY_SORT);
    assert.deepEqual(findCalls.sort, { createdAt: -1, _id: -1 });
    assert.deepEqual(findCalls.populates, [['test', 'title type questions._id questions.prompt']]);
    assert.equal(findCalls.lean, 1);
    assert.equal(userCalls.filter, STUDENT_ID);
    assert.equal(userCalls.select, 'currentLevel');
    assert.equal(userCalls.lean, 1);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.count, 1);
    assert.equal(response.body.currentLevel, 'B2');
  });
});

test('getStudentHistory returns an allowlisted history payload with prompt and feedback', async () => {
  await withStubs(async () => {
    stubSubmissionFind([makeSubmission()]);
    stubUserFind({ currentLevel: 'B2' });
    const response = createResponse();

    await getStudentHistory({ user: { id: STUDENT_ID, role: 'student' } }, response);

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
      'test',
      'totalScore',
      'updatedAt',
    ]);
    assert.equal(entry.id, SUBMISSION_ID);
    assert.equal(entry.status, 'completed');
    assert.deepEqual(entry.test, {
      id: TEST_ID,
      title: 'Mock Exam B2 (demo)',
      type: 'mock',
    });
    assert.equal(entry.autoScore, 88);
    assert.equal(entry.manualScore, 82);
    assert.equal(entry.totalScore, 120);
    assert.deepEqual(entry.skillScores, {
      core: 50,
      reading: 13,
      listening: 25,
      writing: 38,
      speaking: 44,
    });
    assert.equal(entry.createdAt, '2026-12-15T09:00:00.000Z');
    assert.equal(entry.updatedAt, '2026-12-15T09:30:00.000Z');

    assert.equal(entry.details.length, 3);
    assert.deepEqual(entry.details[1], {
      questionId: ESSAY_ID,
      skill: 'writing',
      part: 4,
      questionType: 'essay_text',
      prompt: 'Write an email to a language school.',
      wordCount: 8,
      lecturerScore: 38,
      lecturerFeedback: 'Clear structure; add a closing line.',
    });
    assert.equal(entry.details[2].prompt, 'Describe the picture.');
    assert.equal(entry.details[2].lecturerScore, 44);
    assert.equal(entry.details[2].lecturerFeedback, 'Fluent delivery.');

    const serialized = JSON.stringify(response.body);

    for (const forbidden of [
      '__v',
      'correctAnswer',
      'submittedAnswer',
      'mediaUrl',
      'isCorrect',
      'autoScore: 1',
      '/uploads/audio/',
    ]) {
      assert.equal(serialized.includes(forbidden), false, `${forbidden} must not leak`);
    }
  });
});

test('getStudentHistory returns an empty envelope and null level for a missing user', async () => {
  await withStubs(async () => {
    stubSubmissionFind([]);
    stubUserFind(null);
    const response = createResponse();

    await getStudentHistory({ user: { id: STUDENT_ID, role: 'student' } }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { submissions: [], count: 0, currentLevel: null });
  });
});

test('serializeStudentHistorySubmission tolerates unpopulated test and sparse scores', () => {
  const serialized = serializeStudentHistorySubmission({
    _id: SUBMISSION_ID,
    status: 'pending_review',
    autoScore: 10,
    manualScore: null,
    totalScore: null,
    skillScores: { core: 10, reading: 0, listening: 0, writing: null, speaking: null },
    test: TEST_ID,
    details: [],
    createdAt: '2026-12-15T09:00:00.000Z',
  });

  assert.deepEqual(serialized.test, { id: TEST_ID, title: null, type: null });
  assert.equal(serialized.updatedAt, '2026-12-15T09:00:00.000Z');
  assert.equal(serialized.questionCount, 0);
  assert.equal(serialized.answeredCount, 0);
  assert.deepEqual(serializeStudentHistoryDetail({ questionId: ESSAY_ID }), {
    questionId: ESSAY_ID,
    skill: undefined,
    part: undefined,
    questionType: undefined,
    prompt: null,
    wordCount: 0,
    lecturerScore: null,
    lecturerFeedback: null,
  });
});
