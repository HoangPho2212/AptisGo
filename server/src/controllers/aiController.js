const { checkAiHealth } = require('../services/aiProvider');

/**
 * GET /api/ai/health
 *
 * Public health probe; an enabled provider receives one minimal real chat
 * request. Provider failures are represented in `reachable` instead of an
 * error body.
 *
 * @param {import('express').Request} _request
 * @param {import('express').Response} response
 * @param {import('express').NextFunction} next
 * @returns {Promise<void>}
 */
async function getAiHealth(_request, response, next) {
  try {
    const health = await checkAiHealth();

    return response.status(200).json(health);
  } catch (error) {
    return next(error);
  }
}

module.exports = { getAiHealth };
