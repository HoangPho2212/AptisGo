const {
  calculateCefrProfile,
  calculatePartialCefrProfile,
} = require('../../../contracts/JayContract');
const User = require('../models/User');

const DIAGNOSTIC_SKILLS = Object.freeze(['core', 'reading', 'listening', 'writing', 'speaking']);
const PLACEMENT_AUTO_SKILLS = Object.freeze(['reading', 'listening']);
const PLACEMENT_ASSESSABLE_SKILLS = Object.freeze(['reading', 'listening', 'writing']);
const PLACEMENT_UNASSESSED_SKILLS = Object.freeze(['writing', 'speaking']);
const MIN_SCORE = 0;
const MAX_SCORE = 50;

class DiagnosticEvaluationError extends Error {
  /**
   * @param {string} message
   * @param {number} [statusCode]
   */
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'DiagnosticEvaluationError';
    this.statusCode = statusCode;
  }
}

/**
 * Validate a complete diagnostic score set. All five skills are required so a
 * missing skill cannot silently become zero and force an A1 result.
 *
 * @param {unknown} scores
 * @returns {{ core: number, reading: number, listening: number, writing: number, speaking: number }}
 * @throws {DiagnosticEvaluationError}
 */
function validateDiagnosticScores(scores) {
  if (scores === null || typeof scores !== 'object' || Array.isArray(scores)) {
    throw new DiagnosticEvaluationError('scores must be an object');
  }

  const validated = {};

  for (const skill of DIAGNOSTIC_SKILLS) {
    const value = scores[skill];

    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new DiagnosticEvaluationError(`scores.${skill} must be a finite number`);
    }

    if (value < MIN_SCORE || value > MAX_SCORE) {
      throw new DiagnosticEvaluationError(
        `scores.${skill} must be between ${MIN_SCORE} and ${MAX_SCORE}`
      );
    }

    validated[skill] = value;
  }

  return validated;
}

/**
 * Map validated raw scores to the official CEFR profile.
 *
 * @param {unknown} scores
 * @returns {{
 *   scaledTotal: number,
 *   coreScore: number,
 *   skillScores: { reading: number, listening: number, writing: number, speaking: number },
 *   skillCefr: { reading: string, listening: string, writing: string, speaking: string },
 *   borderlineElevated: boolean,
 *   finalCefr: 'A1' | 'A2' | 'B1' | 'B2' | 'C1'
 * }}
 */
function evaluateDiagnosticScores(scores) {
  return calculateCefrProfile(validateDiagnosticScores(scores));
}

/**
 * Evaluate a diagnostic and persist the resulting CEFR baseline.
 *
 * @param {string | import('mongoose').Types.ObjectId} userId
 * @param {unknown} scores
 * @returns {Promise<{ user: object, evaluation: object }>}
 */
async function evaluateDiagnosticForUser(userId, scores) {
  const evaluation = evaluateDiagnosticScores(scores);

  const user = await User.findByIdAndUpdate(
    userId,
    { $set: { currentLevel: evaluation.finalCefr } },
    { returnDocument: 'after', runValidators: true }
  );

  if (!user) {
    throw new DiagnosticEvaluationError('User not found', 404);
  }

  return {
    user: user.toJSON(),
    evaluation,
  };
}

/**
 * Validate the scores placement can produce. Reading and Listening are required
 * inputs even when one of them is not assessed, matching the submission
 * summary shape. Writing is optional and validated when supplied (for example,
 * when Gemini provides an instant provisional Writing score).
 *
 * @param {unknown} scores
 * @returns {{ core: number, reading: number, listening: number, writing?: number }}
 * @throws {DiagnosticEvaluationError}
 */
