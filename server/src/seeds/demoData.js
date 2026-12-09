'use strict';

const { createHash } = require('node:crypto');

const DEMO_PASSWORD = 'Placement2026!';
const DEMO_AUDIO_URL = '/audio/demo-listening.wav';

const USER_ROLES = Object.freeze(['student', 'lecturer', 'admin']);
const TEST_TYPES = Object.freeze(['diagnostic', 'mock', 'practice']);
const TARGET_CEFR_LEVELS = Object.freeze(['B1', 'B2', 'C1']);
const QUESTION_SKILLS = Object.freeze(['core', 'listening', 'reading', 'writing', 'speaking']);
const QUESTION_PARTS = Object.freeze([1, 2, 3, 4]);
const QUESTION_TYPES = Object.freeze([
  'mcq_single',
  'dropdown_match',
  'dropdown_cloze',
  'sentence_order',
  'short_fields',
  'essay_text',
  'audio_record',
]);
const MANUAL_QUESTION_TYPES = Object.freeze(['short_fields', 'essay_text', 'audio_record']);
const DROPDOWN_TYPES = Object.freeze(['dropdown_match', 'dropdown_cloze']);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STUDENT_ID_PATTERN = /^[A-Za-z0-9-]{4,20}$/;

const DEMO_USERS = Object.freeze([
  Object.freeze({
    name: 'Amina Yusuf',
    email: 'student@aptisgo.demo',
    role: 'student',
    studentId: 'STU-2026-001',
    currentLevel: 'UNTESTED',
  }),
  Object.freeze({
    name: 'Dr. Hana Saleh',
    email: 'lecturer@aptisgo.demo',
    role: 'lecturer',
    studentId: null,
    currentLevel: 'UNTESTED',
  }),
  Object.freeze({
    name: 'Omar Idris',
    email: 'admin@aptisgo.demo',
    role: 'admin',
    studentId: null,
    currentLevel: 'UNTESTED',
  }),
]);

