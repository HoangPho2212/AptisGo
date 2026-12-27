import {
  LISTENING_PLAY_LIMIT,
  isUploadedAudioUrl,
  sentenceOrderFor,
} from '../exam/examViewState.js';

export const PLACEMENT_VIEW_STATE_VERSION = 2;

const DROPDOWN_TYPES = Object.freeze(['dropdown_match', 'dropdown_cloze']);

/**
 * @typedef {'loading'|'ready'|'error'|'finished'} PlacementStatus
 *
 * @typedef {{ kind: 'option', optionIndex: number }} PlacementOptionAnswer
 * @typedef {{ kind: 'dropdowns', selections: Record<string, number> }} PlacementDropdownAnswer
 * @typedef {{ kind: 'sentences', order: string[] }} PlacementSentenceAnswer
 * @typedef {{ kind: 'fields', values: Record<string, string> }} PlacementFieldsAnswer
 * @typedef {{ kind: 'essay', text: string }} PlacementEssayAnswer
 * @typedef {{ kind: 'audio', mediaUrl: string }} PlacementAudioAnswer
 *
 * @typedef {PlacementOptionAnswer|PlacementDropdownAnswer|PlacementSentenceAnswer|PlacementFieldsAnswer|PlacementEssayAnswer|PlacementAudioAnswer} PlacementAnswer
 *
 * @typedef {object} PlacementViewState
 * @property {2} version
 * @property {PlacementStatus} status
 * @property {object|null} test
 * @property {Record<string, PlacementAnswer>} answers
 * @property {Record<string, number>} playCounts
 * @property {number} currentIndex
 * @property {{ message: string, details: string[] }|null} error
 * @property {string|null} completedAt
 */

/**
 * @returns {PlacementViewState}
 */
export function createPlacementViewState() {
  return {
    version: PLACEMENT_VIEW_STATE_VERSION,
    status: 'loading',
    test: null,
    answers: {},
    playCounts: {},
    currentIndex: 0,
    error: null,
    completedAt: null,
    submitStatus: 'idle',
    submitError: null,
    result: null,
  };
}

/**
 * @param {PlacementViewState} viewState
 * @returns {Array<object>}
 */
function questionsOf(viewState) {
  return Array.isArray(viewState.test?.questions) ? viewState.test.questions : [];
}

/**
 * @param {PlacementViewState} viewState
 * @param {unknown} questionId
 * @returns {object|null}
 */
function questionFor(viewState, questionId) {
  if (typeof questionId !== 'string' || questionId.length === 0) {
    return null;
  }

  return questionsOf(viewState).find((question) => String(question.id) === questionId) ?? null;
}

/**
 * @param {PlacementViewState} viewState
 * @param {object} test
 * @returns {PlacementViewState}
 */
export function withPlacementTest(viewState, test) {
  return {
    ...viewState,
    status: 'ready',
    test,
    answers: {},
    playCounts: {},
    currentIndex: 0,
    error: null,
    completedAt: null,
    submitStatus: 'idle',
    submitError: null,
    result: null,
  };
}

/**
 * @param {PlacementViewState} viewState
 * @param {{ message?: string, details?: string[] }} error
 * @returns {PlacementViewState}
 */
export function withPlacementError(viewState, error = {}) {
  return {
    ...viewState,
    status: 'error',
    test: null,
    answers: {},
    playCounts: {},
    currentIndex: 0,
    completedAt: null,
    error: {
      message: typeof error.message === 'string' ? error.message : 'Unable to load the diagnostic.',
      details: Array.isArray(error.details)
        ? error.details.filter((item) => typeof item === 'string')
        : [],
    },
    submitStatus: 'idle',
    submitError: null,
    result: null,
  };
}

/**
 * @param {PlacementViewState} viewState
 * @param {string} questionId
 * @param {number} optionIndex
 * @returns {PlacementViewState}
 */
export function withOptionAnswer(viewState, questionId, optionIndex) {
  return {
    ...viewState,
    answers: {
      ...viewState.answers,
      [questionId]: { kind: 'option', optionIndex },
    },
  };
}

