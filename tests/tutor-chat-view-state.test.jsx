import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_TUTOR_ERROR,
  EMPTY_TUTOR_MESSAGE,
  INVALID_TUTOR_REPLY,
  MAX_TUTOR_MESSAGES,
  MAX_TUTOR_MESSAGE_CHARS,
  TUTOR_CHAT_STATUS,
  TUTOR_MESSAGE_TOO_LONG,
  buildTutorRequestMessages,
  closeTutorChat,
  conversationFor,
  createTutorChatViewState,
  isTutorReplyPayload,
  isTutorSendDisabled,
  openTutorChat,
  validateTutorMessage,
  withTutorDraft,
  withTutorError,
  withTutorReply,
  withTutorRetrySending,
  withTutorSending,
} from '../client/src/tutor/tutorChatViewState.js';

const require = createRequire(import.meta.url);
const {
  MAX_TUTOR_MESSAGES: SERVER_MAX_MESSAGES,
  MAX_TUTOR_MESSAGE_CHARS: SERVER_MAX_CHARS,
} = require('../server/src/validators/tutorChatValidator.js');

const QUESTION_ONE = 'e1';
const QUESTION_TWO = 'e2';

function openState(questionId = QUESTION_ONE) {
  return openTutorChat(createTutorChatViewState(), questionId);
}

describe('Tutor chat ViewState Contracts', () => {
  it('pins the message caps to the server validator', () => {
    expect(MAX_TUTOR_MESSAGES).toBe(10);
    expect(MAX_TUTOR_MESSAGE_CHARS).toBe(1000);
    expect(MAX_TUTOR_MESSAGES).toBe(SERVER_MAX_MESSAGES);
    expect(MAX_TUTOR_MESSAGE_CHARS).toBe(SERVER_MAX_CHARS);
  });

  it('creates a closed empty ViewState', () => {
    expect(createTutorChatViewState()).toEqual({
      openQuestionId: null,
      conversations: {},
    });
  });

  it('opens per-question conversations and preserves them across close/reopen', () => {
    const initial = createTutorChatViewState();
    const opened = openTutorChat(initial, QUESTION_ONE);

    expect(opened.openQuestionId).toBe(QUESTION_ONE);
    expect(conversationFor(opened, QUESTION_ONE)).toEqual({
      messages: [],
      draft: '',
      status: TUTOR_CHAT_STATUS.IDLE,
      error: null,
    });
    expect(conversationFor(opened, QUESTION_TWO)).toBeNull();
    expect(initial.conversations).toEqual({});

    const updated = withTutorDraft(opened, QUESTION_ONE, 'Why?');
    const closed = closeTutorChat(updated);

    expect(closed.openQuestionId).toBeNull();
    expect(conversationFor(closed, QUESTION_ONE).draft).toBe('Why?');

    const reopened = openTutorChat(closed, QUESTION_ONE);

    expect(reopened.openQuestionId).toBe(QUESTION_ONE);
    expect(conversationFor(reopened, QUESTION_ONE).draft).toBe('Why?');
  });

  it('keeps conversations for different questions isolated', () => {
    let viewState = openTutorChat(openState(), QUESTION_TWO);

    viewState = withTutorDraft(viewState, QUESTION_TWO, 'Question two draft');

    expect(conversationFor(viewState, QUESTION_ONE).draft).toBe('');
    expect(conversationFor(viewState, QUESTION_TWO).draft).toBe('Question two draft');
    expect(openTutorChat(viewState, '').openQuestionId).toBe(QUESTION_TWO);
    expect(conversationFor(viewState, 'ghost')).toBeNull();
  });
});

