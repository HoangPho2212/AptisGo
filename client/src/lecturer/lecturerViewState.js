export const LECTURER_STATUS = Object.freeze({
  LOADING: 'loading',
  READY: 'ready',
  EMPTY: 'empty',
  ERROR: 'error',
});

export const MIN_LECTURER_SCORE = 0;
export const MAX_LECTURER_SCORE = 50;
export const MAX_LECTURER_FEEDBACK_LENGTH = 2000;

export const INCOMPLETE_QUEUE_MESSAGE = 'The pending queue response was incomplete.';
export const DEFAULT_ERROR_MESSAGE = 'Something went wrong. Please try again.';
export const EMPTY_QUEUE_MESSAGE = 'No submissions are waiting for review.';
export const SCORE_REQUIRED_MESSAGE = 'Enter a score from 0 to 50.';
export const SCORE_RANGE_MESSAGE = 'Score must be a number from 0 to 50.';
export const FEEDBACK_TOO_LONG_MESSAGE = 'Feedback must be at most 2000 characters.';

const MANUAL_SKILLS = Object.freeze(['writing', 'speaking']);
const MANUAL_QUESTION_TYPES = Object.freeze(['short_fields', 'essay_text', 'audio_record']);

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
function isLecturerDetail(value) {
  return (
    isPlainObject(value) &&
    typeof value.questionId === 'string' &&
    value.questionId.length > 0 &&
    typeof value.skill === 'string' &&
    isFiniteNumber(value.part) &&
    typeof value.questionType === 'string' &&
    isNullableString(value.prompt) &&
    isNullableString(value.mediaUrl) &&
    isFiniteNumber(value.wordCount) &&
    (value.isCorrect === null || typeof value.isCorrect === 'boolean') &&
    isFiniteNumber(value.autoScore) &&
    isNullableNumber(value.lecturerScore) &&
    isNullableString(value.lecturerFeedback)
  );
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isLecturerSubmission(value) {
  return (
    isPlainObject(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.status === 'string' &&
    isPlainObject(value.student) &&
    isNullableString(value.student.id) &&
    isNullableString(value.student.name) &&
    isNullableString(value.student.email) &&
    isPlainObject(value.test) &&
    isNullableString(value.test.id) &&
    isNullableString(value.test.title) &&
    isNullableString(value.test.type) &&
    isFiniteNumber(value.autoScore) &&
    isNullableNumber(value.manualScore) &&
    isNullableNumber(value.totalScore) &&
    isPlainObject(value.skillScores) &&
    isFiniteNumber(value.skillScores.core) &&
    isFiniteNumber(value.skillScores.reading) &&
    isFiniteNumber(value.skillScores.listening) &&
    isNullableNumber(value.skillScores.writing) &&
    isNullableNumber(value.skillScores.speaking) &&
    Number.isInteger(value.questionCount) &&
    Number.isInteger(value.answeredCount) &&
    Array.isArray(value.details) &&
    value.details.every(isLecturerDetail) &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string'
  );
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isPendingQueuePayload(value) {
  return (
    isPlainObject(value) &&
    isFiniteNumber(value.count) &&
    Array.isArray(value.submissions) &&
    value.submissions.every(isLecturerSubmission)
  );
}

/**
 * Mirrors `server/src/services/gradingService.js#isManualDetail`.
 *
 * @param {unknown} detail
 * @returns {boolean}
 */
function isManualDetail(detail) {
  if (!isPlainObject(detail)) {
    return false;
  }

  return (
    MANUAL_SKILLS.includes(detail.skill) || MANUAL_QUESTION_TYPES.includes(detail.questionType)
  );
}

/**
 * @param {object | null | undefined} submission
 * @returns {Array<object>}
 */
export function manualDetailsFor(submission) {
  return Array.isArray(submission?.details) ? submission.details.filter(isManualDetail) : [];
}

/**
 * @param {object | null | undefined} submission
 * @returns {string[]}
 */
export function manualSkillsFor(submission) {
  return [...new Set(manualDetailsFor(submission).map((detail) => detail.skill))];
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
 * @param {object} submission
 * @returns {Record<string, { score: string, feedback: string }>}
 */
function createDraftForSubmission(submission) {
  const draft = {};

  for (const detail of manualDetailsFor(submission)) {
    draft[detail.questionId] = {
      score: isFiniteNumber(detail.lecturerScore) ? String(detail.lecturerScore) : '',
      feedback: typeof detail.lecturerFeedback === 'string' ? detail.lecturerFeedback : '',
    };
  }

  return draft;
}

/**
 * @typedef {object} LecturerViewState
 * @property {'loading'|'ready'|'empty'|'error'} status
 * @property {Array<object>} submissions
 * @property {string|null} selectedSubmissionId
 * @property {Record<string, Record<string, { score: string, feedback: string }>>} drafts
 * @property {Record<string, { score?: string, feedback?: string }>} fieldErrors
 * @property {string|null} pendingGradeId
 * @property {{ message: string, details: string[] }|null} error
 * @property {{
 *   submissionId: string,
 *   studentName: string,
 *   testTitle: string,
 *   status: string,
 *   manualScore: number|null,
 *   totalScore: number|null,
 *   cefr: string|null,
 *   currentLevel: string|null
 * }|null} lastGraded
 * @property {string|null} lastUpdatedAt
 */

/**
 * @returns {LecturerViewState}
 */
export function createLecturerViewState() {
  return {
    status: LECTURER_STATUS.LOADING,
    submissions: [],
    selectedSubmissionId: null,
    drafts: {},
    fieldErrors: {},
    pendingGradeId: null,
    error: null,
    lastGraded: null,
    lastUpdatedAt: null,
  };
}

/**
 * @param {LecturerViewState} viewState
 * @returns {LecturerViewState}
 */
export function withQueueLoading(viewState) {
  return {
    ...viewState,
    status: LECTURER_STATUS.LOADING,
    pendingGradeId: null,
    error: null,
  };
}

/**
 * @param {LecturerViewState} viewState
 * @param {{ message?: string, details?: string[] }} [error]
 * @returns {LecturerViewState}
 */
export function withQueueError(viewState, error = {}) {
  return {
    ...viewState,
    status: LECTURER_STATUS.ERROR,
    pendingGradeId: null,
    error: normalizeError(error),
  };
}

/**
 * @param {LecturerViewState} viewState
 * @param {object} data
 * @param {Date} [now]
 * @returns {LecturerViewState}
 */
export function withPendingQueue(viewState, data, now = new Date()) {
  if (!isPendingQueuePayload(data)) {
    return withQueueError(viewState, { message: INCOMPLETE_QUEUE_MESSAGE });
  }

  const submissions = data.submissions;
  const byId = new Map(submissions.map((submission) => [submission.id, submission]));
  const drafts = {};

  for (const submission of submissions) {
    const existing = isPlainObject(viewState.drafts?.[submission.id])
      ? viewState.drafts[submission.id]
      : null;

    drafts[submission.id] = existing ? { ...existing } : createDraftForSubmission(submission);
  }

  const keepSelection =
    typeof viewState.selectedSubmissionId === 'string' && byId.has(viewState.selectedSubmissionId);
  const selectedSubmissionId = keepSelection
    ? viewState.selectedSubmissionId
    : (submissions[0]?.id ?? null);

  return {
    ...viewState,
    status: submissions.length === 0 ? LECTURER_STATUS.EMPTY : LECTURER_STATUS.READY,
    submissions,
    selectedSubmissionId,
    drafts,
    fieldErrors: keepSelection ? (viewState.fieldErrors ?? {}) : {},
    pendingGradeId: null,
    error: null,
    lastUpdatedAt: toIsoString(now),
  };
}

/**
 * @param {LecturerViewState} viewState
 * @returns {object | null}
 */
export function selectedSubmissionFor(viewState) {
  if (!viewState || typeof viewState.selectedSubmissionId !== 'string') {
    return null;
  }

  return (
    viewState.submissions.find((submission) => submission.id === viewState.selectedSubmissionId) ??
    null
  );
}

/**
 * @param {LecturerViewState} viewState
 * @param {string} submissionId
 * @param {string} questionId
 * @returns {{ score: string, feedback: string }}
 */
export function draftFor(viewState, submissionId, questionId) {
  const entry = viewState?.drafts?.[submissionId]?.[questionId];

  if (!isPlainObject(entry)) {
    return { score: '', feedback: '' };
  }

  return {
    score: typeof entry.score === 'string' ? entry.score : '',
    feedback: typeof entry.feedback === 'string' ? entry.feedback : '',
  };
}

/**
 * @param {LecturerViewState} viewState
 * @param {string} submissionId
 * @returns {LecturerViewState}
 */
export function selectSubmission(viewState, submissionId) {
  if (viewState.status !== LECTURER_STATUS.READY) {
    return viewState;
  }

  const submission = viewState.submissions.find((entry) => entry.id === submissionId);

  if (!submission || viewState.selectedSubmissionId === submissionId) {
    return viewState;
  }

  const drafts = { ...viewState.drafts };

  if (!isPlainObject(drafts[submissionId])) {
    drafts[submissionId] = createDraftForSubmission(submission);
  }

  return {
    ...viewState,
    selectedSubmissionId: submissionId,
    drafts,
    fieldErrors: {},
    error: null,
  };
}

/**
 * @param {LecturerViewState} viewState
 * @param {string} submissionId
 * @param {string} questionId
 * @param {'score'|'feedback'} field
 * @param {unknown} value
 * @returns {LecturerViewState}
 */
function withDraftField(viewState, submissionId, questionId, field, value) {
  if (viewState.status !== LECTURER_STATUS.READY) {
    return viewState;
  }

  const submission = viewState.submissions.find((entry) => entry.id === submissionId);

  if (
    !submission ||
    !manualDetailsFor(submission).some((detail) => detail.questionId === questionId)
  ) {
    return viewState;
  }

  const currentDraft = isPlainObject(viewState.drafts?.[submissionId])
    ? viewState.drafts[submissionId]
    : createDraftForSubmission(submission);
  const currentEntry = draftFor(viewState, submissionId, questionId);
  const nextDraft = {
    ...currentDraft,
    [questionId]: {
      score: currentEntry.score,
      feedback: currentEntry.feedback,
      [field]: typeof value === 'string' ? value : String(value ?? ''),
    },
  };
  const fieldErrors = { ...(viewState.fieldErrors ?? {}) };

  delete fieldErrors[questionId];

  return {
    ...viewState,
    drafts: { ...viewState.drafts, [submissionId]: nextDraft },
    fieldErrors,
    error: null,
  };
}

/**
 * @param {LecturerViewState} viewState
 * @param {string} submissionId
 * @param {string} questionId
 * @param {string} value
 * @returns {LecturerViewState}
 */
export function withScoreInput(viewState, submissionId, questionId, value) {
  return withDraftField(viewState, submissionId, questionId, 'score', value);
}

/**
 * @param {LecturerViewState} viewState
 * @param {string} submissionId
 * @param {string} questionId
 * @param {string} value
 * @returns {LecturerViewState}
 */
export function withFeedbackInput(viewState, submissionId, questionId, value) {
  return withDraftField(viewState, submissionId, questionId, 'feedback', value);
}

/**
 * @param {object} submission
 * @param {Record<string, { score?: string, feedback?: string }> | undefined} draft
 * @returns {{
 *   errors: Record<string, { score?: string, feedback?: string }>,
 *   grades: Array<{ questionId: string, lecturerScore: number, lecturerFeedback: string | null }> | null
 * }}
 */
export function validateGradeDraft(submission, draft = {}) {
  const errors = {};
  const grades = [];

  for (const detail of manualDetailsFor(submission)) {
    const questionId = detail.questionId;
    const entry = isPlainObject(draft?.[questionId]) ? draft[questionId] : {};
    const rawScore =
      typeof entry.score === 'string' ? entry.score.trim() : String(entry.score ?? '').trim();
    let scoreError = null;
    let lecturerScore = null;

    if (rawScore.length === 0) {
      scoreError = SCORE_REQUIRED_MESSAGE;
    } else {
      lecturerScore = Number(rawScore);

      if (
        !Number.isFinite(lecturerScore) ||
        lecturerScore < MIN_LECTURER_SCORE ||
        lecturerScore > MAX_LECTURER_SCORE
      ) {
        scoreError = SCORE_RANGE_MESSAGE;
      }
    }

    const rawFeedback = typeof entry.feedback === 'string' ? entry.feedback : '';
    const feedbackError =
      rawFeedback.length > MAX_LECTURER_FEEDBACK_LENGTH ? FEEDBACK_TOO_LONG_MESSAGE : null;

    if (scoreError || feedbackError) {
      const questionError = {};

      if (scoreError) {
        questionError.score = scoreError;
      }

      if (feedbackError) {
        questionError.feedback = feedbackError;
      }

      errors[questionId] = questionError;
    } else {
      const trimmed = rawFeedback.trim();

      grades.push({
        questionId,
        lecturerScore,
        lecturerFeedback: trimmed.length > 0 ? trimmed : null,
      });
    }
  }

  return {
    errors,
    grades: Object.keys(errors).length > 0 ? null : grades,
  };
}

/**
 * @param {LecturerViewState} viewState
 * @param {Record<string, { score?: string, feedback?: string }>} [fieldErrors]
 * @returns {LecturerViewState}
 */
export function withGradeValidationErrors(viewState, fieldErrors = {}) {
  if (viewState.status !== LECTURER_STATUS.READY) {
    return viewState;
  }

  return {
    ...viewState,
    fieldErrors: isPlainObject(fieldErrors) ? { ...fieldErrors } : {},
    error: null,
  };
}

/**
 * @param {LecturerViewState} viewState
 * @param {string} submissionId
 * @returns {LecturerViewState}
 */
export function withGradeSubmitting(viewState, submissionId) {
  if (
    viewState.status !== LECTURER_STATUS.READY ||
    !viewState.submissions.some((submission) => submission.id === submissionId)
  ) {
    return viewState;
  }

  return {
    ...viewState,
    pendingGradeId: submissionId,
    fieldErrors: {},
    error: null,
  };
}

/**
 * @param {LecturerViewState} viewState
 * @param {{ submissionId: string, result?: object }} completed
 * @param {Date} [now]
 * @returns {LecturerViewState}
 */
export function withGradeSuccess(viewState, { submissionId, result = {} }, now = new Date()) {
  if (viewState.status !== LECTURER_STATUS.READY) {
    return viewState;
  }

  const graded = viewState.submissions.find((submission) => submission.id === submissionId);

  if (!graded) {
    return viewState;
  }

  const remaining = viewState.submissions.filter((submission) => submission.id !== submissionId);
  const drafts = { ...viewState.drafts };

  delete drafts[submissionId];

  const selectedSubmissionId =
    viewState.selectedSubmissionId === submissionId
      ? (remaining[0]?.id ?? null)
      : viewState.selectedSubmissionId;
  const cefrLevel =
    result?.cefr && typeof result.cefr.finalCefr === 'string' ? result.cefr.finalCefr : null;

  return {
    ...viewState,
    status: remaining.length === 0 ? LECTURER_STATUS.EMPTY : LECTURER_STATUS.READY,
    submissions: remaining,
    selectedSubmissionId,
    drafts,
    fieldErrors: {},
    pendingGradeId: null,
    error: null,
    lastGraded: {
      submissionId,
      studentName: graded.student?.name ?? 'Student',
      testTitle: graded.test?.title ?? 'Test',
      status: typeof result?.status === 'string' ? result.status : 'completed',
      manualScore: isFiniteNumber(result?.manualScore) ? result.manualScore : null,
      totalScore: isFiniteNumber(result?.totalScore) ? result.totalScore : null,
      cefr: cefrLevel,
      currentLevel: typeof result?.currentLevel === 'string' ? result.currentLevel : null,
    },
    lastUpdatedAt: toIsoString(now),
  };
}

/**
 * @param {LecturerViewState} viewState
 * @param {{ message?: string, details?: string[] }} [error]
 * @returns {LecturerViewState}
 */
export function withGradeError(viewState, error = {}) {
  return {
    ...viewState,
    pendingGradeId: null,
    error: normalizeError(error),
  };
}

/**
 * @param {LecturerViewState} viewState
 * @param {string} submissionId
 * @returns {boolean}
 */
export function isGradeDisabled(viewState, submissionId) {
  if (!viewState || viewState.status !== LECTURER_STATUS.READY) {
    return true;
  }

  if (viewState.pendingGradeId !== null) {
    return true;
  }

  return !viewState.submissions.some((submission) => submission.id === submissionId);
}
