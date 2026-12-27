import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { saveSession } from '../client/src/auth/authStorage.js';
import {
  getApiRequests,
  getAuthorizationHeader,
  installApiAdapter,
  resetApiAdapter,
} from './auth-test-utils.jsx';
import { ADMIN_SESSION, renderAt } from './screen-fixtures.jsx';

const GENERATED_MCQ = {
  skill: 'core',
  part: 1,
  questionType: 'mcq_single',
  prompt: 'Choose the correct option: If I ___ more time, I would travel.',
  contextPassage: null,
  options: ['had', 'have', 'will have'],
  correctAnswer: 0,
};

const GENERATED_DROPDOWN = {
  skill: 'reading',
  part: 2,
  questionType: 'dropdown_cloze',
  prompt: 'Complete the notice.',
  contextPassage: 'The library opens at nine.',
  dropdownSets: [
    { prompt: 'Gap 1', options: ['opens', 'opened'], correctAnswer: 'opens' },
    { prompt: 'Gap 2', options: ['until', 'during'], correctAnswer: 'until' },
  ],
};

const SAVED_DRAFT = {
  id: '507f1f77bcf86cd799439b01',
  title: 'Second conditional practice (draft)',
  description: null,
  type: 'practice',
  targetCefr: 'B2',
  skillModules: ['core'],
  durationMinutes: 25,
  isPublished: false,
  questionCount: 1,
  questions: [],
  createdAt: '2026-12-27T09:00:00.000Z',
  updatedAt: '2026-12-27T09:00:00.000Z',
};

