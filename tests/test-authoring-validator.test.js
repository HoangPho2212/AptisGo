const test = require('node:test');
const assert = require('node:assert/strict');

const { validateTestAuthoringBody } = require('../server/src/validators/testAuthoringValidator');

const QUESTION_ID = '507f1f77bcf86cd7994392a1';
const SECOND_QUESTION_ID = '507f1f77bcf86cd7994392a2';

function validQuestion(overrides = {}) {
  return {
    skill: 'core',
    part: 1,
    questionType: 'mcq_single',
    prompt: 'Choose the correct option.',
    options: ['am', 'is', 'are'],
    correctAnswer: 'is',
    ...overrides,
  };
}

function validTest(overrides = {}) {
  return {
    title: 'Mock Exam C1 (draft)',
    description: 'A complete authoring payload.',
    type: 'mock',
    targetCefr: 'C1',
    skillModules: ['core', 'reading', 'writing', 'speaking'],
    durationMinutes: 90,
    isPublished: false,
    questions: [validQuestion()],
    ...overrides,
  };
}

function errorsFor(body) {
  return validateTestAuthoringBody(body).errors;
}

function hasError(errors, needle) {
  return errors.some((error) => error.includes(needle));
}

function questionErrors(question) {
  return errorsFor(validTest({ questions: [question] }));
}

test('validateTestAuthoringBody accepts all seven question types and applies defaults', () => {
  const result = validateTestAuthoringBody(
    validTest({
      title: '  Authored Mock  ',
      description: '  ',
      targetCefr: undefined,
      skillModules: undefined,
      isPublished: undefined,
      questions: [
        validQuestion(),
        {
          skill: 'reading',
          part: 2,
          questionType: 'dropdown_match',
          prompt: 'Match each display to its place.',
          dropdownSets: [
            { prompt: 'Borrow books', options: ['Library', 'Airport'], correctAnswer: 'Library' },
          ],
        },
        {
          skill: 'reading',
          part: 4,
          questionType: 'dropdown_cloze',
          prompt: 'Complete the notice.',
          dropdownSets: [{ prompt: 'Gap 1', options: ['opens', 'closed'], correctAnswer: 'opens' }],
        },
        {
          skill: 'core',
          part: 2,
          questionType: 'sentence_order',
          prompt: 'Put the story in order.',
          sentences: [
            { order: 1, text: 'First sentence.', isFixed: true },
            { order: 2, text: 'Second sentence.' },
          ],
        },
        {
          skill: 'writing',
          part: 1,
          questionType: 'short_fields',
          prompt: 'Complete the form.',
          formFields: [{ fieldId: 'name', label: 'Full name' }],
        },
        {
          skill: 'writing',
          part: 4,
          questionType: 'essay_text',
          prompt: 'Write an email.',
          minWords: 80,
          maxWords: 120,
        },
        {
          skill: 'speaking',
          part: 4,
          questionType: 'audio_record',
          prompt: 'Describe your plans.',
          prepTimeSeconds: 60,
          recordTimeSeconds: 120,
        },
      ],
    })
  );

  assert.deepEqual(result.errors, []);
  assert.equal(result.value.title, 'Authored Mock');
  assert.equal(result.value.description, null);
  assert.equal(result.value.targetCefr, 'B2');
  assert.deepEqual(result.value.skillModules, []);
  assert.equal(result.value.isPublished, true);
  assert.equal(result.value.durationMinutes, 90);
  assert.equal(result.value.questions.length, 7);

  const mcq = result.value.questions[0];

  assert.deepEqual(mcq, {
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
  });

  const dropdown = result.value.questions[1];

  assert.deepEqual(dropdown.dropdownSets, [
    { prompt: 'Borrow books', options: ['Library', 'Airport'], correctAnswer: 'Library' },
  ]);

  const sentence = result.value.questions[3];

  assert.deepEqual(sentence.sentences, [
    { order: 1, text: 'First sentence.', isFixed: true },
    { order: 2, text: 'Second sentence.', isFixed: false },
  ]);

  const shortFields = result.value.questions[4];

  assert.deepEqual(shortFields.formFields, [
    { fieldId: 'name', label: 'Full name', minWords: 1, maxWords: 5 },
  ]);

  const essay = result.value.questions[5];

  assert.equal(essay.minWords, 80);
  assert.equal(essay.maxWords, 120);
  assert.equal('correctAnswer' in essay, false);

  const audio = result.value.questions[6];

  assert.equal(audio.prepTimeSeconds, 60);
  assert.equal(audio.recordTimeSeconds, 120);
  assert.equal('correctAnswer' in audio, false);
});

