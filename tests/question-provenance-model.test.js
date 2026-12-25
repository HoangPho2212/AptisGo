const test = require('node:test');
const assert = require('node:assert/strict');

const Test = require('../server/src/models/Test');

const VALID_QUESTION = {
  skill: 'core',
  part: 1,
  questionType: 'mcq_single',
  prompt: 'Choose the correct option.',
  options: ['am', 'is', 'are'],
  correctAnswer: 'is',
};

function validTest(questions = [VALID_QUESTION]) {
  return new Test({
    title: 'Provenance Test',
    type: 'mock',
    targetCefr: 'B2',
    skillModules: ['core'],
    durationMinutes: 30,
    isPublished: false,
    questions,
  });
}

test('Question schema: hint and provenance fields default to null/false for existing questions', async () => {
  const testDocument = validTest();

  await testDocument.validate();
  const question = testDocument.questions[0];

  assert.equal(question.explanation, null);
  assert.equal(question.aiGenerated, false);
  assert.equal(question.model, null);
  assert.equal(question.promptVersion, null);
});

test('Question schema: stores trimmed explanation and AI provenance fields', async () => {
  const testDocument = validTest([
    {
      ...VALID_QUESTION,
      explanation: '  Use "is" with a third-person singular subject.  ',
      aiGenerated: true,
      model: '  gemini-3.5-flash-lite  ',
      promptVersion: '  qgen-v1  ',
    },
  ]);

  await testDocument.validate();
  const question = testDocument.questions[0];

  assert.equal(question.explanation, 'Use "is" with a third-person singular subject.');
  assert.equal(question.aiGenerated, true);
  assert.equal(question.model, 'gemini-3.5-flash-lite');
  assert.equal(question.promptVersion, 'qgen-v1');
});

test('Question schema: hint/provenance field types are explicit and visible', () => {
  const questionSchema = Test.schema.path('questions').schema;

  assert.equal(questionSchema.path('explanation').instance, 'String');
  assert.equal(questionSchema.path('aiGenerated').instance, 'Boolean');
  assert.equal(questionSchema.path('model').instance, 'String');
  assert.equal(questionSchema.path('promptVersion').instance, 'String');

  for (const field of ['explanation', 'aiGenerated', 'model', 'promptVersion']) {
    assert.notEqual(questionSchema.path(field).options.select, false, `${field} must stay visible`);
  }

  assert.equal(questionSchema.path('correctAnswer').options.select, false);
});

test('Question schema: accepts a human-authored fallback hint without AI provenance', async () => {
  const testDocument = validTest([
    {
      ...VALID_QUESTION,
      explanation: 'Read the subject before choosing the verb form.',
      aiGenerated: false,
    },
  ]);

  await testDocument.validate();
  const question = testDocument.questions[0];

  assert.equal(question.explanation, 'Read the subject before choosing the verb form.');
  assert.equal(question.aiGenerated, false);
  assert.equal(question.model, null);
  assert.equal(question.promptVersion, null);
});

test('Question schema: backward-compatible question payloads validate without the new keys', async () => {
  const testDocument = validTest([
    {
      skill: 'speaking',
      part: 1,
      questionType: 'audio_record',
      prompt: 'Introduce yourself.',
    },
  ]);

  await testDocument.validate();
  assert.equal(testDocument.questions[0].explanation, null);
  assert.equal(testDocument.questions[0].aiGenerated, false);
  assert.equal(testDocument.questions[0].model, null);
  assert.equal(testDocument.questions[0].promptVersion, null);
});
