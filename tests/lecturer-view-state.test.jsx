import { createRequire } from 'node:module';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_ERROR_MESSAGE,
  EMPTY_QUEUE_MESSAGE,
  FEEDBACK_TOO_LONG_MESSAGE,
  INCOMPLETE_QUEUE_MESSAGE,
  LECTURER_STATUS,
  MAX_LECTURER_FEEDBACK_LENGTH,
  MAX_LECTURER_SCORE,
  MIN_LECTURER_SCORE,
  SCORE_RANGE_MESSAGE,
  SCORE_REQUIRED_MESSAGE,
  createLecturerViewState,
  draftFor,
  isGradeDisabled,
  isLecturerSubmission,
  isPendingQueuePayload,
  manualDetailsFor,
  manualSkillsFor,
  selectSubmission,
  selectedSubmissionFor,
  validateGradeDraft,
  withFeedbackInput,
  withGradeError,
  withGradeSubmitting,
  withGradeSuccess,
  withGradeValidationErrors,
  withPendingQueue,
  withQueueError,
  withQueueLoading,
  withScoreInput,
} from '../client/src/lecturer/lecturerViewState.js';
import { resolveAudioUrl } from '../client/src/lecturer/mediaUrl.js';

const require = createRequire(import.meta.url);
const {
  MAX_FEEDBACK_LENGTH: SERVER_MAX_FEEDBACK_LENGTH,
  MAX_LECTURER_SCORE: SERVER_MAX_SCORE,
  MIN_LECTURER_SCORE: SERVER_MIN_SCORE,
} = require('../server/src/validators/submissionValidator.js');

const NOW = new Date('2026-12-15T09:00:00.000Z');
const AUDIO_URL = '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm';

const ESSAY_ID = 'q-essay';
const AUDIO_ID = 'q-audio';
const CORE_ID = 'q-core';
const SHORT_ID = 'q-short';

function makeDetail(overrides = {}) {
  return {
    questionId: CORE_ID,
    skill: 'core',
    part: 1,
    questionType: 'mcq_single',
    prompt: 'Choose the correct verb.',
    submittedAnswer: 1,
    mediaUrl: null,
    wordCount: 0,
    isCorrect: true,
    autoScore: 1,
    lecturerScore: null,
    lecturerFeedback: null,
    ...overrides,
  };
}

function makeLecturerSubmission(overrides = {}) {
  return {
    id: 'sub-1',
    status: 'pending_review',
    student: { id: 'student-1', name: 'Amina Yusuf', email: 'student@aptisgo.demo' },
    test: { id: 'test-1', title: 'Mock Exam B2 (demo)', type: 'mock' },
    autoScore: 88,
    manualScore: null,
    totalScore: null,
    skillScores: { core: 50, reading: 13, listening: 25, writing: null, speaking: null },
    questionCount: 4,
    answeredCount: 4,
    details: [
      makeDetail({}),
      makeDetail({
        questionId: SHORT_ID,
        skill: 'listening',
        part: 2,
        questionType: 'short_fields',
        prompt: 'Complete the booking details.',
        submittedAnswer: { destination: 'London', platform: '2' },
        isCorrect: null,
        autoScore: 0,
      }),
      makeDetail({
        questionId: ESSAY_ID,
        skill: 'writing',
        part: 4,
        questionType: 'essay_text',
        prompt: 'Write an email to a language school.',
        submittedAnswer: 'Dear Sir, I would like to ask about evening classes.',
        wordCount: 10,
        isCorrect: null,
        autoScore: 0,
      }),
      makeDetail({
        questionId: AUDIO_ID,
        skill: 'speaking',
        part: 2,
        questionType: 'audio_record',
        prompt: 'Describe the picture.',
        submittedAnswer: null,
        mediaUrl: AUDIO_URL,
        isCorrect: null,
        autoScore: 0,
      }),
    ],
    createdAt: '2026-12-15T08:00:00.000Z',
    updatedAt: '2026-12-15T08:00:00.000Z',
    ...overrides,
  };
}

