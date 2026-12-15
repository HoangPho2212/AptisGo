const {
  TEST_TYPES,
  TARGET_CEFR_LEVELS,
  QUESTION_SKILLS,
  QUESTION_TYPES,
  QUESTION_PARTS,
} = require('../models/Test');
const { isObjectId } = require('./objectIdValidator');

const DROPDOWN_TYPES = Object.freeze(['dropdown_match', 'dropdown_cloze']);

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @param {string} fieldLabel
 * @param {string[]} errors
 * @returns {string | null}
 */
function optionalTrimmedString(value, fieldLabel, errors) {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== 'string') {
    errors.push(`${fieldLabel} must be a string`);
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

/**
 * @param {unknown} value
 * @param {string} fieldLabel
 * @param {string[]} errors
 * @param {number} minOptions
 * @returns {string[]}
 */
function optionList(value, fieldLabel, errors, minOptions) {
  if (!Array.isArray(value) || value.length < minOptions) {
    errors.push(`${fieldLabel} must contain at least ${minOptions} options`);
    return [];
  }

  const options = [];
  const seen = new Set();

  value.forEach((option, index) => {
    if (typeof option !== 'string' || option.trim() === '') {
      errors.push(`${fieldLabel}[${index}] must be a non-empty string`);
      return;
    }

    const trimmed = option.trim();

    if (seen.has(trimmed)) {
      errors.push(`${fieldLabel}[${index}] is a duplicate option`);
      return;
    }

    seen.add(trimmed);
    options.push(trimmed);
  });

  return options;
}

/**
 * @param {unknown} question
 * @param {string} label
 * @param {Set<string>} questionIds
 * @param {string[]} errors
 * @returns {object}
 */
function validateQuestion(question, label, questionIds, errors) {
  if (!isPlainObject(question)) {
    errors.push(`${label} must be an object`);
    return null;
  }

  const before = errors.length;
  let id;

  if (question.id !== undefined) {
    if (!isObjectId(question.id)) {
      errors.push(`${label}.id must be a 24-character hexadecimal id`);
    } else if (questionIds.has(question.id)) {
      errors.push(`${label}.id is a duplicate`);
    } else {
      questionIds.add(question.id);
      id = question.id;
    }
  }

  if (!QUESTION_SKILLS.includes(question.skill)) {
    errors.push(`${label}.skill must be one of: ${QUESTION_SKILLS.join(', ')}`);
  }

  if (!QUESTION_PARTS.includes(question.part)) {
    errors.push(`${label}.part must be one of: ${QUESTION_PARTS.join(', ')}`);
  }

  if (!QUESTION_TYPES.includes(question.questionType)) {
    errors.push(`${label}.questionType must be one of: ${QUESTION_TYPES.join(', ')}`);
  }

  let prompt = null;

  if (typeof question.prompt !== 'string' || question.prompt.trim() === '') {
    errors.push(`${label}.prompt is required`);
  } else {
    prompt = question.prompt.trim();
  }

  const contextPassage = optionalTrimmedString(
    question.contextPassage,
    `${label}.contextPassage`,
    errors
  );
  const mediaUrl = optionalTrimmedString(question.mediaUrl, `${label}.mediaUrl`, errors);

  let prepTimeSeconds = 0;

  if (question.prepTimeSeconds !== undefined) {
    if (
      !Number.isInteger(question.prepTimeSeconds) ||
      question.prepTimeSeconds < 0 ||
      question.prepTimeSeconds > 120
    ) {
      errors.push(`${label}.prepTimeSeconds must be an integer between 0 and 120`);
    } else {
      prepTimeSeconds = question.prepTimeSeconds;
    }
  }

  let recordTimeSeconds = 45;

  if (question.recordTimeSeconds !== undefined) {
    if (
      !Number.isInteger(question.recordTimeSeconds) ||
      question.recordTimeSeconds < 10 ||
      question.recordTimeSeconds > 120
    ) {
      errors.push(`${label}.recordTimeSeconds must be an integer between 10 and 120`);
    } else {
      recordTimeSeconds = question.recordTimeSeconds;
    }
  }

  let minWords = null;

  if (question.minWords !== undefined && question.minWords !== null) {
    if (!Number.isInteger(question.minWords) || question.minWords < 1) {
      errors.push(`${label}.minWords must be a positive integer`);
    } else {
      minWords = question.minWords;
    }
  }

  let maxWords = null;

  if (question.maxWords !== undefined && question.maxWords !== null) {
    if (!Number.isInteger(question.maxWords) || question.maxWords < 1) {
      errors.push(`${label}.maxWords must be a positive integer`);
    } else {
      maxWords = question.maxWords;
    }
  }

  if (minWords !== null && maxWords !== null && maxWords <= minWords) {
    errors.push(`${label}.maxWords must be greater than minWords`);
  }

  let options = [];
  let dropdownSets = [];
  let sentences = [];
  let formFields = [];
  let correctAnswer;

  if (question.questionType === 'mcq_single') {
    options = optionList(question.options, `${label}.options`, errors, 2);

    if (typeof question.correctAnswer !== 'string' || question.correctAnswer.trim() === '') {
      errors.push(`${label}.correctAnswer is required`);
    } else {
      const answer = question.correctAnswer.trim();

      if (!options.includes(answer)) {
        errors.push(`${label}.correctAnswer must be one of the options`);
      } else {
        correctAnswer = answer;
      }
    }
  }

  if (DROPDOWN_TYPES.includes(question.questionType)) {
    if (!Array.isArray(question.dropdownSets) || question.dropdownSets.length === 0) {
      errors.push(`${label}.dropdownSets must be a non-empty array`);
    } else {
      question.dropdownSets.forEach((set, index) => {
        const setLabel = `${label}.dropdownSets[${index}]`;

        if (!isPlainObject(set)) {
          errors.push(`${setLabel} must be an object`);
          return;
        }

        const setBefore = errors.length;
        let setPrompt = null;

        if (typeof set.prompt !== 'string' || set.prompt.trim() === '') {
          errors.push(`${setLabel}.prompt is required`);
        } else {
          setPrompt = set.prompt.trim();
        }

        const setOptions = optionList(set.options, `${setLabel}.options`, errors, 2);
        let setCorrectAnswer = null;

        if (typeof set.correctAnswer !== 'string' || set.correctAnswer.trim() === '') {
          errors.push(`${setLabel}.correctAnswer is required`);
        } else {
          const answer = set.correctAnswer.trim();

          if (!setOptions.includes(answer)) {
            errors.push(`${setLabel}.correctAnswer must be one of its options`);
          } else {
            setCorrectAnswer = answer;
          }
        }

        if (errors.length === setBefore) {
          dropdownSets.push({
            prompt: setPrompt,
            options: setOptions,
            correctAnswer: setCorrectAnswer,
          });
        }
      });
    }
  }

  if (question.questionType === 'sentence_order') {
    if (!Array.isArray(question.sentences) || question.sentences.length < 2) {
      errors.push(`${label}.sentences must contain at least two sentences`);
    } else {
      const orders = new Set();

      question.sentences.forEach((sentence, index) => {
        const sentenceLabel = `${label}.sentences[${index}]`;

        if (!isPlainObject(sentence)) {
          errors.push(`${sentenceLabel} must be an object`);
          return;
        }

        const sentenceBefore = errors.length;

        if (!Number.isInteger(sentence.order) || sentence.order < 1) {
          errors.push(`${sentenceLabel}.order must be a positive integer`);
        } else if (orders.has(sentence.order)) {
          errors.push(`${sentenceLabel}.order is a duplicate`);
        } else {
          orders.add(sentence.order);
        }

        let text = null;

        if (typeof sentence.text !== 'string' || sentence.text.trim() === '') {
          errors.push(`${sentenceLabel}.text must be a non-empty string`);
        } else {
          text = sentence.text.trim();
        }

        if (sentence.isFixed !== undefined && typeof sentence.isFixed !== 'boolean') {
          errors.push(`${sentenceLabel}.isFixed must be a boolean`);
        }

        if (errors.length === sentenceBefore) {
          sentences.push({
            order: sentence.order,
            text,
            isFixed: sentence.isFixed === true,
          });
        }
      });
    }
  }

  if (question.questionType === 'short_fields') {
    if (!Array.isArray(question.formFields) || question.formFields.length === 0) {
      errors.push(`${label}.formFields must be a non-empty array`);
    } else {
      const fieldIds = new Set();

      question.formFields.forEach((field, index) => {
        const fieldLabel = `${label}.formFields[${index}]`;

        if (!isPlainObject(field)) {
          errors.push(`${fieldLabel} must be an object`);
          return;
        }

        const fieldBefore = errors.length;
        let fieldId = null;

        if (typeof field.fieldId !== 'string' || field.fieldId.trim() === '') {
          errors.push(`${fieldLabel}.fieldId must be a non-empty string`);
        } else {
          fieldId = field.fieldId.trim();

          if (fieldIds.has(fieldId)) {
            errors.push(`${fieldLabel}.fieldId is a duplicate fieldId`);
          } else {
            fieldIds.add(fieldId);
          }
        }

        let fieldName = null;

        if (typeof field.label !== 'string' || field.label.trim() === '') {
          errors.push(`${fieldLabel}.label must be a non-empty string`);
        } else {
          fieldName = field.label.trim();
        }

        let minWords = 1;

        if (field.minWords !== undefined) {
          if (!Number.isInteger(field.minWords) || field.minWords < 1) {
            errors.push(`${fieldLabel}.minWords must be a positive integer`);
          } else {
            minWords = field.minWords;
          }
        }

        let maxWords = 5;

        if (field.maxWords !== undefined) {
          if (!Number.isInteger(field.maxWords) || field.maxWords < 1) {
            errors.push(`${fieldLabel}.maxWords must be a positive integer`);
          } else {
            maxWords = field.maxWords;
          }
        }

        if (maxWords < minWords) {
          errors.push(`${fieldLabel}.maxWords must be at least minWords`);
        }

        if (errors.length === fieldBefore) {
          formFields.push({
            fieldId,
            label: fieldName,
            minWords,
            maxWords,
          });
        }
      });
    }
  }

  if (errors.length > before) {
    return null;
  }

  const normalized = {
    ...(id !== undefined ? { id } : {}),
    skill: question.skill,
    part: question.part,
    questionType: question.questionType,
    prompt,
    contextPassage,
    mediaUrl,
    prepTimeSeconds,
    recordTimeSeconds,
    minWords,
    maxWords,
    options,
    dropdownSets,
    sentences,
    formFields,
  };

  if (correctAnswer !== undefined) {
    normalized.correctAnswer = correctAnswer;
  }

  return normalized;
}

/**
 * Validate an admin create/update test body and return an allowlisted,
 * normalized document payload. All problems are collected so one response can
 * report every authoring error.
 *
 * @param {unknown} body
 * @returns {{
 *   value: {
 *     title: string,
 *     description: string | null,
 *     type: 'diagnostic' | 'mock' | 'practice',
 *     targetCefr: 'B1' | 'B2' | 'C1',
 *     skillModules: string[],
 *     durationMinutes: number,
 *     isPublished: boolean,
 *     questions: Array<object>
 *   } | null,
 *   errors: string[]
 * }}
 */
function validateTestAuthoringBody(body) {
  if (!isPlainObject(body)) {
    return { value: null, errors: ['request body must be a JSON object'] };
  }

  const errors = [];
  let title = null;

  if (typeof body.title !== 'string' || body.title.trim() === '') {
    errors.push('title must be a non-empty string');
  } else {
    title = body.title.trim();
  }

  const description = optionalTrimmedString(body.description, 'description', errors);
  const type = body.type;

  if (!TEST_TYPES.includes(type)) {
    errors.push(`type must be one of: ${TEST_TYPES.join(', ')}`);
  }

  let targetCefr = 'B2';

  if (body.targetCefr !== undefined) {
    if (!TARGET_CEFR_LEVELS.includes(body.targetCefr)) {
      errors.push(`targetCefr must be one of: ${TARGET_CEFR_LEVELS.join(', ')}`);
    } else {
      targetCefr = body.targetCefr;
    }
  }

  const skillModules = [];

  if (body.skillModules !== undefined) {
    if (!Array.isArray(body.skillModules)) {
      errors.push('skillModules must be an array');
    } else {
      const seen = new Set();

      body.skillModules.forEach((skill, index) => {
        if (!QUESTION_SKILLS.includes(skill)) {
          errors.push(`skillModules[${index}] must be one of: ${QUESTION_SKILLS.join(', ')}`);
        } else if (seen.has(skill)) {
          errors.push(`skillModules[${index}] is a duplicate`);
        } else {
          seen.add(skill);
          skillModules.push(skill);
        }
      });
    }
  }

  let durationMinutes = null;

  if (!Number.isInteger(body.durationMinutes) || body.durationMinutes <= 0) {
    errors.push('durationMinutes must be a positive integer');
  } else {
    durationMinutes = body.durationMinutes;
  }

  let isPublished = true;

  if (body.isPublished !== undefined) {
    if (typeof body.isPublished !== 'boolean') {
      errors.push('isPublished must be a boolean');
    } else {
      isPublished = body.isPublished;
    }
  }

  const questions = [];
  let questionsAreArray = true;

  if (body.questions === undefined) {
    // Treated as [] and validated by the published-empty rule below.
  } else if (!Array.isArray(body.questions)) {
    errors.push('questions must be an array');
    questionsAreArray = false;
  } else {
    const questionIds = new Set();

    body.questions.forEach((question, index) => {
      const normalized = validateQuestion(question, `questions[${index}]`, questionIds, errors);

      if (normalized) {
        questions.push(normalized);
      }
    });
  }

  if (
    isPublished &&
    (questions.length === 0 || !questionsAreArray || body.questions === undefined)
  ) {
    errors.push('questions must contain at least one question when isPublished is true');
  }

  if (errors.length > 0) {
    return { value: null, errors };
  }

  return {
    value: {
      title,
      description,
      type,
      targetCefr,
      skillModules,
      durationMinutes,
      isPublished,
      questions,
    },
    errors: [],
  };
}

module.exports = {
  validateTestAuthoringBody,
};
