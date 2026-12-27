import { describe, expect, it } from 'vitest';

import {
  audioUrlFor,
  canFinishPlacement,
  countAnswerableQuestions,
  countAnsweredQuestions,
  createPlacementViewState,
  finishPlacement,
  getCurrentQuestion,
  goToQuestion,
  hydratePlacementViewState,
  isQuestionAnswerable,
  isQuestionAnswered,
  nextQuestion,
  playsUsedFor,
  previousQuestion,
  sentenceOrderForPlacement,
  toPlacementAnswers,
  withAudioAnswer,
  withDropdownAnswer,
  withEssayAnswer,
  withFieldAnswer,
  withOptionAnswer,
  withPlacementError,
  withPlacementResult,
  withPlacementSubmitError,
  withPlacementSubmitting,
  withPlacementTest,
  withSentenceMove,
  withTrackPlay,
} from '../client/src/placement/placementViewState.js';
import { PLACEMENT_ALL_TYPES_TEST, PLACEMENT_TEST } from './screen-fixtures.jsx';

const AUDIO_URL = '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm';

function readyState(test = PLACEMENT_TEST) {
  return withPlacementTest(createPlacementViewState(), test);
}

function answeredState() {
  let viewState = readyState();
  viewState = withOptionAnswer(viewState, 'q1', 1);
  viewState = withDropdownAnswer(viewState, 'q2', 's1', 0);
  viewState = withDropdownAnswer(viewState, 'q2', 's2', 1);
  viewState = withAudioAnswer(viewState, 'q3', AUDIO_URL);
  return viewState;
}