function deferred() {
  let resolve;
  let reject;

  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

function serveTestBank({ onGenerate, onSave } = {}) {
  installApiAdapter((config) => {
    if (config.method === 'post' && config.url === '/api/ai/questions') {
      return onGenerate
        ? onGenerate(config)
        : { status: 200, data: { questions: [GENERATED_MCQ], dropped: 0 } };
    }

    if (config.method === 'post' && config.url === '/api/tests') {
      return onSave ? onSave(config) : { status: 201, data: SAVED_DRAFT };
    }

    return { status: 404, data: { error: 'Not found' } };
  });
}

function generateRequests() {
  return getApiRequests().filter((config) => config.url === '/api/ai/questions');
}

function saveRequests() {
  return getApiRequests().filter((config) => config.url === '/api/tests');
}

function jsonBody(request) {
  return JSON.parse(request.data);
}

function generatorForm() {
  return screen.getByRole('form', { name: /generate questions/i });
}

function draftForm() {
  return screen.getByRole('form', { name: /draft test details/i });
}

function generateButton() {
  return within(generatorForm()).getByRole('button', { name: /generate questions|generating/i });
}

function saveButton() {
  return within(draftForm()).getByRole('button', {
    name: /save as draft|saving draft|draft saved/i,
  });
}

async function renderAdmin() {
  renderAt('/admin');

  await screen.findByRole('heading', { name: /administrator workspace/i });
}

async function fillTopic(user, topic = 'second conditional') {
  await user.type(within(generatorForm()).getByLabelText(/^topic$/i), topic);
}

async function generatePreview(
  user,
  data = { questions: [GENERATED_MCQ], dropped: 0 },
  options = {}
) {
  serveTestBank({ onGenerate: () => ({ status: 200, data }), onSave: options.onSave });
  await fillTopic(user);
  await user.click(generateButton());
  await screen.findByRole('heading', { name: /question 1:/i });
}

beforeEach(() => {
  sessionStorage.clear();
  saveSession(ADMIN_SESSION);
});

afterEach(() => {
  resetApiAdapter();
  sessionStorage.clear();
});

describe('Admin test bank generate, preview, save draft', () => {
  it('renders the admin test bank shell, generator form, and empty preview without API calls', async () => {
    serveTestBank();
    await renderAdmin();

    expect(screen.getByRole('link', { name: 'Test bank' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText(/admin test bank/i)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /generate questions with ai/i })
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /draft test details/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /editable preview/i })).toBeInTheDocument();
    expect(screen.getByText(/generate questions to see an editable preview/i)).toBeInTheDocument();
    expect(generateButton()).toBeEnabled();
    expect(saveButton()).toBeDisabled();
    expect(getApiRequests()).toHaveLength(0);
  });

  it('validates the generator form before calling AG-505', async () => {
    serveTestBank();
    const user = userEvent.setup();
    await renderAdmin();

    await user.click(generateButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(/topic is required/i);
    expect(generateRequests()).toHaveLength(0);

    await fillTopic(user, 'x'.repeat(201));
    await user.click(generateButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(/at most 200/i);
    expect(generateRequests()).toHaveLength(0);
  });

  it('posts the exact AG-505 body, disables while pending, and renders editable preview with dropped notice', async () => {
    const pending = deferred();

    serveTestBank({ onGenerate: () => pending.promise });
    const user = userEvent.setup();
    await renderAdmin();
    await fillTopic(user, '  second conditional  ');

    await user.click(generateButton());

    expect(generateRequests()).toHaveLength(1);
    expect(generateButton()).toBeDisabled();
    expect(generateButton()).toHaveTextContent(/generating/i);

    const [request] = generateRequests();

    expect(request.method).toBe('post');
    expect(getAuthorizationHeader(request)).toBe('Bearer signed.jwt.token');
    expect(jsonBody(request)).toEqual({
      skill: 'core',
      part: 1,
      questionType: 'mcq_single',
      cefr: 'B2',
      topic: 'second conditional',
      count: 1,
    });

    await act(async () => {
      pending.resolve({
        status: 200,
        data: { questions: [GENERATED_MCQ], dropped: 1 },
      });
      await Promise.resolve();
    });

    expect(await screen.findByRole('heading', { name: /question 1: core/i })).toBeInTheDocument();
    expect(screen.getByText(/1 generated item.*dropped.*retried once/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Prompt for question 1')).toHaveValue(GENERATED_MCQ.prompt);
    expect(screen.getByLabelText('Option 2 for question 1')).toHaveValue('have');
    expect(screen.getByLabelText('Correct answer for question 1')).toHaveValue('0');
    expect(generateButton()).toBeEnabled();
    expect(saveButton()).toBeEnabled();
  });

  it('shows a readable generation error and retries on demand', async () => {
    let calls = 0;

    serveTestBank({
      onGenerate: () => {
        calls += 1;

        return calls === 1
          ? {
              status: 503,
              data: { error: 'AI provider is unavailable', details: ['HTTP 503'] },
            }
          : { status: 200, data: { questions: [GENERATED_MCQ], dropped: 0 } };
      },
    });
    const user = userEvent.setup();
    await renderAdmin();
    await fillTopic(user);

    await user.click(generateButton());

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent('AI provider is unavailable');
    expect(alert).toHaveTextContent('HTTP 503');
    expect(saveButton()).toBeDisabled();
    expect(generateButton()).toBeEnabled();

    await user.click(generateButton());

    expect(await screen.findByRole('heading', { name: /question 1: core/i })).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('edits the preview and saves an unpublished draft through POST /api/tests', async () => {
    const pending = deferred();

    serveTestBank({
      onGenerate: () => ({ status: 200, data: { questions: [GENERATED_MCQ], dropped: 0 } }),
      onSave: () => pending.promise,
    });
    const user = userEvent.setup();
    await renderAdmin();
    await fillTopic(user);
    await user.click(generateButton());
    await screen.findByRole('heading', { name: /question 1: core/i });

    const draft = draftForm();

    await user.type(
      within(draft).getByLabelText(/draft title/i),
      'Second conditional practice (draft)'
    );
    await user.clear(within(draft).getByLabelText(/duration \(minutes\)/i));
    await user.type(within(draft).getByLabelText(/duration \(minutes\)/i), '25');

    const promptInput = screen.getByLabelText('Prompt for question 1');
    await user.clear(promptInput);
    await user.type(promptInput, 'Edited prompt: If I ___ more time, I would travel.');

    const optionOne = screen.getByLabelText('Option 1 for question 1');
    await user.clear(optionOne);
    await user.type(optionOne, 'had had');

    await user.selectOptions(screen.getByLabelText('Correct answer for question 1'), '0');
    await user.click(saveButton());

    expect(saveRequests()).toHaveLength(1);
    expect(saveButton()).toBeDisabled();
    expect(saveButton()).toHaveTextContent(/saving draft/i);

    const [request] = saveRequests();

    expect(request.method).toBe('post');
    expect(request.url).toBe('/api/tests');
    expect(getAuthorizationHeader(request)).toBe('Bearer signed.jwt.token');
    expect(jsonBody(request)).toEqual({
      title: 'Second conditional practice (draft)',
      description: null,
      type: 'practice',
      targetCefr: 'B2',
      skillModules: ['core'],
      durationMinutes: 25,
      isPublished: false,
      questions: [
        {
          skill: 'core',
          part: 1,
          questionType: 'mcq_single',
          prompt: 'Edited prompt: If I ___ more time, I would travel.',
          contextPassage: null,
          mediaUrl: null,
          options: ['had had', 'have', 'will have'],
          correctAnswer: 'had had',
        },
      ],
    });

    await act(async () => {
      pending.resolve({ status: 201, data: SAVED_DRAFT });
      await Promise.resolve();
    });

    const status = await screen.findByRole('status', { name: /draft saved \(unpublished\)/i });

    expect(within(status).getByText('Second conditional practice (draft)')).toBeInTheDocument();
    expect(within(status).getByText(SAVED_DRAFT.id)).toBeInTheDocument();
    expect(within(status).getByText(/1 question/i)).toBeInTheDocument();
    expect(
      within(status).getByText(/unpublished until you publish it from test authoring/i)
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    expect(saveButton()).toHaveTextContent(/draft saved/i);
  });

  it('blocks invalid draft edits before calling POST /api/tests', async () => {
    serveTestBank();
    const user = userEvent.setup();
    await renderAdmin();
    await generatePreview(user);

    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(/draft title is required/i);
    expect(saveRequests()).toHaveLength(0);

    await user.type(within(draftForm()).getByLabelText(/draft title/i), 'Draft with bad options');
    const optionTwo = screen.getByLabelText('Option 2 for question 1');
    await user.clear(optionTwo);
    await user.type(optionTwo, 'had');
    await user.click(saveButton());

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(/duplicate option/i);
    expect(saveRequests()).toHaveLength(0);
  });

  it('shows save validation errors, keeps edits, and retries the draft save', async () => {
    let calls = 0;

    const onSave = () => {
      calls += 1;

      return calls === 1
        ? {
            status: 400,
            data: { error: 'Validation failed', details: ['questions[0].prompt is required'] },
          }
        : { status: 201, data: SAVED_DRAFT };
    };
    const user = userEvent.setup();
    await renderAdmin();
    await generatePreview(user, { questions: [GENERATED_MCQ], dropped: 0 }, { onSave });

    const promptInput = screen.getByLabelText('Prompt for question 1');
    await user.clear(promptInput);
    await user.type(promptInput, 'Keep this edit.');
    await user.type(within(draftForm()).getByLabelText(/draft title/i), 'Draft title');
    await user.click(saveButton());

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent('Validation failed');
    expect(alert).toHaveTextContent('questions[0].prompt is required');
    expect(promptInput).toHaveValue('Keep this edit.');
    expect(saveButton()).toBeEnabled();

    await user.click(saveButton());

    expect(
      await screen.findByRole('status', { name: /draft saved \(unpublished\)/i })
    ).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('removes a preview question and excludes it from the saved batch', async () => {
    serveTestBank();
    const user = userEvent.setup();
    await renderAdmin();
    await generatePreview(user, {
      questions: [GENERATED_MCQ, GENERATED_DROPDOWN],
      dropped: 0,
    });

    expect(screen.getByRole('heading', { name: /question 1: core/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /question 2: reading/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove question 1' }));

    expect(screen.queryByRole('heading', { name: /question 1: core/i })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /question 1: reading/i })).toBeInTheDocument();
    expect(screen.getByText(/dropdown_cloze/i)).toBeInTheDocument();

    await user.type(within(draftForm()).getByLabelText(/draft title/i), 'Reading draft');
    await user.click(saveButton());

    expect(saveRequests()).toHaveLength(1);

    const payload = jsonBody(saveRequests()[0]);

    expect(payload.skillModules).toEqual(['reading']);
    expect(payload.isPublished).toBe(false);
    expect(payload.questions).toHaveLength(1);
    expect(payload.questions[0]).toMatchObject({
      skill: 'reading',
      part: 2,
      questionType: 'dropdown_cloze',
      prompt: GENERATED_DROPDOWN.prompt,
      contextPassage: GENERATED_DROPDOWN.contextPassage,
    });
    expect(payload.questions[0].dropdownSets).toEqual(GENERATED_DROPDOWN.dropdownSets);
  });

  it('rejects incomplete generation and save responses with readable errors', async () => {
    let generationCalls = 0;
    let saveCalls = 0;

    serveTestBank({
      onGenerate: () => {
        generationCalls += 1;

        return generationCalls === 1
          ? { status: 200, data: { questions: 'nope', dropped: 0 } }
          : { status: 200, data: { questions: [GENERATED_MCQ], dropped: 0 } };
      },
      onSave: () => {
        saveCalls += 1;

        return saveCalls === 1
          ? { status: 201, data: { ...SAVED_DRAFT, isPublished: true } }
          : { status: 201, data: SAVED_DRAFT };
      },
    });
    const user = userEvent.setup();
    await renderAdmin();
    await fillTopic(user);

    await user.click(generateButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The generated questions response was incomplete.'
    );

    await user.click(generateButton());
    await screen.findByRole('heading', { name: /question 1: core/i });
    await user.type(within(draftForm()).getByLabelText(/draft title/i), 'Draft title');
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The saved draft response was incomplete.'
    );
    expect(saveButton()).toBeEnabled();

    await user.click(saveButton());
    expect(
      await screen.findByRole('status', { name: /draft saved \(unpublished\)/i })
    ).toBeInTheDocument();
    expect(generationCalls).toBe(2);
    expect(saveCalls).toBe(2);
  });
});
