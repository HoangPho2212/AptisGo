const JayContract = require('../../../contracts/JayContract');
const { chatCompletion } = require('./aiProvider');

const GENERATOR_SYSTEM_PROMPT =
  'You are an expert Aptis ESOL item writer. Generate original, accurate questions that exactly match the requested skill, part, questionType, CEFR level, and topic. Return ONLY valid JSON with no markdown fences or commentary.';

const DROPDOWN_TYPES = Object.freeze(['dropdown_match', 'dropdown_cloze']);

const ESSAY_WORD_LIMITS = Object.freeze({
  2: Object.freeze({ minWords: 20, maxWords: 30 }),
  3: Object.freeze({ minWords: 30, maxWords: 40 }),
  4: Object.freeze({ minWords: 120, maxWords: 150 }),
});

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {object} request
 * @returns {object}
 */
function buildQuestionShape(request) {
  const common = {
    skill: request.skill,
    part: request.part,
    questionType: request.questionType,
    prompt: '...',
  };

  switch (request.questionType) {
    case 'mcq_single':
      return {
        ...common,
        contextPassage: null,
        options: ['...', '...', '...'],
        correctAnswer: 0,
      };
    case 'dropdown_match':
    case 'dropdown_cloze':
      return {
        ...common,
        contextPassage: '...',
        dropdownSets: [
          {
            prompt: 'Gap 1',
            options: ['...', '...'],
            correctAnswer: '...',
          },
        ],
      };
    case 'sentence_order':
      return {
        ...common,
        contextPassage: '...',
        sentences: [
          { order: 1, text: '...', isFixed: true },
          { order: 2, text: '...' },
          { order: 3, text: '...' },
        ],
      };
    case 'short_fields':
      return {
        ...common,
        formFields: [{ fieldId: 'fieldId', label: 'Label', minWords: 1, maxWords: 5 }],
      };
    case 'essay_text': {
      const limits = ESSAY_WORD_LIMITS[request.part] ?? ESSAY_WORD_LIMITS[2];

      return {
        ...common,
        minWords: limits.minWords,
        maxWords: limits.maxWords,
      };
    }
    case 'audio_record': {
      const timers = JayContract.validateSpeakingTimerConfig(request.part);

      return {
        ...common,
        prepTimeSeconds: timers.prepTime,
        recordTimeSeconds: timers.recordTime,
      };
    }
    default:
      return common;
  }
}

/**
 * @param {object} request
 * @returns {string}
 */
function buildQuestionTypeConstraints(request) {
  switch (request.questionType) {
    case 'mcq_single':
      return 'Provide 2-4 plausible options as strings. "correctAnswer" MUST be the 0-based integer index (0 <= index < options.length) of the single correct option. Do not include dropdownSets, sentences, or formFields. Include contextPassage for reading/listening when useful, otherwise null.';
    case 'dropdown_match':
    case 'dropdown_cloze':
      return 'Provide a non-empty "dropdownSets" array (1-5 sets). Each set must have a non-empty "prompt", 2-4 string "options", and "correctAnswer" that exactly matches one of its option strings. Do not include a top-level correctAnswer or options. Include contextPassage where appropriate.';
    case 'sentence_order':
      return 'Provide 3-5 "sentences". Each sentence needs a positive integer "order" (1..n, all orders unique), non-empty string "text", and boolean "isFixed" (mark one anchor sentence isFixed true). Do not include correctAnswer.';
    case 'short_fields':
      return 'Provide 3-5 "formFields". Each field needs a unique non-empty string "fieldId", non-empty "label", positive integer "minWords", and integer "maxWords" at least minWords. Do not include correctAnswer.';
    case 'essay_text': {
      const limits = ESSAY_WORD_LIMITS[request.part] ?? ESSAY_WORD_LIMITS[2];

      return `Set "minWords": ${limits.minWords} and "maxWords": ${limits.maxWords} matching Aptis Writing Part ${request.part} length expectations. Do not include options or correctAnswer.`;
    }
    case 'audio_record': {
      const timers = JayContract.validateSpeakingTimerConfig(request.part);

      return `Set "prepTimeSeconds": ${timers.prepTime} and "recordTimeSeconds": ${timers.recordTime} exactly for Aptis Speaking Part ${request.part}. Do not include options or correctAnswer.`;
    }
    default:
      return 'Return a valid Aptis question object matching the exact JSON shape.';
  }
}

