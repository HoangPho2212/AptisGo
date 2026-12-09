const Test = require('../models/Test');
const { isObjectId } = require('../validators/objectIdValidator');
const { validateTestListQuery } = require('../validators/testListQueryValidator');

const PLACEMENT_NOT_FOUND = 'Placement test not found';
const TEST_NOT_FOUND = 'Test not found';
const INVALID_IDENTIFIER = 'Invalid identifier';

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

module.exports = {
  TEST_LIST_PROJECTION,
  TEST_LIST_SORT,
  getPlacementTest,
  getTestById,
  listTests,
  serializePlacementTest,
  serializeQuestion,
  serializeTest,
  serializeTestSummary,
};
