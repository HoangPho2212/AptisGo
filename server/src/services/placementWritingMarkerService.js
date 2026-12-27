const { chatCompletion } = require('./aiProvider');
const { isManualQuestion } = require('./autoMarkingService');

const MAX_WRITING_ANSWER_CHARS = 1200;
const MAX_MARKER_TOKENS = 80;

const WRITING_MARKER_SYSTEM_PROMPT =
  'You are an Aptis placement writing marker. Score the student\'s short email response on a 0-50 scale: 0-19 A1, 20-34 A2, 35-37 B1, 38-47 B2, 48-50 C1. Judge task completion, grammar, vocabulary, and organization. The response is deliberately short; do not penalize it for brevity. Return ONLY valid JSON in the form {"score": <integer 0-50>}.';

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Build the compact user prompt for one placement writing answer. The answer is
 * truncated so the free provider call stays small.
 *
 * @param {{ prompt?: string, minWords?: number, maxWords?: number }} question
 * @param {unknown} answer
 * @returns {string}
 */
function buildWritingMarkerPrompt(question, answer) {
  const prompt = typeof question?.prompt === 'string' ? question.prompt.trim() : '';
  const minWords = Number.isInteger(question?.minWords) ? question.minWords : null;
  const maxWords = Number.isInteger(question?.maxWords) ? question.maxWords : null;
  const wordExpectation =
    minWords !== null && maxWords !== null
      ? `${minWords}-${maxWords} words.`
      : maxWords !== null
        ? `At most ${maxWords} words.`
        : 'Keep the response short.';
  const response =
    typeof answer === 'string' ? answer.trim().slice(0, MAX_WRITING_ANSWER_CHARS) : '';

  return [
    `Task prompt: ${prompt}`,
    `Word expectation: ${wordExpectation}`,
    'Student response:',
    '"""',
    response,
    '"""',
  ].join('\n');
}

/**
 * @param {unknown} content
 * @returns {number | null}
 */
function parseWritingMarkerScore(content) {
  if (typeof content !== 'string' || content.trim() === '') {
    return null;
  }

  const trimmed = content.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  const text = fenced ? fenced[1].trim() : trimmed;

  let parsed;

  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  if (
    !isPlainObject(parsed) ||
    !Number.isInteger(parsed.score) ||
    parsed.score < 0 ||
    parsed.score > 50
  ) {
    return null;
  }

  return parsed.score;
}

/**
 * Grade placement Writing `essay_text` answers with the configured provider.
 * Any provider/parse failure returns `{ applied: false, error, result }` with
 * the original result untouched so the caller can fall back to lecturer review.
 *
 * @param {{
 *   test: object,
 *   result: object,
 *   env?: NodeJS.ProcessEnv,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number
 * }} input
 * @returns {Promise<{ applied: boolean, score?: number, error?: string, result: object }>}
 */
async function gradePlacementWriting({
  test,
  result,
  env = process.env,
  fetchImpl,
  timeoutMs,
} = {}) {
  const questionsById = new Map(
    (test?.questions ?? []).map((question) => [String(question._id), question])
  );
  const targets = (result?.details ?? []).filter((detail) => {
    const question = questionsById.get(String(detail.questionId));

    return (
      question &&
      question.skill === 'writing' &&
      question.questionType === 'essay_text' &&
      detail.skill === 'writing' &&
      typeof detail.submittedAnswer === 'string' &&
      detail.submittedAnswer.trim() !== ''
    );
  });

  if (targets.length === 0) {
    return {
      applied: false,
      error: 'No non-empty placement writing response to grade.',
      result,
    };
  }

  const scores = [];

  for (const detail of targets) {
    const question = questionsById.get(String(detail.questionId));

    try {
      const content = await chatCompletion(
        [
          { role: 'system', content: WRITING_MARKER_SYSTEM_PROMPT },
          { role: 'user', content: buildWritingMarkerPrompt(question, detail.submittedAnswer) },
        ],
        {
          env,
          fetchImpl,
          timeoutMs,
          maxTokens: MAX_MARKER_TOKENS,
          temperature: 0,
        }
      );
      const score = parseWritingMarkerScore(content);

      if (score === null) {
        throw new Error('AI writing marker returned an invalid score.');
      }

      scores.push(score);
    } catch (error) {
      return {
        applied: false,
        error: error?.message ?? 'AI writing marker failed.',
        result,
      };
    }
  }

  const writingScore = Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
  const gradedQuestionIds = new Set(targets.map((detail) => String(detail.questionId)));
  const hasRemainingManual = (test?.questions ?? []).some(
    (question) => isManualQuestion(question) && !gradedQuestionIds.has(String(question._id))
  );
  const status = hasRemainingManual ? 'pending_review' : 'completed';
  const skillScores = { ...result.skillScores, writing: writingScore };
  const totalScore =
    status === 'completed'
      ? (skillScores.reading ?? 0) + (skillScores.listening ?? 0) + writingScore
      : null;

  return {
    applied: true,
    score: writingScore,
    result: {
      ...result,
      status,
      skillScores,
      manualScore: null,
      totalScore,
    },
  };
}

module.exports = {
  MAX_MARKER_TOKENS,
  MAX_WRITING_ANSWER_CHARS,
  WRITING_MARKER_SYSTEM_PROMPT,
  buildWritingMarkerPrompt,
  gradePlacementWriting,
  parseWritingMarkerScore,
};
