const { MANUAL_SKILLS, MANUAL_QUESTION_TYPES } = require('./autoMarkingService');

const COMPLETED_STATUS = 'completed';

/**
 * Mirrors `autoMarkingService.isManualQuestion` against a stored detail.
 *
 * @param {object | null | undefined} detail
 * @returns {boolean}
 */
function isManualDetail(detail) {
  if (!detail) {
    return false;
  }

  return (
    MANUAL_SKILLS.includes(detail.skill) || MANUAL_QUESTION_TYPES.includes(detail.questionType)
  );
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function normalizeFeedback(value) {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Apply validated per-question grades to a pending submission and derive every
 * server-owned score. The input submission and its details are never mutated.
 *
 * @param {object} submission
 * @param {Array<{ questionId: string, lecturerScore: number, lecturerFeedback: string | null }>} grades
 * @returns {{
 *   errors: string[],
 *   value?: {
 *     status: 'completed',
 *     details: Array<object>,
 *     skillScores: {
 *       core: number,
 *       reading: number,
 *       listening: number,
 *       writing: number | null,
 *       speaking: number | null,
 *     },
 *     manualScore: number,
 *     totalScore: number,
 *   },
 * }}
 */
function applyGrades(submission, grades) {
  const details = submission?.details ?? [];
  const manualDetails = details.filter(isManualDetail);
  const manualIds = new Set(manualDetails.map((detail) => String(detail.questionId)));
  const gradesById = new Map();
  const errors = [];

  grades.forEach((grade, index) => {
    const questionId = String(grade.questionId);

    if (!manualIds.has(questionId)) {
      errors.push(
        `grades[${index}].questionId ${questionId} is not a manual question in this submission`
      );
      return;
    }

    if (gradesById.has(questionId)) {
      errors.push(`grades[${index}].questionId is a duplicate`);
      return;
    }

    gradesById.set(questionId, {
      lecturerScore: grade.lecturerScore,
      lecturerFeedback: normalizeFeedback(grade.lecturerFeedback),
    });
  });

  for (const detail of manualDetails) {
    const questionId = String(detail.questionId);

    if (!gradesById.has(questionId)) {
      errors.push(`grades must include questionId ${questionId}`);
    }
  }

  if (errors.length > 0) {
    return { errors };
  }

  const updatedDetails = details.map((detail) => {
    const grade = gradesById.get(String(detail.questionId));

    if (!grade) {
      return detail;
    }

    return {
      ...detail,
      lecturerScore: grade.lecturerScore,
      lecturerFeedback: grade.lecturerFeedback,
    };
  });

  const currentScores = submission.skillScores ?? {};
  const skillScores = {
    core: currentScores.core ?? 0,
    reading: currentScores.reading ?? 0,
    listening: currentScores.listening ?? 0,
    writing: currentScores.writing ?? null,
    speaking: currentScores.speaking ?? null,
  };

  for (const skill of MANUAL_SKILLS) {
    const skillDetails = manualDetails.filter((detail) => detail.skill === skill);

    if (skillDetails.length === 0) {
      continue;
    }

    const total = skillDetails.reduce(
      (sum, detail) => sum + gradesById.get(String(detail.questionId)).lecturerScore,
      0
    );

    skillScores[skill] = Math.round(total / skillDetails.length);
  }

  const writing = skillScores.writing ?? 0;
  const speaking = skillScores.speaking ?? 0;
  const manualScore = writing + speaking;
  const totalScore = skillScores.reading + skillScores.listening + writing + speaking;

  return {
    errors: [],
    value: {
      status: COMPLETED_STATUS,
      details: updatedDetails,
      skillScores,
      manualScore,
      totalScore,
    },
  };
}

module.exports = {
  COMPLETED_STATUS,
  applyGrades,
  isManualDetail,
};
