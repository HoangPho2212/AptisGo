const { validateTutorChatBody } = require('../validators/tutorChatValidator');
const { TutorQuestionNotFoundError, runTutorChat } = require('../services/tutorService');

const VALIDATION_FAILED = 'Validation failed';

/**
 * POST /api/ai/tutor/chat
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @param {import('express').NextFunction} next
 * @returns {Promise<void>}
 */
async function postTutorChat(request, response, next) {
  const validation = validateTutorChatBody(request.body);

  if (validation.errors.length > 0) {
    return response.status(400).json({ error: VALIDATION_FAILED, details: validation.errors });
  }

  try {
    const result = await runTutorChat({
      studentId: request.user.id,
      questionId: validation.value.questionId,
      messages: validation.value.messages,
    });

    return response.status(200).json(result);
  } catch (error) {
    if (error instanceof TutorQuestionNotFoundError) {
      return response.status(404).json({ error: error.message });
    }

    return next(error);
  }
}

module.exports = { postTutorChat };