/**
 * @param {object} request
 * @param {{ count?: number, previousErrors?: string[] }} [options]
 * @returns {string}
 */
function buildQuestionGenerationPrompt(request, { count, previousErrors = [] } = {}) {
  const requestedCount = Number.isInteger(count) ? count : request.count;
  const shape = buildQuestionShape(request);
  const lines = [
    `Create exactly ${requestedCount} Aptis question${requestedCount === 1 ? '' : 's'}.`,
    `Target CEFR: ${request.cefr}`,
    `Skill: ${request.skill}`,
    `Part: ${request.part}`,
    `Question type: ${request.questionType}`,
    `Topic: ${request.topic}`,
    '',
    'Return ONLY a JSON array of question objects with this exact JSON shape and no extra keys:',
    JSON.stringify([shape], null, 2),
    '',
    `Aptis constraints for ${request.questionType}:`,
    buildQuestionTypeConstraints(request),
    'Each item must repeat the requested skill, part, and questionType exactly. Return valid JSON only, with no markdown fences or surrounding text.',
  ];

  const notes = Array.isArray(previousErrors)
    ? previousErrors
        .filter((entry) => typeof entry === 'string' && entry.trim() !== '')
        .slice(0, 5)
        .map((entry) => entry.trim().slice(0, 200))
    : [];

  if (notes.length > 0) {
    lines.push(
      '',
      'Previous attempt rejected some items for these reasons:',
      ...notes.map((note) => `- ${note}`),
      `Generate fresh replacement question${requestedCount === 1 ? '' : 's'} for the remaining ${requestedCount} valid item${requestedCount === 1 ? '' : 's'} and avoid these errors.`
    );
  }

  return lines.join('\n');
}

/**
 * @param {unknown} parsed
 * @returns {Array<unknown> | null}
 */
function extractQuestionArray(parsed) {
  if (Array.isArray(parsed)) {
    return parsed;
  }

  if (isPlainObject(parsed) && Array.isArray(parsed.questions)) {
    return parsed.questions;
  }

  return null;
}

/**
 * @param {string} text
 * @param {number} startIndex
 * @returns {string | null}
 */
function balancedJsonAt(text, startIndex) {
  const open = text[startIndex];
  const close = open === '[' ? ']' : '}';
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = startIndex; index < text.length; index += 1) {
    const char = text[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === open) {
      depth += 1;
    } else if (char === close) {
      depth -= 1;

      if (depth === 0) {
        return text.slice(startIndex, index + 1);
      }
    }
  }

  return null;
}

/**
 * @param {unknown} content
 * @returns {Array<unknown> | null}
 */
function parseGeneratedQuestions(content) {
  if (typeof content !== 'string' || content.trim() === '') {
    return null;
  }

  let text = content.trim();
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);

  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }

  try {
    const direct = extractQuestionArray(JSON.parse(text));

    if (direct) {
      return direct;
    }
  } catch {
    // Fall through to balanced extraction from surrounding prose.
  }

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (char !== '[' && char !== '{') {
      continue;
    }

    const candidate = balancedJsonAt(text, index);

    if (!candidate) {
      continue;
    }

    try {
      const extracted = extractQuestionArray(JSON.parse(candidate));

      if (extracted) {
        return extracted;
      }
    } catch {
      // Try the next bracket/brace position.
    }
  }

  return null;
}

/**
 * @param {unknown} item
 * @param {object} request
 * @returns {{ valid: boolean, reason?: string }}
 */