/**
 * @param {PlacementViewState} viewState
 * @param {string} questionId
 * @param {string} setId
 * @param {number} optionIndex
 * @returns {PlacementViewState}
 */
export function withDropdownAnswer(viewState, questionId, setId, optionIndex) {
  const current = viewState.answers[questionId];
  const selections = current?.kind === 'dropdowns' ? { ...current.selections } : {};

  selections[setId] = optionIndex;

  return {
    ...viewState,
    answers: {
      ...viewState.answers,
      [questionId]: { kind: 'dropdowns', selections },
    },
  };
}

/**
 * @param {object} question
 * @returns {string[]}
 */
function sentenceIdsFor(question) {
  return (question.sentences ?? [])
    .filter((sentence) => sentence && typeof sentence.id === 'string' && sentence.id.length > 0)
    .map((sentence) => String(sentence.id));
}

/**
 * @param {object} question
 * @param {PlacementAnswer|undefined} answer
 * @returns {string[]}
 */
export function sentenceOrderForPlacement(question, answer) {
  const stored = answer?.kind === 'sentences' && Array.isArray(answer.order) ? answer.order : null;

  return sentenceOrderFor(question, stored);
}

/**
 * @param {PlacementViewState} viewState
 * @param {string} questionId
 * @param {number} index
 * @param {'up'|'down'} direction
 * @returns {PlacementViewState}
 */
export function withSentenceMove(viewState, questionId, index, direction) {
  const question = questionFor(viewState, questionId);

  if (!question || question.questionType !== 'sentence_order') {
    return viewState;
  }

  const order = [...sentenceOrderForPlacement(question, viewState.answers[questionId])];
  const target = direction === 'up' ? index - 1 : direction === 'down' ? index + 1 : -1;

  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= order.length ||
    target < 0 ||
    target >= order.length
  ) {
    return viewState;
  }

  const fixedIds = new Set(
    (question.sentences ?? [])
      .filter((sentence) => sentence?.isFixed === true)
      .map((sentence) => String(sentence.id))
  );

  if (fixedIds.has(order[index]) || fixedIds.has(order[target])) {
    return viewState;
  }

  const current = order[index];

  order[index] = order[target];
  order[target] = current;

  return {
    ...viewState,
    answers: {
      ...viewState.answers,
      [questionId]: { kind: 'sentences', order },
    },
  };
}

/**
 * @param {PlacementViewState} viewState
 * @param {string} questionId
 * @param {string} fieldId
 * @param {string} value
 * @returns {PlacementViewState}
 */
export function withFieldAnswer(viewState, questionId, fieldId, value) {
  const question = questionFor(viewState, questionId);

  if (
    !question ||
    question.questionType !== 'short_fields' ||
    typeof fieldId !== 'string' ||
    !(question.formFields ?? []).some((field) => field.fieldId === fieldId)
  ) {
    return viewState;
  }

  const current = viewState.answers[questionId];
  const values = current?.kind === 'fields' ? { ...current.values } : {};

  values[fieldId] = typeof value === 'string' ? value : '';

  return {
    ...viewState,
    answers: {
      ...viewState.answers,
      [questionId]: { kind: 'fields', values },
    },
  };
}

/**
 * @param {PlacementViewState} viewState
 * @param {string} questionId
 * @param {string} text
 * @returns {PlacementViewState}
 */
export function withEssayAnswer(viewState, questionId, text) {
  const question = questionFor(viewState, questionId);

  if (!question || question.questionType !== 'essay_text' || typeof text !== 'string') {
    return viewState;
  }

  return {
    ...viewState,
    answers: {
      ...viewState.answers,
      [questionId]: { kind: 'essay', text },
    },
  };
}

/**
 * @param {PlacementViewState} viewState
 * @param {string} questionId
 * @param {string} mediaUrl
 * @returns {PlacementViewState}
 */
export function withAudioAnswer(viewState, questionId, mediaUrl) {
  const question = questionFor(viewState, questionId);

  if (!question || question.questionType !== 'audio_record' || !isUploadedAudioUrl(mediaUrl)) {
    return viewState;
  }

  return {
    ...viewState,
    answers: {
      ...viewState.answers,
      [questionId]: { kind: 'audio', mediaUrl },
    },
  };
}

