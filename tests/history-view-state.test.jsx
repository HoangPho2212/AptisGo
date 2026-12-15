import { describe, expect, it } from 'vitest';

import {
  DEFAULT_ERROR_MESSAGE,
  EMPTY_HISTORY_MESSAGE,
  HISTORY_STATUS,
  INCOMPLETE_HISTORY_MESSAGE,
  SKILLS,
  buildSkillHistory,
  createHistoryViewState,
  feedbackForSubmission,
  isHistoryPayload,
  skillLabelFor,
  statusLabelFor,
  withHistoryError,
  withHistoryLoading,
  withHistoryPayload,
} from '../client/src/history/historyViewState.js';

const NOW = new Date('2026-12-15T10:00:00.000Z');
const ESSAY_ID = 'q-essay';
const AUDIO_ID = 'q-audio';

function makeDetail(overrides = {}) {
  return {
    questionId: ESSAY_ID,
    skill: 'writing',
    part: 4,
    questionType: 'essay_text',
    prompt: 'Write an email.',
    wordCount: 10,
    lecturerScore: null,
    lecturerFeedback: null,
    ...overrides,
  };
}

function makeSubmission(overrides = {}) {
  return {
    id: 'sub-1',
    status: 'completed',
    test: { id: 'test-1', title: 'Mock Exam B2 (demo)', type: 'mock' },
    autoScore: 88,
    manualScore: 82,
    totalScore: 120,
    skillScores: { core: 50, reading: 13, listening: 25, writing: 38, speaking: 44 },
    questionCount: 2,
    answeredCount: 2,
    details: [
      makeDetail({ lecturerScore: 38, lecturerFeedback: 'Clear structure.' }),
      makeDetail({
        questionId: AUDIO_ID,
        skill: 'speaking',
        part: 2,
        questionType: 'audio_record',
        prompt: 'Describe the picture.',
        wordCount: 0,
        lecturerScore: 44,
        lecturerFeedback: 'Fluent delivery.',
      }),
    ],
    createdAt: '2026-12-15T09:00:00.000Z',
    updatedAt: '2026-12-15T09:30:00.000Z',
    ...overrides,
  };
}

function payload(submissions = [makeSubmission()], currentLevel = 'B2') {
  return { submissions, count: submissions.length, currentLevel };
}

