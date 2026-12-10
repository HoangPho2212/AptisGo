import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { saveSession } from '../client/src/auth/authStorage.js';
import { examProgressKey } from '../client/src/exam/examProgressStorage.js';
import { AUDIO_TOO_LARGE_MESSAGE, MAX_AUDIO_BYTES } from '../client/src/exam/speakingRecorder.js';
import {
  getApiRequests,
  getAuthorizationHeader,
  installApiAdapter,
  resetApiAdapter,
} from './auth-test-utils.jsx';
import { STUDENT_SESSION, renderAt } from './screen-fixtures.jsx';

const UPLOAD_URL = '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm';
const SECOND_UPLOAD_URL = '/uploads/audio/4a1d3b2f-2c7d-4e8a-8b9c-1e2f3a4b5c6d.webm';

const SPEAKING_TEST = {
  id: 'test-speaking-1',
  title: 'Speaking Mock (demo)',
  description: 'One speaking question.',
  type: 'mock',
  targetCefr: 'B2',
  skillModules: ['speaking'],
  durationMinutes: 30,
  questionCount: 1,
  questions: [
    {
      id: 'sp1',
      skill: 'speaking',
      part: 1,
      questionType: 'audio_record',
      prompt: 'Describe your favourite place.',
      contextPassage: null,
      options: [],
      dropdownSets: [],
      sentences: [],
      formFields: [],
      prepTimeSeconds: 0,
      recordTimeSeconds: 45,
    },
  ],
};

const PREP_TEST = {
  ...SPEAKING_TEST,
  id: 'test-speaking-prep-1',
  title: 'Speaking Prep (demo)',
  questions: [{ ...SPEAKING_TEST.questions[0], prepTimeSeconds: 2, recordTimeSeconds: 10 }],
};

const SHORT_RECORDING_TEST = {
  ...SPEAKING_TEST,
  id: 'test-speaking-short-1',
  title: 'Speaking Short (demo)',
  questions: [{ ...SPEAKING_TEST.questions[0], recordTimeSeconds: 10 }],
};

const SUBMISSION_RESULT = {
  id: 'submission-speaking-1',
  test: { id: SPEAKING_TEST.id, title: SPEAKING_TEST.title, type: 'mock' },
  status: 'pending_review',
  autoScore: 0,
  manualScore: null,
  totalScore: null,
  skillScores: { core: 0, reading: 0, listening: 0, writing: null, speaking: null },
  questionCount: 1,
  answeredCount: 1,
  createdAt: '2026-11-23T09:30:00.000Z',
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

function installMicrophone({ reject = false } = {}) {
  const stream = fakeStream();
  const getUserMedia = vi.fn(async () => {
    if (reject) {
      throw Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
    }

    return stream;
  });

  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });

  return { getUserMedia, stream };
}

function serveSpeaking({ upload, test = SPEAKING_TEST } = {}) {
  installApiAdapter((config) => {
    if (config.method === 'get' && config.url === `/api/tests/${test.id}`) {
      return { status: 200, data: test };
    }

    if (config.method === 'post' && config.url === '/api/submissions/upload-audio') {
      return upload ? upload(config) : { status: 201, data: { mediaUrl: UPLOAD_URL } };
    }

    if (config.method === 'post' && config.url === '/api/submissions') {
      return {
        status: 201,
        data: { ...SUBMISSION_RESULT, test: { ...SUBMISSION_RESULT.test, id: test.id } },
      };
    }

    return { status: 404, data: { error: 'Not found' } };
  });
}

function uploadRequests() {
  return getApiRequests().filter((config) => config.url === '/api/submissions/upload-audio');
}

function submissionRequests() {
  return getApiRequests().filter((config) => config.url === '/api/submissions');
}

async function flushMicrotasks() {
  await act(async () => {
    for (let index = 0; index < 10; index += 1) {
      await Promise.resolve();
    }
  });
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

beforeEach(() => {
  sessionStorage.clear();
  saveSession(STUDENT_SESSION);
  recorderInstances = [];
  originalMediaRecorder = globalThis.MediaRecorder;
  originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')?.value;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  FakeMediaRecorder.chunk = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' });
  restoreMediaGlobals();
  resetApiAdapter();
  sessionStorage.clear();
});

