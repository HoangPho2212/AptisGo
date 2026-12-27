const Submission = require('../models/Submission');
const Test = require('../models/Test');
const User = require('../models/User');
const { PUBLIC_AUDIO_PATH } = require('../config/audioUpload');
const {
  PLACEMENT_AUTO_SKILLS,
  evaluateDiagnosticForUser,
  evaluatePlacementForUser,
} = require('../services/diagnosticEvaluationService');
const {
  validateAnswersForTest,
  validateGradeBody,
  validateSubmissionBody,
} = require('../validators/submissionValidator');
const { markSubmission } = require('../services/autoMarkingService');
const { gradePlacementWriting } = require('../services/placementWritingMarkerService');
const { applyGrades } = require('../services/gradingService');
const { isObjectId } = require('../validators/objectIdValidator');

const TEST_NOT_FOUND = 'Test not found';
const SUBMISSION_NOT_FOUND = 'Submission not found';
const SUBMISSION_NOT_PENDING = 'Submission is not pending review';
const INVALID_IDENTIFIER = 'Invalid identifier';
const VALIDATION_FAILED = 'Validation failed';
const AUDIO_FILE_REQUIRED = 'audio file is required';
const ANSWER_KEY_PROJECTION = '+questions.correctAnswer +questions.dropdownSets.correctAnswer';
const PENDING_STATUS = 'pending_review';
const PENDING_QUEUE_SORT = Object.freeze({ createdAt: 1, _id: 1 });
const HISTORY_SORT = Object.freeze({ createdAt: -1, _id: -1 });
const LECTURER_STUDENT_POPULATE = 'name email';
const LECTURER_TEST_POPULATE = 'title type questions._id questions.prompt';
const CEFR_SKILLS = Object.freeze(['reading', 'listening', 'writing', 'speaking']);

/**
 * @param {object} detail
 * @returns {boolean}
 */
function isAnswered(detail) {
  const value = detail.submittedAnswer;

  if (value === null || value === undefined) {
    return detail.mediaUrl !== null && detail.mediaUrl !== undefined;
  }

  if (Array.isArray(value)) {
    return value.length > 0;
  }

  if (typeof value === 'object') {
    return Object.keys(value).length > 0;
  }

  return true;
}

/**
 * @param {import('mongoose').Document} submission
 * @param {object} test
 * @param {{ evaluation: object, user: object } | null} [placement]
 * @returns {object}
 */
function serializeSubmission(submission, test, placement = null) {
  const details = submission.details ?? [];

  return {
    id: String(submission._id),
    test: {
      id: String(test._id),
      title: test.title,
      type: test.type,
    },
    status: submission.status,
    autoScore: submission.autoScore,
    manualScore: submission.manualScore,
    totalScore: submission.totalScore,
    skillScores: {
      core: submission.skillScores.core,
      reading: submission.skillScores.reading,
      listening: submission.skillScores.listening,
      writing: submission.skillScores.writing,
      speaking: submission.skillScores.speaking,
    },
    cefr: placement?.evaluation ?? null,
    currentLevel: placement?.user?.currentLevel ?? null,
    questionCount: test.questions?.length ?? 0,
    answeredCount: details.filter(isAnswered).length,
    createdAt: new Date(submission.createdAt).toISOString(),
  };
}

/**
 * @param {unknown} reference
 * @returns {string | null}
 */
function referenceId(reference) {
  if (reference === null || reference === undefined) {
    return null;
  }

  if (typeof reference === 'object' && reference._id !== undefined) {
    return String(reference._id);
  }

  return String(reference);
}

/**
 * @param {object} detail
 * @param {Map<string, string | null>} prompts
 * @returns {object}
 */
function serializeLecturerDetail(detail, prompts = new Map()) {
  const questionId = String(detail.questionId);

  return {
    questionId,
    skill: detail.skill,
    part: detail.part,
    questionType: detail.questionType,
    prompt: prompts.get(questionId) ?? null,
    submittedAnswer: detail.submittedAnswer ?? null,
    mediaUrl: detail.mediaUrl ?? null,
    wordCount: detail.wordCount ?? 0,
    isCorrect: detail.isCorrect ?? null,
    autoScore: detail.autoScore ?? 0,
    lecturerScore: detail.lecturerScore ?? null,
    lecturerFeedback: detail.lecturerFeedback ?? null,
  };
}

/**
 * Lecturer-facing allowlist serializer. Non-diagnostic submissions never carry
 * `cefr`; the grade handler appends it after a diagnostic evaluation.
 *
 * @param {object} submission
 * @returns {object}
 */