const DEMO_TESTS = Object.freeze([
  {
    key: 'placement',
    title: 'Placement Diagnostic (demo)',
    description: 'Baseline CEFR placement for the APTIS GO demo',
    type: 'diagnostic',
    targetCefr: 'B2',
    skillModules: ['core', 'reading', 'listening', 'writing', 'speaking'],
    durationMinutes: 25,
    isPublished: true,
    questions: [
      {
        skill: 'core',
        part: 1,
        questionType: 'mcq_single',
        prompt: 'Choose the correct option: She ___ to the library every morning.',
        options: ['go', 'goes', 'going'],
        correctAnswer: 'goes',
      },
      {
        skill: 'core',
        part: 1,
        questionType: 'mcq_single',
        prompt: 'Choose the correct option: If I ___ more time, I would join the course.',
        options: ['have', 'had', 'will have'],
        correctAnswer: 'had',
      },
      {
        skill: 'reading',
        part: 3,
        questionType: 'dropdown_cloze',
        prompt: 'Read the notice and complete the gaps.',
        contextPassage:
          'Library notice: From Monday, the reading room [1] at 8 a.m. and closes at 9 p.m.',
        dropdownSets: [
          {
            prompt: 'Gap [1]',
            options: ['opens', 'opened', 'opening'],
            correctAnswer: 'opens',
          },
        ],
      },
      {
        skill: 'listening',
        part: 1,
        questionType: 'mcq_single',
        prompt: 'Listen and choose where the conversation takes place.',
        mediaUrl: DEMO_AUDIO_URL,
        options: ['At a bank', 'At a pharmacy', 'At a train station'],
        correctAnswer: 'At a train station',
      },
      {
        skill: 'writing',
        part: 1,
        questionType: 'essay_text',
        prompt: 'Write a short message to your tutor explaining why you missed the workshop.',
        minWords: 30,
        maxWords: 60,
      },
      {
        skill: 'speaking',
        part: 1,
        questionType: 'audio_record',
        prompt: 'Introduce yourself and describe your study routine.',
        recordTimeSeconds: 30,
      },
    ],
  },
  {
    key: 'mock-b2',
    title: 'Mock Exam B2 (demo)',
    description: 'Full-length B2 mock paper covering every question renderer',
    type: 'mock',
    targetCefr: 'B2',
    skillModules: ['core', 'reading', 'listening', 'writing', 'speaking'],
    durationMinutes: 40,
    isPublished: true,
    questions: [
      {
        skill: 'core',
        part: 1,
        questionType: 'mcq_single',
        prompt: 'Choose the correct option: The report ___ by the manager before the meeting.',
        options: ['was reviewed', 'were reviewed', 'has reviewed'],
        correctAnswer: 'was reviewed',
      },
      {
        skill: 'core',
        part: 2,
        questionType: 'sentence_order',
        prompt: 'Put the sentences in the correct order to tell the story.',
        sentences: [
          {
            order: 1,
            text: 'Last summer, I decided to take an intensive English course.',
            isFixed: true,
          },
          {
            order: 2,
            text: 'I compared three schools before choosing one near my home.',
          },
          {
            order: 3,
            text: 'The lessons were demanding, but my confidence grew quickly.',
          },
          {
            order: 4,
            text: 'By the end of the course, I could hold a conversation with ease.',
          },
        ],
      },
      {
        skill: 'reading',
        part: 2,
        questionType: 'dropdown_match',
        prompt: 'Read the notices and choose the place for each one.',
        dropdownSets: [
          {
            prompt: 'You can borrow books and study quietly here.',
            options: ['Library', 'Cafeteria', 'Gymnasium'],
            correctAnswer: 'Library',
          },
          {
            prompt: 'Passengers should check the departure board before boarding.',
            options: ['Library', 'Airport', 'Gymnasium'],
            correctAnswer: 'Airport',
          },
        ],
      },
      {
        skill: 'reading',
        part: 4,
        questionType: 'dropdown_cloze',
        prompt: 'Read the email and complete the gaps.',
        contextPassage:
          'Dear residents, the main entrance [1] on Monday for repairs. Please use the side ' +
          'door [2] the works are finished.',
        dropdownSets: [
          {
            prompt: 'Gap [1]',
            options: ['closes', 'closed', 'closing'],
            correctAnswer: 'closes',
          },
          {
            prompt: 'Gap [2]',
            options: ['until', 'during', 'since'],
            correctAnswer: 'until',
          },
        ],
      },
      {
        skill: 'listening',
        part: 1,
        questionType: 'mcq_single',
        prompt: 'Listen to the conversation. Where does it take place?',
        mediaUrl: DEMO_AUDIO_URL,
        options: ['At a bank', 'At a pharmacy', 'At a train station'],
        correctAnswer: 'At a train station',
      },
      {
        skill: 'listening',
        part: 2,
        questionType: 'short_fields',
        prompt: 'Listen to the announcement and complete the booking details.',
        mediaUrl: DEMO_AUDIO_URL,
        formFields: [
          { fieldId: 'destination', label: 'Destination', minWords: 1, maxWords: 3 },
          { fieldId: 'platform', label: 'Platform', minWords: 1, maxWords: 2 },
        ],
      },
      {
        skill: 'writing',
        part: 4,
        questionType: 'essay_text',
        prompt:
          'Write an email to a language school asking about evening classes. Include your goals ' +
          'and ask two questions.',
        minWords: 80,
        maxWords: 120,
      },
      {
        skill: 'speaking',
        part: 2,
        questionType: 'audio_record',
        prompt: 'Describe the picture and explain what the people are doing.',
        prepTimeSeconds: 60,
        recordTimeSeconds: 45,
      },
    ],
  },
  {
    key: 'practice-b1',
    title: 'Practice Booster B1 (demo)',
    description: 'Short objective practice paper that is marked immediately',
    type: 'practice',
    targetCefr: 'B1',
    skillModules: ['core', 'reading', 'listening'],
    durationMinutes: 20,
    isPublished: true,
    questions: [
      {
        skill: 'core',
        part: 1,
        questionType: 'mcq_single',
        prompt: 'Choose the correct option: My brother ___ coffee every morning.',
        options: ['drink', 'drinks', 'drinking'],
        correctAnswer: 'drinks',
      },
      {
        skill: 'core',
        part: 1,
        questionType: 'mcq_single',
        prompt: 'Choose the correct option: We ___ to the cinema last weekend.',
        options: ['go', 'went', 'gone'],
        correctAnswer: 'went',
      },
      {
        skill: 'reading',
        part: 2,
        questionType: 'dropdown_cloze',
        prompt: 'Read the workshop notice and complete the gaps.',
        contextPassage: 'The workshop [1] at 10 a.m. Please arrive [2] time.',
        dropdownSets: [
          {
            prompt: 'Gap [1]',
            options: ['starts', 'started', 'starting'],
            correctAnswer: 'starts',
          },
          {
            prompt: 'Gap [2]',
            options: ['on', 'in', 'at'],
            correctAnswer: 'on',
          },
        ],
      },
      {
        skill: 'listening',
        part: 1,
        questionType: 'mcq_single',
        prompt: 'Listen and choose where the conversation takes place.',
        mediaUrl: DEMO_AUDIO_URL,
        options: ['At a bank', 'At a pharmacy', 'At a train station'],
        correctAnswer: 'At a train station',
      },
    ],
  },
]);