describe('Tutor chat draft validation and request windowing', () => {
  it('validates trimmed messages and exact length boundaries', () => {
    expect(validateTutorMessage('  Why this form?  ')).toEqual({
      value: 'Why this form?',
      error: null,
    });
    expect(validateTutorMessage('   ')).toEqual({
      value: null,
      error: EMPTY_TUTOR_MESSAGE,
    });
    expect(validateTutorMessage(null)).toEqual({
      value: null,
      error: EMPTY_TUTOR_MESSAGE,
    });
    expect(validateTutorMessage('')).toEqual({
      value: null,
      error: EMPTY_TUTOR_MESSAGE,
    });

    const atLimit = 'x'.repeat(MAX_TUTOR_MESSAGE_CHARS);

    expect(validateTutorMessage(atLimit)).toEqual({ value: atLimit, error: null });
    expect(validateTutorMessage(`${atLimit}y`)).toEqual({
      value: null,
      error: TUTOR_MESSAGE_TOO_LONG,
    });
    expect(validateTutorMessage(` ${atLimit}`)).toEqual({
      value: null,
      error: TUTOR_MESSAGE_TOO_LONG,
    });
  });

  it('builds follow-up request messages with only role and content', () => {
    const conversation = {
      messages: [
        { role: 'user', content: 'First question.' },
        {
          role: 'assistant',
          content: 'First guidance.',
          source: 'fallback',
          blocked: true,
        },
      ],
      draft: '',
      status: TUTOR_CHAT_STATUS.IDLE,
      error: null,
    };

    const messages = buildTutorRequestMessages(conversation, '  Follow-up.  ');

    expect(messages).toEqual([
      { role: 'user', content: 'First question.' },
      { role: 'assistant', content: 'First guidance.' },
      { role: 'user', content: 'Follow-up.' },
    ]);
    expect('source' in messages[1]).toBe(false);
    expect('blocked' in messages[1]).toBe(false);
    expect(conversation.messages).toHaveLength(2);
  });

  it('windows long conversations to the last 10 messages including the new turn', () => {
    const history = Array.from({ length: 12 }, (_value, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `Message ${index + 1}`,
    }));
    const conversation = {
      messages: history,
      draft: '',
      status: TUTOR_CHAT_STATUS.IDLE,
      error: null,
    };

    const messages = buildTutorRequestMessages(conversation, 'New question.');

    expect(messages).toHaveLength(MAX_TUTOR_MESSAGES);
    expect(messages[0]).toEqual({ role: 'assistant', content: 'Message 4' });
    expect(messages[8]).toEqual({ role: 'assistant', content: 'Message 12' });
    expect(messages[9]).toEqual({ role: 'user', content: 'New question.' });

    const retryMessages = buildTutorRequestMessages(conversation, null);

    expect(retryMessages).toHaveLength(MAX_TUTOR_MESSAGES);
    expect(retryMessages[0]).toEqual({ role: 'user', content: 'Message 3' });
    expect(retryMessages[9]).toEqual({ role: 'assistant', content: 'Message 12' });

    expect(buildTutorRequestMessages(null, 'Solo.')).toEqual([{ role: 'user', content: 'Solo.' }]);
  });
});

