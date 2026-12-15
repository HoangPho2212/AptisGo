const test = require('node:test');
const assert = require('node:assert/strict');

const { applyGrades, isManualDetail } = require('../server/src/services/gradingService');

const AUTO_ID = '507f1f77bcf86cd7994390b1';
const WRITING_ONE_ID = '507f1f77bcf86cd7994390b2';
const WRITING_TWO_ID = '507f1f77bcf86cd7994390b3';
const SPEAKING_ID = '507f1f77bcf86cd7994390b4';
const UNKNOWN_ID = '507f1f77bcf86cd7994390b5';

function detail(overrides) {
  return {
    questionId: AUTO_ID,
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

function pendingSubmission(overrides = {}) {
  return {
    _id: '507f1f77bcf86cd7994390b6',
    status: 'pending_review',
    autoScore: 120,
    manualScore: null,
    totalScore: null,
    skillScores: { core: 40, reading: 45, listening: 35, writing: null, speaking: null },
    details: [
      detail({}),
      detail({
        questionId: WRITING_ONE_ID,
        skill: 'writing',
        part: 1,
        questionType: 'short_fields',
        submittedAnswer: { name: 'Amina' },
        isCorrect: null,
        autoScore: 0,
      }),
      detail({
        questionId: WRITING_TWO_ID,
        skill: 'writing',
        part: 2,
        questionType: 'essay_text',
        submittedAnswer: 'A short essay.',
        isCorrect: null,
        autoScore: 0,
      }),
      detail({
        questionId: SPEAKING_ID,
        skill: 'speaking',
        part: 1,
        questionType: 'audio_record',
        submittedAnswer: null,
        mediaUrl: '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm',
        isCorrect: null,
        autoScore: 0,
      }),
    ],
    ...overrides,
  };
}

const FULL_GRADES = [
  {
    questionId: WRITING_ONE_ID,
    lecturerScore: 30,
    lecturerFeedback: 'Good form completion.',
  },
  { questionId: WRITING_TWO_ID, lecturerScore: 41, lecturerFeedback: 'Clear structure.' },
  { questionId: SPEAKING_ID, lecturerScore: 44, lecturerFeedback: null },
];

function hasError(errors, needle) {
  return errors.some((error) => error.includes(needle));
}

test('isManualDetail mirrors the auto-marking manual rule', () => {
  assert.equal(isManualDetail({ skill: 'writing', questionType: 'essay_text' }), true);
  assert.equal(isManualDetail({ skill: 'speaking', questionType: 'audio_record' }), true);
  assert.equal(isManualDetail({ skill: 'writing', questionType: 'short_fields' }), true);
  assert.equal(isManualDetail({ skill: 'core', questionType: 'essay_text' }), true);
  assert.equal(isManualDetail({ skill: 'core', questionType: 'mcq_single' }), false);
  assert.equal(isManualDetail({ skill: 'reading', questionType: 'dropdown_cloze' }), false);
  assert.equal(isManualDetail({ skill: 'listening', questionType: 'mcq_single' }), false);
});

test('applyGrades folds per-question scores into module, manual, and total scores', () => {
  const submission = pendingSubmission();
  const before = JSON.parse(JSON.stringify(submission));

  const result = applyGrades(submission, FULL_GRADES);

  assert.deepEqual(result.errors, []);
  assert.equal(result.value.status, 'completed');
  assert.deepEqual(result.value.skillScores, {
    core: 40,
    reading: 45,
    listening: 35,
    writing: 36,
    speaking: 44,
  });
  assert.equal(result.value.manualScore, 80);
  assert.equal(result.value.totalScore, 160);
  assert.equal(result.value.details.length, 4);

  const auto = result.value.details[0];
  const writingOne = result.value.details[1];
  const writingTwo = result.value.details[2];
  const speaking = result.value.details[3];

  assert.equal(auto.lecturerScore, null);
  assert.equal(auto.lecturerFeedback, null);
  assert.equal(auto.isCorrect, true);
  assert.deepEqual(writingOne, {
    ...submission.details[1],
    lecturerScore: 30,
    lecturerFeedback: 'Good form completion.',
  });
  assert.equal(writingTwo.lecturerScore, 41);
  assert.equal(writingTwo.lecturerFeedback, 'Clear structure.');
  assert.equal(speaking.lecturerScore, 44);
  assert.equal(speaking.lecturerFeedback, null);
  assert.equal(speaking.mediaUrl, submission.details[3].mediaUrl);
  assert.deepEqual(submission, before, 'the stored submission must not be mutated');
});

test('applyGrades handles a single manual skill without inventing the other', () => {
  const submission = pendingSubmission({
    skillScores: { core: 40, reading: 45, listening: 35, writing: null, speaking: null },
    details: [
      detail({}),
      detail({
        questionId: WRITING_ONE_ID,
        skill: 'writing',
        part: 2,
        questionType: 'essay_text',
        submittedAnswer: 'An essay.',
        isCorrect: null,
        autoScore: 0,
      }),
    ],
  });

  const result = applyGrades(submission, [
    { questionId: WRITING_ONE_ID, lecturerScore: 38, lecturerFeedback: null },
  ]);

  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.value.skillScores, {
    core: 40,
    reading: 45,
    listening: 35,
    writing: 38,
    speaking: null,
  });
  assert.equal(result.value.manualScore, 38);
  assert.equal(result.value.totalScore, 118);
});

test('applyGrades rejects unknown, auto-marked, and duplicate question ids', () => {
  const unknown = applyGrades(pendingSubmission(), [
    { questionId: UNKNOWN_ID, lecturerScore: 10, lecturerFeedback: null },
  ]);

  assert.ok(hasError(unknown.errors, 'not a manual question'));
  assert.equal(unknown.value, undefined);

  const auto = applyGrades(pendingSubmission(), [
    { questionId: AUTO_ID, lecturerScore: 10, lecturerFeedback: null },
  ]);

  assert.ok(hasError(auto.errors, 'not a manual question'));

  const duplicate = applyGrades(pendingSubmission(), [
    ...FULL_GRADES.slice(0, 3),
    { questionId: SPEAKING_ID, lecturerScore: 10, lecturerFeedback: null },
  ]);

  assert.ok(hasError(duplicate.errors, 'duplicate'));
});

test('applyGrades requires every manual detail to be graded', () => {
  const result = applyGrades(pendingSubmission(), FULL_GRADES.slice(0, 2));

  assert.ok(hasError(result.errors, SPEAKING_ID), 'the missing question id must be reported');
  assert.ok(hasError(result.errors, 'must include'));
  assert.equal(result.value, undefined);
});

test('applyGrades reports every missing manual detail', () => {
  const result = applyGrades(pendingSubmission(), [
    { questionId: WRITING_ONE_ID, lecturerScore: 30, lecturerFeedback: null },
  ]);

  assert.ok(hasError(result.errors, WRITING_TWO_ID));
  assert.ok(hasError(result.errors, SPEAKING_ID));
});

test('applyGrades accepts a submission whose ids are ObjectId-like values', () => {
  const submission = pendingSubmission({
    details: [
      detail({
        questionId: { toString: () => WRITING_ONE_ID },
        skill: 'writing',
        questionType: 'essay_text',
        isCorrect: null,
        autoScore: 0,
      }),
    ],
  });

  const result = applyGrades(submission, [
    { questionId: WRITING_ONE_ID, lecturerScore: 25, lecturerFeedback: 'OK.' },
  ]);

  assert.deepEqual(result.errors, []);
  assert.equal(result.value.skillScores.writing, 25);
});
