import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_ERROR_MESSAGE,
  GENERATOR_CEFR_LEVELS,
  GENERATOR_PARTS,
  GENERATOR_QUESTION_TYPES,
  GENERATOR_SKILLS,
  MAX_GENERATED_QUESTIONS,
  MAX_GENERATOR_TOPIC_LENGTH,
  TEST_TARGET_CEFRS,
  TEST_TYPES,
  buildDraftPayload,
  createAdminTestBankViewState,
  isDraftSaveDisabled,
  isGenerationPayload,
  isGenerationSubmitDisabled,
  isSavedDraftPayload,
  removePreviewQuestion,
  validateDraftForSave,
  validateGeneratorForm,
  withDraftField,
  withDraftSaved,
  withDraftValidationErrors,
  withDropdownSetField,
  withDropdownSetOption,
  withFormFieldField,
  withGeneratedQuestions,
  withGenerationError,
  withGenerationStarted,
  withGeneratorField,
  withGeneratorValidationErrors,
  withQuestionCorrectIndex,
  withQuestionField,
  withQuestionOption,
  withSaveError,
  withSaveStarted,
  withSentenceField,
} from '../client/src/admin/adminTestBankViewState.js';

const require = createRequire(import.meta.url);
const {
  GENERATOR_CEFR_LEVELS: SERVER_GENERATOR_CEFR_LEVELS,
  MAX_GENERATED_QUESTIONS: SERVER_MAX_GENERATED_QUESTIONS,
  MAX_GENERATOR_TOPIC_LENGTH: SERVER_MAX_GENERATOR_TOPIC_LENGTH,
} = require('../server/src/validators/questionGeneratorValidator.js');
const {
  QUESTION_PARTS: SERVER_QUESTION_PARTS,
  QUESTION_SKILLS: SERVER_QUESTION_SKILLS,
  QUESTION_TYPES: SERVER_QUESTION_TYPES,
} = require('../server/src/models/Test.js');

const VALID_MCQ = {
  skill: 'core',
  part: 1,
  questionType: 'mcq_single',
  prompt: 'Choose the correct option: If I ___ more time, I would travel.',
  contextPassage: null,
  options: ['had', 'have', 'will have'],
  correctAnswer: 0,
};

const VALID_DROPDOWN = {
  skill: 'reading',
  part: 2,
  questionType: 'dropdown_cloze',
  prompt: 'Complete the notice.',
  contextPassage: 'The library opens at nine.',
  dropdownSets: [
    { prompt: 'Gap 1', options: ['opens', 'opened'], correctAnswer: 'opens' },
    { prompt: 'Gap 2', options: ['until', 'during'], correctAnswer: 'until' },
  ],
};

const VALID_SENTENCE = {
  skill: 'reading',
  part: 2,
  questionType: 'sentence_order',
  prompt: 'Put the sentences in order.',
  contextPassage: null,
  sentences: [
    { order: 1, text: 'First.', isFixed: true },
    { order: 2, text: 'Second.', isFixed: false },
  ],
};

const VALID_SHORT_FIELDS = {
  skill: 'writing',
  part: 1,
  questionType: 'short_fields',
  prompt: 'Complete the registration form.',
  contextPassage: null,
  formFields: [
    { fieldId: 'name', label: 'Full name', minWords: 1, maxWords: 5 },
    { fieldId: 'city', label: 'City', minWords: 1, maxWords: 3 },
  ],
};

const VALID_ESSAY = {
  skill: 'writing',
  part: 2,
  questionType: 'essay_text',
  prompt: 'Write an email to a friend.',
  contextPassage: null,
  minWords: 20,
  maxWords: 30,
};

const VALID_AUDIO = {
  skill: 'speaking',
  part: 4,
  questionType: 'audio_record',
  prompt: 'Talk about a memorable journey.',
  contextPassage: null,
  prepTimeSeconds: 60,
  recordTimeSeconds: 120,
};

function generationPayload(questions = [VALID_MCQ], dropped = 0) {
  return { questions, dropped };
}

function readyState(questions = [VALID_MCQ], dropped = 0) {
  return withGeneratedQuestions(
    createAdminTestBankViewState(),
    generationPayload(questions, dropped)
  );
}

function titledState(questions = [VALID_MCQ]) {
  return withDraftField(readyState(questions), 'title', 'Second conditional practice (draft)');
}

function errorText(errors) {
  return Array.isArray(errors) ? errors.join(' | ') : Object.values(errors).join(' | ');
}

