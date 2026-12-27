const { AiProviderError } = require('../services/aiProvider');
const { generateQuestions } = require('../services/questionGeneratorService');
const { validateQuestionGeneratorBody } = require('../validators/questionGeneratorValidator');

const VALIDATION_FAILED = 'Validation failed';
const AI_UNAVAILABLE = 'AI provider is unavailable';

/**
 * POST /api/ai/questions
 *
 * Admin-only generation preview. The request is validated before any provider
 * call; invalid candidates are dropped/retried inside the service and nothing
 * is persisted.
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @param {import('express').NextFunction} next
 * @returns {Promise<void>}
 */
async function postGenerateQuestions(request, response, next) {
  const validation = validateQuestionGeneratorBody(request.body);

  if (validation.errors.length > 0) {
    return response.status(400).json({ error: VALIDATION_FAILED, details: validation.errors });
  }

  try {
    const result = await generateQuestions(validation.value);

    return response.status(200).json(result);
  } catch (error) {
    if (error instanceof AiProviderError) {
      return response.status(503).json({
        error: AI_UNAVAILABLE,
        details: [error.message],
      });
    }

    return next(error);
  }
}

module.exports = { AI_UNAVAILABLE, postGenerateQuestions };