/**
 * @param {PlacementViewState} viewState
 * @param {string} questionId
 * @returns {string|null}
 */
export function audioUrlFor(viewState, questionId) {
  const question = questionFor(viewState, questionId);

  if (!question || question.questionType !== 'audio_record') {
    return null;
  }

  const answer = viewState.answers[questionId];

  return answer?.kind === 'audio' && isUploadedAudioUrl(answer.mediaUrl) ? answer.mediaUrl : null;
}

/**
 * @param {object} question
 * @returns {boolean}
 */
function isListeningTrack(question) {
  return (
    question?.skill === 'listening' &&
    typeof question.mediaUrl === 'string' &&
    question.mediaUrl.trim() !== ''
  );
}

/**
 * @param {PlacementViewState} viewState
 * @param {string} questionId
 * @returns {number}
 */
export function playsUsedFor(viewState, questionId) {
  const question = questionFor(viewState, questionId);

  if (!isListeningTrack(question)) {
    return 0;
  }

  const stored = viewState.playCounts?.[questionId];

  if (!Number.isInteger(stored) || stored < 0) {
    return 0;
  }

  return Math.min(stored, LISTENING_PLAY_LIMIT);
}

/**
 * @param {PlacementViewState} viewState
 * @param {string} questionId
 * @returns {PlacementViewState}
 */
export function withTrackPlay(viewState, questionId) {
  const question = questionFor(viewState, questionId);

  if (viewState.status !== 'ready' || !isListeningTrack(question)) {
    return viewState;
  }

  const used = playsUsedFor(viewState, questionId);

  if (used >= LISTENING_PLAY_LIMIT) {
    return viewState;
  }

  return {
    ...viewState,
    playCounts: { ...viewState.playCounts, [questionId]: used + 1 },
  };
}

/**
 * @param {PlacementViewState} viewState
 * @param {number} index
 * @returns {PlacementViewState}
 */
export function goToQuestion(viewState, index) {
  const questions = questionsOf(viewState);

  if (questions.length === 0) {
    return viewState;
  }

  const clamped = Math.min(questions.length - 1, Math.max(0, Math.trunc(index)));

  return { ...viewState, currentIndex: clamped };
}

/**
 * @param {PlacementViewState} viewState
 * @returns {PlacementViewState}
 */
export function nextQuestion(viewState) {
  return goToQuestion(viewState, viewState.currentIndex + 1);
}

/**
 * @param {PlacementViewState} viewState
 * @returns {PlacementViewState}
 */
export function previousQuestion(viewState) {
  return goToQuestion(viewState, viewState.currentIndex - 1);
}

/**
 * @param {PlacementViewState} viewState
 * @returns {object|null}
 */
export function getCurrentQuestion(viewState) {
  return questionsOf(viewState)[viewState.currentIndex] ?? null;
}

/**
 * @param {object} question
 * @returns {boolean}
 */
export function isQuestionAnswerable(question) {
  if (!question || typeof question !== 'object') {
    return false;
  }

  if (question.questionType === 'mcq_single') {
    return Array.isArray(question.options) && question.options.length > 0;
  }

  if (DROPDOWN_TYPES.includes(question.questionType)) {
    return Array.isArray(question.dropdownSets) && question.dropdownSets.length > 0;
  }

  if (question.questionType === 'sentence_order') {
    const ids = sentenceIdsFor(question);
    return Array.isArray(question.sentences) && question.sentences.length >= 2 && ids.length >= 2;
  }

  if (question.questionType === 'short_fields') {
    return (
      Array.isArray(question.formFields) &&
      question.formFields.length > 0 &&
      question.formFields.every(
        (field) => field && typeof field.fieldId === 'string' && field.fieldId.length > 0
      )
    );
  }

  if (question.questionType === 'essay_text') {
    return typeof question.prompt === 'string' && question.prompt.trim() !== '';
  }

  if (question.questionType === 'audio_record') {
    return true;
  }

  return false;
}