describe('AdminTestBankViewState contracts', () => {
  it('pins generator and draft constants to the server contracts', () => {
    expect(GENERATOR_SKILLS).toEqual([...SERVER_QUESTION_SKILLS]);
    expect(GENERATOR_PARTS).toEqual([...SERVER_QUESTION_PARTS]);
    expect(GENERATOR_QUESTION_TYPES).toEqual([...SERVER_QUESTION_TYPES]);
    expect(GENERATOR_CEFR_LEVELS).toEqual([...SERVER_GENERATOR_CEFR_LEVELS]);
    expect(MAX_GENERATOR_TOPIC_LENGTH).toBe(SERVER_MAX_GENERATOR_TOPIC_LENGTH);
    expect(MAX_GENERATED_QUESTIONS).toBe(SERVER_MAX_GENERATED_QUESTIONS);
    expect(TEST_TYPES).toEqual(['diagnostic', 'mock', 'practice']);
    expect(TEST_TARGET_CEFRS).toEqual(['B1', 'B2', 'C1']);
  });

  it('creates the documented initial ViewState', () => {
    expect(createAdminTestBankViewState()).toEqual({
      generator: {
        skill: 'core',
        part: 1,
        questionType: 'mcq_single',
        cefr: 'B2',
        topic: '',
        count: 1,
      },
      generatorErrors: {},
      generationStatus: 'idle',
      generationError: null,
      preview: { questions: [], dropped: 0 },
      draft: {
        title: '',
        description: '',
        type: 'practice',
        targetCefr: 'B2',
        durationMinutes: 30,
      },
      validationErrors: [],
      saveStatus: 'idle',
      saveError: null,
      savedDraft: null,
    });
  });

  it('validates the generator form and trims the topic', () => {
    const valid = validateGeneratorForm({
      skill: 'core',
      part: 1,
      questionType: 'mcq_single',
      cefr: 'B2',
      topic: '  second conditional  ',
      count: 2,
    });

    expect(valid.errors).toEqual({});
    expect(valid.value).toEqual({
      skill: 'core',
      part: 1,
      questionType: 'mcq_single',
      cefr: 'B2',
      topic: 'second conditional',
      count: 2,
    });

    const empty = validateGeneratorForm(createAdminTestBankViewState().generator);

    expect(empty.value).toBeNull();
    expect(empty.errors.topic).toMatch(/topic is required/i);

    const invalid = validateGeneratorForm({
      skill: 'grammar',
      part: 5,
      questionType: 'essay',
      cefr: 'C2',
      topic: 'x'.repeat(MAX_GENERATOR_TOPIC_LENGTH + 1),
      count: 11,
    });

    expect(invalid.value).toBeNull();
    for (const field of ['skill', 'part', 'questionType', 'cefr', 'topic', 'count']) {
      expect(invalid.errors[field], field).toBeTruthy();
    }
    expect(invalid.errors.topic).toMatch(/at most 200/i);
    expect(invalid.errors.count).toMatch(/between 1 and 10/i);

    for (const count of [0, 1.5, '2', null]) {
      expect(
        validateGeneratorForm({
          ...createAdminTestBankViewState().generator,
          topic: 'second conditional',
          count,
        }).errors.count
      ).toBeTruthy();
    }
  });

  it('updates generator fields immutably and clears field/request errors', () => {
    const initial = withGeneratorValidationErrors(
      withGenerationError(createAdminTestBankViewState(), { message: 'Provider down' }),
      { topic: 'Topic is required.' }
    );
    const updated = withGeneratorField(initial, 'topic', 'second conditional');

    expect(updated).not.toBe(initial);
    expect(updated.generator).toEqual({ ...initial.generator, topic: 'second conditional' });
    expect(updated.generatorErrors).toEqual({});
    expect(updated.generationError).toBeNull();
    expect(initial.generator.topic).toBe('');

    expect(withGeneratorField(initial, 'unknown', 'value')).toBe(initial);
  });

  it('recognizes generation payloads and normalizes editable preview copies', () => {
    const payload = generationPayload(
      [{ ...VALID_MCQ, options: [...VALID_MCQ.options] }, VALID_DROPDOWN],
      2
    );

    expect(isGenerationPayload(payload)).toBe(true);
    expect(isGenerationPayload({ questions: [], dropped: 0 })).toBe(true);

    for (const invalid of [
      null,
      undefined,
      [],
      {},
      { questions: 'none', dropped: 0 },
      { questions: [null], dropped: 0 },
      { questions: [], dropped: -1 },
      { questions: [], dropped: 1.5 },
      { questions: [] },
    ]) {
      expect(isGenerationPayload(invalid), JSON.stringify(invalid)).toBe(false);
    }

    const state = withGeneratedQuestions(createAdminTestBankViewState(), payload);

    expect(state.generationStatus).toBe('idle');
    expect(state.generationError).toBeNull();
    expect(state.preview.dropped).toBe(2);
    expect(state.preview.questions).toHaveLength(2);
    expect(state.preview.questions[0]).toEqual({
      skill: 'core',
      part: 1,
      questionType: 'mcq_single',
      prompt: VALID_MCQ.prompt,
      contextPassage: '',
      mediaUrl: '',
      prepTimeSeconds: '',
      recordTimeSeconds: '',
      minWords: '',
      maxWords: '',
      options: ['had', 'have', 'will have'],
      correctAnswer: 0,
      dropdownSets: [],
      sentences: [],
      formFields: [],
    });
    expect(state.preview.questions[1].dropdownSets).toEqual([
      { prompt: 'Gap 1', options: ['opens', 'opened'], correctAnswer: 'opens' },
      { prompt: 'Gap 2', options: ['until', 'during'], correctAnswer: 'until' },
    ]);

    payload.questions[0].options.push('mutated');
    expect(state.preview.questions[0].options).toEqual(['had', 'have', 'will have']);
  });

  it('tracks generation pending, error, retry, and incomplete payload states', () => {
    const pending = withGenerationStarted(titledState());

    expect(pending.generationStatus).toBe('generating');
    expect(pending.generationError).toBeNull();
    expect(pending.savedDraft).toBeNull();
    expect(pending.preview.questions).toHaveLength(1);
    expect(isGenerationSubmitDisabled(pending)).toBe(true);
    expect(isGenerationSubmitDisabled(readyState())).toBe(false);

    const failed = withGenerationError(pending, {
      message: 'AI provider is unavailable',
      details: ['HTTP 503'],
    });

    expect(failed.generationStatus).toBe('error');
    expect(failed.generationError).toEqual({
      message: 'AI provider is unavailable',
      details: ['HTTP 503'],
    });
    expect(failed.preview.questions).toHaveLength(1);
    expect(isGenerationSubmitDisabled(failed)).toBe(false);

    const defaulted = withGenerationError(readyState(), {});
    expect(defaulted.generationError).toEqual({
      message: DEFAULT_ERROR_MESSAGE,
      details: [],
    });

    const incomplete = withGeneratedQuestions(createAdminTestBankViewState(), {
      questions: 'not an array',
      dropped: 0,
    });

    expect(incomplete.generationStatus).toBe('error');
    expect(incomplete.generationError).toEqual({
      message: 'The generated questions response was incomplete.',
      details: [],
    });
    expect(incomplete.preview.questions).toEqual([]);
  });

  it('edits preview fields immutably and clears previous save feedback', () => {
    const saved = withDraftSaved(titledState(), {
      id: 'test-1',
      title: 'Second conditional practice (draft)',
      isPublished: false,
      questionCount: 1,
    });
    const invalid = withDraftValidationErrors(saved, ['Draft title is required.']);
    const editedPrompt = withQuestionField(invalid, 0, 'prompt', 'Edited prompt.');

    expect(editedPrompt).not.toBe(invalid);
    expect(editedPrompt.preview.questions[0].prompt).toBe('Edited prompt.');
    expect(editedPrompt.validationErrors).toEqual([]);
    expect(editedPrompt.savedDraft).toBeNull();
    expect(editedPrompt.saveError).toBeNull();
    expect(invalid.preview.questions[0].prompt).toBe(VALID_MCQ.prompt);

    const editedOption = withQuestionOption(editedPrompt, 0, 1, 'had had');
    expect(editedOption.preview.questions[0].options).toEqual(['had', 'had had', 'will have']);

    const chosen = withQuestionCorrectIndex(editedOption, 0, '1');
    expect(chosen.preview.questions[0].correctAnswer).toBe(1);

    const contextEdited = withQuestionField(chosen, 0, 'contextPassage', 'A passage.');
    expect(contextEdited.preview.questions[0].contextPassage).toBe('A passage.');

    expect(withQuestionField(chosen, 9, 'prompt', 'None')).toBe(chosen);
    expect(withQuestionOption(chosen, 0, 9, 'None')).toBe(chosen);
    expect(withQuestionCorrectIndex(chosen, 9, 0)).toBe(chosen);
  });

  it('edits dropdown, sentence, and short-field preview entries', () => {
    const state = readyState([VALID_DROPDOWN, VALID_SENTENCE, VALID_SHORT_FIELDS]);

    const dropdownPrompt = withDropdownSetField(state, 0, 0, 'prompt', 'Opening time');
    expect(dropdownPrompt.preview.questions[0].dropdownSets[0].prompt).toBe('Opening time');

    const dropdownOption = withDropdownSetOption(dropdownPrompt, 0, 0, 1, 'closed');
    expect(dropdownOption.preview.questions[0].dropdownSets[0].options).toEqual([
      'opens',
      'closed',
    ]);

    const dropdownAnswer = withDropdownSetField(dropdownOption, 0, 0, 'correctAnswer', 'closed');
    expect(dropdownAnswer.preview.questions[0].dropdownSets[0].correctAnswer).toBe('closed');

    expect(withDropdownSetField(dropdownAnswer, 0, 0, 'options', [])).toBe(dropdownAnswer);
    expect(withDropdownSetOption(dropdownAnswer, 0, 0, 9, 'x')).toBe(dropdownAnswer);
    expect(withDropdownSetField(dropdownAnswer, 9, 0, 'prompt', 'x')).toBe(dropdownAnswer);

    const sentenceText = withSentenceField(state, 1, 0, 'text', 'Opening sentence.');
    expect(sentenceText.preview.questions[1].sentences[0].text).toBe('Opening sentence.');

    const sentenceOrder = withSentenceField(sentenceText, 1, 1, 'order', '3');
    expect(sentenceOrder.preview.questions[1].sentences[1].order).toBe(3);

    const sentenceFixed = withSentenceField(sentenceOrder, 1, 0, 'isFixed', false);
    expect(sentenceFixed.preview.questions[1].sentences[0].isFixed).toBe(false);
    expect(withSentenceField(sentenceFixed, 1, 9, 'text', 'x')).toBe(sentenceFixed);

    const fieldLabel = withFormFieldField(state, 2, 0, 'label', 'Legal name');
    expect(fieldLabel.preview.questions[2].formFields[0].label).toBe('Legal name');

    const fieldMin = withFormFieldField(fieldLabel, 2, 0, 'minWords', '2');
    expect(fieldMin.preview.questions[2].formFields[0].minWords).toBe(2);

    const fieldMax = withFormFieldField(fieldMin, 2, 0, 'maxWords', '');
    expect(fieldMax.preview.questions[2].formFields[0].maxWords).toBe('');
    expect(withFormFieldField(fieldMax, 2, 9, 'label', 'x')).toBe(fieldMax);
  });

  it('removes preview questions and updates draft fields immutably', () => {
    const state = readyState([VALID_MCQ, VALID_DROPDOWN]);
    const removed = removePreviewQuestion(state, 0);

    expect(removed.preview.questions).toHaveLength(1);
    expect(removed.preview.questions[0].questionType).toBe('dropdown_cloze');
    expect(state.preview.questions).toHaveLength(2);
    expect(removePreviewQuestion(removed, 9)).toBe(removed);

    const edited = withDraftField(removed, 'title', 'Reading draft');
    expect(edited.draft.title).toBe('Reading draft');
    expect(edited.draft.type).toBe('practice');
    expect(withDraftField(edited, 'unknown', 'x')).toBe(edited);
  });

  it('reports draft validation errors for metadata and empty previews', () => {
    const noQuestions = validateDraftForSave(createAdminTestBankViewState().draft, []);

    expect(noQuestions.payload).toBeNull();
    expect(errorText(noQuestions.errors)).toMatch(/draft title is required/i);
    expect(errorText(noQuestions.errors)).toMatch(/at least one preview question/i);

    const badMetadata = validateDraftForSave(
      {
        title: '   ',
        description: 'desc',
        type: 'quiz',
        targetCefr: 'A1',
        durationMinutes: 0,
      },
      readyState().preview.questions
    );

    expect(badMetadata.payload).toBeNull();
    expect(errorText(badMetadata.errors)).toMatch(/title/i);
    expect(errorText(badMetadata.errors)).toMatch(/type/i);
    expect(errorText(badMetadata.errors)).toMatch(/target cefr/i);
    expect(errorText(badMetadata.errors)).toMatch(/duration/i);
  });

  it('validates answer-key and structure rules before saving', () => {
    const state = titledState([
      VALID_MCQ,
      VALID_DROPDOWN,
      VALID_SENTENCE,
      VALID_SHORT_FIELDS,
      VALID_ESSAY,
      VALID_AUDIO,
    ]);

    expect(validateDraftForSave(state.draft, state.preview.questions)).toEqual({
      errors: [],
      payload: expect.any(Object),
    });

    const invalidMcq = withQuestionCorrectIndex(withQuestionOption(state, 0, 1, 'had'), 0, 9);
    const mcqResult = validateDraftForSave(state.draft, invalidMcq.preview.questions);

    expect(mcqResult.payload).toBeNull();
    expect(errorText(mcqResult.errors)).toMatch(/question 1/i);
    expect(errorText(mcqResult.errors)).toMatch(/duplicate option|correct answer/i);

    const badMcqIndex = withQuestionField(
      withQuestionField(state, 0, 'options', ['had', 'have']),
      0,
      'correctAnswer',
      2
    );
    expect(
      errorText(validateDraftForSave(state.draft, badMcqIndex.preview.questions).errors)
    ).toMatch(/question 1.*correct answer index/i);

    const badDropdown = withDropdownSetField(state, 1, 0, 'correctAnswer', 'will open');
    expect(
      errorText(validateDraftForSave(state.draft, badDropdown.preview.questions).errors)
    ).toMatch(/question 2.*correct answer/i);

    const badSentence = withSentenceField(state, 2, 1, 'order', '1');
    expect(
      errorText(validateDraftForSave(state.draft, badSentence.preview.questions).errors)
    ).toMatch(/question 3.*order.*unique/i);

    const badSentenceText = withSentenceField(state, 2, 0, 'text', '   ');
    expect(
      errorText(validateDraftForSave(state.draft, badSentenceText.preview.questions).errors)
    ).toMatch(/question 3.*sentence.*text/i);

    const badShortFields = withFormFieldField(state, 3, 1, 'fieldId', 'name');
    expect(
      errorText(validateDraftForSave(state.draft, badShortFields.preview.questions).errors)
    ).toMatch(/question 4.*fieldId.*unique/i);

    const badShortBounds = withFormFieldField(
      withFormFieldField(state, 3, 0, 'minWords', '6'),
      3,
      0,
      'maxWords',
      '5'
    );
    expect(
      errorText(validateDraftForSave(state.draft, badShortBounds.preview.questions).errors)
    ).toMatch(/question 4.*maxWords/i);

    const blankPrompt = withQuestionField(state, 4, 'prompt', '   ');
    expect(
      errorText(validateDraftForSave(state.draft, blankPrompt.preview.questions).errors)
    ).toMatch(/question 5.*prompt/i);

    const badTiming = withQuestionField(state, 5, 'prepTimeSeconds', 121);
    expect(
      errorText(validateDraftForSave(state.draft, badTiming.preview.questions).errors)
    ).toMatch(/question 6.*prepTimeSeconds/i);
  });

  it('builds the exact create payload with MCQ index conversion and isPublished false', () => {
    const state = withDraftField(
      withDraftField(
        readyState([
          { ...VALID_MCQ, correctAnswer: 1 },
          VALID_DROPDOWN,
          VALID_SENTENCE,
          VALID_SHORT_FIELDS,
          VALID_ESSAY,
          VALID_AUDIO,
        ]),
        'title',
        '  Mixed draft  '
      ),
      'description',
      '  Generated batch  '
    );
    const result = validateDraftForSave(state.draft, state.preview.questions);

    expect(result.errors).toEqual([]);
    expect(result.payload).toEqual({
      title: 'Mixed draft',
      description: 'Generated batch',
      type: 'practice',
      targetCefr: 'B2',
      skillModules: ['core', 'reading', 'writing', 'speaking'],
      durationMinutes: 30,
      isPublished: false,
      questions: [
        {
          skill: 'core',
          part: 1,
          questionType: 'mcq_single',
          prompt: VALID_MCQ.prompt,
          contextPassage: null,
          mediaUrl: null,
          options: ['had', 'have', 'will have'],
          correctAnswer: 'have',
        },
        {
          skill: 'reading',
          part: 2,
          questionType: 'dropdown_cloze',
          prompt: VALID_DROPDOWN.prompt,
          contextPassage: VALID_DROPDOWN.contextPassage,
          mediaUrl: null,
          dropdownSets: [
            { prompt: 'Gap 1', options: ['opens', 'opened'], correctAnswer: 'opens' },
            { prompt: 'Gap 2', options: ['until', 'during'], correctAnswer: 'until' },
          ],
        },
        {
          skill: 'reading',
          part: 2,
          questionType: 'sentence_order',
          prompt: VALID_SENTENCE.prompt,
          contextPassage: null,
          mediaUrl: null,
          sentences: [
            { order: 1, text: 'First.', isFixed: true },
            { order: 2, text: 'Second.', isFixed: false },
          ],
        },
        {
          skill: 'writing',
          part: 1,
          questionType: 'short_fields',
          prompt: VALID_SHORT_FIELDS.prompt,
          contextPassage: null,
          mediaUrl: null,
          formFields: [
            { fieldId: 'name', label: 'Full name', minWords: 1, maxWords: 5 },
            { fieldId: 'city', label: 'City', minWords: 1, maxWords: 3 },
          ],
        },
        {
          skill: 'writing',
          part: 2,
          questionType: 'essay_text',
          prompt: VALID_ESSAY.prompt,
          contextPassage: null,
          mediaUrl: null,
          minWords: 20,
          maxWords: 30,
        },
        {
          skill: 'speaking',
          part: 4,
          questionType: 'audio_record',
          prompt: VALID_AUDIO.prompt,
          contextPassage: null,
          mediaUrl: null,
          prepTimeSeconds: 60,
          recordTimeSeconds: 120,
        },
      ],
    });

    const noDescription = buildDraftPayload(
      { ...state.draft, title: 'Title only', description: '   ' },
      state.preview.questions
    );
    expect(noDescription.description).toBeNull();

    const manualQuestions = result.payload.questions.slice(3);
    for (const question of manualQuestions) {
      expect(Object.hasOwn(question, 'correctAnswer')).toBe(false);
    }
  });

  it('tracks save transitions and rejects malformed save responses', () => {
    const state = titledState();
    const savedPayload = {
      id: 'test-1',
      title: 'Second conditional practice (draft)',
      isPublished: false,
      questionCount: 1,
      createdAt: '2026-12-27T09:00:00.000Z',
      updatedAt: '2026-12-27T09:00:00.000Z',
    };

    expect(isSavedDraftPayload(savedPayload)).toBe(true);
    for (const invalid of [
      null,
      {},
      { ...savedPayload, id: '' },
      { ...savedPayload, isPublished: true },
      { ...savedPayload, questionCount: '1' },
    ]) {
      expect(isSavedDraftPayload(invalid), JSON.stringify(invalid)).toBe(false);
    }

    expect(isDraftSaveDisabled(createAdminTestBankViewState())).toBe(true);
    expect(isDraftSaveDisabled(state)).toBe(false);

    const saving = withSaveStarted(state);
    expect(saving.saveStatus).toBe('saving');
    expect(saving.saveError).toBeNull();
    expect(saving.savedDraft).toBeNull();
    expect(isDraftSaveDisabled(saving)).toBe(true);

    const failed = withSaveError(saving, { message: 'Validation failed', details: ['bad'] });
    expect(failed.saveStatus).toBe('error');
    expect(failed.saveError).toEqual({ message: 'Validation failed', details: ['bad'] });
    expect(failed.preview.questions).toEqual(state.preview.questions);
    expect(isDraftSaveDisabled(failed)).toBe(false);

    const defaulted = withSaveError(state, {});
    expect(defaulted.saveError).toEqual({ message: DEFAULT_ERROR_MESSAGE, details: [] });

    const saved = withDraftSaved(failed, savedPayload);
    expect(saved.saveStatus).toBe('idle');
    expect(saved.saveError).toBeNull();
    expect(saved.validationErrors).toEqual([]);
    expect(saved.savedDraft).toEqual({
      id: 'test-1',
      title: 'Second conditional practice (draft)',
      isPublished: false,
      questionCount: 1,
      createdAt: '2026-12-27T09:00:00.000Z',
      updatedAt: '2026-12-27T09:00:00.000Z',
    });
    expect(isDraftSaveDisabled(saved)).toBe(true);

    const incomplete = withDraftSaved(state, { id: 'test-1', isPublished: true });
    expect(incomplete.saveStatus).toBe('error');
    expect(incomplete.saveError).toEqual({
      message: 'The saved draft response was incomplete.',
      details: [],
    });
    expect(incomplete.savedDraft).toBeNull();
  });
});
