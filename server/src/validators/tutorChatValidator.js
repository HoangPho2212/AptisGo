const { isObjectId } = require('./objectIdValidator');

const MAX_TUTOR_MESSAGES = 10;
const MAX_TUTOR_MESSAGE_CHARS = 1000;
const TUTOR_CHAT_ROLES = Object.freeze(['user', 'assistant']);

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate `POST /api/ai/tutor/chat`.
 *
 * @param {unknown} body
 * @returns {{
 *   value: {
 *     questionId: string,
 *     messages: Array<{ role: 'user' | 'assistant', content: string }>
 *   } | null,
 *   errors: string[]
 * }}
 */
function validateTutorChatBody(body) {
  if (!isPlainObject(body)) {
    return { value: null, errors: ['request body must be a JSON object'] };
  }

  const errors = [];
  const questionId = body.questionId;

  if (!isObjectId(questionId)) {
    errors.push('questionId must be a 24-character hexadecimal id');
  }

  const messages = [];
  const rawMessages = body.messages;

  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    errors.push('messages must be a non-empty array');
  } else if (rawMessages.length > MAX_TUTOR_MESSAGES) {
    errors.push(`messages must contain at most ${MAX_TUTOR_MESSAGES} messages`);
  } else {
    rawMessages.forEach((message, index) => {
      const label = `messages[${index}]`;

      if (!isPlainObject(message)) {
        errors.push(`${label} must be a JSON object`);
        return;
      }

      if (!TUTOR_CHAT_ROLES.includes(message.role)) {
        errors.push(`${label}.role must be one of: ${TUTOR_CHAT_ROLES.join(', ')}`);
      }

      if (typeof message.content !== 'string' || message.content.trim() === '') {
        errors.push(`${label}.content must be a non-empty string`);
      } else if (message.content.length > MAX_TUTOR_MESSAGE_CHARS) {
        errors.push(`${label}.content must be at most ${MAX_TUTOR_MESSAGE_CHARS} characters`);
      } else {
        messages.push({ role: message.role, content: message.content.trim() });
      }
    });
  }

  if (errors.length > 0) {
    return { value: null, errors };
  }

  return { value: { questionId, messages }, errors: [] };
}

module.exports = {
  MAX_TUTOR_MESSAGES,
  MAX_TUTOR_MESSAGE_CHARS,
  TUTOR_CHAT_ROLES,
  validateTutorChatBody,
};