/**
 * @param {object} question
 * @param {PlacementAnswer|undefined} answer
 * @returns {boolean}
 */
export function isQuestionAnswered(question, answer) {
  if (!isQuestionAnswerable(question) || !answer) {
    return false;
  }

  if (question.questionType === 'mcq_single') {
    return (
      answer.kind === 'option' &&
      Number.isInteger(answer.optionIndex) &&
      answer.optionIndex >= 0 &&
      answer.optionIndex < question.options.length
    );
  }

  if (DROPDOWN_TYPES.includes(question.questionType)) {
    if (answer.kind !== 'dropdowns' || !answer.selections) {
      return false;
    }

    return question.dropdownSets.every((set) => {
      const selected = answer.selections[set.id];

      return Number.isInteger(selected) && selected >= 0 && selected < (set.options?.length ?? 0);
    });
  }

  if (question.questionType === 'sentence_order') {
    if (answer.kind !== 'sentences' || !Array.isArray(answer.order)) {
      return false;
    }

    const expected = sentenceIdsFor(question);

    if (answer.order.length !== expected.length) {
      return false;
    }

    const seen = new Set();

    for (const id of answer.order) {
      const key = String(id);

      if (!expected.includes(key) || seen.has(key)) {
        return false;
      }

      seen.add(key);
    }

    return true;
  }

  if (question.questionType === 'short_fields') {
    if (answer.kind !== 'fields' || !answer.values || typeof answer.values !== 'object') {
      return false;
    }

    return (question.formFields ?? []).some((field) => {
      const value = answer.values[field.fieldId];

      return typeof value === 'string' && value.trim() !== '';
    });
  }

  if (question.questionType === 'essay_text') {
    return answer.kind === 'essay' && typeof answer.text === 'string' && answer.text.trim() !== '';
  }

  if (question.questionType === 'audio_record') {
    return answer.kind === 'audio' && isUploadedAudioUrl(answer.mediaUrl);
  }

  return false;
}

/**
 * @param {object|null} test
 * @returns {number}
 */
export function countAnswerableQuestions(test) {
  const questions = Array.isArray(test?.questions) ? test.questions : [];

  return questions.filter(isQuestionAnswerable).length;
}

/**
 * @param {PlacementViewState} viewState
 * @returns {number}
 */
export function countAnsweredQuestions(viewState) {
  return questionsOf(viewState).filter(
    (question) =>
      isQuestionAnswerable(question) && isQuestionAnswered(question, viewState.answers[question.id])
  ).length;
}

/**
 * Convert captured answers to the `POST /api/submissions` Contract. Only
 * answered, answerable questions are sent; stale dropdown keys and unauthorized
 * audio URLs are dropped.
 *
 * @param {PlacementViewState} viewState
 * @returns {Array<{ questionId: string, submittedAnswer: unknown, mediaUrl?: string }>}
 */
export function toPlacementAnswers(viewState) {
  const answers = [];

  for (const question of questionsOf(viewState)) {
    const answer = viewState.answers[question.id];

    if (!isQuestionAnswered(question, answer)) {
      continue;
    }

    const questionId = String(question.id);

    if (question.questionType === 'mcq_single') {
      answers.push({ questionId, submittedAnswer: answer.optionIndex });
      continue;
    }

    if (DROPDOWN_TYPES.includes(question.questionType)) {
      const selections = {};

      for (const set of question.dropdownSets) {
        const selected = answer.selections[set.id];

        if (Number.isInteger(selected)) {
          selections[set.id] = selected;
        }
      }

      answers.push({ questionId, submittedAnswer: selections });
      continue;
    }

    if (question.questionType === 'sentence_order') {
      answers.push({ questionId, submittedAnswer: answer.order.map(String) });
      continue;
    }

    if (question.questionType === 'short_fields') {
      const values = {};

      for (const field of question.formFields ?? []) {
        const value = answer.values?.[field.fieldId];

        if (typeof value === 'string' && value.trim() !== '') {
          values[field.fieldId] = value.trim();
        }
      }

      answers.push({ questionId, submittedAnswer: values });
      continue;
    }

    if (question.questionType === 'essay_text') {
      answers.push({ questionId, submittedAnswer: answer.text.trim() });
      continue;
    }

    if (question.questionType === 'audio_record') {
      answers.push({ questionId, submittedAnswer: null, mediaUrl: answer.mediaUrl });
    }
  }

  return answers;
}

