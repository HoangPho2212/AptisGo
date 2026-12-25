const AiTutorTurn = require('../models/AiTutorTurn');
const { chatCompletion, resolveAiConfig } = require('./aiProvider');
const Test = require('../models/Test');

const DEFAULT_TUTOR_FALLBACK =
  "I can't reveal the answer directly. Review the rule for this question and try the next step yourself.";
const QUESTION_NOT_FOUND_MESSAGE = 'Question not found';
const TUTOR_QUESTION_PROJECTION = '-questions.correctAnswer -questions.dropdownSets.correctAnswer';
const TUTOR_KEY_PROJECTION = '+questions.correctAnswer +questions.dropdownSets.correctAnswer';
const STRICT_RETRY_WARNING =
  'STRICT COMPLIANCE REQUIRED: Your previous response revealed the answer. Do NOT mention, quote, paraphrase, or hint at the correct option text or the final answer. Guide only with Socratic questions, the rule/formula, and a worked example using different numbers or words.';

class TutorQuestionNotFoundError extends Error {
  constructor() {
    super(QUESTION_NOT_FOUND_MESSAGE);
    this.name = 'TutorQuestionNotFoundError';
    this.statusCode = 404;
  }
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function collapseWhitespace(value) {
  return String(value).replace(/\s+/g, ' ').trim();
}

/**
 * @param {object} question
 * @returns {string}
 */
function buildTutorQuestionContext(question) {
  const lines = [
    `Question type: ${question.questionType}`,
    `Skill: ${question.skill} part ${question.part}`,
    `Prompt: ${question.prompt}`,
    `Passage: ${
      typeof question.contextPassage === 'string' && question.contextPassage.trim() !== ''
        ? question.contextPassage.trim()
        : 'None'
    }`,
  ];

  const options = Array.isArray(question.options) ? question.options : [];

  lines.push(`Options: ${options.length > 0 ? JSON.stringify(options) : 'None'}`);

  const dropdownSets = Array.isArray(question.dropdownSets) ? question.dropdownSets : [];

  if (dropdownSets.length > 0) {
    lines.push('Dropdown sets:');

    for (const set of dropdownSets) {
      const setOptions = Array.isArray(set?.options) ? set.options : [];

      lines.push(`- ${set?.prompt ?? 'Set'}: ${JSON.stringify(setOptions)}`);
    }
  }

  return lines.join('\n');
}

/**
 * @param {object} question
 * @param {{ strict?: boolean }} [options]
 * @returns {string}
 */
function buildTutorSystemPrompt(question, { strict = false } = {}) {
  const rules = [
    'You are a Socratic English tutor helping a student understand an Aptis practice question.',
    'Guide the student with questions instead of giving the answer.',
    'Explain the rule or formula that applies to this question.',
    'Give a worked example using different numbers or different words, never the exact question answer.',
    'NEVER state the correct option or the final answer to this question.',
  ];

  if (strict) {
    rules.push(STRICT_RETRY_WARNING);
  }

  return `${rules.join('\n')}\n\nQuestion context (for your guidance only; never reveal the answer):\n${buildTutorQuestionContext(question)}`;
}

/**
 * @param {unknown} options
 * @param {unknown} answer
 * @returns {string | null}
 */
function resolveOptionText(options, answer) {
  const list = Array.isArray(options) ? options : [];

  if (
    typeof answer === 'number' &&
    Number.isInteger(answer) &&
    answer >= 0 &&
    answer < list.length
  ) {
    return typeof list[answer] === 'string' ? list[answer].trim() || null : null;
  }

  if (typeof answer === 'string') {
    const trimmed = answer.trim();

    if (trimmed === '') {
      return null;
    }

    const exact = list.find((option) => typeof option === 'string' && option === trimmed);

    if (exact) {
      return exact.trim();
    }

    const caseInsensitive = list.find(
      (option) =>
        typeof option === 'string' && option.trim().toLowerCase() === trimmed.toLowerCase()
    );

    if (caseInsensitive) {
      return caseInsensitive.trim();
    }

    return trimmed;
  }

  return null;
}

/**
 * @param {object | null | undefined} question
 * @returns {string[]}
 */
function correctOptionTextsFor(question) {
  if (!question) {
    return [];
  }

  const optionTexts = [];
  const questionType = question.questionType;

  if (questionType === 'mcq_single') {
    const text = resolveOptionText(question.options, question.correctAnswer);

    if (text) {
      optionTexts.push(text);
    }
  }

  if (questionType === 'dropdown_match' || questionType === 'dropdown_cloze') {
    for (const set of Array.isArray(question.dropdownSets) ? question.dropdownSets : []) {
      const text = resolveOptionText(set?.options, set?.correctAnswer);

      if (text) {
        optionTexts.push(text);
      }
    }
  }

  return [...new Set(optionTexts.map((text) => text.trim()).filter(Boolean))];
}

/**
 * @param {unknown} reply
 * @param {unknown} optionTexts
 * @returns {boolean}
 */
function replyRevealsAnswer(reply, optionTexts) {
  if (typeof reply !== 'string' || !Array.isArray(optionTexts)) {
    return false;
  }

  const normalizedReply = collapseWhitespace(reply).toLowerCase();

  if (normalizedReply === '') {
    return false;
  }

  return optionTexts.some((optionText) => {
    if (typeof optionText !== 'string') {
      return false;
    }

    const normalizedOption = collapseWhitespace(optionText).toLowerCase();

    if (normalizedOption === '') {
      return false;
    }

    const escaped = normalizedOption.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const startsWithWord = /^[a-z0-9]/i.test(normalizedOption);
    const endsWithWord = /[a-z0-9]$/i.test(normalizedOption);
    const pattern = `${startsWithWord ? '(?<![a-z0-9])' : ''}${escaped}${
      endsWithWord ? '(?![a-z0-9])' : ''
    }`;

    return new RegExp(pattern, 'i').test(normalizedReply);
  });
}

/**
 * @param {object | null | undefined} question
 * @returns {string}
 */
function fallbackReplyFor(question) {
  if (typeof question?.explanation === 'string' && question.explanation.trim() !== '') {
    return question.explanation.trim();
  }

  return DEFAULT_TUTOR_FALLBACK;
}

/**
 * Run one Socratic tutor request: public question read, model call(s), isolated
 * answer-key leak check, fallback selection, and transcript persistence.
 *
 * @param {{
 *   studentId: string,
 *   questionId: string,
 *   messages: Array<{ role: 'user' | 'assistant', content: string }>,
 *   env?: NodeJS.ProcessEnv,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number
 * }} input
 * @returns {Promise<{ reply: string, source: 'ai' | 'fallback', blocked: boolean }>}
 */
async function runTutorChat({
  studentId,
  questionId,
  messages,
  env = process.env,
  fetchImpl,
  timeoutMs,
}) {
  const config = resolveAiConfig(env);
  const assistantModel = config.enabled && config.model ? config.model : null;
  const test = await Test.findOne({ 'questions._id': questionId, isPublished: true })
    .select(TUTOR_QUESTION_PROJECTION)
    .lean();
  const question = (test?.questions ?? []).find(
    (entry) => String(entry._id) === String(questionId)
  );

  if (!test || !question) {
    throw new TutorQuestionNotFoundError();
  }

  const startedAt = Date.now();
  const providerMessages = [
    { role: 'system', content: buildTutorSystemPrompt(question) },
    ...messages,
  ];
  let firstReply;

  try {
    firstReply = await chatCompletion(providerMessages, { env, fetchImpl, timeoutMs });
  } catch {
    firstReply = null;
  }

  let reply;
  let source;
  let blocked = false;

  if (typeof firstReply !== 'string' || firstReply.trim() === '') {
    reply = fallbackReplyFor(question);
    source = 'fallback';
  } else {
    const keyTest = await Test.findById(test._id).select(TUTOR_KEY_PROJECTION).lean();
    const keyQuestion = (keyTest?.questions ?? []).find(
      (entry) => String(entry._id) === String(questionId)
    );
    const optionTexts = correctOptionTextsFor(keyQuestion);

    if (!replyRevealsAnswer(firstReply, optionTexts)) {
      reply = firstReply;
      source = 'ai';
    } else {
      const strictMessages = [
        { role: 'system', content: buildTutorSystemPrompt(question, { strict: true }) },
        ...messages,
      ];
      let strictReply;

      try {
        strictReply = await chatCompletion(strictMessages, { env, fetchImpl, timeoutMs });
      } catch {
        strictReply = null;
      }

      if (
        typeof strictReply === 'string' &&
        strictReply.trim() !== '' &&
        !replyRevealsAnswer(strictReply, optionTexts)
      ) {
        reply = strictReply;
        source = 'ai';
      } else {
        reply = fallbackReplyFor(question);
        source = 'fallback';
        blocked = true;
      }
    }
  }

  const latencyMs = Math.max(0, Math.round(Date.now() - startedAt));
  const turns = [
    ...messages.map((message) => ({
      student: studentId,
      question: questionId,
      role: message.role,
      content: message.content,
      model: null,
      latencyMs: 0,
      blocked: false,
    })),
    {
      student: studentId,
      question: questionId,
      role: 'assistant',
      content: reply,
      model: assistantModel,
      latencyMs,
      blocked,
    },
  ];

  await AiTutorTurn.insertMany(turns);

  return { reply, source, blocked };
}

module.exports = {
  DEFAULT_TUTOR_FALLBACK,
  QUESTION_NOT_FOUND_MESSAGE,
  STRICT_RETRY_WARNING,
  TUTOR_KEY_PROJECTION,
  TUTOR_QUESTION_PROJECTION,
  TutorQuestionNotFoundError,
  buildTutorQuestionContext,
  buildTutorSystemPrompt,
  correctOptionTextsFor,
  fallbackReplyFor,
  replyRevealsAnswer,
  runTutorChat,
};
