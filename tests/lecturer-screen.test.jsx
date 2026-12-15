import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { saveSession } from '../client/src/auth/authStorage.js';
import {
  getApiRequests,
  getAuthorizationHeader,
  installApiAdapter,
  resetApiAdapter,
} from './auth-test-utils.jsx';
import { LECTURER_SESSION, renderAt } from './screen-fixtures.jsx';

const AUDIO_URL = '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm';
const SHORT_ID = 'q-short';
const ESSAY_ID = 'q-essay';
const AUDIO_ID = 'q-audio';
const CORE_ID = 'q-core';

function detail(overrides) {
  return {
    questionId: CORE_ID,
    skill: 'core',
    part: 1,
    questionType: 'mcq_single',
    prompt: 'Choose the correct option.',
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

function makeSubmission(overrides = {}) {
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
      detail({}),
      detail({
        questionId: SHORT_ID,
        skill: 'writing',
        part: 1,
        questionType: 'short_fields',
        prompt: 'Complete the course registration form.',
        submittedAnswer: { destination: 'London', platform: '2' },
        isCorrect: null,
        autoScore: 0,
      }),
      detail({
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
      detail({
        questionId: AUDIO_ID,
        skill: 'speaking',
        part: 2,
        questionType: 'audio_record',
        prompt: 'Describe the picture and explain what the people are doing.',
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

const PENDING_ONE = makeSubmission();
const PENDING_TWO = makeSubmission({
  id: 'sub-2',
  student: { id: 'student-2', name: 'Bilal Khan', email: 'bilal@example.edu' },
  createdAt: '2026-12-15T08:30:00.000Z',
  updatedAt: '2026-12-15T08:30:00.000Z',
});

const GRADED_ONE = {
  ...PENDING_ONE,
  status: 'completed',
  manualScore: 78,
  totalScore: 116,
  skillScores: { core: 50, reading: 13, listening: 25, writing: 34, speaking: 44 },
  details: PENDING_ONE.details.map((entry) => {
    if (entry.questionId === SHORT_ID) {
      return { ...entry, lecturerScore: 30 };
    }

    if (entry.questionId === ESSAY_ID) {
      return { ...entry, lecturerScore: 38, lecturerFeedback: 'Clear structure.' };
    }

    if (entry.questionId === AUDIO_ID) {
      return { ...entry, lecturerScore: 44 };
    }

    return entry;
  }),
  updatedAt: '2026-12-15T09:05:00.000Z',
  cefr: { finalCefr: 'B2', scaledTotal: 116 },
  currentLevel: 'B2',
};

function queuePayload(submissions = [PENDING_ONE, PENDING_TWO]) {
  return { submissions, count: submissions.length };
}

function serveLecturer({ get, patch } = {}) {
  installApiAdapter((config) => {
    if (config.method === 'get' && config.url === '/api/submissions/lecturer/pending') {
      return get ? get(config) : { status: 200, data: queuePayload() };
    }

    if (
      config.method === 'patch' &&
      config.url.startsWith('/api/submissions/') &&
      config.url.endsWith('/grade')
    ) {
      return patch ? patch(config) : { status: 200, data: GRADED_ONE };
    }

    return { status: 404, data: { error: 'Not found' } };
  });
}

function queueRequests() {
  return getApiRequests().filter((config) => config.url === '/api/submissions/lecturer/pending');
}

function gradeRequests() {
  return getApiRequests().filter(
    (config) => config.method === 'patch' && config.url.endsWith('/grade')
  );
}

function reviewRegion(studentName = 'Amina Yusuf') {
  return screen.getByRole('region', { name: new RegExp(`review: ${studentName}`, 'i') });
}

function queueButton(studentName) {
  return screen.getByRole('button', { name: new RegExp(studentName, 'i') });
}

function scoreInput(region, skill, part) {
  return within(region).getByLabelText(new RegExp(`score for ${skill} part ${part}`, 'i'));
}

function feedbackInput(region, skill, part) {
  return within(region).getByLabelText(new RegExp(`feedback for ${skill} part ${part}`, 'i'));
}

async function fillValidGrades(region, user, { short = '30', essay = '38', audio = '44' } = {}) {
  await user.type(scoreInput(region, 'writing', 1), short);
  await user.type(scoreInput(region, 'writing', 4), essay);
  await user.type(scoreInput(region, 'speaking', 2), audio);
}

beforeEach(() => {
  sessionStorage.clear();
  saveSession(LECTURER_SESSION);
});

afterEach(() => {
  resetApiAdapter();
  sessionStorage.clear();
});

describe('Lecturer review workspace', () => {
  it('loads the pending queue and renders the selected student, answers, and audio', async () => {
    serveLecturer();

    renderAt('/lecturer');

    expect(screen.getByRole('heading', { name: /lecturer review workspace/i })).toBeInTheDocument();
    expect(screen.getByText(/loading pending submissions/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review queue' })).toHaveAttribute(
      'aria-current',
      'page'
    );

    expect(await screen.findByText('2 pending review')).toBeInTheDocument();

    const firstButton = queueButton('Amina Yusuf');
    const secondButton = queueButton('Bilal Khan');

    expect(firstButton).toHaveAttribute('aria-pressed', 'true');
    expect(secondButton).toHaveAttribute('aria-pressed', 'false');
    expect(firstButton).toHaveAccessibleName(/Mock Exam B2 \(demo\)/i);
    expect(firstButton).toHaveAccessibleName(/writing/i);
    expect(firstButton).toHaveAccessibleName(/speaking/i);
    expect(firstButton).toHaveAccessibleName(/pending review/i);
    expect(firstButton).toHaveAccessibleName(/auto score 88/i);

    const region = reviewRegion();

    expect(within(region).getByText(/student@aptisgo\.demo/i)).toBeInTheDocument();
    expect(within(region).getByText(/mock exam b2 \(demo\)/i)).toBeInTheDocument();
    expect(within(region).getByText(/auto score 88 \/ 150/i)).toBeInTheDocument();

    expect(within(region).getByText('Write an email to a language school.')).toBeInTheDocument();
    expect(
      within(region).getByText('Dear Sir, I would like to ask about evening classes.')
    ).toBeInTheDocument();
    expect(within(region).getByText(/10 words/i)).toBeInTheDocument();
    expect(within(region).getByText('destination')).toBeInTheDocument();
    expect(within(region).getByText('London')).toBeInTheDocument();

    const audio = within(region).getByLabelText(/student recording for amina yusuf/i);

    expect(audio).toHaveAttribute('src', AUDIO_URL);
    expect(audio).toHaveAttribute('controls');

    expect(within(region).getByLabelText(/score for writing part 1/i)).toBeInTheDocument();
    expect(within(region).getByLabelText(/score for writing part 4/i)).toBeInTheDocument();
    expect(within(region).getByLabelText(/score for speaking part 2/i)).toBeInTheDocument();
    expect(within(region).queryByLabelText(/score for core/i)).not.toBeInTheDocument();

    const [request] = queueRequests();

    expect(request.method).toBe('get');
    expect(getAuthorizationHeader(request)).toBe('Bearer signed.jwt.token');
    expect(gradeRequests()).toHaveLength(0);
  });

  it('shows an empty state when nothing is waiting for review', async () => {
    serveLecturer({ get: () => ({ status: 200, data: queuePayload([]) }) });

    renderAt('/lecturer');

    expect(await screen.findByText(/no submissions are waiting for review/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh queue' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /submit grade/i })).not.toBeInTheDocument();
  });

  it('shows a queue error and retries on demand', async () => {
    let attempts = 0;

    serveLecturer({
      get: () => {
        attempts += 1;

        return attempts === 1
          ? { status: 500, data: { error: 'Queue temporarily unavailable' } }
          : { status: 200, data: queuePayload([PENDING_ONE]) };
      },
    });
    const user = userEvent.setup();

    renderAt('/lecturer');

    expect(await screen.findByRole('alert')).toHaveTextContent('Queue temporarily unavailable');
    expect(screen.queryByRole('button', { name: /submit grade/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('1 pending review')).toBeInTheDocument();
    expect(queueRequests()).toHaveLength(2);
    expect(reviewRegion()).toBeInTheDocument();
  });

  it('rejects a malformed queue payload instead of crashing', async () => {
    serveLecturer({
      get: () => ({ status: 200, data: { submissions: [{ id: 'broken' }], count: 1 } }),
    });

    renderAt('/lecturer');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The pending queue response was incomplete.'
    );
  });

  it('switches between pending submissions and keeps each draft', async () => {
    serveLecturer();
    const user = userEvent.setup();

    renderAt('/lecturer');
    await screen.findByText('2 pending review');

    const firstRegion = reviewRegion('Amina Yusuf');

    await user.type(scoreInput(firstRegion, 'writing', 4), '38');
    await user.type(feedbackInput(firstRegion, 'writing', 4), 'Keep this draft.');

    await user.click(queueButton('Bilal Khan'));

    const secondRegion = reviewRegion('Bilal Khan');

    expect(scoreInput(secondRegion, 'writing', 4)).toHaveValue(null);
    expect(feedbackInput(secondRegion, 'writing', 4)).toHaveValue('');
    expect(queueButton('Bilal Khan')).toHaveAttribute('aria-pressed', 'true');

    await user.click(queueButton('Amina Yusuf'));

    const backRegion = reviewRegion('Amina Yusuf');

    expect(scoreInput(backRegion, 'writing', 4)).toHaveValue(38);
    expect(feedbackInput(backRegion, 'writing', 4)).toHaveValue('Keep this draft.');
  });

  it('blocks publishing when scores are missing or invalid and sends no PATCH', async () => {
    serveLecturer();
    const user = userEvent.setup();

    renderAt('/lecturer');
    await screen.findByText('2 pending review');

    const region = reviewRegion();

    await user.click(within(region).getByRole('button', { name: 'Submit grade' }));

    expect(within(region).getAllByText('Enter a score from 0 to 50.')).toHaveLength(3);
    expect(gradeRequests()).toHaveLength(0);

    await user.type(scoreInput(region, 'writing', 4), '51');
    await user.click(within(region).getByRole('button', { name: 'Submit grade' }));

    expect(within(region).getByText('Score must be a number from 0 to 50.')).toBeInTheDocument();
    expect(gradeRequests()).toHaveLength(0);
  });

  it('publishes the exact grade payload, confirms the result, and advances to the next submission', async () => {
    serveLecturer();
    const user = userEvent.setup();

    renderAt('/lecturer');
    await screen.findByText('2 pending review');

    const region = reviewRegion();

    await fillValidGrades(region, user);
    await user.type(feedbackInput(region, 'writing', 4), '  Clear structure.  ');

    await user.click(within(region).getByRole('button', { name: 'Submit grade' }));

    expect(await screen.findByText(/grade published/i)).toBeInTheDocument();

    const [request] = gradeRequests();

    expect(request.method).toBe('patch');
    expect(request.url).toBe('/api/submissions/sub-1/grade');
    expect(getAuthorizationHeader(request)).toBe('Bearer signed.jwt.token');
    expect(JSON.parse(request.data)).toEqual({
      grades: [
        { questionId: SHORT_ID, lecturerScore: 30, lecturerFeedback: null },
        { questionId: ESSAY_ID, lecturerScore: 38, lecturerFeedback: 'Clear structure.' },
        { questionId: AUDIO_ID, lecturerScore: 44, lecturerFeedback: null },
      ],
    });

    expect(screen.getByText('1 pending review')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Amina Yusuf/i })).not.toBeInTheDocument();
    expect(reviewRegion('Bilal Khan')).toBeInTheDocument();

    const confirmation = screen.getByRole('status');

    expect(confirmation).toHaveTextContent(/grade published/i);
    expect(confirmation).toHaveTextContent(/amina yusuf/i);
    expect(confirmation).toHaveTextContent(/manual score 78 \/ 100/i);
    expect(confirmation).toHaveTextContent(/total score 116 \/ 200/i);
    expect(confirmation).toHaveTextContent(/cefr b2 saved to the student profile/i);
  });

  it('transitions to the empty state after grading the last pending submission', async () => {
    serveLecturer({ get: () => ({ status: 200, data: queuePayload([PENDING_ONE]) }) });
    const user = userEvent.setup();

    renderAt('/lecturer');
    await screen.findByText('1 pending review');

    const region = reviewRegion();

    await fillValidGrades(region, user);
    await user.click(within(region).getByRole('button', { name: 'Submit grade' }));

    expect(await screen.findByText(/no submissions are waiting for review/i)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/grade published/i);
    expect(screen.queryByRole('button', { name: /Amina Yusuf/i })).not.toBeInTheDocument();
  });

  it('keeps the queue and drafts when the grade request fails', async () => {
    serveLecturer({
      patch: () => ({ status: 409, data: { error: 'Submission is not pending review' } }),
    });
    const user = userEvent.setup();

    renderAt('/lecturer');
    await screen.findByText('2 pending review');

    const region = reviewRegion();

    await fillValidGrades(region, user);
    await user.type(feedbackInput(region, 'writing', 4), 'Keep this.');
    await user.click(within(region).getByRole('button', { name: 'Submit grade' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Submission is not pending review');
    expect(queueButton('Amina Yusuf')).toBeInTheDocument();
    expect(reviewRegion('Amina Yusuf')).toBeInTheDocument();
    expect(scoreInput(region, 'writing', 4)).toHaveValue(38);
    expect(feedbackInput(region, 'writing', 4)).toHaveValue('Keep this.');
    expect(within(region).getByRole('button', { name: 'Submit grade' })).toBeEnabled();
    expect(gradeRequests()).toHaveLength(1);
  });

  it('refreshes the queue from the server', async () => {
    let calls = 0;

    serveLecturer({
      get: () => {
        calls += 1;

        return {
          status: 200,
          data: calls === 1 ? queuePayload() : queuePayload([PENDING_TWO]),
        };
      },
    });
    const user = userEvent.setup();

    renderAt('/lecturer');
    await screen.findByText('2 pending review');

    await user.click(screen.getByRole('button', { name: 'Refresh queue' }));

    expect(await screen.findByText('1 pending review')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Amina Yusuf/i })).not.toBeInTheDocument();
    expect(reviewRegion('Bilal Khan')).toBeInTheDocument();
    expect(queueRequests()).toHaveLength(2);
  });

  it('shows a fallback when no playable recording is available', async () => {
    const missingAudio = makeSubmission();

    missingAudio.details[3] = { ...missingAudio.details[3], mediaUrl: 'javascript:alert(1)' };
    serveLecturer({ get: () => ({ status: 200, data: queuePayload([missingAudio]) }) });

    renderAt('/lecturer');
    await screen.findByText('1 pending review');

    const region = reviewRegion();

    expect(within(region).queryByRole('audio')).not.toBeInTheDocument();
    expect(within(region).getByText(/no playable recording is available/i)).toBeInTheDocument();
  });
});
