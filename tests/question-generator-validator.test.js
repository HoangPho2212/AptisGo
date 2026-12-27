const test = require('node:test');
const assert = require('node:assert/strict');

const {
  GENERATOR_CEFR_LEVELS,
  MAX_GENERATED_QUESTIONS,
  MAX_GENERATOR_TOPIC_LENGTH,
  validateQuestionGeneratorBody,
} = require('../server/src/validators/questionGeneratorValidator');

function validBody(overrides = {}) {
  return {
    skill: 'core',
    part: 1,
    questionType: 'mcq_single',
    cefr: 'B2',
    topic: 'second conditional',
    count: 2,
    ...overrides,
  };
}

function errorsFor(body) {
  return validateQuestionGeneratorBody(body).errors;
}

function hasError(errors, needle) {
  return errors.some((error) => error.includes(needle));
}

test('question generator validator exports the documented constants', () => {
  assert.equal(MAX_GENERATED_QUESTIONS, 10);
  assert.equal(MAX_GENERATOR_TOPIC_LENGTH, 200);
  assert.deepEqual(GENERATOR_CEFR_LEVELS, ['A1', 'A2', 'B1', 'B2', 'C1']);
});

test('validateQuestionGeneratorBody accepts a valid request and trims the topic', () => {
  const result = validateQuestionGeneratorBody({
    ...validBody({ topic: '  second conditional  ' }),
    extra: 'ignored',
  });

  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.value, {
    skill: 'core',
    part: 1,
    questionType: 'mcq_single',
    cefr: 'B2',
    topic: 'second conditional',
    count: 2,
  });
  assert.equal(result.value.extra, undefined);
});

test('validateQuestionGeneratorBody accepts all enums and count/topic boundaries', () => {
  for (const skill of ['core', 'listening', 'reading', 'writing', 'speaking']) {
    assert.deepEqual(errorsFor(validBody({ skill })), [], skill);
  }

  for (const part of [1, 2, 3, 4]) {
    assert.deepEqual(errorsFor(validBody({ part })), [], String(part));
  }

  for (const questionType of [
    'mcq_single',
    'dropdown_match',
    'dropdown_cloze',
    'sentence_order',
    'short_fields',
    'essay_text',
    'audio_record',
  ]) {
    assert.deepEqual(errorsFor(validBody({ questionType })), [], questionType);
  }

  for (const cefr of GENERATOR_CEFR_LEVELS) {
    assert.deepEqual(errorsFor(validBody({ cefr })), [], cefr);
  }

  assert.deepEqual(errorsFor(validBody({ count: 1 })), []);
  assert.deepEqual(errorsFor(validBody({ count: 10 })), []);
  assert.deepEqual(errorsFor(validBody({ topic: 'x'.repeat(200) })), []);
});

test('validateQuestionGeneratorBody rejects non-object bodies and missing fields', () => {
  for (const body of [undefined, null, [], 'request', 42]) {
    const result = validateQuestionGeneratorBody(body);

    assert.ok(hasError(result.errors, 'request body'));
    assert.equal(result.value, null);
  }

  const result = validateQuestionGeneratorBody({});

  assert.ok(hasError(result.errors, 'skill'));
  assert.ok(hasError(result.errors, 'part'));
  assert.ok(hasError(result.errors, 'questionType'));
  assert.ok(hasError(result.errors, 'cefr'));
  assert.ok(hasError(result.errors, 'topic'));
  assert.ok(hasError(result.errors, 'count'));
  assert.equal(result.value, null);
});

test('validateQuestionGeneratorBody rejects invalid skill, part, questionType, and cefr', () => {
  assert.ok(hasError(errorsFor(validBody({ skill: 'grammar' })), 'skill'));

  for (const part of [0, 5, '1', 1.5, null]) {
    assert.ok(hasError(errorsFor(validBody({ part })), 'part'), String(part));
  }

  assert.ok(hasError(errorsFor(validBody({ questionType: 'essay' })), 'questionType'));

  for (const cefr of ['B3', 'C2', 'b2', '', null]) {
    assert.ok(hasError(errorsFor(validBody({ cefr })), 'cefr'), String(cefr));
  }
});

test('validateQuestionGeneratorBody rejects malformed or over-long topics', () => {
  for (const topic of [undefined, null, '', '   ', 42, ['second conditional']]) {
    assert.ok(hasError(errorsFor(validBody({ topic })), 'topic'), String(topic));
  }

  const result = validateQuestionGeneratorBody(
    validBody({ topic: 'x'.repeat(MAX_GENERATOR_TOPIC_LENGTH + 1) })
  );

  assert.ok(hasError(result.errors, 'topic'));
  assert.ok(hasError(result.errors, `at most ${MAX_GENERATOR_TOPIC_LENGTH}`));
  assert.equal(result.value, null);
});

test('validateQuestionGeneratorBody rejects out-of-range or non-integer counts', () => {
  for (const count of [undefined, null, 0, -1, 11, 1.5, '2']) {
    assert.ok(hasError(errorsFor(validBody({ count })), 'count'), String(count));
  }

  const result = validateQuestionGeneratorBody(validBody({ count: 11, skill: 'bad' }));

  assert.ok(hasError(result.errors, 'count'));
  assert.ok(hasError(result.errors, 'skill'));
  assert.equal(result.value, null);
});