/**
 * @param {unknown} password
 * @returns {string}
 */
function assertDemoPassword(password) {
  if (typeof password !== 'string') {
    throw new TypeError('demo password must be a string');
  }

  if (password.length < 8) {
    throw new TypeError('demo password must be at least 8 characters');
  }

  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw new TypeError('demo password must be at most 72 bytes for bcrypt');
  }

  return password;
}

/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
function resolveDemoPassword(env = process.env) {
  const override = env?.DEMO_SEED_PASSWORD;

  if (typeof override === 'string' && override.trim() !== '') {
    return override.trim();
  }

  return DEMO_PASSWORD;
}

/**
 * @param {string} seed
 * @returns {string} 24 lowercase hex characters, usable as an ObjectId
 */
function stableObjectId(seed) {
  return createHash('sha1').update(String(seed)).digest('hex').slice(0, 24);
}

/**
 * @param {object} question
 * @param {string} questionSeed
 * @returns {object}
 */
function withDeterministicIds(question, questionSeed) {
  const document = { ...question, _id: stableObjectId(questionSeed) };

  if (Array.isArray(question.dropdownSets)) {
    document.dropdownSets = question.dropdownSets.map((set, index) => ({
      ...set,
      _id: stableObjectId(`${questionSeed}:set:${index + 1}`),
    }));
  }

  if (Array.isArray(question.sentences)) {
    document.sentences = question.sentences.map((sentence, index) => ({
      ...sentence,
      _id: stableObjectId(`${questionSeed}:sentence:${index + 1}`),
    }));
  }

  if (Array.isArray(question.formFields)) {
    document.formFields = question.formFields.map((field, index) => ({
      ...field,
      _id: stableObjectId(`${questionSeed}:field:${index + 1}`),
    }));
  }

  return document;
}

/**
 * Deep-clone the bank and stamp stable ids, so a second run rewrites the same
 * question ids instead of invalidating saved attempts.
 *
 * @returns {Array<object>}
 */
function buildDemoTestDocuments() {
  return DEMO_TESTS.map((definition) => {
    const { key, ...test } = structuredClone(definition);
    const questionPrefix = `aptis-go-demo:${key}:question`;

    return {
      ...test,
      questions: test.questions.map((question, index) =>
        withDeterministicIds(question, `${questionPrefix}:${index + 1}`)
      ),
    };
  });
}

class SeedValidationError extends Error {
  /**
   * @param {string[] | string} details
   */
  constructor(details) {
    const list = Array.isArray(details) ? details : [String(details)];

    super(`Invalid demo seed data:\n- ${list.join('\n- ')}`);
    this.name = 'SeedValidationError';
    this.details = list;
  }
}

/**
 * @param {object} question
 * @param {string} label
 * @param {string[]} errors
 */
