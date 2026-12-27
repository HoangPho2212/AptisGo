const { QUESTION_SKILLS, QUESTION_TYPES, QUESTION_PARTS } = require('../models/Test');

const MAX_GENERATED_QUESTIONS = 10;
const MAX_GENERATOR_TOPIC_LENGTH = 200;
const GENERATOR_CEFR_LEVELS = Object.freeze(['A1', 'A2', 'B1', 'B2', 'C1']);

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate `POST /api/ai/questions`.
 *
 * @param {unknown} body
 * @returns {{
 *   value: {
 *     skill: 'core' | 'listening' | 'reading' | 'writing' | 'speaking',
 *     part: 1 | 2 | 3 | 4,
 *     questionType: string,
 *     cefr: 'A1' | 'A2' | 'B1' | 'B2' | 'C1',
 *     topic: string,
 *     count: number
 *   } | null,
 *   errors: string[]
 * }}
 */
function validateQuestionGeneratorBody(body) {
  if (!isPlainObject(body)) {
    return { value: null, errors: ['request body must be a JSON object'] };
  }

  const errors = [];

  if (!QUESTION_SKILLS.includes(body.skill)) {
    errors.push(`skill must be one of: ${QUESTION_SKILLS.join(', ')}`);
  }

  if (!QUESTION_PARTS.includes(body.part)) {
    errors.push(`part must be one of: ${QUESTION_PARTS.join(', ')}`);
  }

  if (!QUESTION_TYPES.includes(body.questionType)) {
    errors.push(`questionType must be one of: ${QUESTION_TYPES.join(', ')}`);
  }

  if (!GENERATOR_CEFR_LEVELS.includes(body.cefr)) {
    errors.push(`cefr must be one of: ${GENERATOR_CEFR_LEVELS.join(', ')}`);
  }

  let topic = null;

  if (typeof body.topic !== 'string' || body.topic.trim() === '') {
    errors.push('topic must be a non-empty string');
  } else {
    const trimmed = body.topic.trim();

    if (trimmed.length > MAX_GENERATOR_TOPIC_LENGTH) {
      errors.push(`topic must be at most ${MAX_GENERATOR_TOPIC_LENGTH} characters`);
    } else {
      topic = trimmed;
    }
  }

  const count = body.count;

  if (!Number.isInteger(count) || count < 1 || count > MAX_GENERATED_QUESTIONS) {
    errors.push(`count must be an integer between 1 and ${MAX_GENERATED_QUESTIONS}`);
  }

  if (errors.length > 0) {
    return { value: null, errors };
  }

  return {
    value: {
      skill: body.skill,
      part: body.part,
      questionType: body.questionType,
      cefr: body.cefr,
      topic,
      count,
    },
    errors: [],
  };
}

module.exports = {
  GENERATOR_CEFR_LEVELS,
  MAX_GENERATED_QUESTIONS,
  MAX_GENERATOR_TOPIC_LENGTH,
  validateQuestionGeneratorBody,
};