function secondSubmission() {
  return makeLecturerSubmission({
    id: 'sub-2',
    student: { id: 'student-2', name: 'Bilal Khan', email: 'bilal@example.edu' },
    test: { id: 'test-1', title: 'Mock Exam B2 (demo)', type: 'mock' },
    createdAt: '2026-12-15T08:30:00.000Z',
    updatedAt: '2026-12-15T08:30:00.000Z',
  });
}

function queuePayload(submissions = [makeLecturerSubmission(), secondSubmission()]) {
  return { submissions, count: submissions.length };
}

function readyState() {
  return withPendingQueue(createLecturerViewState(), queuePayload(), NOW);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Lecturer ViewState Contracts', () => {
  it('pins the grade bounds and feedback cap to the server Contract', () => {
    expect(MIN_LECTURER_SCORE).toBe(0);
    expect(MAX_LECTURER_SCORE).toBe(50);
    expect(MAX_LECTURER_FEEDBACK_LENGTH).toBe(2000);
    expect(SERVER_MIN_SCORE).toBe(MIN_LECTURER_SCORE);
    expect(SERVER_MAX_SCORE).toBe(MAX_LECTURER_SCORE);
    expect(SERVER_MAX_FEEDBACK_LENGTH).toBe(MAX_LECTURER_FEEDBACK_LENGTH);
  });

  it('creates an explicit loading ViewState', () => {
    expect(createLecturerViewState()).toEqual({
      status: LECTURER_STATUS.LOADING,
      submissions: [],
      selectedSubmissionId: null,
      drafts: {},
      fieldErrors: {},
      pendingGradeId: null,
      error: null,
      lastGraded: null,
      lastUpdatedAt: null,
    });
  });

  it('validates pending queue payloads and rejects incomplete entries', () => {
    expect(isPendingQueuePayload(queuePayload([makeLecturerSubmission()]))).toBe(true);
    expect(isPendingQueuePayload({ submissions: [], count: 0 })).toBe(true);

    for (const payload of [
      null,
      undefined,
      [],
      {},
      { submissions: null },
      { submissions: [null] },
      { submissions: [{ ...makeLecturerSubmission(), id: '' }] },
      { submissions: [{ ...makeLecturerSubmission(), student: null }] },
      { submissions: [{ ...makeLecturerSubmission(), details: 'none' }] },
    ]) {
      expect(isPendingQueuePayload(payload), String(payload)).toBe(false);
    }

    const missingPrompt = makeLecturerSubmission();

    missingPrompt.details = [{ ...missingPrompt.details[0], questionId: '' }];
    expect(isLecturerSubmission(missingPrompt)).toBe(false);
  });

  it('selects only manual details and lists their skills in order', () => {
    const submission = makeLecturerSubmission();

    expect(manualDetailsFor(submission).map((detail) => detail.questionId)).toEqual([
      SHORT_ID,
      ESSAY_ID,
      AUDIO_ID,
    ]);
    expect(manualSkillsFor(submission)).toEqual(['listening', 'writing', 'speaking']);
    expect(manualDetailsFor(null)).toEqual([]);
    expect(manualSkillsFor(null)).toEqual([]);
  });

  it('resolves only stored upload paths and prefixes VITE_API_URL', () => {
    expect(resolveAudioUrl(AUDIO_URL)).toBe(AUDIO_URL);
    expect(resolveAudioUrl('/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.mp3')).toBe(
      '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.mp3'
    );
    expect(resolveAudioUrl(AUDIO_URL.toUpperCase())).toBe(AUDIO_URL.toUpperCase());

    vi.stubEnv('VITE_API_URL', 'https://api.example.com/');
    expect(resolveAudioUrl(AUDIO_URL)).toBe(`https://api.example.com${AUDIO_URL}`);
    vi.unstubAllEnvs();

    for (const value of [
      null,
      undefined,
      '',
      '  ',
      'javascript:alert(1)',
      'https://example.com/file.webm',
      '/uploads/audio/../../etc/passwd.webm',
      '/audio/demo.webm',
      '/uploads/audio/answer.webm',
      '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.mp4',
      '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm?x=1',
    ]) {
      expect(resolveAudioUrl(value), String(value)).toBeNull();
    }
  });
});