function serializeLecturerSubmission(submission) {
  const details = submission.details ?? [];
  const student =
    submission.student && typeof submission.student === 'object' ? submission.student : null;
  const test = submission.test && typeof submission.test === 'object' ? submission.test : null;
  const prompts = new Map(
    (test?.questions ?? []).map((question) => [String(question._id), question.prompt ?? null])
  );

  return {
    id: String(submission._id),
    status: submission.status,
    student: {
      id: referenceId(submission.student),
      name: student?.name ?? null,
      email: student?.email ?? null,
    },
    test: {
      id: referenceId(submission.test),
      title: test?.title ?? null,
      type: test?.type ?? null,
    },
    autoScore: submission.autoScore ?? 0,
    manualScore: submission.manualScore ?? null,
    totalScore: submission.totalScore ?? null,
    skillScores: {
      core: submission.skillScores?.core ?? 0,
      reading: submission.skillScores?.reading ?? 0,
      listening: submission.skillScores?.listening ?? 0,
      writing: submission.skillScores?.writing ?? null,
      speaking: submission.skillScores?.speaking ?? null,
    },
    questionCount: details.length,
    answeredCount: details.filter(isAnswered).length,
    details: details.map((detail) => serializeLecturerDetail(detail, prompts)),
    createdAt: new Date(submission.createdAt).toISOString(),
    updatedAt: new Date(submission.updatedAt ?? submission.createdAt).toISOString(),
  };
}

/**
 * @param {object} detail
 * @param {Map<string, string | null>} prompts
 * @returns {object}
 */
function serializeStudentHistoryDetail(detail, prompts = new Map()) {
  const questionId = String(detail.questionId);

  return {
    questionId,
    skill: detail.skill,
    part: detail.part,
    questionType: detail.questionType,
    prompt: prompts.get(questionId) ?? null,
    wordCount: detail.wordCount ?? 0,
    lecturerScore: detail.lecturerScore ?? null,
    lecturerFeedback: detail.lecturerFeedback ?? null,
  };
}

/**
 * @param {object} submission
 * @returns {object}
 */
function serializeStudentHistorySubmission(submission) {
  const details = submission.details ?? [];
  const test = submission.test && typeof submission.test === 'object' ? submission.test : null;
  const prompts = new Map(
    (test?.questions ?? []).map((question) => [String(question._id), question.prompt ?? null])
  );

  return {
    id: String(submission._id),
    status: submission.status,
    test: {
      id: referenceId(submission.test),
      title: test?.title ?? null,
      type: test?.type ?? null,
    },
    autoScore: submission.autoScore ?? 0,
    manualScore: submission.manualScore ?? null,
    totalScore: submission.totalScore ?? null,
    skillScores: {
      core: submission.skillScores?.core ?? 0,
      reading: submission.skillScores?.reading ?? 0,
      listening: submission.skillScores?.listening ?? 0,
      writing: submission.skillScores?.writing ?? null,
      speaking: submission.skillScores?.speaking ?? null,
    },
    questionCount: details.length,
    answeredCount: details.filter(isAnswered).length,
    details: details.map((detail) => serializeStudentHistoryDetail(detail, prompts)),
    createdAt: new Date(submission.createdAt).toISOString(),
    updatedAt: new Date(submission.updatedAt ?? submission.createdAt).toISOString(),
  };
}

/**
 * POST /api/submissions
 *
 * Marks Core, Reading, and Listening in one test read, persists the attempt,
 * and leaves Writing/Speaking for the lecturer queue.
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @returns {Promise<void>}
 */
async function createSubmission(request, response) {
  const body = validateSubmissionBody(request.body);

  if (body.errors.length > 0) {
    return response.status(400).json({ error: VALIDATION_FAILED, details: body.errors });
  }

  const test = await Test.findOne({ _id: body.value.testId, isPublished: true })
    .select(ANSWER_KEY_PROJECTION)
    .lean();

  if (!test) {
    return response.status(404).json({ error: TEST_NOT_FOUND });
  }

  const answers = validateAnswersForTest(test, body.value.answers);

  if (answers.errors.length > 0) {
    return response.status(400).json({ error: VALIDATION_FAILED, details: answers.errors });
  }

  let result = markSubmission(test, answers.value);

  if (test.type === 'diagnostic') {
    const writingGrade = await gradePlacementWriting({ test, result });

    if (writingGrade.applied) {
      result = writingGrade.result;
    }
  }

  const writingScored =
    typeof result.skillScores.writing === 'number' && Number.isFinite(result.skillScores.writing);
  const assessedSkills = PLACEMENT_AUTO_SKILLS.filter((skill) =>
    (test.questions ?? []).some((question) => question.skill === skill)
  );

  if (writingScored && (test.questions ?? []).some((question) => question.skill === 'writing')) {
    assessedSkills.push('writing');
  }

  const placement =
    test.type === 'diagnostic'
      ? await evaluatePlacementForUser(
          request.user.id,
          {
            core: result.skillScores.core,
            reading: result.skillScores.reading,
            listening: result.skillScores.listening,
            ...(writingScored ? { writing: result.skillScores.writing } : {}),
          },
          assessedSkills
        )
      : null;

  const submission = await Submission.create({
    student: request.user.id,
    test: test._id,
    status: result.status,
    skillScores: result.skillScores,
    autoScore: result.autoScore,
    manualScore: result.manualScore,
    totalScore: result.totalScore,
    details: result.details,
  });

  return response.status(201).json(serializeSubmission(submission, test, placement));
}

