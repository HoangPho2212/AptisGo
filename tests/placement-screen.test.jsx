import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { saveSession } from '../client/src/auth/authStorage.js';
import { readSession } from '../client/src/auth/authStorage.js';
import { initialSentenceOrder } from '../client/src/exam/examViewState.js';
import { PLACEMENT_PROGRESS_KEY } from '../client/src/placement/placementProgressStorage.js';
import {
  getApiRequests,
  getAuthorizationHeader,
  installApiAdapter,
  resetApiAdapter,
} from './auth-test-utils.jsx';
import {
  PLACEMENT_ALL_TYPES_TEST,
  PLACEMENT_TEST,
  STUDENT_SESSION,
  renderAt,
} from './screen-fixtures.jsx';

const UPLOAD_URL = '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm';
const TWO_QUESTION_TEST = {
  ...PLACEMENT_TEST,
  questionCount: 2,
  questions: PLACEMENT_TEST.questions.slice(0, 2),
};

const SUBMISSION_RESULT = {
  id: 'submission-1',
  test: { id: PLACEMENT_TEST.id, title: PLACEMENT_TEST.title, type: 'diagnostic' },
  status: 'pending_review',
  autoScore: 100,
  manualScore: null,
  totalScore: null,
  skillScores: { core: 50, reading: 50, listening: 50, writing: null, speaking: null },
  cefr: {
    finalCefr: 'B2',
    provisional: true,
    assessedSkills: ['reading', 'listening'],
    unassessedSkills: ['writing', 'speaking'],
    coreScore: 50,
    borderlineElevated: false,
    skillCefr: { reading: 'B2', listening: 'B2' },
  },
  currentLevel: 'B2',
  questionCount: 3,
  answeredCount: 2,
  createdAt: '2026-11-15T09:40:00.000Z',
};

let originalMediaRecorder;
let originalMediaDevices;
let recorderInstances = [];

function fakeTrack() {
  return { stop: vi.fn() };
}

function fakeStream() {
  const tracks = [fakeTrack()];

  return { tracks, getTracks: () => tracks };
}

class FakeMediaRecorder {
  static chunk = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' });

  static isTypeSupported = vi.fn((type) => type === 'audio/webm;codecs=opus');

  constructor(stream, options = {}) {
    this.stream = stream;
    this.mimeType = options.mimeType;
    this.state = 'inactive';
    this.listeners = new Map();
    recorderInstances.push(this);
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];

    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  dispatch(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  start() {
    this.state = 'recording';
    this.dispatch('start');
  }

  stop() {
    if (this.state === 'inactive') {
      return;
    }

    this.state = 'inactive';
    this.dispatch('dataavailable', { data: FakeMediaRecorder.chunk });
    this.dispatch('stop');
  }
}

function installMediaRecorder() {
  globalThis.MediaRecorder = FakeMediaRecorder;
}

function installMicrophone() {
  const stream = fakeStream();
  const getUserMedia = vi.fn(async () => stream);

  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });

  return { getUserMedia, stream };
}

function restoreMediaGlobals() {
  if (originalMediaRecorder === undefined) {
    delete globalThis.MediaRecorder;
  } else {
    globalThis.MediaRecorder = originalMediaRecorder;
  }

  if (originalMediaDevices === undefined) {
    delete navigator.mediaDevices;
  } else {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
  }
}

async function flushMicrotasks() {
  await act(async () => {
    for (let index = 0; index < 10; index += 1) {
      await Promise.resolve();
    }
  });
}

function servePlacement(test = PLACEMENT_TEST, result = SUBMISSION_RESULT) {
  installApiAdapter((config) => {
    if (config.url === '/api/tests/placement') {
      return { status: 200, data: test };
    }

    if (config.url === '/api/submissions/upload-audio' && config.method === 'post') {
      return { status: 201, data: { mediaUrl: UPLOAD_URL } };
    }

    if (config.url === '/api/submissions' && config.method === 'post') {
      return { status: 201, data: result };
    }

    return { status: 404, data: { error: 'Not found' } };
  });
}

async function answerFirstQuestion(user, total = 3) {
  await screen.findByText(new RegExp(`question 1 of ${total}`, 'i'));
  await user.click(screen.getByRole('radio', { name: 'goes' }));
  await user.click(screen.getByRole('button', { name: /next question/i }));
}

