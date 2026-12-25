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
import { EXAM_TEST, STUDENT_SESSION, SUBMISSION_RESULT, renderAt } from './screen-fixtures.jsx';

function serveExamWithTutor({ onTutor, onPost } = {}) {
  installApiAdapter((config) => {
    if (config.method === 'get' && config.url === `/api/tests/${EXAM_TEST.id}`) {
      return { status: 200, data: EXAM_TEST };
    }

    if (config.method === 'post' && config.url === '/api/ai/tutor/chat') {
      return onTutor
        ? onTutor(config)
        : {
            status: 200,
            data: { reply: 'Look at the subject of the sentence.', source: 'ai', blocked: false },
          };
    }

    if (config.method === 'post' && config.url === '/api/submissions') {
      return onPost ? onPost(config) : { status: 201, data: SUBMISSION_RESULT };
    }

    return { status: 404, data: { error: 'Not found' } };
  });
}

function tutorRequests() {
  return getApiRequests().filter((config) => config.url === '/api/ai/tutor/chat');
}

function tutorPayload(request) {
  return JSON.parse(request.data);
}

async function renderExam() {
  renderAt(`/tests/${EXAM_TEST.id}`);
  await screen.findByText(EXAM_TEST.title);
}

function askButtons() {
  return screen.getAllByRole('button', { name: 'Ask AI tutor' });
}

function openTutor(index = 0) {
  return askButtons()[index];
}

function dialog() {
  return screen.getByRole('dialog', { name: /ask ai tutor/i });
}

function messageInput() {
  return within(dialog()).getByRole('textbox', { name: /message the ai tutor/i });
}

function sendButton() {
  return within(dialog()).getByRole('button', { name: /^(send|sending)/i });
}

async function sendMessage(user, text) {
  await user.type(messageInput(), text);
  await user.click(sendButton());
}

beforeEach(() => {
  sessionStorage.clear();
  saveSession(STUDENT_SESSION);
});

afterEach(() => {
  resetApiAdapter();
  sessionStorage.clear();
});