describe('Tutor chat send, reply, error, and retry transitions', () => {
  it('appends the optimistic user turn, clears draft, and marks sending', () => {
    const opened = withTutorDraft(openState(), QUESTION_ONE, 'Why this form?');
    const sending = withTutorSending(opened, QUESTION_ONE, '  Why this form?  ');

    expect(conversationFor(opened, QUESTION_ONE).messages).toEqual([]);
    expect(conversationFor(sending, QUESTION_ONE)).toEqual({
      messages: [{ role: 'user', content: 'Why this form?' }],
      draft: '',
      status: TUTOR_CHAT_STATUS.SENDING,
      error: null,
    });
  });

  it('ignores sending for unknown questions or empty content', () => {
    const opened = openState();

    expect(withTutorSending(opened, 'ghost', 'Hello.')).toBe(opened);
    expect(withTutorSending(opened, QUESTION_ONE, '   ')).toBe(opened);
  });

  it('appends assistant replies with source metadata and returns to idle', () => {
    const sending = withTutorSending(openState(), QUESTION_ONE, 'Why?');
    const replied = withTutorReply(sending, QUESTION_ONE, {
      reply: 'Look at the subject.',
      source: 'ai',
      blocked: false,
    });

    expect(isTutorReplyPayload({ reply: 'OK', source: 'ai', blocked: false })).toBe(true);
    expect(isTutorReplyPayload({ reply: 'OK', source: 'fallback', blocked: true })).toBe(true);

    for (const invalid of [
      null,
      {},
      { reply: '', source: 'ai', blocked: false },
      { reply: 'OK', source: 'model', blocked: false },
      { reply: 'OK', source: 'ai', blocked: 'no' },
    ]) {
      expect(isTutorReplyPayload(invalid), JSON.stringify(invalid)).toBe(false);
    }

    expect(conversationFor(replied, QUESTION_ONE)).toEqual({
      messages: [
        { role: 'user', content: 'Why?' },
        { role: 'assistant', content: 'Look at the subject.', source: 'ai', blocked: false },
      ],
      draft: '',
      status: TUTOR_CHAT_STATUS.IDLE,
      error: null,
    });
  });

  it('keeps fallback metadata for rendering while hiding it from request history', () => {
    const sending = withTutorSending(openState(), QUESTION_ONE, 'Why?');
    const fallback = withTutorReply(sending, QUESTION_ONE, {
      reply: 'Saved explanation.',
      source: 'fallback',
      blocked: true,
    });
    const assistantMessage = conversationFor(fallback, QUESTION_ONE).messages[1];

    expect(assistantMessage).toEqual({
      role: 'assistant',
      content: 'Saved explanation.',
      source: 'fallback',
      blocked: true,
    });

    const request = buildTutorRequestMessages(conversationFor(fallback, QUESTION_ONE), 'Next?');

    expect(request[1]).toEqual({ role: 'assistant', content: 'Saved explanation.' });
  });

  it('turns malformed reply payloads into an error state while keeping the user turn', () => {
    const sending = withTutorSending(openState(), QUESTION_ONE, 'Why?');
    const failed = withTutorReply(sending, QUESTION_ONE, { reply: 'No source' });

    expect(conversationFor(failed, QUESTION_ONE)).toMatchObject({
      status: TUTOR_CHAT_STATUS.ERROR,
      error: { message: INVALID_TUTOR_REPLY, details: [] },
      messages: [{ role: 'user', content: 'Why?' }],
    });
  });

  it('keeps messages on errors, normalizes errors, and retries without a duplicate turn', () => {
    const sending = withTutorSending(openState(), QUESTION_ONE, 'Why?');
    const failed = withTutorError(sending, QUESTION_ONE, {
      message: 'Tutor unavailable',
      details: ['later', 42],
    });

    expect(conversationFor(failed, QUESTION_ONE)).toEqual({
      messages: [{ role: 'user', content: 'Why?' }],
      draft: '',
      status: TUTOR_CHAT_STATUS.ERROR,
      error: { message: 'Tutor unavailable', details: ['later'] },
    });

    const fallbackError = withTutorError(sending, QUESTION_ONE, {});

    expect(fallbackError.conversations[QUESTION_ONE].error).toEqual({
      message: DEFAULT_TUTOR_ERROR,
      details: [],
    });

    const retrying = withTutorRetrySending(failed, QUESTION_ONE);

    expect(conversationFor(retrying, QUESTION_ONE)).toEqual({
      messages: [{ role: 'user', content: 'Why?' }],
      draft: '',
      status: TUTOR_CHAT_STATUS.SENDING,
      error: null,
    });
    expect(withTutorRetrySending(openState(), QUESTION_ONE)).toBeInstanceOf(Object);
    expect(withTutorRetrySending(openState(), QUESTION_ONE).openQuestionId).toBe(QUESTION_ONE);
    expect(
      withTutorRetrySending(openState(), QUESTION_ONE).conversations[QUESTION_ONE].status
    ).toBe(TUTOR_CHAT_STATUS.IDLE);
  });

  it('does not retry when the last turn is an assistant reply or status is not error', () => {
    const replied = withTutorReply(
      withTutorSending(openState(), QUESTION_ONE, 'Why?'),
      QUESTION_ONE,
      {
        reply: 'Guidance.',
        source: 'ai',
        blocked: false,
      }
    );

    expect(withTutorRetrySending(replied, QUESTION_ONE)).toBe(replied);

    const errorWithAssistantLast = withTutorError(
      withTutorReply(withTutorSending(openState(), QUESTION_ONE, 'Why?'), QUESTION_ONE, {
        reply: 'Guidance.',
        source: 'ai',
        blocked: false,
      }),
      QUESTION_ONE,
      { message: 'Network error' }
    );

    expect(withTutorRetrySending(errorWithAssistantLast, QUESTION_ONE)).toBe(
      errorWithAssistantLast
    );
  });

  it('disables Send while blank, over-limit, sending, or closed', () => {
    const opened = openState();

    expect(isTutorSendDisabled(opened, QUESTION_ONE)).toBe(true);
    expect(isTutorSendDisabled(closeTutorChat(opened), QUESTION_ONE)).toBe(true);
    expect(isTutorSendDisabled(openState(), QUESTION_TWO)).toBe(true);

    const withDraft = withTutorDraft(opened, QUESTION_ONE, 'Why this form?');

    expect(isTutorSendDisabled(withDraft, QUESTION_ONE)).toBe(false);
    expect(
      isTutorSendDisabled(
        withTutorDraft(opened, QUESTION_ONE, 'x'.repeat(MAX_TUTOR_MESSAGE_CHARS + 1)),
        QUESTION_ONE
      )
    ).toBe(true);
    expect(
      isTutorSendDisabled(withTutorSending(withDraft, QUESTION_ONE, 'Why this form?'), QUESTION_ONE)
    ).toBe(true);

    const errorState = withTutorError(withDraft, QUESTION_ONE, { message: 'Offline' });

    expect(isTutorSendDisabled(errorState, QUESTION_ONE)).toBe(false);
  });
});
