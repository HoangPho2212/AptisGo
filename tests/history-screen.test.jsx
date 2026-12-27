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
import { STUDENT_SESSION, renderAt } from './screen-fixtures.jsx';

const ESSAY_ID = 'q-essay';
const AUDIO_ID = 'q-audio';

const COMPLETED_ATTEMPT = {
  id: 'sub-completed',
  status: 'completed',
  test: { id: 'test-practice', title: 'Practice Booster B1 (demo)', type: 'practice' },
  autoScore: 120,
  manualScore: 82,
  totalScore: 152,
  skillScores: { core: 50, reading: 40, listening: 30, writing: 38, speaking: 44 },
  questionCount: 4,
  answeredCount: 4,
  details: [
    {
      questionId: ESSAY_ID,
      skill: 'writing',
      part: 4,
      questionType: 'essay_text',
      prompt: 'Write an email to a language school.',
      wordCount: 12,
      lecturerScore: 38,
      lecturerFeedback: 'Clear structure; add a closing line.',
    },
    {
      questionId: AUDIO_ID,
      skill: 'speaking',
      part: 2,
      questionType: 'audio_record',
      prompt: 'Describe the picture.',
      wordCount: 0,
      lecturerScore: 44,
      lecturerFeedback: 'Fluent delivery.',
    },
  ],
  createdAt: '2026-12-10T08:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.000Z',
};

const PENDING_ATTEMPT = {
  id: 'sub-pending',
  status: 'pending_review',
  test: { id: 'test-mock', title: 'Mock Exam B2 (demo)', type: 'mock' },
  autoScore: 90,
  manualScore: null,
  totalScore: null,
  skillScores: { core: 40, reading: 30, listening: 20, writing: null, speaking: null },
  questionCount: 4,
  answeredCount: 4,
  details: [
    {
      questionId: ESSAY_ID,
      skill: 'writing',
      part: 4,
      questionType: 'essay_text',
      prompt: 'Write an email to a language school.',
      wordCount: 10,
      lecturerScore: null,
      lecturerFeedback: null,
    },
    {
      questionId: AUDIO_ID,
      skill: 'speaking',
      part: 2,
      questionType: 'audio_record',
      prompt: 'Describe the picture.',
      wordCount: 0,
      lecturerScore: null,
      lecturerFeedback: null,
    },
  ],
  createdAt: '2026-12-15T09:00:00.000Z',
  updatedAt: '2026-12-15T09:00:00.000Z',
};

function historyPayload(submissions = [COMPLETED_ATTEMPT], currentLevel = 'B2') {
  return { submissions, count: submissions.length, currentLevel };
}

function serveHistory({ get } = {}) {
  installApiAdapter((config) => {
    if (config.method === 'get' && config.url === '/api/submissions/student/history') {
      return get ? get(config) : { status: 200, data: historyPayload() };
    }

    return { status: 404, data: { error: 'Not found' } };
  });
}

function historyRequests() {
  return getApiRequests().filter((config) => config.url === '/api/submissions/student/history');
}

beforeEach(() => {
  sessionStorage.clear();
  saveSession(STUDENT_SESSION);
});

afterEach(() => {
  resetApiAdapter();
  sessionStorage.clear();
});