describe('Lecturer ViewState queue transitions', () => {
  it('loads the queue, selects the oldest entry, and seeds drafts for manual details', () => {
    const viewState = readyState();

    expect(viewState.status).toBe(LECTURER_STATUS.READY);
    expect(viewState.submissions).toHaveLength(2);
    expect(viewState.selectedSubmissionId).toBe('sub-1');
    expect(selectedSubmissionFor(viewState)?.id).toBe('sub-1');
    expect(viewState.error).toBeNull();
    expect(viewState.lastUpdatedAt).toBe(NOW.toISOString());
    expect(Object.keys(viewState.drafts).sort()).toEqual(['sub-1', 'sub-2']);
    expect(Object.keys(viewState.drafts['sub-1']).sort()).toEqual(
      [SHORT_ID, ESSAY_ID, AUDIO_ID].sort()
    );
    expect(viewState.drafts['sub-1'][ESSAY_ID]).toEqual({ score: '', feedback: '' });
    expect(draftFor(viewState, 'sub-1', ESSAY_ID)).toEqual({ score: '', feedback: '' });
    expect(draftFor(viewState, 'sub-1', CORE_ID)).toEqual({ score: '', feedback: '' });
  });

  it('seeds a draft from existing lecturer scores when present', () => {
    const submission = makeLecturerSubmission();

    submission.details[2] = {
      ...submission.details[2],
      lecturerScore: 38,
      lecturerFeedback: 'Clear.',
    };

    const viewState = withPendingQueue(createLecturerViewState(), queuePayload([submission]), NOW);

    expect(viewState.drafts['sub-1'][ESSAY_ID]).toEqual({ score: '38', feedback: 'Clear.' });
  });

  it('handles an empty pending queue without selecting anything', () => {
    const viewState = withPendingQueue(
      createLecturerViewState(),
      { submissions: [], count: 0 },
      NOW
    );

    expect(viewState.status).toBe(LECTURER_STATUS.EMPTY);
    expect(viewState.submissions).toEqual([]);
    expect(viewState.selectedSubmissionId).toBeNull();
    expect(viewState.drafts).toEqual({});
    expect(viewState.error).toBeNull();
    expect(EMPTY_QUEUE_MESSAGE).toBe('No submissions are waiting for review.');
  });

  it('rejects a malformed queue payload into the error state', () => {
    const viewState = withPendingQueue(createLecturerViewState(), { submissions: 'bad' }, NOW);

    expect(viewState.status).toBe(LECTURER_STATUS.ERROR);
    expect(viewState.error).toEqual({ message: INCOMPLETE_QUEUE_MESSAGE, details: [] });
  });

  it('preserves drafts and selection across a queue refresh, dropping removed entries', () => {
    let viewState = readyState();

    viewState = selectSubmission(viewState, 'sub-2');
    viewState = withScoreInput(viewState, 'sub-2', ESSAY_ID, '41');

    const refreshed = withPendingQueue(viewState, queuePayload([secondSubmission()]), NOW);

    expect(refreshed.selectedSubmissionId).toBe('sub-2');
    expect(refreshed.drafts['sub-2'][ESSAY_ID]).toEqual({ score: '41', feedback: '' });
    expect(refreshed.drafts['sub-1']).toBeUndefined();

    const removedSelected = withPendingQueue(
      refreshed,
      queuePayload([makeLecturerSubmission()]),
      NOW
    );

    expect(removedSelected.selectedSubmissionId).toBe('sub-1');
  });

  it('moves between loading and error states without losing queue data', () => {
    const ready = readyState();
    const loading = withQueueLoading(ready);

    expect(loading.status).toBe(LECTURER_STATUS.LOADING);
    expect(loading.error).toBeNull();
    expect(loading.pendingGradeId).toBeNull();
    expect(loading.submissions).toHaveLength(2);
    expect(loading.drafts).toEqual(ready.drafts);

    const failed = withQueueError(loading, { message: 'Queue unavailable', details: ['later'] });

    expect(failed.status).toBe(LECTURER_STATUS.ERROR);
    expect(failed.error).toEqual({ message: 'Queue unavailable', details: ['later'] });
    expect(failed.pendingGradeId).toBeNull();

    const fallback = withQueueError(loading, {});

    expect(fallback.error).toEqual({ message: DEFAULT_ERROR_MESSAGE, details: [] });
  });
});

