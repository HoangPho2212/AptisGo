const test = require('node:test');
const assert = require('node:assert/strict');

const AiTutorTurn = require('../server/src/models/AiTutorTurn');

const STUDENT_ID = '507f1f77bcf86cd7994396a1';
const QUESTION_ID = '507f1f77bcf86cd7994396a2';

function validTurn(overrides = {}) {
  return {
    student: STUDENT_ID,
    question: QUESTION_ID,
    role: 'user',
    content: 'Why is "is" the correct answer?',
    ...overrides,
  };
}

async function errorsFor(overrides) {
  const turn = new AiTutorTurn(validTurn(overrides));

  try {
    await turn.validate();
    return [];
  } catch (error) {
    return Object.keys(error.errors);
  }
}

function hasError(errors, field) {
  return errors.some(
    (key) => key === field || key.startsWith(`${field}.`) || key.endsWith(`.${field}`)
  );
}

test('AiTutorTurn schema: exports roles and defines the required transcript fields', () => {
  assert.deepEqual(AiTutorTurn.AI_TUTOR_TURN_ROLES, ['user', 'assistant']);
  assert.equal(AiTutorTurn.modelName, 'AiTutorTurn');

  for (const field of [
    'student',
    'question',
    'role',
    'content',
    'model',
    'latencyMs',
    'blocked',
    'createdAt',
  ]) {
    assert.ok(AiTutorTurn.schema.path(field), `${field} path must exist`);
  }

  assert.equal(AiTutorTurn.schema.path('student').instance, 'ObjectId');
  assert.equal(AiTutorTurn.schema.path('student').options.ref, 'User');
  assert.equal(AiTutorTurn.schema.path('question').instance, 'ObjectId');
  assert.equal(AiTutorTurn.schema.path('role').instance, 'String');
  assert.equal(AiTutorTurn.schema.path('content').instance, 'String');
  assert.equal(AiTutorTurn.schema.path('model').instance, 'String');
  assert.equal(AiTutorTurn.schema.path('latencyMs').instance, 'Number');
  assert.equal(AiTutorTurn.schema.path('blocked').instance, 'Boolean');
  assert.equal(AiTutorTurn.schema.path('createdAt').instance, 'Date');
  assert.equal(AiTutorTurn.schema.path('updatedAt'), undefined);
});

test('AiTutorTurn schema: applies safe defaults and trims content/model', async () => {
  const turn = new AiTutorTurn(validTurn({ content: '  Explain the answer.  ' }));

  await turn.validate();

  assert.equal(turn.content, 'Explain the answer.');
  assert.equal(turn.model, null);
  assert.equal(turn.latencyMs, 0);
  assert.equal(turn.blocked, false);
  assert.equal(String(turn.student), STUDENT_ID);
  assert.equal(String(turn.question), QUESTION_ID);
});

test('AiTutorTurn schema: accepts assistant provenance, latency, and blocked turns', async () => {
  const turn = new AiTutorTurn(
    validTurn({
      role: 'assistant',
      content: 'Check subject-verb agreement.',
      model: '  gemini-3.5-flash-lite  ',
      latencyMs: 842,
      blocked: true,
    })
  );

  await turn.validate();

  assert.equal(turn.role, 'assistant');
  assert.equal(turn.model, 'gemini-3.5-flash-lite');
  assert.equal(turn.latencyMs, 842);
  assert.equal(turn.blocked, true);
});

test('AiTutorTurn schema: student, question, role, and content are required', async () => {
  assert.ok(hasError(await errorsFor({ student: undefined }), 'student'));
  assert.ok(hasError(await errorsFor({ question: undefined }), 'question'));
  assert.ok(hasError(await errorsFor({ role: undefined }), 'role'));
  assert.ok(hasError(await errorsFor({ content: undefined }), 'content'));
  assert.ok(hasError(await errorsFor({ content: '   ' }), 'content'));
});

test('AiTutorTurn schema: role is strictly user or assistant', async () => {
  for (const role of ['user', 'assistant']) {
    assert.deepEqual(await errorsFor({ role }), [], `${role} must be allowed`);
  }

  for (const role of ['system', 'tool', 'admin', 'USER', '']) {
    assert.ok(hasError(await errorsFor({ role }), 'role'), `${role} must be rejected`);
  }
});

test('AiTutorTurn schema: validates references, latency bounds, and blocked casts', async () => {
  for (const field of ['student', 'question']) {
    assert.ok(hasError(await errorsFor({ [field]: 'not-an-object-id' }), field));
  }

  assert.ok(hasError(await errorsFor({ latencyMs: -1 }), 'latencyMs'));
  assert.ok(hasError(await errorsFor({ latencyMs: 'fast' }), 'latencyMs'));
  assert.deepEqual(await errorsFor({ latencyMs: 0 }), []);
  assert.deepEqual(await errorsFor({ latencyMs: 12.5 }), []);

  assert.ok(hasError(await errorsFor({ blocked: 'maybe' }), 'blocked'));
  assert.deepEqual(await errorsFor({ blocked: true }), []);
});

test('AiTutorTurn schema: indexes transcript lookup by student, question, and creation time', () => {
  const indexes = AiTutorTurn.schema.indexes();

  assert.ok(
    indexes.some(
      ([fields]) => fields.student === 1 && fields.question === 1 && fields.createdAt === 1
    ),
    'student + question + createdAt index must exist'
  );
  assert.ok(
    indexes.some(([fields]) => fields.student === 1 && fields.createdAt === -1),
    'student + recent createdAt index must exist'
  );
});
