export const GENERATOR_SKILLS = Object.freeze([
  'core',
  'listening',
  'reading',
  'writing',
  'speaking',
]);
export const GENERATOR_PARTS = Object.freeze([1, 2, 3, 4]);
export const GENERATOR_QUESTION_TYPES = Object.freeze([
  'mcq_single',
  'dropdown_match',
  'dropdown_cloze',
  'sentence_order',
  'short_fields',
  'essay_text',
  'audio_record',
]);
export const GENERATOR_CEFR_LEVELS = Object.freeze(['A1', 'A2', 'B1', 'B2', 'C1']);
export const MAX_GENERATOR_TOPIC_LENGTH = 200;
export const MAX_GENERATED_QUESTIONS = 10;

export const TEST_TYPES = Object.freeze(['diagnostic', 'mock', 'practice']);
export const TEST_TARGET_CEFRS = Object.freeze(['B1', 'B2', 'C1']);

export const DEFAULT_ERROR_MESSAGE = 'Something went wrong. Please try again.';
export const INCOMPLETE_GENERATION_MESSAGE = 'The generated questions response was incomplete.';
export const INCOMPLETE_SAVED_DRAFT_MESSAGE = 'The saved draft response was incomplete.';

const GENERATOR_FIELDS = Object.freeze(['skill', 'part', 'questionType', 'cefr', 'topic', 'count']);
const DRAFT_FIELDS = Object.freeze([
  'title',
  'description',
  'type',
  'targetCefr',
  'durationMinutes',
]);
const QUESTION_EDITABLE_FIELDS = Object.freeze([
  'prompt',
  'contextPassage',
  'mediaUrl',
  'prepTimeSeconds',
  'recordTimeSeconds',
  'minWords',
  'maxWords',
  'options',
  'correctAnswer',
]);
const DROPDOWN_SET_FIELDS = Object.freeze(['prompt', 'correctAnswer']);
const SENTENCE_FIELDS = Object.freeze(['order', 'text', 'isFixed']);
const FORM_FIELD_FIELDS = Object.freeze(['fieldId', 'label', 'minWords', 'maxWords']);

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function textOf(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * @param {unknown} value
 * @returns {number | ''}
 */
function numberOrBlank(value) {
  return Number.isInteger(value) ? value : '';
}

/**
 * @param {unknown} value
 * @returns {number | string}
 */
function numberInput(value) {
  if (value === '') {
    return '';
  }

  const numeric = Number(value);

  return Number.isFinite(numeric) ? numeric : value;
}

/**
 * @param {{ message?: string, details?: string[] }} [error]
 * @returns {{ message: string, details: string[] }}
 */
function normalizeError(error = {}) {
  return {
    message:
      typeof error?.message === 'string' && error.message.length > 0
        ? error.message
        : DEFAULT_ERROR_MESSAGE,
    details: Array.isArray(error?.details)
      ? error.details.filter((item) => typeof item === 'string')
      : [],
  };
}

/**
 * @typedef {object} EditableQuestion
 * @property {string} skill
 * @property {number} part
 * @property {string} questionType
 * @property {string} prompt
 * @property {string} contextPassage
 * @property {string} mediaUrl
 * @property {number | ''} prepTimeSeconds
 * @property {number | ''} recordTimeSeconds
 * @property {number | ''} minWords
 * @property {number | ''} maxWords
 * @property {string[]} options
 * @property {number | string} correctAnswer
 * @property {Array<{ prompt: string, options: string[], correctAnswer: string }>} dropdownSets
 * @property {Array<{ order: number | '', text: string, isFixed: boolean }>} sentences
 * @property {Array<{ fieldId: string, label: string, minWords: number | '', maxWords: number | '' }>} formFields
 */

/**
 * @typedef {object} AdminTestBankViewState
 * @property {{
 *   skill: string,
 *   part: number | string,
 *   questionType: string,
 *   cefr: string,
 *   topic: string,
 *   count: number | string
 * }} generator
 * @property {Record<string, string>} generatorErrors
 * @property {'idle'|'generating'|'error'} generationStatus
 * @property {{ message: string, details: string[] } | null} generationError
 * @property {{ questions: EditableQuestion[], dropped: number }} preview
 * @property {{
 *   title: string,
 *   description: string,
 *   type: string,
 *   targetCefr: string,
 *   durationMinutes: number | string
 * }} draft
 * @property {string[]} validationErrors
 * @property {'idle'|'saving'|'error'} saveStatus
 * @property {{ message: string, details: string[] } | null} saveError
 * @property {{
 *   id: string,
 *   title: string,
 *   isPublished: false,
 *   questionCount: number,
 *   createdAt?: string,
 *   updatedAt?: string
 * } | null} savedDraft
 */

/**
 * @returns {AdminTestBankViewState}
 */
export function createAdminTestBankViewState() {
  return {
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
  };
}

/**
 * @param {unknown} generator
 * @returns {{
 *   errors: Record<string, string>,
 *   value: { skill: string, part: number, questionType: string, cefr: string, topic: string, count: number } | null
 * }}
 */
export function validateGeneratorForm(generator) {
  const errors = {};
  const values = isPlainObject(generator) ? generator : {};

  if (!GENERATOR_SKILLS.includes(values.skill)) {
    errors.skill = `Skill must be one of: ${GENERATOR_SKILLS.join(', ')}`;
  }

  if (!GENERATOR_PARTS.includes(values.part)) {
    errors.part = `Part must be one of: ${GENERATOR_PARTS.join(', ')}`;
  }

  if (!GENERATOR_QUESTION_TYPES.includes(values.questionType)) {
    errors.questionType = `Question type must be one of: ${GENERATOR_QUESTION_TYPES.join(', ')}`;
  }

  if (!GENERATOR_CEFR_LEVELS.includes(values.cefr)) {
    errors.cefr = `CEFR must be one of: ${GENERATOR_CEFR_LEVELS.join(', ')}`;
  }

  const topic = textOf(values.topic).trim();

  if (topic.length === 0) {
    errors.topic = 'Topic is required.';
  } else if (topic.length > MAX_GENERATOR_TOPIC_LENGTH) {
    errors.topic = `Topic must be at most ${MAX_GENERATOR_TOPIC_LENGTH} characters.`;
  }

  if (
    !Number.isInteger(values.count) ||
    values.count < 1 ||
    values.count > MAX_GENERATED_QUESTIONS
  ) {
    errors.count = `Count must be an integer between 1 and ${MAX_GENERATED_QUESTIONS}.`;
  }

  if (Object.keys(errors).length > 0) {
    return { errors, value: null };
  }

  return {
    errors,
    value: {
      skill: values.skill,
      part: values.part,
      questionType: values.questionType,
      cefr: values.cefr,
      topic,
      count: values.count,
    },
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {string} field
 * @param {unknown} value
 * @returns {AdminTestBankViewState}
 */
export function withGeneratorField(viewState, field, value) {
  if (!GENERATOR_FIELDS.includes(field)) {
    return viewState;
  }

  const generatorErrors = { ...viewState.generatorErrors };

  delete generatorErrors[field];

  return {
    ...viewState,
    generator: { ...viewState.generator, [field]: value },
    generatorErrors,
    generationError: null,
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {Record<string, string>} errors
 * @returns {AdminTestBankViewState}
 */
export function withGeneratorValidationErrors(viewState, errors) {
  return {
    ...viewState,
    generatorErrors: isPlainObject(errors) ? { ...errors } : {},
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @returns {boolean}
 */
export function isGenerationSubmitDisabled(viewState) {
  return viewState.generationStatus === 'generating' || viewState.saveStatus === 'saving';
}

/**
 * @param {unknown} payload
 * @returns {payload is { questions: Array<Record<string, unknown>>, dropped: number }}
 */
export function isGenerationPayload(payload) {
  return (
    isPlainObject(payload) &&
    Array.isArray(payload.questions) &&
    payload.questions.every(isPlainObject) &&
    Number.isInteger(payload.dropped) &&
    payload.dropped >= 0
  );
}

/**
 * @param {Record<string, unknown>} question
 * @returns {EditableQuestion}
 */
function normalizeEditableQuestion(question) {
  return {
    skill: textOf(question.skill),
    part: Number.isInteger(question.part) ? question.part : numberInput(question.part),
    questionType: textOf(question.questionType),
    prompt: textOf(question.prompt),
    contextPassage: textOf(question.contextPassage),
    mediaUrl: textOf(question.mediaUrl),
    prepTimeSeconds: numberOrBlank(question.prepTimeSeconds),
    recordTimeSeconds: numberOrBlank(question.recordTimeSeconds),
    minWords: numberOrBlank(question.minWords),
    maxWords: numberOrBlank(question.maxWords),
    options: Array.isArray(question.options)
      ? question.options.map((option) => String(option))
      : [],
    correctAnswer: Number.isInteger(question.correctAnswer) ? question.correctAnswer : 0,
    dropdownSets: Array.isArray(question.dropdownSets)
      ? question.dropdownSets.map((set) => ({
          prompt: textOf(set?.prompt),
          options: Array.isArray(set?.options) ? set.options.map((option) => String(option)) : [],
          correctAnswer: textOf(set?.correctAnswer),
        }))
      : [],
    sentences: Array.isArray(question.sentences)
      ? question.sentences.map((sentence) => ({
          order: numberOrBlank(sentence?.order),
          text: textOf(sentence?.text),
          isFixed: sentence?.isFixed === true,
        }))
      : [],
    formFields: Array.isArray(question.formFields)
      ? question.formFields.map((field) => ({
          fieldId: textOf(field?.fieldId),
          label: textOf(field?.label),
          minWords: numberOrBlank(field?.minWords),
          maxWords: numberOrBlank(field?.maxWords),
        }))
      : [],
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @returns {AdminTestBankViewState}
 */
export function withGenerationStarted(viewState) {
  return {
    ...viewState,
    generationStatus: 'generating',
    generationError: null,
    generatorErrors: {},
    validationErrors: [],
    saveStatus: 'idle',
    saveError: null,
    savedDraft: null,
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {{ message?: string, details?: string[] }} [error]
 * @returns {AdminTestBankViewState}
 */
export function withGenerationError(viewState, error = {}) {
  return {
    ...viewState,
    generationStatus: 'error',
    generationError: normalizeError(error),
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {unknown} payload
 * @returns {AdminTestBankViewState}
 */
export function withGeneratedQuestions(viewState, payload) {
  if (!isGenerationPayload(payload)) {
    return {
      ...viewState,
      generationStatus: 'error',
      generationError: { message: INCOMPLETE_GENERATION_MESSAGE, details: [] },
    };
  }

  return {
    ...viewState,
    generationStatus: 'idle',
    generationError: null,
    preview: {
      questions: payload.questions.map(normalizeEditableQuestion),
      dropped: payload.dropped,
    },
    validationErrors: [],
    saveStatus: 'idle',
    saveError: null,
    savedDraft: null,
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @returns {AdminTestBankViewState}
 */
function clearPreviewFeedback(viewState) {
  return {
    ...viewState,
    validationErrors: [],
    saveStatus: 'idle',
    saveError: null,
    savedDraft: null,
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {number} questionIndex
 * @param {(question: EditableQuestion) => EditableQuestion} updater
 * @returns {AdminTestBankViewState}
 */
function updateQuestion(viewState, questionIndex, updater) {
  const questions = viewState.preview?.questions;

  if (
    !Array.isArray(questions) ||
    !Number.isInteger(questionIndex) ||
    questionIndex < 0 ||
    questionIndex >= questions.length
  ) {
    return viewState;
  }

  return {
    ...clearPreviewFeedback(viewState),
    preview: {
      ...viewState.preview,
      questions: questions.map((question, index) =>
        index === questionIndex ? updater(question) : question
      ),
    },
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {number} questionIndex
 * @param {string} field
 * @param {unknown} value
 * @returns {AdminTestBankViewState}
 */
export function withQuestionField(viewState, questionIndex, field, value) {
  if (!QUESTION_EDITABLE_FIELDS.includes(field)) {
    return viewState;
  }

  return updateQuestion(viewState, questionIndex, (question) => ({
    ...question,
    [field]: value,
  }));
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {number} questionIndex
 * @param {number} optionIndex
 * @param {string} value
 * @returns {AdminTestBankViewState}
 */
export function withQuestionOption(viewState, questionIndex, optionIndex, value) {
  const question = viewState.preview?.questions?.[questionIndex];

  if (
    !question ||
    !Array.isArray(question.options) ||
    !Number.isInteger(optionIndex) ||
    optionIndex < 0 ||
    optionIndex >= question.options.length
  ) {
    return viewState;
  }

  return updateQuestion(viewState, questionIndex, (current) => ({
    ...current,
    options: current.options.map((option, index) => (index === optionIndex ? value : option)),
  }));
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {number} questionIndex
 * @param {number | string} value
 * @returns {AdminTestBankViewState}
 */
export function withQuestionCorrectIndex(viewState, questionIndex, value) {
  const question = viewState.preview?.questions?.[questionIndex];

  if (!question) {
    return viewState;
  }

  const numeric = Number(value);
  const correctAnswer = Number.isInteger(numeric) ? numeric : value;

  return updateQuestion(viewState, questionIndex, (current) => ({
    ...current,
    correctAnswer,
  }));
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {number} questionIndex
 * @param {number} setIndex
 * @param {string} field
 * @param {unknown} value
 * @returns {AdminTestBankViewState}
 */
export function withDropdownSetField(viewState, questionIndex, setIndex, field, value) {
  const question = viewState.preview?.questions?.[questionIndex];

  if (
    !DROPDOWN_SET_FIELDS.includes(field) ||
    !question ||
    !Array.isArray(question.dropdownSets) ||
    !Number.isInteger(setIndex) ||
    setIndex < 0 ||
    setIndex >= question.dropdownSets.length
  ) {
    return viewState;
  }

  return updateQuestion(viewState, questionIndex, (current) => ({
    ...current,
    dropdownSets: current.dropdownSets.map((set, index) =>
      index === setIndex ? { ...set, [field]: value } : set
    ),
  }));
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {number} questionIndex
 * @param {number} setIndex
 * @param {number} optionIndex
 * @param {string} value
 * @returns {AdminTestBankViewState}
 */
export function withDropdownSetOption(viewState, questionIndex, setIndex, optionIndex, value) {
  const set = viewState.preview?.questions?.[questionIndex]?.dropdownSets?.[setIndex];

  if (
    !set ||
    !Array.isArray(set.options) ||
    !Number.isInteger(optionIndex) ||
    optionIndex < 0 ||
    optionIndex >= set.options.length
  ) {
    return viewState;
  }

  return updateQuestion(viewState, questionIndex, (current) => ({
    ...current,
    dropdownSets: current.dropdownSets.map((entry, index) =>
      index === setIndex
        ? {
            ...entry,
            options: entry.options.map((option, currentOptionIndex) =>
              currentOptionIndex === optionIndex ? value : option
            ),
          }
        : entry
    ),
  }));
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {number} questionIndex
 * @param {number} sentenceIndex
 * @param {string} field
 * @param {unknown} value
 * @returns {AdminTestBankViewState}
 */
export function withSentenceField(viewState, questionIndex, sentenceIndex, field, value) {
  const question = viewState.preview?.questions?.[questionIndex];

  if (
    !SENTENCE_FIELDS.includes(field) ||
    !question ||
    !Array.isArray(question.sentences) ||
    !Number.isInteger(sentenceIndex) ||
    sentenceIndex < 0 ||
    sentenceIndex >= question.sentences.length
  ) {
    return viewState;
  }

  const nextValue = field === 'order' ? numberInput(value) : value;

  return updateQuestion(viewState, questionIndex, (current) => ({
    ...current,
    sentences: current.sentences.map((sentence, index) =>
      index === sentenceIndex ? { ...sentence, [field]: nextValue } : sentence
    ),
  }));
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {number} questionIndex
 * @param {number} fieldIndex
 * @param {string} field
 * @param {unknown} value
 * @returns {AdminTestBankViewState}
 */
export function withFormFieldField(viewState, questionIndex, fieldIndex, field, value) {
  const question = viewState.preview?.questions?.[questionIndex];

  if (
    !FORM_FIELD_FIELDS.includes(field) ||
    !question ||
    !Array.isArray(question.formFields) ||
    !Number.isInteger(fieldIndex) ||
    fieldIndex < 0 ||
    fieldIndex >= question.formFields.length
  ) {
    return viewState;
  }

  const nextValue = field === 'minWords' || field === 'maxWords' ? numberInput(value) : value;

  return updateQuestion(viewState, questionIndex, (current) => ({
    ...current,
    formFields: current.formFields.map((entry, index) =>
      index === fieldIndex ? { ...entry, [field]: nextValue } : entry
    ),
  }));
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {number} questionIndex
 * @returns {AdminTestBankViewState}
 */
export function removePreviewQuestion(viewState, questionIndex) {
  const questions = viewState.preview?.questions;

  if (
    !Array.isArray(questions) ||
    !Number.isInteger(questionIndex) ||
    questionIndex < 0 ||
    questionIndex >= questions.length
  ) {
    return viewState;
  }

  return {
    ...clearPreviewFeedback(viewState),
    preview: {
      ...viewState.preview,
      questions: questions.filter((_, index) => index !== questionIndex),
    },
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {string} field
 * @param {unknown} value
 * @returns {AdminTestBankViewState}
 */
export function withDraftField(viewState, field, value) {
  if (!DRAFT_FIELDS.includes(field)) {
    return viewState;
  }

  return {
    ...clearPreviewFeedback(viewState),
    draft: { ...viewState.draft, [field]: value },
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {string[]} errors
 * @returns {AdminTestBankViewState}
 */
export function withDraftValidationErrors(viewState, errors) {
  return {
    ...viewState,
    validationErrors: Array.isArray(errors)
      ? errors.filter((error) => typeof error === 'string')
      : [],
  };
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function trimmedText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function nullableTrimmedText(value) {
  const trimmed = trimmedText(value);

  return trimmed.length > 0 ? trimmed : null;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function hasValue(value) {
  return value !== '' && value !== null && value !== undefined;
}

/**
 * @param {EditableQuestion} question
 * @param {number} index
 * @param {string[]} errors
 */
function validateCommonQuestion(question, index, errors) {
  const prefix = `Question ${index + 1}: `;

  if (!isPlainObject(question)) {
    errors.push(`Question ${index + 1}: must be an object.`);
    return;
  }

  if (!GENERATOR_SKILLS.includes(question.skill)) {
    errors.push(`${prefix}skill must be one of: ${GENERATOR_SKILLS.join(', ')}`);
  }

  if (!GENERATOR_PARTS.includes(Number(question.part))) {
    errors.push(`${prefix}part must be one of: ${GENERATOR_PARTS.join(', ')}`);
  }

  if (!GENERATOR_QUESTION_TYPES.includes(question.questionType)) {
    errors.push(`${prefix}questionType must be one of: ${GENERATOR_QUESTION_TYPES.join(', ')}`);
  }

  if (trimmedText(question.prompt).length === 0) {
    errors.push(`${prefix}prompt is required.`);
  }

  if (hasValue(question.prepTimeSeconds)) {
    if (
      !Number.isInteger(question.prepTimeSeconds) ||
      question.prepTimeSeconds < 0 ||
      question.prepTimeSeconds > 120
    ) {
      errors.push(`${prefix}prepTimeSeconds must be an integer between 0 and 120.`);
    }
  }

  if (hasValue(question.recordTimeSeconds)) {
    if (
      !Number.isInteger(question.recordTimeSeconds) ||
      question.recordTimeSeconds < 10 ||
      question.recordTimeSeconds > 120
    ) {
      errors.push(`${prefix}recordTimeSeconds must be an integer between 10 and 120.`);
    }
  }

  const hasMin = hasValue(question.minWords);
  const hasMax = hasValue(question.maxWords);

  if (hasMin && (!Number.isInteger(question.minWords) || question.minWords < 1)) {
    errors.push(`${prefix}minWords must be a positive integer.`);
  }

  if (hasMax && (!Number.isInteger(question.maxWords) || question.maxWords < 1)) {
    errors.push(`${prefix}maxWords must be a positive integer.`);
  }

  if (
    hasMin &&
    hasMax &&
    Number.isInteger(question.minWords) &&
    Number.isInteger(question.maxWords) &&
    question.maxWords <= question.minWords
  ) {
    errors.push(`${prefix}maxWords must be greater than minWords.`);
  }
}

/**
 * @param {EditableQuestion} question
 * @param {number} index
 * @param {string[]} errors
 */
function validateQuestionForSave(question, index, errors) {
  if (!isPlainObject(question)) {
    errors.push(`Question ${index + 1}: must be an object.`);
    return;
  }

  const prefix = `Question ${index + 1}: `;

  validateCommonQuestion(question, index, errors);

  if (question.questionType === 'mcq_single') {
    const options = Array.isArray(question.options)
      ? question.options.map((option) => trimmedText(option))
      : [];
    const seen = new Set();

    if (!Array.isArray(question.options) || options.length < 2) {
      errors.push(`${prefix}at least two options are required.`);
    } else {
      options.forEach((option, optionIndex) => {
        if (option.length === 0) {
          errors.push(`${prefix}option ${optionIndex + 1} must be a non-empty string.`);
        } else if (seen.has(option)) {
          errors.push(`${prefix}duplicate option "${option}" is not allowed.`);
        } else {
          seen.add(option);
        }
      });
    }

    if (
      !Number.isInteger(question.correctAnswer) ||
      question.correctAnswer < 0 ||
      question.correctAnswer >= options.length
    ) {
      errors.push(`${prefix}correct answer index must be in range.`);
    }
  }

  if (question.questionType === 'dropdown_match' || question.questionType === 'dropdown_cloze') {
    if (!Array.isArray(question.dropdownSets) || question.dropdownSets.length === 0) {
      errors.push(`${prefix}at least one dropdown set is required.`);
    } else {
      question.dropdownSets.forEach((set, setIndex) => {
        const setPrefix = `Question ${index + 1} dropdown set ${setIndex + 1}: `;

        if (!isPlainObject(set)) {
          errors.push(`${setPrefix}must be an object.`);
          return;
        }

        if (trimmedText(set.prompt).length === 0) {
          errors.push(`${setPrefix}prompt is required.`);
        }

        const options = Array.isArray(set.options)
          ? set.options.map((option) => trimmedText(option))
          : [];
        const seen = new Set();

        if (!Array.isArray(set.options) || options.length < 2) {
          errors.push(`${setPrefix}at least two options are required.`);
        } else {
          options.forEach((option, optionIndex) => {
            if (option.length === 0) {
              errors.push(`${setPrefix}option ${optionIndex + 1} must be a non-empty string.`);
            } else if (seen.has(option)) {
              errors.push(`${setPrefix}duplicate option "${option}" is not allowed.`);
            } else {
              seen.add(option);
            }
          });
        }

        const answer = trimmedText(set.correctAnswer);

        if (answer.length === 0 || !options.includes(answer)) {
          errors.push(`${setPrefix}correct answer must be one of the options.`);
        }
      });
    }
  }

  if (question.questionType === 'sentence_order') {
    if (!Array.isArray(question.sentences) || question.sentences.length < 2) {
      errors.push(`${prefix}at least two sentences are required.`);
    } else {
      const orders = new Set();

      question.sentences.forEach((sentence, sentenceIndex) => {
        const sentencePrefix = `Question ${index + 1} sentence ${sentenceIndex + 1}: `;

        if (!isPlainObject(sentence)) {
          errors.push(`${sentencePrefix}must be an object.`);
          return;
        }

        if (!Number.isInteger(sentence.order) || sentence.order < 1) {
          errors.push(`${sentencePrefix}order must be a positive integer.`);
        } else if (orders.has(sentence.order)) {
          errors.push(`${prefix}sentence orders must be unique.`);
        } else {
          orders.add(sentence.order);
        }

        if (trimmedText(sentence.text).length === 0) {
          errors.push(`${sentencePrefix}sentence text is required.`);
        }
      });
    }
  }

  if (question.questionType === 'short_fields') {
    if (!Array.isArray(question.formFields) || question.formFields.length === 0) {
      errors.push(`${prefix}at least one form field is required.`);
    } else {
      const fieldIds = new Set();

      question.formFields.forEach((field, fieldIndex) => {
        const fieldPrefix = `Question ${index + 1} form field ${fieldIndex + 1}: `;

        if (!isPlainObject(field)) {
          errors.push(`${fieldPrefix}must be an object.`);
          return;
        }

        const fieldId = trimmedText(field.fieldId);

        if (fieldId.length === 0) {
          errors.push(`${fieldPrefix}fieldId is required.`);
        } else if (fieldIds.has(fieldId)) {
          errors.push(`${prefix}form fieldId must be unique.`);
        } else {
          fieldIds.add(fieldId);
        }

        if (trimmedText(field.label).length === 0) {
          errors.push(`${fieldPrefix}label is required.`);
        }

        if (!Number.isInteger(field.minWords) || field.minWords < 1) {
          errors.push(`${fieldPrefix}minWords must be a positive integer.`);
        }

        if (!Number.isInteger(field.maxWords) || field.maxWords < 1) {
          errors.push(`${fieldPrefix}maxWords must be a positive integer.`);
        } else if (Number.isInteger(field.minWords) && field.maxWords < field.minWords) {
          errors.push(`${prefix}maxWords must be greater than or equal to minWords.`);
        }
      });
    }
  }
}

/**
 * @param {EditableQuestion} question
 * @returns {object}
 */
function questionToPayload(question) {
  const base = {
    skill: question.skill,
    part: Number(question.part),
    questionType: question.questionType,
    prompt: trimmedText(question.prompt),
    contextPassage: nullableTrimmedText(question.contextPassage),
    mediaUrl: nullableTrimmedText(question.mediaUrl),
  };

  if (question.questionType === 'mcq_single') {
    const options = question.options.map((option) => trimmedText(option));

    return {
      ...base,
      options,
      correctAnswer: options[question.correctAnswer],
    };
  }

  if (question.questionType === 'dropdown_match' || question.questionType === 'dropdown_cloze') {
    return {
      ...base,
      dropdownSets: question.dropdownSets.map((set) => ({
        prompt: trimmedText(set.prompt),
        options: set.options.map((option) => trimmedText(option)),
        correctAnswer: trimmedText(set.correctAnswer),
      })),
    };
  }

  if (question.questionType === 'sentence_order') {
    return {
      ...base,
      sentences: question.sentences.map((sentence) => ({
        order: Number(sentence.order),
        text: trimmedText(sentence.text),
        isFixed: sentence.isFixed === true,
      })),
    };
  }

  if (question.questionType === 'short_fields') {
    return {
      ...base,
      formFields: question.formFields.map((field) => ({
        fieldId: trimmedText(field.fieldId),
        label: trimmedText(field.label),
        minWords: Number(field.minWords),
        maxWords: Number(field.maxWords),
      })),
    };
  }

  if (question.questionType === 'essay_text') {
    const payload = { ...base };

    if (hasValue(question.minWords)) {
      payload.minWords = Number(question.minWords);
    }

    if (hasValue(question.maxWords)) {
      payload.maxWords = Number(question.maxWords);
    }

    return payload;
  }

  if (question.questionType === 'audio_record') {
    const payload = { ...base };

    if (hasValue(question.prepTimeSeconds)) {
      payload.prepTimeSeconds = Number(question.prepTimeSeconds);
    }

    if (hasValue(question.recordTimeSeconds)) {
      payload.recordTimeSeconds = Number(question.recordTimeSeconds);
    }

    return payload;
  }

  return base;
}

/**
 * @param {{ title: string, description: string, type: string, targetCefr: string, durationMinutes: number }} draft
 * @param {EditableQuestion[]} questions
 * @returns {object}
 */
export function buildDraftPayload(draft, questions) {
  const skillModules = [];

  for (const question of questions) {
    if (
      typeof question?.skill === 'string' &&
      question.skill.length > 0 &&
      !skillModules.includes(question.skill)
    ) {
      skillModules.push(question.skill);
    }
  }

  return {
    title: trimmedText(draft.title),
    description: nullableTrimmedText(draft.description),
    type: draft.type,
    targetCefr: draft.targetCefr,
    skillModules,
    durationMinutes: Number(draft.durationMinutes),
    isPublished: false,
    questions: questions.map(questionToPayload),
  };
}

/**
 * @param {{ title: string, description: string, type: string, targetCefr: string, durationMinutes: number }} draft
 * @param {EditableQuestion[]} questions
 * @returns {{ errors: string[], payload: object | null }}
 */
export function validateDraftForSave(draft, questions) {
  const errors = [];

  if (!isPlainObject(draft)) {
    errors.push('Draft details are required.');
  } else {
    if (trimmedText(draft.title).length === 0) {
      errors.push('Draft title is required.');
    }

    if (!TEST_TYPES.includes(draft.type)) {
      errors.push(`Test type must be one of: ${TEST_TYPES.join(', ')}`);
    }

    if (!TEST_TARGET_CEFRS.includes(draft.targetCefr)) {
      errors.push(`Test target CEFR must be one of: ${TEST_TARGET_CEFRS.join(', ')}`);
    }

    if (!Number.isInteger(draft.durationMinutes) || draft.durationMinutes < 1) {
      errors.push('Duration must be a positive integer.');
    }
  }

  if (!Array.isArray(questions) || questions.length === 0) {
    errors.push('Add at least one preview question before saving.');
  } else {
    questions.forEach((question, index) => validateQuestionForSave(question, index, errors));
  }

  if (errors.length > 0) {
    return { errors, payload: null };
  }

  return { errors: [], payload: buildDraftPayload(draft, questions) };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @returns {AdminTestBankViewState}
 */
export function withSaveStarted(viewState) {
  return {
    ...viewState,
    validationErrors: [],
    saveStatus: 'saving',
    saveError: null,
    savedDraft: null,
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {{ message?: string, details?: string[] }} [error]
 * @returns {AdminTestBankViewState}
 */
export function withSaveError(viewState, error = {}) {
  return {
    ...viewState,
    saveStatus: 'error',
    saveError: normalizeError(error),
  };
}

/**
 * @param {unknown} payload
 * @returns {payload is { id: string, title: string, isPublished: false, questionCount: number }}
 */
export function isSavedDraftPayload(payload) {
  return (
    isPlainObject(payload) &&
    typeof payload.id === 'string' &&
    payload.id.length > 0 &&
    typeof payload.title === 'string' &&
    payload.title.trim().length > 0 &&
    payload.isPublished === false &&
    Number.isInteger(payload.questionCount) &&
    payload.questionCount >= 0
  );
}

/**
 * @param {AdminTestBankViewState} viewState
 * @param {unknown} payload
 * @returns {AdminTestBankViewState}
 */
export function withDraftSaved(viewState, payload) {
  if (!isSavedDraftPayload(payload)) {
    return {
      ...viewState,
      saveStatus: 'error',
      saveError: { message: INCOMPLETE_SAVED_DRAFT_MESSAGE, details: [] },
    };
  }

  const savedDraft = {
    id: payload.id,
    title: payload.title,
    isPublished: false,
    questionCount: payload.questionCount,
  };

  if (typeof payload.createdAt === 'string') {
    savedDraft.createdAt = payload.createdAt;
  }

  if (typeof payload.updatedAt === 'string') {
    savedDraft.updatedAt = payload.updatedAt;
  }

  return {
    ...viewState,
    validationErrors: [],
    saveStatus: 'idle',
    saveError: null,
    savedDraft,
  };
}

/**
 * @param {AdminTestBankViewState} viewState
 * @returns {boolean}
 */
export function isDraftSaveDisabled(viewState) {
  return (
    viewState.saveStatus === 'saving' ||
    viewState.generationStatus === 'generating' ||
    viewState.savedDraft !== null ||
    viewState.preview.questions.length === 0
  );
}