describe('Exam screen AI tutor chat drawer', () => {
  it('adds an Ask AI tutor button to every question and opens an accessible drawer', async () => {
    serveExamWithTutor();
    const user = userEvent.setup();

    await renderExam();

    expect(askButtons()).toHaveLength(EXAM_TEST.questions.length);
    const opener = openTutor(0);

    await user.click(opener);

    const chat = dialog();

    expect(within(chat).getByRole('heading', { name: /ask ai tutor/i })).toBeInTheDocument();
    expect(
      within(chat).getByText(
        /Question 1 · Choose the correct option: She ____ to work every day\./i
      )
    ).toBeInTheDocument();
    expect(
      within(chat).getByText(/ask a question about this question\. the tutor guides you/i)
    ).toBeInTheDocument();
    expect(messageInput()).toHaveFocus();
    expect(messageInput()).toHaveAttribute('maxlength', '1000');
    expect(within(chat).getByRole('button', { name: 'Close AI tutor' })).toBeInTheDocument();
    expect(sendButton()).toBeDisabled();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog', { name: /ask ai tutor/i })).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('sends a message with the student token, disables while pending, and renders the reply', async () => {
    let resolveTutor;
    let tutorCalls = 0;

    serveExamWithTutor({
      onTutor: () => {
        tutorCalls += 1;

        return new Promise((resolve) => {
          resolveTutor = resolve;
        });
      },
    });
    const user = userEvent.setup();

    await renderExam();
    await user.click(openTutor(0));
    await user.type(messageInput(), '  Why this form?  ');

    expect(sendButton()).toBeEnabled();

    await user.click(sendButton());

    expect(tutorCalls).toBe(1);
    expect(messageInput()).toBeDisabled();
    expect(sendButton()).toBeDisabled();
    expect(sendButton()).toHaveTextContent(/sending/i);
    expect(within(dialog()).getByText(/tutor is thinking/i)).toBeInTheDocument();
    expect(within(dialog()).getByText('Why this form?')).toBeInTheDocument();

    await act(async () => {
      resolveTutor({
        status: 200,
        data: { reply: 'Check the subject first.', source: 'ai', blocked: false },
      });
      await Promise.resolve();
    });

    expect(await within(dialog()).findByText('Check the subject first.')).toBeInTheDocument();
    expect(within(dialog()).getByText('AI tutor')).toBeInTheDocument();
    expect(messageInput()).toBeEnabled();
    expect(messageInput()).toHaveValue('');
    expect(within(dialog()).getByRole('button', { name: 'Send' })).toBeDisabled();

    const [request] = tutorRequests();

    expect(request.method).toBe('post');
    expect(request.url).toBe('/api/ai/tutor/chat');
    expect(getAuthorizationHeader(request)).toBe('Bearer signed.jwt.token');
    expect(tutorPayload(request)).toEqual({
      questionId: 'e1',
      messages: [{ role: 'user', content: 'Why this form?' }],
    });
  });

  it('carries the conversation on follow-up sends', async () => {
    let call = 0;

    serveExamWithTutor({
      onTutor: () => {
        call += 1;

        return {
          status: 200,
          data:
            call === 1
              ? { reply: 'Look at the subject.', source: 'ai', blocked: false }
              : { reply: 'Use the third-person singular rule.', source: 'ai', blocked: false },
        };
      },
    });
    const user = userEvent.setup();

    await renderExam();
    await user.click(openTutor(0));
    await sendMessage(user, 'Why this form?');

    expect(await within(dialog()).findByText('Look at the subject.')).toBeInTheDocument();

    await sendMessage(user, 'What is the rule?');

    expect(
      await within(dialog()).findByText('Use the third-person singular rule.')
    ).toBeInTheDocument();

    const requests = tutorRequests();

    expect(requests).toHaveLength(2);
    expect(tutorPayload(requests[0])).toEqual({
      questionId: 'e1',
      messages: [{ role: 'user', content: 'Why this form?' }],
    });
    expect(tutorPayload(requests[1])).toEqual({
      questionId: 'e1',
      messages: [
        { role: 'user', content: 'Why this form?' },
        { role: 'assistant', content: 'Look at the subject.' },
        { role: 'user', content: 'What is the rule?' },
      ],
    });
  });

  it('renders fallback hints with blocked and unavailable notices', async () => {
    let call = 0;

    serveExamWithTutor({
      onTutor: () => {
        call += 1;

        return {
          status: 200,
          data:
            call === 1
              ? {
                  reply: 'Saved explanation for blocked reply.',
                  source: 'fallback',
                  blocked: true,
                }
              : {
                  reply: 'Saved explanation for offline AI.',
                  source: 'fallback',
                  blocked: false,
                },
        };
      },
    });
    const user = userEvent.setup();

    await renderExam();
    await user.click(openTutor(0));
    await sendMessage(user, 'Tell me the answer.');

    expect(
      await within(dialog()).findByText('Saved explanation for blocked reply.')
    ).toBeInTheDocument();
    expect(within(dialog()).getByText('Fallback hint')).toBeInTheDocument();
    expect(
      within(dialog()).getByText(
        /the AI reply was blocked by the answer guard\. showing the saved explanation instead\./i
      )
    ).toBeInTheDocument();

    await sendMessage(user, 'Are you there?');

    expect(
      await within(dialog()).findByText('Saved explanation for offline AI.')
    ).toBeInTheDocument();
    expect(
      within(dialog()).getByText(
        /the AI tutor is unavailable right now\. showing the saved explanation instead\./i
      )
    ).toBeInTheDocument();
  });

  it('shows API errors and retries without duplicating the user turn', async () => {
    let call = 0;

    serveExamWithTutor({
      onTutor: () => {
        call += 1;

        return call === 1
          ? { status: 500, data: { error: 'Tutor is offline' } }
          : { status: 200, data: { reply: 'Recovered guidance.', source: 'ai', blocked: false } };
      },
    });
    const user = userEvent.setup();

    await renderExam();
    await user.click(openTutor(0));
    await sendMessage(user, 'Original question.');

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('Tutor is offline');
    expect(messageInput()).toBeEnabled();
    expect(within(dialog()).getByText('Original question.')).toBeInTheDocument();

    await user.click(within(dialog()).getByRole('button', { name: 'Try again' }));

    expect(await within(dialog()).findByText('Recovered guidance.')).toBeInTheDocument();
    expect(within(dialog()).queryByRole('alert')).not.toBeInTheDocument();

    const requests = tutorRequests();

    expect(requests).toHaveLength(2);
    expect(tutorPayload(requests[1])).toEqual({
      questionId: 'e1',
      messages: [{ role: 'user', content: 'Original question.' }],
    });

    const conversation = within(dialog());

    expect(conversation.getAllByText('Original question.')).toHaveLength(1);
  });

  it('keeps separate per-question histories while the exam screen stays open', async () => {
    let call = 0;

    serveExamWithTutor({
      onTutor: () => {
        call += 1;

        return {
          status: 200,
          data: { reply: `Reply ${call}`, source: 'ai', blocked: false },
        };
      },
    });
    const user = userEvent.setup();

    await renderExam();
    await user.click(openTutor(0));
    await sendMessage(user, 'Question one chat.');
    expect(await within(dialog()).findByText('Reply 1')).toBeInTheDocument();

    await user.click(within(dialog()).getByRole('button', { name: 'Close AI tutor' }));

    await user.click(openTutor(1));

    expect(within(dialog()).queryByText('Question one chat.')).not.toBeInTheDocument();
    expect(
      within(dialog()).getByText(/ask a question about this question\. the tutor guides you/i)
    ).toBeInTheDocument();

    await user.click(within(dialog()).getByRole('button', { name: 'Close AI tutor' }));
    await user.click(openTutor(0));

    expect(within(dialog()).getByText('Question one chat.')).toBeInTheDocument();
    expect(within(dialog()).getByText('Reply 1')).toBeInTheDocument();
  });

  it('disables Ask AI tutor buttons once the exam is no longer ready', async () => {
    serveExamWithTutor();
    const user = userEvent.setup();

    await renderExam();
    await user.click(screen.getByRole('button', { name: /review and submit/i }));

    const confirm = within(screen.getByRole('dialog', { name: /submit exam\?/i }));

    await user.click(confirm.getByRole('button', { name: 'Submit exam' }));

    expect(
      await screen.findByRole('heading', { name: /submission received/i })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask AI tutor' })).not.toBeInTheDocument();
  });
});
