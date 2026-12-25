export const TUTOR_CHAT_STATUS = Object.freeze({
  IDLE: 'idle',
  SENDING: 'sending',
  ERROR: 'error',
});

export const MAX_TUTOR_MESSAGES = 10;
export const MAX_TUTOR_MESSAGE_CHARS = 1000;

export const EMPTY_TUTOR_MESSAGE = 'Enter a question for the tutor.';
export const TUTOR_MESSAGE_TOO_LONG = 'Message must be at most 1000 characters.';
export const DEFAULT_TUTOR_ERROR = 'Something went wrong. Please try again.';
export const INVALID_TUTOR_REPLY = 'The tutor response was incomplete.';
export const EMPTY_TUTOR_HISTORY_MESSAGE =
  'Ask a question about this question. The tutor guides you without giving the answer.';

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @returns {{
 *   messages: Array<object>,
 *   draft: string,
 *   status: 'idle',
 *   error: null
 * }}
 */
function createConversation() {
  return {
    messages: [],
    draft: '',
    status: TUTOR_CHAT_STATUS.IDLE,
    error: null,
  };
}

/**
 * @typedef {object} TutorChatViewState
 * @property {string|null} openQuestionId
 * @property {Record<string, {
 *   messages: Array<{
 *     role: 'user' | 'assistant',
 *     content: string,
 *     source?: 'ai' | 'fallback',
 *     blocked?: boolean
 *   }>,
 *   draft: string,
 *   status: 'idle' | 'sending' | 'error',
 *   error: { message: string, details: string[] } | null
 * }>} conversations
 */

/**
 * @returns {TutorChatViewState}
 */
export function createTutorChatViewState() {
  return {
    openQuestionId: null,
    conversations: {},
  };
}

/**
 * @param {TutorChatViewState} viewState
 * @param {string} questionId
 * @returns {TutorChatViewState}
 */
export function openTutorChat(viewState, questionId) {
  if (typeof questionId !== 'string' || questionId.length === 0) {
    return viewState;
  }

  const conversations = { ...viewState.conversations };

  if (!isPlainObject(conversations[questionId])) {
    conversations[questionId] = createConversation();
  }

  return {
    ...viewState,
    openQuestionId: questionId,
    conversations,
  };
}

/**
 * @param {TutorChatViewState} viewState
 * @returns {TutorChatViewState}
 */
export function closeTutorChat(viewState) {
  if (viewState.openQuestionId === null) {
    return viewState;
  }

  return {
    ...viewState,
    openQuestionId: null,
  };
}

/**
 * @param {TutorChatViewState} viewState
 * @param {string} questionId
 * @returns {object | null}
 */
export function conversationFor(viewState, questionId) {
  return isPlainObject(viewState?.conversations?.[questionId])
    ? viewState.conversations[questionId]
    : null;
}

/**
 * @param {TutorChatViewState} viewState
 * @param {string} questionId
 * @param {string} value
 * @returns {TutorChatViewState}
 */
export function withTutorDraft(viewState, questionId, value) {
  if (typeof questionId !== 'string' || questionId.length === 0) {
    return viewState;
  }

  const conversation = conversationFor(viewState, questionId) ?? createConversation();
  const draft = typeof value === 'string' ? value : '';

  return {
    ...viewState,
    conversations: {
      ...viewState.conversations,
      [questionId]: {
        ...conversation,
        draft,
      },
    },
  };
}

/**
 * @param {unknown} value
 * @returns {{ value: string | null, error: string | null }}
 */
export function validateTutorMessage(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return { value: null, error: EMPTY_TUTOR_MESSAGE };
  }

  if (value.length > MAX_TUTOR_MESSAGE_CHARS) {
    return { value: null, error: TUTOR_MESSAGE_TOO_LONG };
  }

  return { value: value.trim(), error: null };
}

/**
 * Build the `{ role, content }` request history, carrying prior turns plus the
 * new content (when supplied) and keeping only the last 10 messages.
 *
 * @param {object | null | undefined} conversation
 * @param {string | null} [content]
 * @returns {Array<{ role: 'user' | 'assistant', content: string }>}
 */