describe('Student results and skill history screen', () => {
  it('loads results, skill history, attempts, and lecturer feedback', async () => {
    serveHistory({
      get: () => ({ status: 200, data: historyPayload([PENDING_ATTEMPT, COMPLETED_ATTEMPT]) }),
    });

    renderAt('/history');

    expect(screen.getByRole('heading', { name: /results & skill history/i })).toBeInTheDocument();
    expect(screen.getByText(/loading your results/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page');

    expect(await screen.findByText('2 attempts')).toBeInTheDocument();
    expect(screen.getByText(/current cefr baseline: b2/i)).toBeInTheDocument();

    const [request] = historyRequests();

    expect(request.method).toBe('get');
    expect(getAuthorizationHeader(request)).toBe('Bearer signed.jwt.token');

    const skills = screen.getByRole('region', { name: /skill history/i });

    expect(within(skills).getByRole('heading', { name: 'Skill history' })).toBeInTheDocument();

    const readingCard = within(skills).getByRole('article', { name: /reading skill history/i });

    expect(within(readingCard).getByText('Reading')).toBeInTheDocument();
    expect(within(readingCard).getByText('Latest 30 / 50')).toBeInTheDocument();
    expect(within(readingCard).getByText('Best 40 / 50')).toBeInTheDocument();
    expect(within(readingCard).getByText('Score trend: 40 → 30')).toBeInTheDocument();
    expect(
      within(readingCard).getByRole('progressbar', { name: 'Reading latest score' })
    ).toHaveAttribute('aria-valuenow', '60');

    const writingCard = within(skills).getByRole('article', { name: /writing skill history/i });

    expect(within(writingCard).getByText('Latest 38 / 50')).toBeInTheDocument();
    expect(within(writingCard).getByText('Best 38 / 50')).toBeInTheDocument();
    expect(within(writingCard).getByText(/1 awaiting review/i)).toBeInTheDocument();

    const attempts = screen.getByRole('region', { name: /attempt history/i });
    const cards = within(attempts).getAllByRole('article');

    expect(cards).toHaveLength(2);
    expect(within(attempts).getByText(/newest first/i)).toBeInTheDocument();

    const pendingCard = cards[0];

    expect(within(pendingCard).getByText('Mock Exam B2 (demo)')).toBeInTheDocument();
    expect(within(pendingCard).getByText('Pending review')).toBeInTheDocument();
    expect(within(pendingCard).getByText(/submitted 15 dec 2026/i)).toBeInTheDocument();
    expect(within(pendingCard).getByText('Auto 90 / 150')).toBeInTheDocument();
    expect(within(pendingCard).getByText('Manual awaiting review')).toBeInTheDocument();
    expect(within(pendingCard).getByText('Total pending review')).toBeInTheDocument();
    expect(within(pendingCard).getByText('Writing awaiting review')).toBeInTheDocument();
    expect(within(pendingCard).getByText('Speaking awaiting review')).toBeInTheDocument();
    expect(within(pendingCard).getByText(/awaiting lecturer review\./i)).toBeInTheDocument();

    const completedCard = cards[1];

    expect(within(completedCard).getByText('Practice Booster B1 (demo)')).toBeInTheDocument();
    expect(within(completedCard).getByText('Completed')).toBeInTheDocument();
    expect(within(completedCard).getByText(/submitted 10 dec 2026/i)).toBeInTheDocument();
    expect(within(completedCard).getByText('Auto 120 / 150')).toBeInTheDocument();
    expect(within(completedCard).getByText('Manual 82 / 100')).toBeInTheDocument();
    expect(within(completedCard).getByText('Total 152 / 200')).toBeInTheDocument();
    expect(within(completedCard).getByText('Core 50')).toBeInTheDocument();
    expect(within(completedCard).getByText('Writing 38')).toBeInTheDocument();
    expect(within(completedCard).getByText('Speaking 44')).toBeInTheDocument();
    expect(
      within(completedCard).getByText('Clear structure; add a closing line.')
    ).toBeInTheDocument();
    expect(within(completedCard).getByText('Fluent delivery.')).toBeInTheDocument();
    expect(within(completedCard).getByText(/writing · part 4/i)).toBeInTheDocument();
    expect(within(completedCard).getByText(/score 38 \/ 50/i)).toBeInTheDocument();
    expect(
      within(completedCard).getByText(/write an email to a language school\./i)
    ).toBeInTheDocument();
  });

  it('shows the empty state with next steps for a new student', async () => {
    serveHistory({ get: () => ({ status: 200, data: historyPayload([], 'UNTESTED') }) });

    renderAt('/history');

    expect(await screen.findByText('No submissions yet.')).toBeInTheDocument();
    expect(screen.getByText(/current cefr baseline: not evaluated yet/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /take the diagnostic/i })).toHaveAttribute(
      'href',
      '/placement'
    );
    expect(screen.getByRole('link', { name: /back to workspace/i })).toHaveAttribute(
      'href',
      '/student'
    );
    expect(screen.queryByRole('region', { name: /skill history/i })).not.toBeInTheDocument();
  });

  it('shows a history error and retries on demand', async () => {
    let attempts = 0;

    serveHistory({
      get: () => {
        attempts += 1;

        return attempts === 1
          ? { status: 500, data: { error: 'History unavailable' } }
          : { status: 200, data: historyPayload([COMPLETED_ATTEMPT]) };
      },
    });
    const user = userEvent.setup();

    renderAt('/history');

    expect(await screen.findByRole('alert')).toHaveTextContent('History unavailable');

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('1 attempt')).toBeInTheDocument();
    expect(historyRequests()).toHaveLength(2);
  });

  it('rejects a malformed history payload instead of crashing', async () => {
    serveHistory({ get: () => ({ status: 200, data: { submissions: [{ id: 'broken' }] } }) });

    renderAt('/history');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The submission history response was incomplete.'
    );
  });

  it('refreshes results from the server', async () => {
    let calls = 0;

    serveHistory({
      get: () => {
        calls += 1;

        return {
          status: 200,
          data: historyPayload(
            calls === 1 ? [COMPLETED_ATTEMPT] : [PENDING_ATTEMPT, COMPLETED_ATTEMPT]
          ),
        };
      },
    });
    const user = userEvent.setup();

    renderAt('/history');
    await screen.findByText('1 attempt');

    await user.click(screen.getByRole('button', { name: 'Refresh' }));

    expect(await screen.findByText('2 attempts')).toBeInTheDocument();
    expect(historyRequests()).toHaveLength(2);
  });

  it('shows completed placement attempts with AI writing score and dashes for manual fields', async () => {
    const placementAttempt = {
      ...COMPLETED_ATTEMPT,
      id: 'sub-placement-ai',
      test: { id: 'test-placement', title: 'Placement Diagnostic (demo)', type: 'diagnostic' },
      status: 'completed',
      manualScore: null,
      totalScore: null,
      skillScores: { core: 50, reading: 40, listening: 30, writing: 36, speaking: null },
      details: [
        {
          ...COMPLETED_ATTEMPT.details[0],
          lecturerScore: null,
          lecturerFeedback: null,
        },
      ],
    };

    serveHistory({ get: () => ({ status: 200, data: historyPayload([placementAttempt]) }) });

    renderAt('/history');

    const card = await screen.findByRole('article', {
      name: /placement diagnostic \(demo\) attempt/i,
    });

    expect(within(card).getByText('Completed')).toBeInTheDocument();
    expect(within(card).getByText('Manual -')).toBeInTheDocument();
    expect(within(card).getByText('Total -')).toBeInTheDocument();
    expect(within(card).getByText('Writing 36')).toBeInTheDocument();
    expect(within(card).getByText(/Speaking\s[-—]/)).toBeInTheDocument();
    expect(within(card).queryByText(/awaiting review/i)).not.toBeInTheDocument();
  });

  it('denies a lecturer access to the student history screen', async () => {
    sessionStorage.clear();
    saveSession({
      token: 'signed.jwt.token',
      tokenType: 'Bearer',
      user: {
        id: 'lecturer-1',
        name: 'Dr. Hana Saleh',
        email: 'lecturer@aptisgo.demo',
        role: 'lecturer',
      },
    });

    renderAt('/history');

    expect(await screen.findByRole('heading', { name: /access denied/i })).toBeInTheDocument();
  });
});