describe('History ViewState payload validation and transitions', () => {
  it('pins the skill list and constants', () => {
    expect(SKILLS).toEqual(['core', 'reading', 'listening', 'writing', 'speaking']);
    expect(EMPTY_HISTORY_MESSAGE).toBe('No submissions yet.');
    expect(INCOMPLETE_HISTORY_MESSAGE).toBe('The submission history response was incomplete.');
  });

  it('creates an explicit loading ViewState', () => {
    expect(createHistoryViewState()).toEqual({
      status: HISTORY_STATUS.LOADING,
      submissions: [],
      currentLevel: null,
      error: null,
      lastUpdatedAt: null,
    });
  });

  it('accepts the history envelope and rejects malformed payloads', () => {
    expect(isHistoryPayload(payload())).toBe(true);
    expect(isHistoryPayload({ submissions: [], count: 0, currentLevel: null })).toBe(true);

    for (const invalid of [
      null,
      undefined,
      [],
      {},
      { submissions: null, count: 0, currentLevel: null },
      { submissions: [null], count: 1, currentLevel: null },
      { submissions: [{ ...makeSubmission(), id: '' }], count: 1, currentLevel: null },
      { submissions: [{ ...makeSubmission(), skillScores: null }], count: 1, currentLevel: null },
      { submissions: [{ ...makeSubmission(), details: 'none' }], count: 1, currentLevel: null },
      { submissions: [makeSubmission()], count: 1, currentLevel: 42 },
    ]) {
      expect(isHistoryPayload(invalid), String(invalid)).toBe(false);
    }
  });

  it('loads a ready history state with currentLevel and timestamp', () => {
    const submissions = [makeSubmission()];
    const viewState = withHistoryPayload(createHistoryViewState(), payload(submissions), NOW);

    expect(viewState.status).toBe(HISTORY_STATUS.READY);
    expect(viewState.submissions).toEqual(submissions);
    expect(viewState.currentLevel).toBe('B2');
    expect(viewState.error).toBeNull();
    expect(viewState.lastUpdatedAt).toBe(NOW.toISOString());
  });

  it('maps an empty history to the empty state', () => {
    const viewState = withHistoryPayload(
      createHistoryViewState(),
      { submissions: [], count: 0, currentLevel: 'UNTESTED' },
      NOW
    );

    expect(viewState.status).toBe(HISTORY_STATUS.EMPTY);
    expect(viewState.submissions).toEqual([]);
    expect(viewState.currentLevel).toBe('UNTESTED');
    expect(viewState.error).toBeNull();
  });

  it('maps a malformed payload to the error state', () => {
    const viewState = withHistoryPayload(createHistoryViewState(), { submissions: 'bad' }, NOW);

    expect(viewState.status).toBe(HISTORY_STATUS.ERROR);
    expect(viewState.error).toEqual({ message: INCOMPLETE_HISTORY_MESSAGE, details: [] });
  });

  it('moves between loading and error states without losing data', () => {
    const ready = withHistoryPayload(createHistoryViewState(), payload(), NOW);
    const loading = withHistoryLoading(ready);

    expect(loading.status).toBe(HISTORY_STATUS.LOADING);
    expect(loading.error).toBeNull();
    expect(loading.submissions).toHaveLength(1);

    const failed = withHistoryError(loading, {
      message: 'History unavailable',
      details: ['later', 42],
    });

    expect(failed.status).toBe(HISTORY_STATUS.ERROR);
    expect(failed.error).toEqual({ message: 'History unavailable', details: ['later'] });

    expect(withHistoryError(loading, {}).error).toEqual({
      message: DEFAULT_ERROR_MESSAGE,
      details: [],
    });
  });
});