/**
 * @param {PlacementViewState} viewState
 * @returns {boolean}
 */
export function canFinishPlacement(viewState) {
  if (viewState.status !== 'ready' || viewState.submitStatus === 'submitting') {
    return false;
  }

  const answerable = countAnswerableQuestions(viewState.test);

  return answerable > 0 && countAnsweredQuestions(viewState) === answerable;
}

/**
 * @param {PlacementViewState} viewState
 * @param {Date} [now]
 * @returns {PlacementViewState}
 */
export function finishPlacement(viewState, now = new Date()) {
  if (!canFinishPlacement(viewState)) {
    return viewState;
  }

  return {
    ...viewState,
    status: 'finished',
    completedAt: now.toISOString(),
    submitStatus: 'idle',
    submitError: null,
  };
}

/**
 * @param {PlacementViewState} viewState
 * @returns {PlacementViewState}
 */
export function withPlacementSubmitting(viewState) {
  if (viewState.status !== 'ready') {
    return viewState;
  }

  return {
    ...viewState,
    submitStatus: 'submitting',
    submitError: null,
  };
}

/**
 * @param {PlacementViewState} viewState
 * @param {object} result
 * @param {Date} [now]
 * @returns {PlacementViewState}
 */
export function withPlacementResult(viewState, result, now = new Date()) {
  const answerable = countAnswerableQuestions(viewState.test);
  const ready =
    viewState.status === 'ready' &&
    answerable > 0 &&
    countAnsweredQuestions(viewState) === answerable;

  if (!ready) {
    return viewState;
  }

  return {
    ...viewState,
    status: 'finished',
    completedAt: now.toISOString(),
    result,
    submitStatus: 'idle',
    submitError: null,
  };
}

/**
 * @param {PlacementViewState} viewState
 * @param {{ message?: string, details?: string[] }} error
 * @returns {PlacementViewState}
 */
export function withPlacementSubmitError(viewState, error = {}) {
  if (viewState.status !== 'ready') {
    return viewState;
  }

  return {
    ...viewState,
    submitStatus: 'error',
    submitError: {
      message:
        typeof error.message === 'string' ? error.message : 'Unable to submit the diagnostic.',
      details: Array.isArray(error.details)
        ? error.details.filter((item) => typeof item === 'string')
        : [],
    },
  };
}

/**
 * @param {object|null} saved
 * @param {object} test
 * @returns {PlacementViewState}
 */
export function hydratePlacementViewState(saved, test) {
  const fresh = withPlacementTest(createPlacementViewState(), test);

  if (!saved || saved.version !== PLACEMENT_VIEW_STATE_VERSION) {
    return fresh;
  }

  if (saved.test?.id !== test.id) {
    return fresh;
  }

  const questions = questionsOf(fresh);
  const answers =
    saved.answers && typeof saved.answers === 'object' && !Array.isArray(saved.answers)
      ? saved.answers
      : {};
  const playCounts =
    saved.playCounts && typeof saved.playCounts === 'object' && !Array.isArray(saved.playCounts)
      ? { ...saved.playCounts }
      : {};
  const requestedIndex = Number.isInteger(saved.currentIndex) ? saved.currentIndex : 0;
  const currentIndex =
    questions.length === 0 ? 0 : Math.min(questions.length - 1, Math.max(0, requestedIndex));
  const completedAt = typeof saved.completedAt === 'string' ? saved.completedAt : null;
  const result =
    saved.result !== null && typeof saved.result === 'object' && !Array.isArray(saved.result)
      ? saved.result
      : null;
  const hasResult = result !== null;

  return {
    ...fresh,
    answers,
    playCounts,
    currentIndex,
    status: hasResult && completedAt ? 'finished' : 'ready',
    completedAt: hasResult ? completedAt : null,
    result,
    submitStatus: 'idle',
    submitError: null,
  };
}