async function recordSpeakingAnswer(user) {
  await user.click(screen.getByRole('button', { name: /start recording/i }));
  await flushMicrotasks();
  fireEvent.click(screen.getByRole('button', { name: /stop recording/i }));
  await flushMicrotasks();
  expect(await screen.findByText(/recording uploaded/i)).toBeInTheDocument();
}

beforeEach(() => {
  sessionStorage.clear();
  saveSession(STUDENT_SESSION);
  recorderInstances = [];
  originalMediaRecorder = globalThis.MediaRecorder;
  originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')?.value;
});

afterEach(() => {
  vi.restoreAllMocks();
  restoreMediaGlobals();
  resetApiAdapter();
  sessionStorage.clear();
});

describe('Placement screen', () => {
  it('loads the diagnostic and shows the first question', async () => {
    servePlacement();

    renderAt('/placement');

    expect(
      await screen.findByRole('heading', { name: /diagnostic placement/i })
    ).toBeInTheDocument();
    expect(await screen.findByText(PLACEMENT_TEST.title)).toBeInTheDocument();
    expect(screen.getByText(/question 1 of 3/i)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'goes' })).toBeInTheDocument();
    expect(getAuthorizationHeader(getApiRequests()[0])).toBe('Bearer signed.jwt.token');
  });

  it('shows the passage and dropdowns of the active question', async () => {
    servePlacement();
    const user = userEvent.setup();

    renderAt('/placement');
    await answerFirstQuestion(user);

    expect(screen.getByText(/question 2 of 3/i)).toBeInTheDocument();
    expect(screen.getByText('The library opens at nine.')).toBeInTheDocument();
    expect(screen.getByLabelText('Opening time')).toBeInTheDocument();
    expect(screen.getByLabelText('Place')).toBeInTheDocument();
  });

  it('keeps answers when navigating between questions', async () => {
    servePlacement();
    const user = userEvent.setup();

    renderAt('/placement');
    await answerFirstQuestion(user);
    await user.click(screen.getByRole('button', { name: /previous question/i }));

    expect(screen.getByText(/question 1 of 3/i)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'goes' })).toBeChecked();
  });

  it('renders the Speaking recorder instead of the old unsupported notice', async () => {
    installMediaRecorder();
    installMicrophone();
    servePlacement();
    const user = userEvent.setup();

    renderAt('/placement');
    await answerFirstQuestion(user);
    await user.selectOptions(screen.getByLabelText('Opening time'), 'nine');
    await user.selectOptions(screen.getByLabelText('Place'), 'library');
    await user.click(screen.getByRole('button', { name: /next question/i }));

    expect(screen.getByText(/question 3 of 3/i)).toBeInTheDocument();
    expect(screen.queryByText(/not part of this runner yet/i)).not.toBeInTheDocument();
    expect(screen.getByText(/you will have 0:30 to record/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start recording' })).toBeEnabled();
  });

  it('only enables finishing once every answerable question is answered', async () => {
    servePlacement(TWO_QUESTION_TEST);
    const user = userEvent.setup();

    renderAt('/placement');
    const finish = await screen.findByRole('button', { name: /finish diagnostic/i });

    expect(finish).toBeDisabled();

    await answerFirstQuestion(user, 2);
    expect(finish).toBeDisabled();

    await user.selectOptions(screen.getByLabelText('Opening time'), 'nine');
    await user.selectOptions(screen.getByLabelText('Place'), 'library');

    expect(finish).toBeEnabled();
  });

  it('submits the captured answers and shows the provisional CEFR', async () => {
    servePlacement(TWO_QUESTION_TEST);
    const user = userEvent.setup();

    renderAt('/placement');
    await answerFirstQuestion(user, 2);
    await user.selectOptions(screen.getByLabelText('Opening time'), 'nine');
    await user.selectOptions(screen.getByLabelText('Place'), 'library');
    await user.click(screen.getByRole('button', { name: /finish diagnostic/i }));

    expect(
      await screen.findByRole('heading', { name: /provisional level: b2/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/writing was not automatically scored and is pending review/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/writing responses were submitted to the lecturer review queue/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /set your goal/i })).toHaveAttribute('href', '/goals');

    const submission = getApiRequests().find((request) => request.url === '/api/submissions');

    expect(submission).toBeDefined();
    expect(submission.method).toBe('post');
    expect(JSON.parse(submission.data)).toEqual({
      testId: TWO_QUESTION_TEST.id,
      answers: [
        { questionId: 'q1', submittedAnswer: 1 },
        { questionId: 'q2', submittedAnswer: { s1: 0, s2: 0 } },
      ],
    });
    expect(getAuthorizationHeader(submission)).toBe('Bearer signed.jwt.token');
    expect(readSession().user.currentLevel).toBe('B2');
  });

  it('keeps the answers and retries after a failed submission', async () => {
    let submissionAttempts = 0;

    installApiAdapter((config) => {
      if (config.url === '/api/tests/placement') {
        return { status: 200, data: TWO_QUESTION_TEST };
      }

      if (config.url === '/api/submissions' && config.method === 'post') {
        submissionAttempts += 1;

        if (submissionAttempts === 1) {
          return { status: 503, data: { error: 'Marker unavailable' } };
        }

        return { status: 201, data: SUBMISSION_RESULT };
      }

      return { status: 404, data: { error: 'Not found' } };
    });
    const user = userEvent.setup();

    renderAt('/placement');
    await answerFirstQuestion(user, 2);
    await user.selectOptions(screen.getByLabelText('Opening time'), 'nine');
    await user.selectOptions(screen.getByLabelText('Place'), 'library');
    await user.click(screen.getByRole('button', { name: /finish diagnostic/i }));

    expect(await screen.findByText(/marker unavailable/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Opening time')).toHaveValue('nine');
    expect(screen.getByLabelText('Place')).toHaveValue('library');

    await user.click(screen.getByRole('button', { name: /finish diagnostic/i }));

    expect(
      await screen.findByRole('heading', { name: /provisional level: b2/i })
    ).toBeInTheDocument();
    expect(submissionAttempts).toBe(2);
  });

  it('restores a stored server result without resubmitting', async () => {
    sessionStorage.setItem(
      PLACEMENT_PROGRESS_KEY,
      JSON.stringify({
        version: 2,
        test: { id: PLACEMENT_TEST.id, title: PLACEMENT_TEST.title, answerableCount: 3 },
        answers: {
          q1: { kind: 'option', optionIndex: 1 },
          q2: { kind: 'dropdowns', selections: { s1: 0, s2: 1 } },
        },
        playCounts: {},
        currentIndex: 0,
        completedAt: '2026-11-15T09:40:00.000Z',
        result: SUBMISSION_RESULT,
        updatedAt: '2026-11-15T09:40:00.000Z',
      })
    );
    servePlacement();

    renderAt('/placement');

    expect(
      await screen.findByRole('heading', { name: /provisional level: b2/i })
    ).toBeInTheDocument();
    expect(getApiRequests().some((request) => request.url === '/api/submissions')).toBe(false);
  });

  it('restores saved progress for the same diagnostic', async () => {
    sessionStorage.setItem(
      PLACEMENT_PROGRESS_KEY,
      JSON.stringify({
        version: 2,
        test: { id: PLACEMENT_TEST.id, title: PLACEMENT_TEST.title, answerableCount: 3 },
        answers: { q1: { kind: 'option', optionIndex: 1 } },
        playCounts: {},
        currentIndex: 1,
        completedAt: null,
        updatedAt: '2026-11-15T09:30:00.000Z',
      })
    );
    servePlacement();

    renderAt('/placement');

    expect(await screen.findByText(/question 2 of 3/i)).toBeInTheDocument();
    expect(screen.getByText(/1 of 3 answers captured/i)).toBeInTheDocument();
  });

  it('explains when no diagnostic is published', async () => {
    installApiAdapter(() => ({ status: 404, data: { error: 'Placement test not found' } }));

    renderAt('/placement');

    expect(await screen.findByText(/placement test not found/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /set your goal instead/i })).toHaveAttribute(
      'href',
      '/goals'
    );
  });

  it('offers a retry after a transport failure', async () => {
    let attempts = 0;

    installApiAdapter(() => {
      attempts += 1;

      if (attempts === 1) {
        return { status: 500, data: { error: 'Diagnostic service unavailable' } };
      }

      return { status: 200, data: PLACEMENT_TEST };
    });
    const user = userEvent.setup();

    renderAt('/placement');

    expect(await screen.findByText(/diagnostic service unavailable/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText(/question 1 of 3/i)).toBeInTheDocument();
  });

  it('captures Writing, Speaking, ordering, short fields, and Listening then submits every answer type', async () => {
    const allResult = {
      ...SUBMISSION_RESULT,
      id: 'submission-all-types',
      test: {
        id: PLACEMENT_ALL_TYPES_TEST.id,
        title: PLACEMENT_ALL_TYPES_TEST.title,
        type: 'diagnostic',
      },
      status: 'completed',
      skillScores: { ...SUBMISSION_RESULT.skillScores, writing: 36 },
      cefr: {
        ...SUBMISSION_RESULT.cefr,
        assessedSkills: ['reading', 'listening', 'writing'],
        unassessedSkills: ['speaking'],
        skillCefr: { reading: 'B2', listening: 'B2', writing: 'B2' },
      },
      questionCount: 7,
      answeredCount: 7,
    };

    installMediaRecorder();
    installMicrophone();
    servePlacement(PLACEMENT_ALL_TYPES_TEST, allResult);
    const user = userEvent.setup();

    renderAt('/placement');

    expect(await screen.findByText(/question 1 of 7/i)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'goes' }));
    await user.click(screen.getByRole('button', { name: /next question/i }));

    expect(screen.getByText(/question 2 of 7/i)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Opening time'), 'nine');
    await user.click(screen.getByRole('button', { name: /next question/i }));

    expect(screen.getByText(/question 3 of 7/i)).toBeInTheDocument();
    expect(screen.getByText('The manager opened the meeting.')).toBeInTheDocument();
    expect(screen.getByText('The team reviewed the results.')).toBeInTheDocument();
    expect(screen.getByText('They agreed on the next steps.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move up 3' }));
    await user.click(screen.getByRole('button', { name: /next question/i }));

    expect(screen.getByText(/question 4 of 7/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Full name'), 'Amina');
    await user.type(screen.getByLabelText('City'), 'London');
    await user.click(screen.getByRole('button', { name: /next question/i }));

    expect(screen.getByText(/question 5 of 7/i)).toBeInTheDocument();
    expect(screen.getByText('short_writing')).toBeInTheDocument();
    const essay = screen.getByRole('textbox', { name: /write an email to a language school/i });

    expect(essay).toHaveAttribute('maxlength', '600');
    await user.type(essay, 'Please send me the evening timetable.');
    expect(screen.getByText(/6 words/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /next question/i }));

    expect(screen.getByText(/question 6 of 7/i)).toBeInTheDocument();
    expect(screen.getByText(/you will have 0:45 to record/i)).toBeInTheDocument();
    await recordSpeakingAnswer(user);
    expect(screen.getByLabelText('Your recording')).toHaveAttribute('src', UPLOAD_URL);
    await user.click(screen.getByRole('button', { name: /next question/i }));

    expect(screen.getByText(/question 7 of 7/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play audio' })).toBeEnabled();
    expect(screen.getByText('0 of 2 plays used')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'At a train station' }));

    const finish = screen.getByRole('button', { name: /finish diagnostic/i });

    expect(finish).toBeEnabled();
    await user.click(finish);

    expect(
      await screen.findByRole('heading', { name: /provisional level: b2/i })
    ).toBeInTheDocument();
    expect(screen.getByText('Writing (AI provisional)')).toBeInTheDocument();
    expect(screen.getByText('36 / 50')).toBeInTheDocument();
    expect(screen.getByText(/writing was scored provisionally by ai/i)).toBeInTheDocument();
    expect(
      screen.getByText(/speaking is not included in this placement test/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/lecturer review queue/i)).not.toBeInTheDocument();

    const uploadRequest = getApiRequests().find(
      (request) => request.url === '/api/submissions/upload-audio'
    );

    expect(uploadRequest).toBeDefined();
    expect(getAuthorizationHeader(uploadRequest)).toBe('Bearer signed.jwt.token');

    const submission = getApiRequests().find((request) => request.url === '/api/submissions');
    const expectedOrder = [...initialSentenceOrder(PLACEMENT_ALL_TYPES_TEST.questions[2])];

    [expectedOrder[1], expectedOrder[2]] = [expectedOrder[2], expectedOrder[1]];

    expect(JSON.parse(submission.data)).toEqual({
      testId: PLACEMENT_ALL_TYPES_TEST.id,
      answers: [
        { questionId: 'p-mcq', submittedAnswer: 1 },
        { questionId: 'p-dropdown', submittedAnswer: { d1: 0 } },
        { questionId: 'p-sentence', submittedAnswer: expectedOrder },
        { questionId: 'p-fields', submittedAnswer: { name: 'Amina', city: 'London' } },
        { questionId: 'p-essay', submittedAnswer: 'Please send me the evening timetable.' },
        { questionId: 'p-audio', submittedAnswer: null, mediaUrl: UPLOAD_URL },
        { questionId: 'p-listening', submittedAnswer: 2 },
      ],
    });
  });
});