describe('PlacementViewState', () => {
  it('starts loading with no answers and no result', () => {
    expect(createPlacementViewState()).toEqual({
      version: 2,
      status: 'loading',
      test: null,
      answers: {},
      currentIndex: 0,
      error: null,
      completedAt: null,
      submitStatus: 'idle',
      submitError: null,
      result: null,
      playCounts: {},
    });
  });

  it('moves to ready when the test arrives', () => {
    const viewState = readyState();

    expect(viewState.status).toBe('ready');
    expect(viewState.test).toBe(PLACEMENT_TEST);
    expect(getCurrentQuestion(viewState).id).toBe('q1');
  });

  it('records an error without a test', () => {
    const viewState = withPlacementError(createPlacementViewState(), {
      message: 'Placement test not found',
      details: [],
    });

    expect(viewState.status).toBe('error');
    expect(viewState.error).toEqual({ message: 'Placement test not found', details: [] });
  });

  it('classifies answerable question types', () => {
    const [choice, dropdown, audio] = PLACEMENT_TEST.questions;

    expect(isQuestionAnswerable(choice)).toBe(true);
    expect(isQuestionAnswerable(dropdown)).toBe(true);
    expect(isQuestionAnswerable(audio)).toBe(true);
    expect(countAnswerableQuestions(PLACEMENT_TEST)).toBe(3);
    expect(countAnswerableQuestions(PLACEMENT_ALL_TYPES_TEST)).toBe(7);
    for (const question of PLACEMENT_ALL_TYPES_TEST.questions) {
      expect(isQuestionAnswerable(question), question.questionType).toBe(true);
    }
  });

  it('only treats a dropdown question as answered when every set is filled', () => {
    const dropdown = PLACEMENT_TEST.questions[1];

    expect(isQuestionAnswered(dropdown, { kind: 'dropdowns', selections: { s1: 0 } })).toBe(false);
    expect(isQuestionAnswered(dropdown, { kind: 'dropdowns', selections: { s1: 0, s2: 1 } })).toBe(
      true
    );
  });

  it('rejects an option index outside the option list', () => {
    const choice = PLACEMENT_TEST.questions[0];

    expect(isQuestionAnswered(choice, { kind: 'option', optionIndex: 9 })).toBe(false);
  });

  it('counts one answer per answered question', () => {
    let viewState = readyState();

    expect(countAnsweredQuestions(viewState)).toBe(0);

    viewState = withOptionAnswer(viewState, 'q1', 0);
    viewState = withDropdownAnswer(viewState, 'q2', 's1', 0);

    expect(countAnsweredQuestions(viewState)).toBe(1);

    viewState = withDropdownAnswer(viewState, 'q2', 's2', 0);

    expect(countAnsweredQuestions(viewState)).toBe(2);

    viewState = withAudioAnswer(viewState, 'q3', AUDIO_URL);

    expect(countAnsweredQuestions(viewState)).toBe(3);
  });

  it('blocks finishing until every answerable question is answered', () => {
    const viewState = readyState();

    expect(canFinishPlacement(viewState)).toBe(false);

    let partial = withOptionAnswer(viewState, 'q1', 2);

    expect(canFinishPlacement(partial)).toBe(false);

    partial = answeredState();

    expect(canFinishPlacement(partial)).toBe(true);
  });

  it('cannot finish a test with nothing answerable', () => {
    const emptyTest = {
      ...PLACEMENT_TEST,
      questionCount: 1,
      questions: [{ id: 'q-unknown', questionType: 'unknown' }],
    };
    const viewState = readyState(emptyTest);

    expect(canFinishPlacement(viewState)).toBe(false);
  });

  it('clamps navigation inside the question list', () => {
    let viewState = readyState();

    viewState = nextQuestion(viewState);
    expect(viewState.currentIndex).toBe(1);

    viewState = goToQuestion(viewState, 99);
    expect(viewState.currentIndex).toBe(2);

    viewState = nextQuestion(viewState);
    expect(viewState.currentIndex).toBe(2);

    viewState = goToQuestion(viewState, -5);
    expect(viewState.currentIndex).toBe(0);

    viewState = previousQuestion(viewState);
    expect(viewState.currentIndex).toBe(0);
  });

  it('marks the diagnostic finished with an ISO timestamp', () => {
    const now = new Date('2026-11-15T09:30:00.000Z');
    const viewState = finishPlacement(answeredState(), now);

    expect(viewState.status).toBe('finished');
    expect(viewState.completedAt).toBe('2026-11-15T09:30:00.000Z');
  });

  it('does not finish an incomplete diagnostic', () => {
    const viewState = finishPlacement(readyState(), new Date('2026-11-15T09:30:00.000Z'));

    expect(viewState.status).toBe('ready');
    expect(viewState.completedAt).toBeNull();
  });

  it('rehydrates saved answers, play counts, and a stored result for the same test', () => {
    const saved = {
      version: 2,
      test: { id: PLACEMENT_TEST.id, title: PLACEMENT_TEST.title, answerableCount: 3 },
      answers: {
        q1: { kind: 'option', optionIndex: 2 },
        q2: { kind: 'dropdowns', selections: { s1: 1, s2: 0 } },
      },
      playCounts: { q3: 1 },
      currentIndex: 1,
      completedAt: '2026-11-15T09:30:00.000Z',
      result: { cefr: { finalCefr: 'B2' }, currentLevel: 'B2' },
    };

    const viewState = hydratePlacementViewState(saved, PLACEMENT_TEST);

    expect(viewState.status).toBe('finished');
    expect(viewState.answers).toEqual(saved.answers);
    expect(viewState.playCounts).toEqual(saved.playCounts);
    expect(viewState.currentIndex).toBe(1);
    expect(viewState.completedAt).toBe('2026-11-15T09:30:00.000Z');
    expect(viewState.result).toEqual(saved.result);
  });

  it('reopens an old saved attempt that has no server result', () => {
    const saved = {
      version: 2,
      test: { id: PLACEMENT_TEST.id, title: PLACEMENT_TEST.title, answerableCount: 3 },
      answers: { q1: { kind: 'option', optionIndex: 2 } },
      currentIndex: 1,
      completedAt: '2026-11-15T09:30:00.000Z',
    };

    const viewState = hydratePlacementViewState(saved, PLACEMENT_TEST);

    expect(viewState.status).toBe('ready');
    expect(viewState.completedAt).toBeNull();
    expect(viewState.result).toBeNull();
    expect(viewState.answers).toEqual(saved.answers);
    expect(viewState.playCounts).toEqual({});
  });

  it('ignores version 1 saved progress and saved answers for a different test', () => {
    const oldVersion = {
      version: 1,
      test: { id: PLACEMENT_TEST.id, title: PLACEMENT_TEST.title, answerableCount: 2 },
      answers: { q1: { kind: 'option', optionIndex: 2 } },
      currentIndex: 1,
      completedAt: null,
    };
    const otherTest = {
      version: 2,
      test: { id: 'another-test', title: 'Other', answerableCount: 3 },
      answers: { q1: { kind: 'option', optionIndex: 0 } },
      currentIndex: 1,
      completedAt: '2026-11-15T09:30:00.000Z',
    };

    for (const saved of [oldVersion, otherTest]) {
      const viewState = hydratePlacementViewState(saved, PLACEMENT_TEST);

      expect(viewState.status).toBe('ready');
      expect(viewState.answers).toEqual({});
      expect(viewState.currentIndex).toBe(0);
    }
  });

  it('maps captured answers to the submission Contract in question order', () => {
    const viewState = answeredState();

    expect(toPlacementAnswers(viewState)).toEqual([
      { questionId: 'q1', submittedAnswer: 1 },
      { questionId: 'q2', submittedAnswer: { s1: 0, s2: 1 } },
      { questionId: 'q3', submittedAnswer: null, mediaUrl: AUDIO_URL },
    ]);
  });

  it('omits unanswered questions and drops stale dropdown sets', () => {
    let viewState = readyState();
    viewState = withOptionAnswer(viewState, 'q1', 0);
    viewState = withDropdownAnswer(viewState, 'q2', 's1', 1);
    viewState = withDropdownAnswer(viewState, 'q2', 's2', 0);
    viewState = withDropdownAnswer(viewState, 'q2', 'removed-set', 0);

    expect(toPlacementAnswers(viewState)).toEqual([
      { questionId: 'q1', submittedAnswer: 0 },
      { questionId: 'q2', submittedAnswer: { s1: 1, s2: 0 } },
    ]);
  });

  it('refuses to finish while a submission is in flight', () => {
    const submitting = withPlacementSubmitting(answeredState());

    expect(submitting.status).toBe('ready');
    expect(submitting.submitStatus).toBe('submitting');
    expect(canFinishPlacement(submitting)).toBe(false);
  });

  it('stores the server result when the submission succeeds', () => {
    const now = new Date('2026-11-15T09:35:00.000Z');
    const result = { id: 'submission-1', cefr: { finalCefr: 'B2' }, currentLevel: 'B2' };
    const viewState = withPlacementResult(withPlacementSubmitting(answeredState()), result, now);

    expect(viewState.status).toBe('finished');
    expect(viewState.completedAt).toBe('2026-11-15T09:35:00.000Z');
    expect(viewState.result).toEqual(result);
    expect(viewState.submitStatus).toBe('idle');
    expect(viewState.submitError).toBeNull();
  });

  it('keeps answers and reopens the runner when the submission fails', () => {
    const failed = withPlacementSubmitError(withPlacementSubmitting(answeredState()), {
      message: 'Network unavailable',
      details: ['Try again'],
    });

    expect(failed.status).toBe('ready');
    expect(failed.submitStatus).toBe('error');
    expect(failed.submitError).toEqual({
      message: 'Network unavailable',
      details: ['Try again'],
    });
    expect(failed.answers).toEqual(answeredState().answers);
  });

  it('supports sentence order, short fields, essay, speaking, and listening tracks across all types', () => {
    let viewState = readyState(PLACEMENT_ALL_TYPES_TEST);
    const sentenceQuestion = PLACEMENT_ALL_TYPES_TEST.questions[2];
    const initialOrder = sentenceOrderForPlacement(sentenceQuestion, undefined);

    expect(initialOrder).toHaveLength(3);
    expect(initialOrder[0]).toBe('s1');
    expect(isQuestionAnswered(sentenceQuestion, undefined)).toBe(false);

    const moved = withSentenceMove(viewState, 'p-sentence', 2, 'up');
    const sentenceAnswer = moved.answers['p-sentence'];
    const chosenOrder = sentenceAnswer.order;

    expect(sentenceAnswer.kind).toBe('sentences');
    expect(chosenOrder).toHaveLength(3);
    expect([...chosenOrder].sort()).toEqual(['s1', 's2', 's3']);
    expect(isQuestionAnswered(sentenceQuestion, sentenceAnswer)).toBe(true);
    expect(withSentenceMove(moved, 'p-sentence', 0, 'down')).toBe(moved);

    viewState = withOptionAnswer(moved, 'p-mcq', 1);
    viewState = withDropdownAnswer(viewState, 'p-dropdown', 'd1', 0);
    viewState = withFieldAnswer(viewState, 'p-fields', 'name', '  Amina  ');
    viewState = withFieldAnswer(viewState, 'p-fields', 'city', 'London');
    viewState = withEssayAnswer(viewState, 'p-essay', '  Please send the evening timetable.  ');

    const rejectedAudio = withAudioAnswer(viewState, 'p-audio', 'https://evil.example/a.webm');

    expect(rejectedAudio).toBe(viewState);
    expect(
      isQuestionAnswered(PLACEMENT_ALL_TYPES_TEST.questions[5], rejectedAudio.answers['p-audio'])
    ).toBe(false);

    viewState = withAudioAnswer(viewState, 'p-audio', AUDIO_URL);
    viewState = withOptionAnswer(viewState, 'p-listening', 2);

    expect(audioUrlFor(viewState, 'p-audio')).toBe(AUDIO_URL);
    expect(audioUrlFor(viewState, 'p-essay')).toBeNull();
    expect(playsUsedFor(viewState, 'p-listening')).toBe(0);

    viewState = withTrackPlay(viewState, 'p-listening');
    viewState = withTrackPlay(viewState, 'p-listening');
    expect(playsUsedFor(viewState, 'p-listening')).toBe(2);
    expect(withTrackPlay(viewState, 'p-listening')).toBe(viewState);
    expect(canFinishPlacement(viewState)).toBe(true);

    expect(toPlacementAnswers(viewState)).toEqual([
      { questionId: 'p-mcq', submittedAnswer: 1 },
      { questionId: 'p-dropdown', submittedAnswer: { d1: 0 } },
      { questionId: 'p-sentence', submittedAnswer: chosenOrder },
      { questionId: 'p-fields', submittedAnswer: { name: 'Amina', city: 'London' } },
      { questionId: 'p-essay', submittedAnswer: 'Please send the evening timetable.' },
      { questionId: 'p-audio', submittedAnswer: null, mediaUrl: AUDIO_URL },
      { questionId: 'p-listening', submittedAnswer: 2 },
    ]);

    expect(withPlacementTest(viewState, PLACEMENT_ALL_TYPES_TEST).playCounts).toEqual({});
  });

  it('requires at least one non-empty short-field value and keeps only known fields', () => {
    let viewState = readyState(PLACEMENT_ALL_TYPES_TEST);
    const fieldsQuestion = PLACEMENT_ALL_TYPES_TEST.questions[3];

    viewState = withFieldAnswer(viewState, 'p-fields', 'name', '   ');
    viewState = withFieldAnswer(viewState, 'p-fields', 'unknown', 'Ignored');

    expect(isQuestionAnswered(fieldsQuestion, viewState.answers['p-fields'])).toBe(false);
    expect(canFinishPlacement(viewState)).toBe(false);

    viewState = withFieldAnswer(viewState, 'p-fields', 'name', ' Amina ');
    viewState = withFieldAnswer(viewState, 'p-fields', 'city', '   ');

    expect(isQuestionAnswered(fieldsQuestion, viewState.answers['p-fields'])).toBe(true);
    expect(toPlacementAnswers(viewState)).toEqual([
      { questionId: 'p-fields', submittedAnswer: { name: 'Amina' } },
    ]);
  });
});
