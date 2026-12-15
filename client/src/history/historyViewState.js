export const HISTORY_STATUS = Object.freeze({
  LOADING: 'loading',
  READY: 'ready',
  EMPTY: 'empty',
  ERROR: 'error',
});

export const SKILLS = Object.freeze(['core', 'reading', 'listening', 'writing', 'speaking']);
export const INCOMPLETE_HISTORY_MESSAGE = 'The submission history response was incomplete.';
export const DEFAULT_ERROR_MESSAGE = 'Something went wrong. Please try again.';
export const EMPTY_HISTORY_MESSAGE = 'No submissions yet.';

const SKILL_LABELS = Object.freeze({
  core: 'Core',
  reading: 'Reading',
  listening: 'Listening',
  writing: 'Writing',
  speaking: 'Speaking',
});

const STATUS_LABELS = Object.freeze({
  completed: 'Completed',
  pending_review: 'Pending review',
  in_progress: 'In progress',
});

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isNullableString(value) {
  return value === null || typeof value === 'string';
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isNullableNumber(value) {
  return value === null || isFiniteNumber(value);
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isHistoryDetail(value) {
  return (
    isPlainObject(value) &&
    typeof value.questionId === 'string' &&
    value.questionId.length > 0 &&
    typeof value.skill === 'string' &&
    isFiniteNumber(value.part) &&
    typeof value.questionType === 'string' &&
    isNullableString(value.prompt) &&
    isFiniteNumber(value.wordCount) &&
    isNullableNumber(value.lecturerScore) &&
    isNullableString(value.lecturerFeedback)
  );
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isHistoryPayload(value) {
  if (
    !isPlainObject(value) ||
    !Array.isArray(value.submissions) ||
    !isFiniteNumber(value.count) ||
    !isNullableString(value.currentLevel)
  ) {
    return false;
  }

  return value.submissions.every(
    (submission) =>
      isPlainObject(submission) &&
      typeof submission.id === 'string' &&
      submission.id.length > 0 &&
      typeof submission.status === 'string' &&
      isPlainObject(submission.test) &&
      isNullableString(submission.test.id) &&
      isNullableString(submission.test.title) &&
      isNullableString(submission.test.type) &&
      isFiniteNumber(submission.autoScore) &&
      isNullableNumber(submission.manualScore) &&
      isNullableNumber(submission.totalScore) &&
      isPlainObject(submission.skillScores) &&
      isFiniteNumber(submission.skillScores.core) &&
      isFiniteNumber(submission.skillScores.reading) &&
      isFiniteNumber(submission.skillScores.listening) &&
      isNullableNumber(submission.skillScores.writing) &&
      isNullableNumber(submission.skillScores.speaking) &&
      Number.isInteger(submission.questionCount) &&
      Number.isInteger(submission.answeredCount) &&
      Array.isArray(submission.details) &&
      submission.details.every(isHistoryDetail) &&
      typeof submission.createdAt === 'string' &&
      typeof submission.updatedAt === 'string'
  );
}

/**
 * @param {Date} [now]
 * @returns {string}
 */
function toIsoString(now = new Date()) {
  return now instanceof Date && Number.isFinite(now.getTime())
    ? now.toISOString()
    : new Date().toISOString();
}

/**
 * @param {{ message?: string, details?: string[] }} error
 * @returns {{ message: string, details: string[] }}
 */
function normalizeError(error = {}) {
  return {
    message:
      typeof error.message === 'string' && error.message.length > 0
        ? error.message
        : DEFAULT_ERROR_MESSAGE,
    details: Array.isArray(error.details)
      ? error.details.filter((item) => typeof item === 'string')
      : [],
  };
}

/**
 * @typedef {object} HistoryViewState
 * @property {'loading'|'ready'|'empty'|'error'} status
 * @property {Array<object>} submissions
 * @property {string|null} currentLevel
 * @property {{ message: string, details: string[] }|null} error
 * @property {string|null} lastUpdatedAt
 */

/**
 * @returns {HistoryViewState}
 */
export function createHistoryViewState() {
  return {
    status: HISTORY_STATUS.LOADING,
    submissions: [],
    currentLevel: null,
    error: null,
    lastUpdatedAt: null,
  };
}

/**
 * @param {HistoryViewState} viewState
 * @returns {HistoryViewState}
 */
export function withHistoryLoading(viewState) {
  return {
    ...viewState,
    status: HISTORY_STATUS.LOADING,
    error: null,
  };
}

/**
 * @param {HistoryViewState} viewState
 * @param {{ message?: string, details?: string[] }} [error]
 * @returns {HistoryViewState}
 */
export function withHistoryError(viewState, error = {}) {
  return {
    ...viewState,
    status: HISTORY_STATUS.ERROR,
    error: normalizeError(error),
  };
}

/**
 * @param {HistoryViewState} viewState
 * @param {object} data
 * @param {Date} [now]
 * @returns {HistoryViewState}
 */
export function withHistoryPayload(viewState, data, now = new Date()) {
  if (!isHistoryPayload(data)) {
    return withHistoryError(viewState, { message: INCOMPLETE_HISTORY_MESSAGE });
  }

  return {
    ...viewState,
    status: data.submissions.length === 0 ? HISTORY_STATUS.EMPTY : HISTORY_STATUS.READY,
    submissions: data.submissions,
    currentLevel: data.currentLevel,
    error: null,
    lastUpdatedAt: toIsoString(now),
  };
}

/**
 * @param {Array<object>} submissions newest-first submissions from the API
 * @returns {Record<string, {
 *   skill: string,
 *   history: Array<{ submissionId: string, createdAt: string, score: number }>,
 *   latest: number | null,
 *   best: number | null,
 *   scoredAttempts: number,
 *   awaitingCount: number
 * }>}
 */
export function buildSkillHistory(submissions) {
  const list = Array.isArray(submissions) ? submissions : [];
  const chronological = [...list].reverse();
  const summary = {};

  for (const skill of SKILLS) {
    const history = [];
    let awaitingCount = 0;

    for (const submission of chronological) {
      const value = submission?.skillScores?.[skill];

      if (isFiniteNumber(value)) {
        history.push({
          submissionId: submission.id,
          createdAt: submission.createdAt,
          score: value,
        });
      } else if (
        value === null &&
        submission?.status === 'pending_review' &&
        Array.isArray(submission.details) &&
        submission.details.some((detail) => detail?.skill === skill)
      ) {
        awaitingCount += 1;
      }
    }

    const scores = history.map((entry) => entry.score);

    summary[skill] = {
      skill,
      history,
      latest: scores.length > 0 ? scores[scores.length - 1] : null,
      best: scores.length > 0 ? Math.max(...scores) : null,
      scoredAttempts: scores.length,
      awaitingCount,
    };
  }

  return summary;
}

/**
 * @param {object | null | undefined} submission
 * @returns {Array<{
 *   questionId: string,
 *   skill: string,
 *   part: number,
 *   questionType: string,
 *   prompt: string | null,
 *   lecturerScore: number | null,
 *   lecturerFeedback: string
 * }>}
 */
export function feedbackForSubmission(submission) {
  const details = Array.isArray(submission?.details) ? submission.details : [];

  return details
    .filter(
      (detail) =>
        typeof detail?.lecturerFeedback === 'string' && detail.lecturerFeedback.trim().length > 0
    )
    .map((detail) => ({
      questionId: detail.questionId,
      skill: detail.skill,
      part: detail.part,
      questionType: detail.questionType,
      prompt: detail.prompt ?? null,
      lecturerScore: isFiniteNumber(detail.lecturerScore) ? detail.lecturerScore : null,
      lecturerFeedback: detail.lecturerFeedback.trim(),
    }));
}

/**
 * @param {string} skill
 * @returns {string}
 */
export function skillLabelFor(skill) {
  if (SKILL_LABELS[skill]) {
    return SKILL_LABELS[skill];
  }

  return typeof skill === 'string' && skill.length > 0
    ? `${skill[0].toUpperCase()}${skill.slice(1)}`
    : '';
}

/**
 * @param {string} status
 * @returns {string}
 */
export function statusLabelFor(status) {
  return STATUS_LABELS[status] ?? (typeof status === 'string' ? status : '');
}