/**
 * POST /api/submissions/upload-audio
 *
 * The file has already passed the MIME allowlist and the 10 MB limit in
 * `audioUploadSingle`, so this handler only reports the stored URL.
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @returns {void}
 */
function uploadAudio(request, response) {
  if (!request.file) {
    return response.status(400).json({ error: VALIDATION_FAILED, details: [AUDIO_FILE_REQUIRED] });
  }

  return response.status(201).json({ mediaUrl: `${PUBLIC_AUDIO_PATH}/${request.file.filename}` });
}

/**
 * GET /api/submissions/student/history
 *
 * Returns the authenticated student's attempts newest first with per-skill
 * scores, prompt context, and lecturer feedback. Ownership always comes from
 * the verified token, never from request input.
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @returns {Promise<void>}
 */
async function getStudentHistory(request, response) {
  const studentId = request.user.id;
  const [submissions, user] = await Promise.all([
    Submission.find({ student: studentId })
      .sort(HISTORY_SORT)
      .populate('test', LECTURER_TEST_POPULATE)
      .lean(),
    User.findById(studentId).select('currentLevel').lean(),
  ]);
  const payload = submissions.map(serializeStudentHistorySubmission);

  return response.status(200).json({
    submissions: payload,
    count: payload.length,
    currentLevel: typeof user?.currentLevel === 'string' ? user.currentLevel : null,
  });
}

/**
 * GET /api/submissions/lecturer/pending
 *
 * Lists `pending_review` submissions oldest first (FIFO) with the student, the
 * test summary, and per-question details an lecturer needs to grade.
 *
 * @param {import('express').Request} _request
 * @param {import('express').Response} response
 * @returns {Promise<void>}
 */
async function listPendingSubmissions(_request, response) {
  const submissions = await Submission.find({ status: PENDING_STATUS })
    .sort(PENDING_QUEUE_SORT)
    .populate('student', LECTURER_STUDENT_POPULATE)
    .populate('test', LECTURER_TEST_POPULATE)
    .lean();
  const payload = submissions.map(serializeLecturerSubmission);

  return response.status(200).json({ submissions: payload, count: payload.length });
}

/**
 * PATCH /api/submissions/:id/grade
 *
 * Applies validated per-question lecturer marks, derives the manual and total
 * scores, transitions the submission to `completed`, and updates the student
 * CEFR baseline when a fully assessed diagnostic is graded.
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @returns {Promise<void>}
 */
async function gradeSubmission(request, response) {
  const submissionId = request.params.id;

  if (!isObjectId(submissionId)) {
    return response.status(400).json({ error: INVALID_IDENTIFIER });
  }

  const body = validateGradeBody(request.body);

  if (body.errors.length > 0) {
    return response.status(400).json({ error: VALIDATION_FAILED, details: body.errors });
  }

  const existing = await Submission.findById(submissionId)
    .populate('student', LECTURER_STUDENT_POPULATE)
    .populate('test', LECTURER_TEST_POPULATE)
    .lean();

  if (!existing) {
    return response.status(404).json({ error: SUBMISSION_NOT_FOUND });
  }

  if (existing.status !== PENDING_STATUS) {
    return response.status(409).json({ error: SUBMISSION_NOT_PENDING });
  }

  const graded = applyGrades(existing, body.value.grades);

  if (graded.errors.length > 0) {
    return response.status(400).json({ error: VALIDATION_FAILED, details: graded.errors });
  }

  const updated = await Submission.findOneAndUpdate(
    { _id: submissionId, status: PENDING_STATUS },
    { $set: graded.value },
    { returnDocument: 'after', runValidators: true }
  )
    .populate('student', LECTURER_STUDENT_POPULATE)
    .populate('test', LECTURER_TEST_POPULATE)
    .lean();

  if (!updated) {
    return response.status(409).json({ error: SUBMISSION_NOT_PENDING });
  }

  let placement = null;

  if (updated.test?.type === 'diagnostic') {
    const details = updated.details ?? [];
    const fullyAssessed = CEFR_SKILLS.every((skill) =>
      details.some((detail) => detail.skill === skill)
    );

    if (fullyAssessed) {
      placement = await evaluateDiagnosticForUser(referenceId(updated.student), {
        core: updated.skillScores.core,
        reading: updated.skillScores.reading,
        listening: updated.skillScores.listening,
        writing: updated.skillScores.writing,
        speaking: updated.skillScores.speaking,
      });
    }
  }

  return response.status(200).json({
    ...serializeLecturerSubmission(updated),
    cefr: placement?.evaluation ?? null,
    currentLevel: placement?.user?.currentLevel ?? null,
  });
}

module.exports = {
  ANSWER_KEY_PROJECTION,
  AUDIO_FILE_REQUIRED,
  HISTORY_SORT,
  PENDING_QUEUE_SORT,
  createSubmission,
  getStudentHistory,
  gradeSubmission,
  listPendingSubmissions,
  serializeLecturerDetail,
  serializeLecturerSubmission,
  serializeStudentHistoryDetail,
  serializeStudentHistorySubmission,
  serializeSubmission,
  uploadAudio,
};