describe('History skill aggregation and labels', () => {
  it('builds chronological per-skill history with latest and best scores', () => {
    const oldest = makeSubmission({
      id: 'sub-old',
      status: 'completed',
      createdAt: '2026-12-01T09:00:00.000Z',
      skillScores: { core: 30, reading: 40, listening: 20, writing: 20, speaking: 30 },
    });
    const middle = makeSubmission({
      id: 'sub-mid',
      status: 'completed',
      createdAt: '2026-12-05T09:00:00.000Z',
      skillScores: { core: 40, reading: 35, listening: 30, writing: 35, speaking: 28 },
    });
    const newest = makeSubmission({
      id: 'sub-new',
      status: 'completed',
      createdAt: '2026-12-10T09:00:00.000Z',
      skillScores: { core: 45, reading: 42, listening: 36, writing: 38, speaking: 40 },
    });

    const summary = buildSkillHistory([newest, middle, oldest]);

    expect(Object.keys(summary)).toEqual(SKILLS);
    expect(summary.reading.history).toEqual([
      { submissionId: 'sub-old', createdAt: '2026-12-01T09:00:00.000Z', score: 40 },
      { submissionId: 'sub-mid', createdAt: '2026-12-05T09:00:00.000Z', score: 35 },
      { submissionId: 'sub-new', createdAt: '2026-12-10T09:00:00.000Z', score: 42 },
    ]);
    expect(summary.reading.latest).toBe(42);
    expect(summary.reading.best).toBe(42);
    expect(summary.reading.scoredAttempts).toBe(3);
    expect(summary.reading.awaitingCount).toBe(0);
    expect(summary.writing.latest).toBe(38);
    expect(summary.speaking.best).toBe(40);
  });

  it('skips null scores and counts pending skills as awaiting review', () => {
    const pending = makeSubmission({
      id: 'sub-pending',
      status: 'pending_review',
      createdAt: '2026-12-12T09:00:00.000Z',
      manualScore: null,
      totalScore: null,
      skillScores: { core: 50, reading: 50, listening: 40, writing: null, speaking: null },
      details: [
        makeDetail({ lecturerFeedback: null }),
        makeDetail({
          questionId: AUDIO_ID,
          skill: 'speaking',
          part: 2,
          questionType: 'audio_record',
          lecturerFeedback: null,
        }),
      ],
    });
    const scored = makeSubmission({
      id: 'sub-scored',
      createdAt: '2026-12-01T09:00:00.000Z',
      skillScores: { core: 30, reading: 20, listening: 20, writing: 36, speaking: 32 },
    });

    const summary = buildSkillHistory([pending, scored]);

    expect(summary.writing.history).toEqual([
      { submissionId: 'sub-scored', createdAt: '2026-12-01T09:00:00.000Z', score: 36 },
    ]);
    expect(summary.writing.latest).toBe(36);
    expect(summary.writing.awaitingCount).toBe(1);
    expect(summary.speaking.latest).toBe(32);
    expect(summary.speaking.awaitingCount).toBe(1);
    expect(summary.reading.latest).toBe(50);
    expect(summary.reading.awaitingCount).toBe(0);
  });

  it('returns null latest and best when no attempt has a score', () => {
    const summary = buildSkillHistory([
      makeSubmission({
        status: 'pending_review',
        skillScores: { core: 0, reading: 0, listening: 0, writing: null, speaking: null },
      }),
    ]);

    expect(summary.core.latest).toBe(0);
    expect(summary.writing).toMatchObject({
      history: [],
      latest: null,
      best: null,
      scoredAttempts: 0,
      awaitingCount: 1,
    });
    expect(buildSkillHistory(null).writing.latest).toBeNull();
  });

  it('extracts non-empty lecturer feedback entries', () => {
    const submission = makeSubmission({
      details: [
        makeDetail({ lecturerScore: 38, lecturerFeedback: '  Clear structure.  ' }),
        makeDetail({ questionId: 'q-2', skill: 'writing', part: 1, lecturerFeedback: '   ' }),
        makeDetail({ questionId: 'q-3', skill: 'speaking', lecturerFeedback: null }),
        makeDetail({
          questionId: AUDIO_ID,
          skill: 'speaking',
          part: 2,
          questionType: 'audio_record',
          prompt: null,
          wordCount: 0,
          lecturerScore: 44,
          lecturerFeedback: 'Fluent delivery.',
        }),
      ],
    });

    expect(feedbackForSubmission(submission)).toEqual([
      {
        questionId: ESSAY_ID,
        skill: 'writing',
        part: 4,
        questionType: 'essay_text',
        prompt: 'Write an email.',
        lecturerScore: 38,
        lecturerFeedback: 'Clear structure.',
      },
      {
        questionId: AUDIO_ID,
        skill: 'speaking',
        part: 2,
        questionType: 'audio_record',
        prompt: null,
        lecturerScore: 44,
        lecturerFeedback: 'Fluent delivery.',
      },
    ]);
    expect(feedbackForSubmission(null)).toEqual([]);
  });

  it('maps skill and status labels', () => {
    expect(skillLabelFor('core')).toBe('Core');
    expect(skillLabelFor('reading')).toBe('Reading');
    expect(skillLabelFor('listening')).toBe('Listening');
    expect(skillLabelFor('writing')).toBe('Writing');
    expect(skillLabelFor('speaking')).toBe('Speaking');
    expect(skillLabelFor('other')).toBe('Other');
    expect(statusLabelFor('completed')).toBe('Completed');
    expect(statusLabelFor('pending_review')).toBe('Pending review');
    expect(statusLabelFor('in_progress')).toBe('In progress');
    expect(statusLabelFor('unknown')).toBe('unknown');
  });
});