function validatePlacementScores(scores) {
  if (scores === null || typeof scores !== 'object' || Array.isArray(scores)) {
    throw new DiagnosticEvaluationError('scores must be an object');
  }

  const validated = {};

  for (const skill of ['core', ...PLACEMENT_AUTO_SKILLS]) {
    const value = scores[skill];

    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new DiagnosticEvaluationError(`scores.${skill} must be a finite number`);
    }

    if (value < MIN_SCORE || value > MAX_SCORE) {
      throw new DiagnosticEvaluationError(
        `scores.${skill} must be between ${MIN_SCORE} and ${MAX_SCORE}`
      );
    }

    validated[skill] = value;
  }

  if (scores.writing !== undefined) {
    const value = scores.writing;

    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new DiagnosticEvaluationError('scores.writing must be a finite number');
    }

    if (value < MIN_SCORE || value > MAX_SCORE) {
      throw new DiagnosticEvaluationError(
        `scores.writing must be between ${MIN_SCORE} and ${MAX_SCORE}`
      );
    }

    validated.writing = value;
  }

  return validated;
}

/**
 * Reading, Listening, and (when Gemini grades it) Writing can be assessed in
 * placement; a diagnostic with none of them cannot produce a baseline and must
 * not be reported as A1.
 *
 * @param {unknown} assessedSkills
 * @returns {string[]}
 * @throws {DiagnosticEvaluationError}
 */
function normalizeAssessedSkills(assessedSkills) {
  if (!Array.isArray(assessedSkills)) {
    throw new DiagnosticEvaluationError('assessedSkills must be an array');
  }

  if (assessedSkills.length === 0) {
    throw new DiagnosticEvaluationError('Diagnostic has no assessable skill', 422);
  }

  for (const skill of assessedSkills) {
    if (!PLACEMENT_ASSESSABLE_SKILLS.includes(skill)) {
      throw new DiagnosticEvaluationError(
        `assessedSkills must be a subset of: ${PLACEMENT_ASSESSABLE_SKILLS.join(', ')}`
      );
    }
  }

  if (new Set(assessedSkills).size !== assessedSkills.length) {
    throw new DiagnosticEvaluationError('assessedSkills must not contain duplicates');
  }

  return [...assessedSkills];
}

/**
 * Map the placement scores to a provisional CEFR baseline. Writing is included
 * when assessed; Speaking remains excluded until a lecturer grades it.
 *
 * @param {unknown} scores
 * @param {string[]} [assessedSkills]
 * @returns {object}
 * @throws {DiagnosticEvaluationError}
 */
function evaluatePlacementScores(scores, assessedSkills = PLACEMENT_AUTO_SKILLS) {
  const validated = validatePlacementScores(scores);
  const skills = normalizeAssessedSkills(assessedSkills);

  if (skills.includes('writing') && validated.writing === undefined) {
    throw new DiagnosticEvaluationError('scores.writing must be a finite number');
  }

  const evaluation = calculatePartialCefrProfile(validated, skills);

  return {
    ...evaluation,
    unassessedSkills: PLACEMENT_UNASSESSED_SKILLS.filter((skill) => !skills.includes(skill)),
  };
}

/**
 * Evaluate a placement attempt and persist the provisional CEFR baseline.
 *
 * @param {string | import('mongoose').Types.ObjectId} userId
 * @param {unknown} scores
 * @param {string[]} [assessedSkills]
 * @returns {Promise<{ user: object, evaluation: object }>}
 */
async function evaluatePlacementForUser(userId, scores, assessedSkills) {
  const evaluation = evaluatePlacementScores(scores, assessedSkills);

  const user = await User.findByIdAndUpdate(
    userId,
    { $set: { currentLevel: evaluation.finalCefr } },
    { returnDocument: 'after', runValidators: true }
  );

  if (!user) {
    throw new DiagnosticEvaluationError('User not found', 404);
  }

  return {
    user: user.toJSON(),
    evaluation,
  };
}

module.exports = {
  DIAGNOSTIC_SKILLS,
  MIN_SCORE,
  MAX_SCORE,
  PLACEMENT_AUTO_SKILLS,
  PLACEMENT_ASSESSABLE_SKILLS,
  PLACEMENT_UNASSESSED_SKILLS,
  DiagnosticEvaluationError,
  validateDiagnosticScores,
  evaluateDiagnosticScores,
  validatePlacementScores,
  normalizeAssessedSkills,
  evaluatePlacementScores,
  evaluatePlacementForUser,
  evaluateDiagnosticForUser,
};