function validateQuestion(question, label, errors) {
  if (question === null || typeof question !== 'object') {
    errors.push(`${label}: question must be an object`);
    return;
  }

  if (!QUESTION_SKILLS.includes(question.skill)) {
    errors.push(`${label}: skill must be one of ${QUESTION_SKILLS.join(', ')}`);
  }

  if (!QUESTION_PARTS.includes(question.part)) {
    errors.push(`${label}: part must be one of ${QUESTION_PARTS.join(', ')}`);
  }

  if (!QUESTION_TYPES.includes(question.questionType)) {
    errors.push(`${label}: questionType must be one of ${QUESTION_TYPES.join(', ')}`);
  }

  if (typeof question.prompt !== 'string' || question.prompt.trim() === '') {
    errors.push(`${label}: prompt must be a non-empty string`);
  }

  if (question.skill === 'listening') {
    if (typeof question.mediaUrl !== 'string' || !question.mediaUrl.startsWith('/audio/')) {
      errors.push(`${label}: mediaUrl must start with /audio/ for a listening question`);
    }
  }

  const manual = MANUAL_QUESTION_TYPES.includes(question.questionType);

  if (manual && question.correctAnswer !== undefined && question.correctAnswer !== null) {
    errors.push(`${label}: ${question.questionType} must not define correctAnswer`);
  }

  if (question.questionType === 'mcq_single') {
    const options = Array.isArray(question.options) ? question.options : [];

    if (options.length < 2) {
      errors.push(`${label}: mcq_single needs at least two options`);
    }

    if (!options.includes(question.correctAnswer)) {
      errors.push(`${label}: correctAnswer must be one of the mcq_single options`);
    }
  }

  if (DROPDOWN_TYPES.includes(question.questionType)) {
    const sets = Array.isArray(question.dropdownSets) ? question.dropdownSets : [];

    if (sets.length < 1) {
      errors.push(`${label}: ${question.questionType} needs at least one dropdown set`);
    }

    for (const [index, set] of sets.entries()) {
      const setLabel = `${label}.dropdownSets[${index}]`;

      if (typeof set.prompt !== 'string' || set.prompt.trim() === '') {
        errors.push(`${setLabel}: prompt must be a non-empty string`);
      }

      if (!Array.isArray(set.options) || set.options.length < 2) {
        errors.push(`${setLabel}: needs at least two options`);
      }

      if (!Array.isArray(set.options) || !set.options.includes(set.correctAnswer)) {
        errors.push(`${setLabel}: correctAnswer must be one of its options`);
      }
    }
  }

  if (question.questionType === 'sentence_order') {
    const sentences = Array.isArray(question.sentences) ? question.sentences : [];

    if (sentences.length < 3) {
      errors.push(`${label}: sentence_order needs at least three sentences`);
    }

    const orders = sentences.map((sentence) => sentence.order);
    const unique = new Set(orders);
    const expected = sentences.map((_sentence, index) => index + 1);

    if (unique.size !== orders.length || orders.some((order, index) => order !== expected[index])) {
      errors.push(`${label}: sentence order values must be unique and run 1..n in array order`);
    }

    if (sentences[0]?.isFixed !== true) {
      errors.push(`${label}: the first sentence must be fixed`);
    }
  }

  if (question.questionType === 'short_fields') {
    const fields = Array.isArray(question.formFields) ? question.formFields : [];

    if (fields.length < 1) {
      errors.push(`${label}: short_fields needs at least one form field`);
    }

    const fieldIds = new Set();

    for (const [index, field] of fields.entries()) {
      const fieldLabel = `${label}.formFields[${index}]`;

      if (typeof field.fieldId !== 'string' || field.fieldId.trim() === '') {
        errors.push(`${fieldLabel}: fieldId must be a non-empty string`);
      } else if (fieldIds.has(field.fieldId)) {
        errors.push(`${fieldLabel}: duplicate fieldId ${field.fieldId}`);
      } else {
        fieldIds.add(field.fieldId);
      }

      if (typeof field.label !== 'string' || field.label.trim() === '') {
        errors.push(`${fieldLabel}: label must be a non-empty string`);
      }

      if (!Number.isInteger(field.minWords) || field.minWords < 1) {
        errors.push(`${fieldLabel}: minWords must be a positive integer`);
      }

      if (!Number.isInteger(field.maxWords) || field.maxWords < field.minWords) {
        errors.push(`${fieldLabel}: maxWords must be an integer at least minWords`);
      }
    }
  }

  if (question.questionType === 'essay_text') {
    if (!Number.isInteger(question.minWords) || question.minWords < 1) {
      errors.push(`${label}: minWords must be a positive integer`);
    }

    if (!Number.isInteger(question.maxWords) || question.maxWords <= question.minWords) {
      errors.push(`${label}: minWords must be less than maxWords`);
    }
  }

  if (question.questionType === 'audio_record') {
    if (
      !Number.isInteger(question.recordTimeSeconds) ||
      question.recordTimeSeconds < 10 ||
      question.recordTimeSeconds > 120
    ) {
      errors.push(`${label}: recordTimeSeconds must be an integer between 10 and 120`);
    }
  }
}

/**
 * Validate the shipped demo data before any write. All problems are collected
 * so one run reports every typo instead of stopping at the first.
 *
 * @param {{ users?: Array<object>, tests?: Array<object> }} [data]
 * @returns {void}
 * @throws {SeedValidationError}
 */
