const Test = require('../models/Test');
const { isObjectId } = require('../validators/objectIdValidator');
const { validateTestListQuery } = require('../validators/testListQueryValidator');
const { validateTestAuthoringBody } = require('../validators/testAuthoringValidator');

const PLACEMENT_NOT_FOUND = 'Placement test not found';
const TEST_NOT_FOUND = 'Test not found';
const INVALID_IDENTIFIER = 'Invalid identifier';
const VALIDATION_FAILED = 'Validation failed';
const ADMIN_TEST_SELECT = '+questions.correctAnswer +questions.dropdownSets.correctAnswer';

/**
 * Explicit answer-key exclusion. `correctAnswer` is already `select: false` in
 * the Question schema; this projection keeps the intent visible in the query
 * even if the schema ever changes.
 */
const TEST_DETAIL_PROJECTION = '-questions.correctAnswer -questions.dropdownSets.correctAnswer';

/**
 * The list never needs question content. Loading only `questions._id` keeps
 * `questionCount` exact without transferring prompts or answer keys.
 */
const TEST_LIST_PROJECTION =
  'title description type targetCefr skillModules durationMinutes questions._id';
const TEST_LIST_SORT = Object.freeze({ createdAt: -1, _id: -1 });

/**
 * @param {object} question
 * @returns {object}
 */
function serializeQuestion(question) {
  return {
    id: String(question._id),
    skill: question.skill,
    part: question.part,
    questionType: question.questionType,
    prompt: question.prompt,
    contextPassage: question.contextPassage ?? null,
    mediaUrl: question.mediaUrl ?? null,
    prepTimeSeconds: question.prepTimeSeconds ?? 0,
    recordTimeSeconds: question.recordTimeSeconds ?? 45,
    minWords: question.minWords ?? null,
    maxWords: question.maxWords ?? null,
    options: question.options ?? [],
    dropdownSets: (question.dropdownSets ?? []).map((dropdownSet) => ({
      id: String(dropdownSet._id),
      prompt: dropdownSet.prompt,
      options: dropdownSet.options ?? [],
    })),
    sentences: (question.sentences ?? []).map((sentence) => ({
      id: String(sentence._id),
      order: sentence.order,
      text: sentence.text,
      isFixed: sentence.isFixed,
    })),
    formFields: (question.formFields ?? []).map((field) => ({
      id: String(field._id),
      fieldId: field.fieldId,
      label: field.label,
      minWords: field.minWords,
      maxWords: field.maxWords,
    })),
  };
}

/**
 * @param {object} test
 * @returns {object}
 */
function serializePlacementTest(test) {
  const questions = (test.questions ?? []).map(serializeQuestion);

  return {
    id: String(test._id),
    title: test.title,
    description: test.description ?? null,
    targetCefr: test.targetCefr,
    skillModules: test.skillModules ?? [],
    durationMinutes: test.durationMinutes,
    questionCount: questions.length,
    questions,
  };
}

/**
 * Client contract for one test. Only allowlisted fields leave the server, so
 * answer keys, `__v`, timestamps, and `isPublished` cannot ride along.
 *
 * @param {object} test
 * @returns {object}
 */
function serializeTest(test) {
  const questions = (test.questions ?? []).map(serializeQuestion);

  return {
    id: String(test._id),
    title: test.title,
    description: test.description ?? null,
    type: test.type,
    targetCefr: test.targetCefr,
    skillModules: test.skillModules ?? [],
    durationMinutes: test.durationMinutes,
    questionCount: questions.length,
    questions,
  };
}

/**
 * One picker summary. Questions are counted but never copied, so the list
 * cannot expose prompts, options, dropdown sets, or answer keys.
 *
 * @param {object} test
 * @returns {object}
 */
function serializeTestSummary(test) {
  const questions = test.questions ?? [];

  return {
    id: String(test._id),
    title: test.title,
    description: test.description ?? null,
    type: test.type,
    targetCefr: test.targetCefr,
    skillModules: test.skillModules ?? [],
    durationMinutes: test.durationMinutes,
    questionCount: questions.length,
  };
}

/**
 * @param {object} question
 * @returns {object}
 */
function serializeAdminQuestion(question) {
  return {
    id: question._id ? String(question._id) : null,
    skill: question.skill,
    part: question.part,
    questionType: question.questionType,
    prompt: question.prompt,
    contextPassage: question.contextPassage ?? null,
    mediaUrl: question.mediaUrl ?? null,
    prepTimeSeconds: question.prepTimeSeconds ?? 0,
    recordTimeSeconds: question.recordTimeSeconds ?? 45,
    minWords: question.minWords ?? null,
    maxWords: question.maxWords ?? null,
    options: question.options ?? [],
    dropdownSets: (question.dropdownSets ?? []).map((dropdownSet) => ({
      id: dropdownSet._id ? String(dropdownSet._id) : null,
      prompt: dropdownSet.prompt,
      options: dropdownSet.options ?? [],
      correctAnswer: dropdownSet.correctAnswer ?? null,
    })),
    sentences: (question.sentences ?? []).map((sentence) => ({
      id: sentence._id ? String(sentence._id) : null,
      order: sentence.order,
      text: sentence.text,
      isFixed: sentence.isFixed === true,
    })),
    formFields: (question.formFields ?? []).map((field) => ({
      id: field._id ? String(field._id) : null,
      fieldId: field.fieldId,
      label: field.label,
      minWords: field.minWords ?? 1,
      maxWords: field.maxWords ?? 5,
    })),
    correctAnswer: question.correctAnswer ?? null,
  };
}

/**
 * Admin-only representation including answer keys and unpublished state.
 *
 * @param {object} test
 * @returns {object}
 */
