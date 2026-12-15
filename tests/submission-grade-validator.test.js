const test = require('node:test');
const assert = require('node:assert/strict');

const { MAX_FEEDBACK_LENGTH } = require('../server/src/models/Submission');
const { validateGradeBody } = require('../server/src/validators/submissionValidator');

const QUESTION_ID = '507f1f77bcf86cd7994390a1';
const SECOND_QUESTION_ID = '507f1f77bcf86cd7994390a2';

function hasError(errors, needle) {
  return errors.some((error) => error.includes(needle));
}

function errorsFor(body) {
  return validateGradeBody(body).errors;
}

test('validateGradeBody accepts per-question grades and normalizes feedback', () => {
  const result = validateGradeBody({
    grades: [
      {
        questionId: QUESTION_ID,
        lecturerScore: 38,
        lecturerFeedback: '  Clear structure.  ',
      },
      {
        questionId: SECOND_QUESTION_ID,
        lecturerScore: 0,
        lecturerFeedback: '   ',
      },
      {
        questionId: '507f1f77bcf86cd7994390a3',
        lecturerScore: 50,
        lecturerFeedback: null,
      },
      {
        questionId: '507f1f77bcf86cd7994390a4',
        lecturerScore: 25,
      },
    ],
    status: 'completed',
    manualScore: 100,
  });

  assert.deepEqual(result.errors, []);
  assert.equal(result.value.grades.length, 4);
  assert.deepEqual(result.value.grades[0], {
    questionId: QUESTION_ID,
    lecturerScore: 38,
    lecturerFeedback: 'Clear structure.',
  });
  assert.equal(result.value.grades[1].lecturerFeedback, null);
  assert.equal(result.value.grades[2].lecturerFeedback, null);
  assert.equal(result.value.grades[3].lecturerFeedback, null);
  assert.equal(result.value.status, undefined);
  assert.equal(result.value.manualScore, undefined);
});

test('validateGradeBody rejects a non-object body', () => {
  for (const body of [undefined, null, [], 'grades', 42]) {
    assert.ok(hasError(errorsFor(body), 'request body'), `${body} must fail`);
  }
});

test('validateGradeBody rejects a missing, malformed, or empty grades array', () => {
  assert.ok(hasError(errorsFor({}), 'grades'));
  assert.ok(hasError(errorsFor({ grades: {} }), 'grades'));
  assert.ok(hasError(errorsFor({ grades: '[]' }), 'grades'));
  assert.ok(hasError(errorsFor({ grades: [] }), 'grades'));
});

test('validateGradeBody rejects malformed grade entries', () => {
  assert.ok(hasError(errorsFor({ grades: [null] }), 'grades[0]'));
  assert.ok(hasError(errorsFor({ grades: ['grade'] }), 'grades[0]'));
  assert.ok(hasError(errorsFor({ grades: [[]] }), 'grades[0]'));
  assert.ok(hasError(errorsFor({ grades: [{}] }), 'grades[0].questionId'));
});

test('validateGradeBody rejects malformed question ids', () => {
  for (const questionId of [
    undefined,
    null,
    '',
    'abc',
    '507f1f77bcf86cd7994390a',
    'z'.repeat(24),
  ]) {
    const errors = errorsFor({ grades: [{ questionId, lecturerScore: 10 }] });

    assert.ok(hasError(errors, 'questionId'), `${questionId} must fail`);
  }
});

test('validateGradeBody requires a finite score between 0 and 50', () => {
  for (const lecturerScore of [undefined, null, '40', NaN, Infinity, -Infinity]) {
    const errors = errorsFor({ grades: [{ questionId: QUESTION_ID, lecturerScore }] });

    assert.ok(hasError(errors, 'lecturerScore'), `${lecturerScore} must fail`);
  }

  for (const lecturerScore of [-1, 50.01, 51, 100]) {
    const errors = errorsFor({ grades: [{ questionId: QUESTION_ID, lecturerScore }] });

    assert.ok(hasError(errors, 'between 0 and 50'), `${lecturerScore} must fail`);
  }

  for (const lecturerScore of [0, 25.5, 50]) {
    assert.deepEqual(
      errorsFor({ grades: [{ questionId: QUESTION_ID, lecturerScore }] }),
      [],
      `${lecturerScore} must pass`
    );
  }
});

test('validateGradeBody bounds feedback to the model limit', () => {
  for (const lecturerFeedback of [42, {}, [], true]) {
    const errors = errorsFor({
      grades: [{ questionId: QUESTION_ID, lecturerScore: 10, lecturerFeedback }],
    });

    assert.ok(hasError(errors, 'lecturerFeedback'), `${typeof lecturerFeedback} must fail`);
  }

  const atLimit = 'a'.repeat(MAX_FEEDBACK_LENGTH);
  const overLimit = 'a'.repeat(MAX_FEEDBACK_LENGTH + 1);

  assert.deepEqual(
    errorsFor({
      grades: [{ questionId: QUESTION_ID, lecturerScore: 10, lecturerFeedback: atLimit }],
    }),
    []
  );
  assert.ok(
    hasError(
      errorsFor({
        grades: [{ questionId: QUESTION_ID, lecturerScore: 10, lecturerFeedback: overLimit }],
      }),
      'lecturerFeedback'
    )
  );
});