describe('Speaking capture in the exam runner', () => {
  it('replaces the FR05 notice with a recorder and explains the timing', async () => {
    installMediaRecorder();
    installMicrophone();
    serveSpeaking();

    renderAt(`/tests/${SPEAKING_TEST.id}`);

    expect(await screen.findByText(SPEAKING_TEST.title)).toBeInTheDocument();
    expect(screen.getByText('Describe your favourite place.')).toBeInTheDocument();
    expect(screen.queryByText(/recording arrives with fr05/i)).not.toBeInTheDocument();
    expect(screen.getByText(/you will have 0:45 to record/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start recording' })).toBeEnabled();
    expect(uploadRequests()).toHaveLength(0);
  });

  it('shows preparation before recording and allows starting early', async () => {
    installMediaRecorder();
    const { getUserMedia } = installMicrophone();
    serveSpeaking({ test: PREP_TEST });
    const user = userEvent.setup();

    renderAt(`/tests/${PREP_TEST.id}`);
    await screen.findByText(PREP_TEST.title);

    await user.click(screen.getByRole('button', { name: 'Start preparation' }));

    expect(await screen.findByText(/preparation time/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start recording now' })).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });

    await user.click(screen.getByRole('button', { name: 'Start recording now' }));

    expect(await screen.findByRole('button', { name: 'Stop recording' })).toBeInTheDocument();
    expect(recorderInstances).toHaveLength(1);
    expect(recorderInstances[0].mimeType).toBe('audio/webm;codecs=opus');
  });

  it('stops at the recording limit, uploads once, and shows the stored audio', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-23T09:00:00.000Z') });
    installMediaRecorder();
    const { stream } = installMicrophone();
    serveSpeaking({ test: SHORT_RECORDING_TEST });

    renderAt(`/tests/${SHORT_RECORDING_TEST.id}`);
    await flushMicrotasks();

    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }));
    await flushMicrotasks();

    expect(recorderInstances).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    await flushMicrotasks();

    expect(uploadRequests()).toHaveLength(1);
    expect(screen.getByText(/recording uploaded/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/your recording/i)).toHaveAttribute('src', UPLOAD_URL);
    expect(recorderInstances[0].state).toBe('inactive');
    expect(stream.tracks[0].stop).toHaveBeenCalled();
  });

  it('uploads the blob as the audio multipart field with the student token', async () => {
    installMediaRecorder();
    installMicrophone();
    serveSpeaking();
    const user = userEvent.setup();

    renderAt(`/tests/${SPEAKING_TEST.id}`);
    await screen.findByText(SPEAKING_TEST.title);

    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(await screen.findByRole('button', { name: 'Stop recording' }));

    expect(await screen.findByText(/recording uploaded/i)).toBeInTheDocument();

    const [upload] = uploadRequests();

    expect(upload).toBeDefined();
    expect(getAuthorizationHeader(upload)).toBe('Bearer signed.jwt.token');
    expect(upload.data).toBeInstanceOf(FormData);
    expect(upload.data.get('audio')).toBeInstanceOf(Blob);
    expect(upload.data.get('audio').type).toBe('audio/webm');
    expect(screen.getByText('1 of 1 answered')).toBeInTheDocument();
  });

  it('blocks a recording over 10MB before the request and shows the TC06 string', async () => {
    installMediaRecorder();
    installMicrophone();
    serveSpeaking();
    FakeMediaRecorder.chunk = new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1)], {
      type: 'audio/webm',
    });
    const user = userEvent.setup();

    renderAt(`/tests/${SPEAKING_TEST.id}`);
    await screen.findByText(SPEAKING_TEST.title);

    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(await screen.findByRole('button', { name: 'Stop recording' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(AUDIO_TOO_LARGE_MESSAGE);
    expect(uploadRequests()).toHaveLength(0);
    expect(screen.queryByText(/recording uploaded/i)).not.toBeInTheDocument();
  });

  it('retains the blob and retries a failed upload', async () => {
    installMediaRecorder();
    installMicrophone();
    let attempts = 0;

    serveSpeaking({
      upload: () => {
        attempts += 1;

        return attempts === 1
          ? { status: 500, data: { error: 'Uploads are paused' } }
          : { status: 201, data: { mediaUrl: UPLOAD_URL } };
      },
    });
    const user = userEvent.setup();

    renderAt(`/tests/${SPEAKING_TEST.id}`);
    await screen.findByText(SPEAKING_TEST.title);

    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(await screen.findByRole('button', { name: 'Stop recording' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Uploads are paused');

    await user.click(screen.getByRole('button', { name: 'Retry upload' }));

    expect(await screen.findByText(/recording uploaded/i)).toBeInTheDocument();
    expect(uploadRequests()).toHaveLength(2);
    expect(screen.getByLabelText(/your recording/i)).toHaveAttribute('src', UPLOAD_URL);
  });

  it('keeps the previous recording when a re-recording fails to upload', async () => {
    installMediaRecorder();
    installMicrophone();
    let attempts = 0;

    serveSpeaking({
      upload: () => {
        attempts += 1;

        return attempts === 1
          ? { status: 201, data: { mediaUrl: UPLOAD_URL } }
          : { status: 500, data: { error: 'Uploads are paused' } };
      },
    });
    const user = userEvent.setup();

    renderAt(`/tests/${SPEAKING_TEST.id}`);
    await screen.findByText(SPEAKING_TEST.title);

    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(await screen.findByRole('button', { name: 'Stop recording' }));
    expect(await screen.findByText(/recording uploaded/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Re-record' }));
    await user.click(await screen.findByRole('button', { name: 'Stop recording' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Uploads are paused');
    expect(screen.getByLabelText(/your recording/i)).toHaveAttribute('src', UPLOAD_URL);
    expect(screen.getByText('1 of 1 answered')).toBeInTheDocument();
  });

  it('explains a denied microphone and does not create a recorder', async () => {
    installMediaRecorder();
    installMicrophone({ reject: true });
    serveSpeaking();
    const user = userEvent.setup();

    renderAt(`/tests/${SPEAKING_TEST.id}`);
    await screen.findByText(SPEAKING_TEST.title);

    await user.click(screen.getByRole('button', { name: 'Start recording' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/microphone access was denied/i);
    expect(recorderInstances).toHaveLength(0);
    expect(uploadRequests()).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('explains a browser without capture support', async () => {
    delete globalThis.MediaRecorder;
    serveSpeaking();

    renderAt(`/tests/${SPEAKING_TEST.id}`);

    expect(await screen.findByText(/cannot record audio/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /start recording/i })).not.toBeInTheDocument();
  });

  it('blocks manual submission while recording and releases it after upload', async () => {
    installMediaRecorder();
    installMicrophone();
    let releaseUpload;

    serveSpeaking({
      upload: () =>
        new Promise((resolve) => {
          releaseUpload = () => resolve({ status: 201, data: { mediaUrl: UPLOAD_URL } });
        }),
    });
    const user = userEvent.setup();

    renderAt(`/tests/${SPEAKING_TEST.id}`);
    await screen.findByText(SPEAKING_TEST.title);

    const submit = screen.getByRole('button', { name: /review and submit/i });

    await user.click(screen.getByRole('button', { name: 'Start recording' }));

    expect(await screen.findByRole('button', { name: 'Stop recording' })).toBeInTheDocument();
    expect(submit).toBeDisabled();
    expect(
      screen.getByText(/finish or stop your recording before submitting/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Stop recording' }));
    await screen.findByText(/uploading your recording/i);

    expect(submit).toBeDisabled();

    await act(async () => {
      releaseUpload();
      await Promise.resolve();
    });

    expect(await screen.findByText(/recording uploaded/i)).toBeInTheDocument();
    expect(submit).toBeEnabled();
  });

  it('restores an uploaded recording and sends its mediaUrl on submit', async () => {
    installMediaRecorder();
    installMicrophone();
    serveSpeaking();
    const startedAt = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const expiresAt = new Date(Date.now() + 20 * 60 * 1000).toISOString();

    sessionStorage.setItem(
      examProgressKey(SPEAKING_TEST.id),
      JSON.stringify({
        version: 1,
        testId: SPEAKING_TEST.id,
        startedAt,
        expiresAt,
        answers: {},
        audioUrls: { sp1: UPLOAD_URL },
        submittedAt: null,
        autoSubmitted: false,
        result: null,
        updatedAt: new Date(Date.now() - 9 * 60 * 1000).toISOString(),
      })
    );
    const user = userEvent.setup();

    renderAt(`/tests/${SPEAKING_TEST.id}`);

    expect(await screen.findByText(/recording uploaded/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/your recording/i)).toHaveAttribute('src', UPLOAD_URL);
    expect(screen.getByText('1 of 1 answered')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /review and submit/i }));

    const dialog = screen.getByRole('dialog', { name: /submit exam\?/i });

    await user.click(within(dialog).getByRole('button', { name: 'Submit exam' }));

    expect(
      await screen.findByRole('heading', { name: /submission received/i })
    ).toBeInTheDocument();

    const [submission] = submissionRequests();

    expect(JSON.parse(submission.data)).toEqual({
      testId: SPEAKING_TEST.id,
      answers: [{ questionId: 'sp1', submittedAnswer: null, mediaUrl: UPLOAD_URL }],
    });
  });

  it('replaces the stored URL only after the next upload succeeds', async () => {
    installMediaRecorder();
    installMicrophone();
    let attempts = 0;

    serveSpeaking({
      upload: () => {
        attempts += 1;

        return { status: 201, data: { mediaUrl: attempts === 1 ? UPLOAD_URL : SECOND_UPLOAD_URL } };
      },
    });
    const user = userEvent.setup();

    renderAt(`/tests/${SPEAKING_TEST.id}`);
    await screen.findByText(SPEAKING_TEST.title);

    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(await screen.findByRole('button', { name: 'Stop recording' }));
    expect(await screen.findByText(/recording uploaded/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Re-record' }));
    await user.click(await screen.findByRole('button', { name: 'Stop recording' }));

    expect(await screen.findByLabelText(/your recording/i)).toHaveAttribute(
      'src',
      SECOND_UPLOAD_URL
    );
    expect(uploadRequests()).toHaveLength(2);
  });
});