describe('Lecturer ViewState selection and drafts', () => {
  it('selects an existing submission and ignores unknown ids', () => {
    const ready = readyState();
    const selected = selectSubmission(ready, 'sub-2');

    expect(selected.selectedSubmissionId).toBe('sub-2');
    expect(selectSubmission(ready, 'ghost')).toBe(ready);
    expect(selectSubmission(ready, 'sub-1')).toBe(ready);
  });

  it('updates score and feedback inputs per submission without mutating state', () => {
    const ready = readyState();
    const withScore = withScoreInput(ready, 'sub-1', ESSAY_ID, '38');
    const withFeedback = withFeedbackInput(withScore, 'sub-1', ESSAY_ID, 'Clear structure.');

    expect(ready.drafts['sub-1'][ESSAY_ID]).toEqual({ score: '', feedback: '' });
    expect(withFeedback.drafts['sub-1'][ESSAY_ID]).toEqual({
      score: '38',
      feedback: 'Clear structure.',
    });
    expect(withScore.drafts['sub-1'][AUDIO_ID]).toEqual({ score: '', feedback: '' });
    expect(withFeedback.drafts['sub-2'][ESSAY_ID]).toEqual({ score: '', feedback: '' });
  });

  it('ignores inputs for unknown submissions or non-manual questions', () => {
    const ready = readyState();

    expect(withScoreInput(ready, 'ghost', ESSAY_ID, '20')).toBe(ready);
    expect(withScoreInput(ready, 'sub-1', CORE_ID, '20')).toBe(ready);
    expect(withFeedbackInput(ready, 'sub-1', CORE_ID, 'No')).toBe(ready);
  });

  it('clears field errors for a question when its draft changes', () => {
    let viewState = withGradeValidationErrors(readyState(), {
      [ESSAY_ID]: { score: SCORE_REQUIRED_MESSAGE },
      [AUDIO_ID]: { score: SCORE_REQUIRED_MESSAGE },
    });

    viewState = withScoreInput(viewState, 'sub-1', ESSAY_ID, '38');

    expect(viewState.fieldErrors[ESSAY_ID]).toBeUndefined();
    expect(viewState.fieldErrors[AUDIO_ID]).toEqual({ score: SCORE_REQUIRED_MESSAGE });
  });
});