test('validateTestAuthoringBody preserves optional question ids and ignores unknown fields', () => {
  const result = validateTestAuthoringBody(
    validTest({
      id: 'client-owned-test-id',
      __v: 9,
      createdAt: 'client-date',
      questions: [
        {
          ...validQuestion({ prompt: '  Trim me.  ' }),
          id: QUESTION_ID,
          _id: 'ignored',
          unknown: 'ignored',
        },
      ],
    })
  );

  assert.deepEqual(result.errors, []);
  assert.equal('id' in result.value, false);
  assert.equal('__v' in result.value, false);
  assert.equal('createdAt' in result.value, false);
  assert.equal(result.value.questions[0].id, QUESTION_ID);
  assert.equal(result.value.questions[0]._id, undefined);
  assert.equal(result.value.questions[0].unknown, undefined);
  assert.equal(result.value.questions[0].prompt, 'Trim me.');
});

test('validateTestAuthoringBody ignores client correctAnswer on manual and dropdown parent questions', () => {
  const result = validateTestAuthoringBody(
    validTest({
      questions: [
        validQuestion({
          skill: 'writing',
          part: 4,
          questionType: 'essay_text',
          prompt: 'Write an essay.',
          options: ['ignored'],
          correctAnswer: 'should not be stored',
        }),
      ],
    })
  );

  assert.deepEqual(result.errors, []);
  assert.equal('correctAnswer' in result.value.questions[0], false);
  assert.deepEqual(result.value.questions[0].options, []);
});

test('validateTestAuthoringBody rejects non-object bodies and missing top-level fields', () => {
  for (const body of [undefined, null, [], 'test', 42]) {
    assert.ok(hasError(errorsFor(body), 'request body'));
  }

  const result = validateTestAuthoringBody({});
  const body = result.value;

  assert.equal(body, null);
  assert.ok(hasError(result.errors, 'title'));
  assert.ok(hasError(result.errors, 'type'));
  assert.ok(hasError(result.errors, 'durationMinutes'));
  assert.ok(hasError(result.errors, 'questions'));
});

test('validateTestAuthoringBody validates top-level enums, duration, modules, and payload types', () => {
  assert.ok(hasError(errorsFor(validTest({ title: '   ' })), 'title'));
  assert.ok(hasError(errorsFor(validTest({ title: 12 })), 'title'));
  assert.ok(hasError(errorsFor(validTest({ type: 'quiz' })), 'type'));
  assert.ok(hasError(errorsFor(validTest({ targetCefr: 'A2' })), 'targetCefr'));
  assert.ok(hasError(errorsFor(validTest({ description: 42 })), 'description'));

  for (const durationMinutes of [undefined, null, 0, -5, 1.5, '90']) {
    assert.ok(
      hasError(errorsFor(validTest({ durationMinutes })), 'durationMinutes'),
      `${durationMinutes} must fail`
    );
  }

  for (const skillModules of ['core', { 0: 'core' }, ['grammar'], ['core', 'core']]) {
    assert.ok(
      hasError(errorsFor(validTest({ skillModules })), 'skillModules'),
      `${JSON.stringify(skillModules)} must fail`
    );
  }

  assert.ok(hasError(errorsFor(validTest({ isPublished: 'yes' })), 'isPublished'));
  assert.ok(hasError(errorsFor(validTest({ questions: {} })), 'questions'));
});

test('validateTestAuthoringBody requires questions for published tests but allows empty drafts', () => {
  assert.ok(
    hasError(errorsFor(validTest({ isPublished: true, questions: [] })), 'at least one question')
  );
  assert.ok(
    hasError(
      errorsFor(validTest({ isPublished: true, questions: undefined })),
      'at least one question'
    )
  );

  const draft = validateTestAuthoringBody(validTest({ isPublished: false, questions: [] }));

  assert.deepEqual(draft.errors, []);
  assert.deepEqual(draft.value.questions, []);
});

