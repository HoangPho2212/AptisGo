const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DEFAULT_TUTOR_FALLBACK,
  TutorQuestionNotFoundError,
  buildTutorQuestionContext,
  buildTutorSystemPrompt,
  correctOptionTextsFor,
  fallbackReplyFor,
  replyRevealsAnswer,
} = require('../server/src/services/tutorService');

const QUESTION_ID = '507f1f77bcf86cd7994398a1';

function makeQuestion(overrides = {}) {
  return {
    _id: QUESTION_ID,
    skill: 'core',
    part: 1,
    questionType: 'mcq_single',
    prompt: 'Choose the correct option: The report ___ by the manager.',
    contextPassage: 'The report was completed on Monday.',
    options: ['was reviewed', 'were reviewed', 'has reviewed'],
    correctAnswer: 'was reviewed',
    explanation: '  The report is singular, so use the singular passive form.  ',
    ...overrides,
  };
}

test('tutor service exports a readable question-not-found error', () => {
  const error = new TutorQuestionNotFoundError();

  assert.ok(error instanceof Error);
  assert.equal(error.statusCode, 404);
  assert.equal(error.message, 'Question not found');
});

test('buildTutorQuestionContext includes type, prompt, passage, and options without answer fields', () => {
  const question = makeQuestion();
  const context = buildTutorQuestionContext(question);

  assert.match(context, /Question type: mcq_single/);
  assert.match(context, /Skill: core part 1/);
  assert.match(context, /Prompt: Choose the correct option: The report ___ by the manager\./);
  assert.match(context, /Passage: The report was completed on Monday\./);
  assert.match(context, /was reviewed/);
  assert.match(context, /were reviewed/);
  assert.match(context, /has reviewed/);
  assert.equal(context.includes('correctAnswer'), false);
  assert.equal(
    context.includes('The report is singular'),
    false,
    'fallback explanation is not sent'
  );

  const noPassage = buildTutorQuestionContext(makeQuestion({ contextPassage: null, options: [] }));

  assert.match(noPassage, /Passage: None/);
  assert.match(noPassage, /Options: None/);
});

test('buildTutorQuestionContext includes dropdown choices without dropdown answers', () => {
  const question = makeQuestion({
    skill: 'reading',
    part: 2,
    questionType: 'dropdown_cloze',
    prompt: 'Complete the notice.',
    contextPassage: null,
    options: [],
    dropdownSets: [
      {
        prompt: 'Gap [1]',
        options: ['opens', 'closed'],
        correctAnswer: 'opens',
      },
    ],
  });
  const context = buildTutorQuestionContext(question);

  assert.match(context, /Dropdown sets:/);
  assert.match(context, /Gap \[1\]: \["opens","closed"\]/);
  assert.equal(context.includes('correctAnswer'), false);
});

test('buildTutorSystemPrompt enforces Socratic rules and adds a strict retry warning', () => {
  const question = makeQuestion();
  const prompt = buildTutorSystemPrompt(question);

  assert.match(prompt, /Socratic English tutor/i);
  assert.match(prompt, /Guide the student with questions/i);
  assert.match(prompt, /rule or formula/i);
  assert.match(prompt, /worked example/i);
  assert.match(prompt, /different numbers|different words/i);
  assert.match(prompt, /NEVER state the correct option or the final answer/i);
  assert.match(prompt, /Question type: mcq_single/);
  assert.match(prompt, /The report was completed on Monday\./);
  assert.match(prompt, /was reviewed/);
  assert.equal(prompt.includes('correctAnswer'), false);
  assert.equal(prompt.includes('The report is singular'), false);

  const strict = buildTutorSystemPrompt(question, { strict: true });

  assert.notEqual(strict, prompt);
  assert.match(strict, /STRICT|previous response revealed|must not/i);
  assert.match(strict, /Question type: mcq_single/);
  assert.equal(strict.includes('correctAnswer'), false);
});

test('correctOptionTextsFor resolves mcq answers by text or index and dropdown set answers', () => {
  assert.deepEqual(correctOptionTextsFor(makeQuestion()), ['was reviewed']);
  assert.deepEqual(correctOptionTextsFor(makeQuestion({ correctAnswer: 1 })), ['were reviewed']);
  assert.deepEqual(correctOptionTextsFor(makeQuestion({ correctAnswer: 9 })), []);
  assert.deepEqual(
    correctOptionTextsFor(
      makeQuestion({
        questionType: 'dropdown_cloze',
        correctAnswer: undefined,
        dropdownSets: [
          { options: ['opens', 'closed'], correctAnswer: 'opens' },
          { options: ['until', 'during'], correctAnswer: 0 },
        ],
      })
    ),
    ['opens', 'until']
  );
  assert.deepEqual(
    correctOptionTextsFor(makeQuestion({ correctAnswer: undefined, options: [] })),
    []
  );
  assert.deepEqual(correctOptionTextsFor(null), []);
});

test('replyRevealsAnswer detects correct option phrases with case and whitespace normalization', () => {
  assert.equal(replyRevealsAnswer('The answer is was reviewed.', ['was reviewed']), true);
  assert.equal(replyRevealsAnswer('THE REPORT WAS REVIEWED.', ['was reviewed']), true);
  assert.equal(replyRevealsAnswer('It should be was   reviewed here.', ['was reviewed']), true);
  assert.equal(replyRevealsAnswer('Maybe at a train station?', ['At a train station']), true);
  assert.equal(replyRevealsAnswer('Try was reviewed.', ['was reviewed', 'were reviewed']), true);
});

test('replyRevealsAnswer ignores clean replies and partial-word matches', () => {
  assert.equal(
    replyRevealsAnswer(
      'Check the subject and choose the past passive form. What tense does the passage use?',
      ['was reviewed']
    ),
    false
  );
  assert.equal(replyRevealsAnswer('This question asks about verb forms.', ['is']), false);
  assert.equal(replyRevealsAnswer('Use the singular form.', ['is'.repeat(1)]), false);
  assert.equal(replyRevealsAnswer('', ['was reviewed']), false);
  assert.equal(replyRevealsAnswer(null, ['was reviewed']), false);
  assert.equal(replyRevealsAnswer('Any reply.', []), false);
  assert.equal(replyRevealsAnswer('Any reply.', null), false);
});

test('fallbackReplyFor prefers the trimmed explanation and falls back safely', () => {
  assert.equal(
    fallbackReplyFor(makeQuestion()),
    'The report is singular, so use the singular passive form.'
  );
  assert.equal(fallbackReplyFor(makeQuestion({ explanation: '   ' })), DEFAULT_TUTOR_FALLBACK);
  assert.equal(fallbackReplyFor(makeQuestion({ explanation: null })), DEFAULT_TUTOR_FALLBACK);
  assert.equal(fallbackReplyFor(null), DEFAULT_TUTOR_FALLBACK);
  assert.equal(DEFAULT_TUTOR_FALLBACK.length > 0, true);
  assert.match(DEFAULT_TUTOR_FALLBACK, /can't reveal the answer/i);
});