function validateDemoData({ users = DEMO_USERS, tests = DEMO_TESTS } = {}) {
  const errors = [];

  if (!Array.isArray(users) || users.length === 0) {
    errors.push('users must be a non-empty array');
  }

  const emails = new Set();

  for (const [index, user] of (Array.isArray(users) ? users : []).entries()) {
    const label = `users[${index}]`;

    if (user === null || typeof user !== 'object') {
      errors.push(`${label}: account must be an object`);
      continue;
    }

    if (typeof user.name !== 'string' || user.name.trim() === '') {
      errors.push(`${label}: name must be a non-empty string`);
    }

    if (typeof user.email !== 'string' || !EMAIL_PATTERN.test(user.email)) {
      errors.push(`${label}: email must be a valid address`);
    } else if (user.email !== user.email.toLowerCase()) {
      errors.push(`${label}: email must be lowercase`);
    } else if (emails.has(user.email)) {
      errors.push(`${label}: duplicate email ${user.email}`);
    } else {
      emails.add(user.email);
    }

    if (!USER_ROLES.includes(user.role)) {
      errors.push(`${label}: role must be one of ${USER_ROLES.join(', ')}`);
    }

    if (user.role === 'student') {
      if (typeof user.studentId !== 'string' || !STUDENT_ID_PATTERN.test(user.studentId)) {
        errors.push(`${label}: studentId must be 4-20 letters, digits, or hyphens`);
      }
    } else if (user.studentId !== null) {
      errors.push(`${label}: staff accounts must use studentId null`);
    }
  }

  if (!Array.isArray(tests) || tests.length === 0) {
    errors.push('tests must be a non-empty array');
  }

  const testKeys = new Set();
  const coveredTypes = new Set();

  for (const [index, entry] of (Array.isArray(tests) ? tests : []).entries()) {
    const label = `tests[${index}]`;

    if (entry === null || typeof entry !== 'object') {
      errors.push(`${label}: test must be an object`);
      continue;
    }

    if (typeof entry.title !== 'string' || entry.title.trim() === '') {
      errors.push(`${label}: title must be a non-empty string`);
    }

    if (!TEST_TYPES.includes(entry.type)) {
      errors.push(`${label}: type must be one of ${TEST_TYPES.join(', ')}`);
    }

    if (typeof entry.title === 'string' && TEST_TYPES.includes(entry.type)) {
      const key = `${entry.title}::${entry.type}`;

      if (testKeys.has(key)) {
        errors.push(`${label}: duplicate test ${entry.title} (${entry.type})`);
      } else {
        testKeys.add(key);
      }
    }

    if (!TARGET_CEFR_LEVELS.includes(entry.targetCefr)) {
      errors.push(`${label}: targetCefr must be one of ${TARGET_CEFR_LEVELS.join(', ')}`);
    }

    if (!Array.isArray(entry.skillModules) || entry.skillModules.length === 0) {
      errors.push(`${label}: skillModules must be a non-empty array`);
    } else if (entry.skillModules.some((skill) => !QUESTION_SKILLS.includes(skill))) {
      errors.push(`${label}: skillModules contains an unknown skill`);
    }

    if (!Number.isInteger(entry.durationMinutes) || entry.durationMinutes <= 0) {
      errors.push(`${label}: durationMinutes must be a positive integer`);
    }

    if (entry.isPublished !== true) {
      errors.push(`${label}: isPublished must be true so students can open the paper`);
    }

    if (!Array.isArray(entry.questions) || entry.questions.length === 0) {
      errors.push(`${label}: questions must be a non-empty array`);
      continue;
    }

    for (const [questionIndex, question] of entry.questions.entries()) {
      validateQuestion(question, `${label}.questions[${questionIndex}]`, errors);

      if (question && QUESTION_TYPES.includes(question.questionType)) {
        coveredTypes.add(question.questionType);
      }
    }
  }

  const missingTypes = QUESTION_TYPES.filter((type) => !coveredTypes.has(type));

  if (missingTypes.length > 0) {
    errors.push(
      `question bank must cover all seven question types; missing: ${missingTypes.join(', ')}`
    );
  }

  if (errors.length > 0) {
    throw new SeedValidationError(errors);
  }
}

module.exports = {
  DEMO_AUDIO_URL,
  DEMO_PASSWORD,
  DEMO_TESTS,
  DEMO_USERS,
  MANUAL_QUESTION_TYPES,
  QUESTION_TYPES,
  SeedValidationError,
  assertDemoPassword,
  buildDemoTestDocuments,
  resolveDemoPassword,
  stableObjectId,
  validateDemoData,
};