test('validateTestAuthoringBody rejects invalid and duplicate question ids', () => {
  assert.ok(hasError(questionErrors(validQuestion({ id: 'abc' })), 'questions[0].id'));

  const errors = errorsFor(
    validTest({
      questions: [validQuestion({ id: QUESTION_ID }), validQuestion({ id: QUESTION_ID })],
    })
  );

  assert.ok(hasError(errors, 'questions[1].id is a duplicate'));
  assert.equal(
    errorsFor(
      validTest({
        questions: [validQuestion({ id: QUESTION_ID }), validQuestion({ id: SECOND_QUESTION_ID })],
      })
    ).length,
    0
  );
});

test('validateTestAuthoringBody rejects a question without a prompt (TC10)', () => {
  const errors = questionErrors(validQuestion({ prompt: undefined }));

  assert.ok(hasError(errors, 'questions[0].prompt is required'));

  const blank = questionErrors(validQuestion({ prompt: '   ' }));

  assert.ok(hasError(blank, 'questions[0].prompt is required'));
});

test('validateTestAuthoringBody validates common question fields and timing bounds', () => {
  assert.ok(hasError(questionErrors('question'), 'questions[0]'));
  assert.ok(hasError(questionErrors(validQuestion({ skill: 'grammar' })), 'skill'));
  assert.ok(hasError(questionErrors(validQuestion({ part: 5 })), 'part'));
  assert.ok(hasError(questionErrors(validQuestion({ questionType: 'essay' })), 'questionType'));
  assert.ok(hasError(questionErrors(validQuestion({ contextPassage: 42 })), 'contextPassage'));
  assert.ok(hasError(questionErrors(validQuestion({ mediaUrl: 42 })), 'mediaUrl'));

  for (const prepTimeSeconds of [-1, 121, 1.5, '10']) {
    assert.ok(
      hasError(questionErrors(validQuestion({ prepTimeSeconds })), 'prepTimeSeconds'),
      `${prepTimeSeconds} must fail`
    );
  }

  for (const recordTimeSeconds of [9, 121, 45.5, '45']) {
    assert.ok(
      hasError(questionErrors(validQuestion({ recordTimeSeconds })), 'recordTimeSeconds'),
      `${recordTimeSeconds} must fail`
    );
  }

  assert.equal(
    questionErrors(validQuestion({ prepTimeSeconds: 0, recordTimeSeconds: 10 })).length,
    0
  );
  assert.equal(
    questionErrors(validQuestion({ prepTimeSeconds: 120, recordTimeSeconds: 120 })).length,
    0
  );
});

test('validateTestAuthoringBody validates mcq_single options and answer key', () => {
  for (const options of [undefined, [], ['only one'], ['a', 'a'], ['a', '   '], 'a,b']) {
    assert.ok(
      hasError(questionErrors(validQuestion({ options })), 'questions[0].options'),
      `${JSON.stringify(options)} must fail`
    );
  }

  assert.ok(hasError(questionErrors(validQuestion({ correctAnswer: 'was' })), 'correctAnswer'));
  assert.ok(hasError(questionErrors(validQuestion({ correctAnswer: undefined })), 'correctAnswer'));
  assert.ok(hasError(questionErrors(validQuestion({ correctAnswer: 1 })), 'correctAnswer'));
});

test('validateTestAuthoringBody validates dropdown question sets', () => {
  for (const questionType of ['dropdown_match', 'dropdown_cloze']) {
    const base = {
      skill: 'reading',
      part: 2,
      questionType,
      prompt: 'Choose the right word.',
    };

    assert.ok(
      hasError(questionErrors({ ...base, dropdownSets: undefined }), 'dropdownSets'),
      questionType
    );
    assert.ok(
      hasError(questionErrors({ ...base, dropdownSets: [] }), 'dropdownSets'),
      questionType
    );
    assert.ok(
      hasError(
        questionErrors({
          ...base,
          dropdownSets: [{ prompt: 'Gap', options: ['a'], correctAnswer: 'a' }],
        }),
        'dropdownSets[0].options'
      )
    );
    assert.ok(
      hasError(
        questionErrors({
          ...base,
          dropdownSets: [{ prompt: 'Gap', options: ['a', 'a'], correctAnswer: 'a' }],
        }),
        'dropdownSets[0].options'
      )
    );
    assert.ok(
      hasError(
        questionErrors({
          ...base,
          dropdownSets: [{ prompt: 'Gap', options: ['a', 'b'], correctAnswer: 'c' }],
        }),
        'dropdownSets[0].correctAnswer'
      )
    );
  }
});