function serializeAdminTest(test) {
  const questions = (test.questions ?? []).map(serializeAdminQuestion);

  return {
    id: String(test._id),
    title: test.title,
    description: test.description ?? null,
    type: test.type,
    targetCefr: test.targetCefr ?? 'B2',
    skillModules: test.skillModules ?? [],
    durationMinutes: test.durationMinutes,
    isPublished: test.isPublished === true,
    questionCount: questions.length,
    questions,
    createdAt: new Date(test.createdAt).toISOString(),
    updatedAt: new Date(test.updatedAt ?? test.createdAt).toISOString(),
  };
}

/**
 * @param {object} question normalized question from the authoring validator
 * @returns {object}
 */
function toQuestionDocument(question) {
  const { id, ...fields } = question;

  return id === undefined ? fields : { _id: id, ...fields };
}

/**
 * @param {object} value normalized test from the authoring validator
 * @returns {object}
 */
function buildTestAuthoringDocument(value) {
  return {
    title: value.title,
    description: value.description,
    type: value.type,
    targetCefr: value.targetCefr,
    skillModules: value.skillModules,
    durationMinutes: value.durationMinutes,
    isPublished: value.isPublished,
    questions: value.questions.map(toQuestionDocument),
  };
}

/**
 * GET /api/tests?type=
 *
 * Lists published tests newest first. `type` is optional; the ADS "placement"
 * word is accepted as an alias of the stored `diagnostic` enum.
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @returns {Promise<void>}
 */
async function listTests(request, response) {
  const { value, errors } = validateTestListQuery(request.query);

  if (errors.length > 0) {
    return response.status(400).json({ error: 'Validation failed', details: errors });
  }

  const filter = { isPublished: true };

  if (value.type !== null) {
    filter.type = value.type;
  }

  const tests = await Test.find(filter).select(TEST_LIST_PROJECTION).sort(TEST_LIST_SORT).lean();
  const payload = tests.map(serializeTestSummary);

  return response.status(200).json({ tests: payload, count: payload.length });
}

/**
 * @param {import('express').Request} _request
 * @param {import('express').Response} response
 * @returns {Promise<void>}
 */
async function getPlacementTest(_request, response) {
  const test = await Test.findOne({
    type: 'diagnostic',
    isPublished: true,
  })
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  if (!test) {
    return response.status(404).json({ error: PLACEMENT_NOT_FOUND });
  }

  return response.status(200).json(serializePlacementTest(test));
}

/**
 * GET /api/tests/:id
 *
 * Serves one published test with its embedded questions. Answer keys are
 * excluded twice: by the query projection and by the allowlist serializer.
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @returns {Promise<void>}
 */
async function getTestById(request, response) {
  const testId = request.params.id;

  if (!isObjectId(testId)) {
    return response.status(400).json({ error: INVALID_IDENTIFIER });
  }

  const test = await Test.findOne({ _id: testId, isPublished: true })
    .select(TEST_DETAIL_PROJECTION)
    .lean();

  if (!test) {
    return response.status(404).json({ error: TEST_NOT_FOUND });
  }

  return response.status(200).json(serializeTest(test));
}

/**
 * GET /api/tests/admin/:id
 *
 * Staff-only authoring read: includes unpublished tests and both answer-key
 * paths. Never mounted on the student detail route.
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @returns {Promise<void>}
 */
async function getAdminTest(request, response) {
  const testId = request.params.id;

  if (!isObjectId(testId)) {
    return response.status(400).json({ error: INVALID_IDENTIFIER });
  }

  const test = await Test.findById(testId).select(ADMIN_TEST_SELECT).lean();

  if (!test) {
    return response.status(404).json({ error: TEST_NOT_FOUND });
  }

  return response.status(200).json(serializeAdminTest(test));
}

/**
 * POST /api/tests
 *
 * Admin-only authoring create. The body is validated and normalized before a
 * single write; the response includes answer keys for the authoring client.
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @returns {Promise<void>}
 */
async function createTest(request, response) {
  const result = validateTestAuthoringBody(request.body);

  if (result.errors.length > 0) {
    return response.status(400).json({ error: VALIDATION_FAILED, details: result.errors });
  }

  const created = await Test.create(buildTestAuthoringDocument(result.value));

  return response.status(201).json(serializeAdminTest(created));
}

/**
 * PUT /api/tests/:id
 *
 * Admin-only full replacement. Omitted optional fields reset to schema defaults;
 * supplied question ids are preserved as embedded `_id`s.
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @returns {Promise<void>}
 */
async function updateTest(request, response) {
  const testId = request.params.id;

  if (!isObjectId(testId)) {
    return response.status(400).json({ error: INVALID_IDENTIFIER });
  }

  const result = validateTestAuthoringBody(request.body);

  if (result.errors.length > 0) {
    return response.status(400).json({ error: VALIDATION_FAILED, details: result.errors });
  }

  const updated = await Test.findByIdAndUpdate(
    testId,
    { $set: buildTestAuthoringDocument(result.value) },
    { returnDocument: 'after', runValidators: true }
  )
    .select(ADMIN_TEST_SELECT)
    .lean();

  if (!updated) {
    return response.status(404).json({ error: TEST_NOT_FOUND });
  }

  return response.status(200).json(serializeAdminTest(updated));
}

module.exports = {
  ADMIN_TEST_SELECT,
  TEST_LIST_PROJECTION,
  TEST_LIST_SORT,
  createTest,
  getAdminTest,
  getPlacementTest,
  getTestById,
  listTests,
  serializeAdminQuestion,
  serializeAdminTest,
  serializePlacementTest,
  serializeQuestion,
  serializeTest,
  serializeTestSummary,
  updateTest,
};