describe('Lecturer ViewState grade validation', () => {
  it('builds trimmed per-question grades for valid drafts', () => {
    const result = validateGradeDraft(makeLecturerSubmission(), {
      [SHORT_ID]: { score: '30', feedback: '  Complete.  ' },
      [ESSAY_ID]: { score: '38.5', feedback: '   ' },
      [AUDIO_ID]: { score: '44', feedback: 'Fluent delivery.' },
    });

    expect(result.errors).toEqual({});
    expect(result.grades).toEqual([
      { questionId: SHORT_ID, lecturerScore: 30, lecturerFeedback: 'Complete.' },
      { questionId: ESSAY_ID, lecturerScore: 38.5, lecturerFeedback: null },
      { questionId: AUDIO_ID, lecturerScore: 44, lecturerFeedback: 'Fluent delivery.' },
    ]);
  });

  it('requires every manual detail to have a score', () => {
    const result = validateGradeDraft(makeLecturerSubmission(), {
      [SHORT_ID]: { score: '30', feedback: '' },
    });

    expect(result.grades).toBeNull();
    expect(result.errors[SHORT_ID]).toBeUndefined();
    expect(result.errors[ESSAY_ID]).toEqual({ score: SCORE_REQUIRED_MESSAGE });
    expect(result.errors[AUDIO_ID]).toEqual({ score: SCORE_REQUIRED_MESSAGE });
    expect(SCORE_REQUIRED_MESSAGE).toBe('Enter a score from 0 to 50.');
  });

  it('rejects non-numeric and out-of-range scores', () => {
    for (const score of ['30/50', 'abc', '-1', '50.1', '51', 'Infinity']) {
      const result = validateGradeDraft(makeLecturerSubmission(), {
        [SHORT_ID]: { score: '30', feedback: '' },
        [ESSAY_ID]: { score, feedback: '' },
        [AUDIO_ID]: { score: '44', feedback: '' },
      });

      expect(result.grades, score).toBeNull();
      expect(result.errors[ESSAY_ID]).toEqual({ score: SCORE_RANGE_MESSAGE });
    }
  });

  it('accepts the 0 and 50 boundaries', () => {
    const result = validateGradeDraft(makeLecturerSubmission(), {
      [SHORT_ID]: { score: '0', feedback: '' },
      [ESSAY_ID]: { score: '50', feedback: '' },
      [AUDIO_ID]: { score: '25', feedback: '' },
    });

    expect(result.errors).toEqual({});
    expect(result.grades.map((grade) => grade.lecturerScore)).toEqual([0, 50, 25]);
  });

  it('bounds feedback to the server limit', () => {
    const atLimit = validateGradeDraft(makeLecturerSubmission(), {
      [SHORT_ID]: { score: '30', feedback: 'a'.repeat(MAX_LECTURER_FEEDBACK_LENGTH) },
      [ESSAY_ID]: { score: '38', feedback: '' },
      [AUDIO_ID]: { score: '44', feedback: '' },
    });

    expect(atLimit.errors).toEqual({});

    const overLimit = validateGradeDraft(makeLecturerSubmission(), {
      [SHORT_ID]: { score: '30', feedback: '' },
      [ESSAY_ID]: { score: '38', feedback: 'a'.repeat(MAX_LECTURER_FEEDBACK_LENGTH + 1) },
      [AUDIO_ID]: { score: '44', feedback: '' },
    });

    expect(overLimit.grades).toBeNull();
    expect(overLimit.errors[ESSAY_ID]).toEqual({ feedback: FEEDBACK_TOO_LONG_MESSAGE });
  });
});