test('validateTestAuthoringBody validates sentence_order entries', () => {
  const base = {
    skill: 'core',
    part: 2,
    questionType: 'sentence_order',
    prompt: 'Order the sentences.',
  };
  const sentence = (overrides = {}) => ({ order: 1, text: 'First.', ...overrides });

  for (const sentences of [undefined, [], [sentence()]]) {
    assert.ok(
      hasError(questionErrors({ ...base, sentences }), 'questions[0].sentences'),
      `${JSON.stringify(sentences)} must fail`
    );
  }

  assert.ok(
    hasError(
      questionErrors({
        ...base,
        sentences: [sentence({ order: 0 }), sentence({ order: 2, text: 'Second.' })],
      }),
      'sentences[0].order'
    )
  );
  assert.ok(
    hasError(
      questionErrors({
        ...base,
        sentences: [sentence(), sentence({ text: 'Second.' })],
      }),
      'sentences[1].order is a duplicate'
    )
  );
  assert.ok(
    hasError(
      questionErrors({
        ...base,
        sentences: [sentence({ text: '   ' }), sentence({ order: 2, text: 'Second.' })],
      }),
      'sentences[0].text'
    )
  );
  assert.ok(
    hasError(
      questionErrors({
        ...base,
        sentences: [sentence({ isFixed: 'yes' }), sentence({ order: 2, text: 'Second.' })],
      }),
      'sentences[0].isFixed'
    )
  );
});

test('validateTestAuthoringBody validates short_fields form fields', () => {
  const base = {
    skill: 'writing',
    part: 1,
    questionType: 'short_fields',
    prompt: 'Complete the form.',
  };
  const field = (overrides = {}) => ({ fieldId: 'name', label: 'Name', ...overrides });

  for (const formFields of [undefined, [], [field({ fieldId: '  ' })], [field({ label: '  ' })]]) {
    assert.ok(
      hasError(questionErrors({ ...base, formFields }), 'formFields'),
      `${JSON.stringify(formFields)} must fail`
    );
  }

  assert.ok(
    hasError(
      questionErrors({ ...base, formFields: [field(), field({ label: 'Again' })] }),
      'duplicate fieldId'
    )
  );
  assert.ok(
    hasError(questionErrors({ ...base, formFields: [field({ minWords: 0 })] }), 'minWords')
  );
  assert.ok(
    hasError(
      questionErrors({ ...base, formFields: [field({ minWords: 4, maxWords: 3 })] }),
      'maxWords'
    )
  );

  const valid = validateTestAuthoringBody(
    validTest({ questions: [{ ...base, formFields: [field()] }] })
  );

  assert.deepEqual(valid.errors, []);
  assert.deepEqual(valid.value.questions[0].formFields, [
    { fieldId: 'name', label: 'Name', minWords: 1, maxWords: 5 },
  ]);
});

test('validateTestAuthoringBody validates essay word limits and audio timing', () => {
  const essayBase = {
    skill: 'writing',
    part: 4,
    questionType: 'essay_text',
    prompt: 'Write an email.',
  };

  for (const overrides of [
    { minWords: 0 },
    { maxWords: 0 },
    { minWords: 2.5 },
    { minWords: 80, maxWords: 80 },
    { minWords: 80, maxWords: 60 },
  ]) {
    assert.ok(
      hasError(questionErrors({ ...essayBase, ...overrides }), 'Words'),
      JSON.stringify(overrides)
    );
  }

  const validEssay = validateTestAuthoringBody(
    validTest({ questions: [{ ...essayBase, minWords: 80, maxWords: 120 }] })
  );

  assert.deepEqual(validEssay.errors, []);

  const audioBase = {
    skill: 'speaking',
    part: 1,
    questionType: 'audio_record',
    prompt: 'Introduce yourself.',
  };

  assert.ok(hasError(questionErrors({ ...audioBase, recordTimeSeconds: 5 }), 'recordTimeSeconds'));
  assert.ok(hasError(questionErrors({ ...audioBase, prepTimeSeconds: 130 }), 'prepTimeSeconds'));
});