export function buildTutorRequestMessages(conversation, content = null) {
  const priorMessages = Array.isArray(conversation?.messages)
    ? conversation.messages.map((message) => ({
        role: message.role,
        content: message.content,
      }))
    : [];

  if (typeof content === 'string' && content.trim() !== '') {
    priorMessages.push({ role: 'user', content: content.trim() });
  }

  return priorMessages.slice(-MAX_TUTOR_MESSAGES);
}

/**
 * @param {TutorChatViewState} viewState
 * @param {string} questionId
 * @param {string} content
 * @returns {TutorChatViewState}
 */
export function withTutorSending(viewState, questionId, content) {
  const conversation = conversationFor(viewState, questionId);
  const validation = validateTutorMessage(content);

  if (!conversation || !validation.value) {
    return viewState;
  }

  return {
    ...viewState,
    conversations: {
      ...viewState.conversations,
      [questionId]: {
        ...conversation,
        messages: [...conversation.messages, { role: 'user', content: validation.value }],
        draft: '',
        status: TUTOR_CHAT_STATUS.SENDING,
        error: null,
      },
    },
  };
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isTutorReplyPayload(value) {
  return (
    isPlainObject(value) &&
    typeof value.reply === 'string' &&
    value.reply.trim() !== '' &&
    (value.source === 'ai' || value.source === 'fallback') &&
    typeof value.blocked === 'boolean'
  );
}

/**
 * @param {{ message?: string, details?: string[] }} [error]
 * @returns {{ message: string, details: string[] }}
 */
function normalizeError(error = {}) {
  return {
    message:
      typeof error.message === 'string' && error.message.length > 0
        ? error.message
        : DEFAULT_TUTOR_ERROR,
    details: Array.isArray(error.details)
      ? error.details.filter((item) => typeof item === 'string')
      : [],
  };
}

/**
 * @param {TutorChatViewState} viewState
 * @param {string} questionId
 * @param {{ message?: string, details?: string[] }} [error]
 * @returns {TutorChatViewState}
 */
export function withTutorError(viewState, questionId, error = {}) {
  const conversation = conversationFor(viewState, questionId);

  if (!conversation) {
    return viewState;
  }

  return {
    ...viewState,
    conversations: {
      ...viewState.conversations,
      [questionId]: {
        ...conversation,
        status: TUTOR_CHAT_STATUS.ERROR,
        error: normalizeError(error),
      },
    },
  };
}

/**
 * @param {TutorChatViewState} viewState
 * @param {string} questionId
 * @param {unknown} result
 * @returns {TutorChatViewState}
 */
export function withTutorReply(viewState, questionId, result) {
  const conversation = conversationFor(viewState, questionId);

  if (!conversation) {
    return viewState;
  }

  if (!isTutorReplyPayload(result)) {
    return withTutorError(viewState, questionId, { message: INVALID_TUTOR_REPLY });
  }

  return {
    ...viewState,
    conversations: {
      ...viewState.conversations,
      [questionId]: {
        ...conversation,
        messages: [
          ...conversation.messages,
          {
            role: 'assistant',
            content: result.reply,
            source: result.source,
            blocked: result.blocked,
          },
        ],
        draft: '',
        status: TUTOR_CHAT_STATUS.IDLE,
        error: null,
      },
    },
  };
}

/**
 * @param {TutorChatViewState} viewState
 * @param {string} questionId
 * @returns {TutorChatViewState}
 */
export function withTutorRetrySending(viewState, questionId) {
  const conversation = conversationFor(viewState, questionId);

  if (
    !conversation ||
    conversation.status !== TUTOR_CHAT_STATUS.ERROR ||
    conversation.messages.length === 0 ||
    conversation.messages[conversation.messages.length - 1].role !== 'user'
  ) {
    return viewState;
  }

  return {
    ...viewState,
    conversations: {
      ...viewState.conversations,
      [questionId]: {
        ...conversation,
        status: TUTOR_CHAT_STATUS.SENDING,
        error: null,
      },
    },
  };
}

/**
 * @param {TutorChatViewState} viewState
 * @param {string} questionId
 * @returns {boolean}
 */
export function isTutorSendDisabled(viewState, questionId) {
  if (viewState.openQuestionId !== questionId) {
    return true;
  }

  const conversation = conversationFor(viewState, questionId);

  if (!conversation || conversation.status === TUTOR_CHAT_STATUS.SENDING) {
    return true;
  }

  return validateTutorMessage(conversation.draft).value === null;
}