function validateGeneratedQuestion(item, request) {
  if (!isPlainObject(item)) {
    return { valid: false, reason: 'Question must be a JSON object.' };
  }

  const contract = JayContract.validateQuestionSubDoc(item);

  if (!contract.isValid) {
    return { valid: false, reason: contract.error ?? 'Question failed JayContract validation.' };
  }

  if (
    item.skill !== request.skill ||
    item.part !== request.part ||
    item.questionType !== request.questionType
  ) {
    return { valid: false, reason: 'Question does not match the requested skill/part/type.' };
  }

  if (typeof item.prompt !== 'string' || item.prompt.trim() === '') {
    return { valid: false, reason: 'Question prompt must be a non-empty string.' };
  }

  if (item.questionType === 'mcq_single') {
    if (!Array.isArray(item.options)) {
      return { valid: false, reason: 'mcq_single options must be an array.' };
    }

    if (
      !Number.isInteger(item.correctAnswer) ||
      item.correctAnswer < 0 ||
      item.correctAnswer >= item.options.length
    ) {
      return {
        valid: false,
        reason: 'mcq_single correctAnswer must be an in-range option index.',
      };
    }
  }

  if (DROPDOWN_TYPES.includes(item.questionType)) {
    if (!Array.isArray(item.dropdownSets) || item.dropdownSets.length === 0) {
      return { valid: false, reason: 'Dropdown questions require non-empty dropdownSets.' };
    }

    for (const set of item.dropdownSets) {
      if (!isPlainObject(set) || !Array.isArray(set.options)) {
        return { valid: false, reason: 'Each dropdown set requires an options array.' };
      }

      if (typeof set.correctAnswer !== 'string' || !set.options.includes(set.correctAnswer)) {
        return { valid: false, reason: 'Dropdown correctAnswer must be one of its options.' };
      }
    }
  }

  if (item.questionType === 'sentence_order') {
    if (!Array.isArray(item.sentences) || item.sentences.length === 0) {
      return { valid: false, reason: 'sentence_order requires non-empty sentences.' };
    }

    const orders = new Set();

    for (const sentence of item.sentences) {
      if (!isPlainObject(sentence) || !Number.isInteger(sentence.order) || sentence.order < 1) {
        return { valid: false, reason: 'Each sentence requires a positive integer order.' };
      }

      if (orders.has(sentence.order)) {
        return { valid: false, reason: 'Sentence orders must be unique.' };
      }

      orders.add(sentence.order);
    }
  }

  return { valid: true };
}

/**
 * Generate validated Aptis questions without saving anything. Invalid candidates
 * are dropped and one retry requests the remaining shortfall.
 *
 * @param {{ skill: string, part: number, questionType: string, cefr: string, topic: string, count: number }} request
 * @param {{ env?: NodeJS.ProcessEnv, fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{ questions: Array<object>, dropped: number }>}
 */
async function generateQuestions(request, options = {}) {
  const target = request.count;
  const questions = [];
  let dropped = 0;
  let previousErrors = [];

  for (let attempt = 0; attempt < 2 && questions.length < target; attempt += 1) {
    const needed = target - questions.length;
    const prompt = buildQuestionGenerationPrompt(request, {
      count: needed,
      previousErrors,
    });
    const content = await chatCompletion(
      [
        { role: 'system', content: GENERATOR_SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
      { env: options.env, fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs }
    );
    const parsed = parseGeneratedQuestions(content);
    const attemptErrors = [];

    if (!parsed) {
      dropped += needed;
      previousErrors = ['Response was not valid JSON containing question objects.'];
      continue;
    }

    for (const item of parsed) {
      if (questions.length >= target) {
        break;
      }

      const result = validateGeneratedQuestion(item, request);

      if (result.valid) {
        questions.push(item);
      } else {
        dropped += 1;
        attemptErrors.push(result.reason ?? 'Invalid generated question.');
      }
    }

    if (questions.length < target && attemptErrors.length === 0) {
      attemptErrors.push(`Returned fewer usable questions than the requested ${needed}.`);
    }

    previousErrors = attemptErrors;
  }

  return { questions, dropped };
}

module.exports = {
  GENERATOR_SYSTEM_PROMPT,
  buildQuestionGenerationPrompt,
  generateQuestions,
  parseGeneratedQuestions,
  validateGeneratedQuestion,
};