describe('Lecturer ViewState grade transitions', () => {
  it('stores validation errors without changing status or drafts', () => {
    const ready = readyState();
    const fieldErrors = { [ESSAY_ID]: { score: SCORE_REQUIRED_MESSAGE } };
    const next = withGradeValidationErrors(ready, fieldErrors);

    expect(next.status).toBe(LECTURER_STATUS.READY);
    expect(next.fieldErrors).toEqual(fieldErrors);
    expect(next.drafts).toEqual(ready.drafts);
    expect(next.error).toBeNull();
  });

  it('tracks the submission being graded and disables repeat submissions', () => {
    const ready = readyState();
    const submitting = withGradeSubmitting(ready, 'sub-1');

    expect(submitting.pendingGradeId).toBe('sub-1');
    expect(submitting.fieldErrors).toEqual({});
    expect(submitting.error).toBeNull();
    expect(isGradeDisabled(ready, 'sub-1')).toBe(false);
    expect(isGradeDisabled(submitting, 'sub-1')).toBe(true);
    expect(isGradeDisabled(submitting, 'sub-2')).toBe(true);
    expect(isGradeDisabled(withQueueLoading(ready), 'sub-1')).toBe(true);
  });

  it('removes the graded submission, selects the next, and records the result', () => {
    let viewState = readyState();

    viewState = withScoreInput(viewState, 'sub-1', ESSAY_ID, '38');
    viewState = withGradeValidationErrors(viewState, { [ESSAY_ID]: { score: 'x' } });
    viewState = withGradeSubmitting(viewState, 'sub-1');

    const next = withGradeSuccess(
      viewState,
      {
        submissionId: 'sub-1',
        result: {
          id: 'sub-1',
          status: 'completed',
          manualScore: 82,
          totalScore: 157,
          cefr: { finalCefr: 'B2', scaledTotal: 157 },
          currentLevel: 'B2',
        },
      },
      new Date('2026-12-15T09:05:00.000Z')
    );

    expect(next.status).toBe(LECTURER_STATUS.READY);
    expect(next.submissions.map((submission) => submission.id)).toEqual(['sub-2']);
    expect(next.selectedSubmissionId).toBe('sub-2');
    expect(next.pendingGradeId).toBeNull();
    expect(next.fieldErrors).toEqual({});
    expect(next.error).toBeNull();
    expect(next.drafts['sub-1']).toBeUndefined();
    expect(next.drafts['sub-2']).toBeDefined();
    expect(next.lastGraded).toEqual({
      submissionId: 'sub-1',
      studentName: 'Amina Yusuf',
      testTitle: 'Mock Exam B2 (demo)',
      status: 'completed',
      manualScore: 82,
      totalScore: 157,
      cefr: 'B2',
      currentLevel: 'B2',
    });
    expect(next.lastUpdatedAt).toBe('2026-12-15T09:05:00.000Z');
  });

  it('transitions to empty when the last pending submission is graded', () => {
    const ready = withPendingQueue(
      createLecturerViewState(),
      queuePayload([makeLecturerSubmission()]),
      NOW
    );

    const next = withGradeSuccess(ready, {
      submissionId: 'sub-1',
      result: { status: 'completed', manualScore: 50, totalScore: 80 },
    });

    expect(next.status).toBe(LECTURER_STATUS.EMPTY);
    expect(next.submissions).toEqual([]);
    expect(next.selectedSubmissionId).toBeNull();
    expect(next.drafts).toEqual({});
    expect(next.lastGraded.cefr).toBeNull();
    expect(next.lastGraded.currentLevel).toBeNull();
  });

  it('ignores grade success for unknown submissions or non-ready states', () => {
    const ready = readyState();
    const loading = withQueueLoading(ready);

    expect(withGradeSuccess(ready, { submissionId: 'ghost', result: {} })).toBe(ready);
    expect(withGradeSuccess(loading, { submissionId: 'sub-1', result: {} })).toBe(loading);
  });

  it('keeps the queue and drafts on a failed grade request', () => {
    let viewState = readyState();

    viewState = withScoreInput(viewState, 'sub-1', ESSAY_ID, '38');
    viewState = withGradeSubmitting(viewState, 'sub-1');

    const failed = withGradeError(viewState, { message: 'Submission is not pending review' });

    expect(failed.pendingGradeId).toBeNull();
    expect(failed.status).toBe(LECTURER_STATUS.READY);
    expect(failed.submissions).toHaveLength(2);
    expect(failed.drafts['sub-1'][ESSAY_ID]).toEqual({ score: '38', feedback: '' });
    expect(failed.error).toEqual({ message: 'Submission is not pending review', details: [] });
    expect(isGradeDisabled(failed, 'sub-1')).toBe(false);

    expect(withGradeError(viewState, {}).error).toEqual({
      message: DEFAULT_ERROR_MESSAGE,
      details: [],
    });
  });
});
