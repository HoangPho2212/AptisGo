const test = require('node:test');
const assert = require('node:assert/strict');

const { AiProviderError } = require('../server/src/services/aiProvider');
const {
  GENERATOR_SYSTEM_PROMPT,
  buildQuestionGenerationPrompt,
  generateQuestions,
  parseGeneratedQuestions,
  validateGeneratedQuestion,
} = require('../server/src/services/questionGeneratorService');

const ENV = Object.freeze({
  AI_ENABLED: 'true',
  AI_BASE_URL: 'http://provider.example.test/v1',
  AI_API_KEY: 'generator-test-key',
  AI_MODEL: 'generator-test-model',
});

const BASE_REQUEST = Object.freeze({
  skill: 'core',
  part: 1,
  questionType: 'mcq_single',
  cefr: 'B2',
  topic: 'second conditional',
  count: 2,
});

const VALID_MCQ = Object.freeze({
  skill: 'core',
  part: 1,
  questionType: 'mcq_single',
  prompt: 'Choose the correct option: If I ___ more time, I would travel.',
  contextPassage: null,
  options: ['had', 'have', 'will have'],
  correctAnswer: 0,
});

function makePrompt(overrides = {}, options = {}) {
  return buildQuestionGenerationPrompt({ ...BASE_REQUEST, ...overrides }, options);
}

function validRequest(overrides = {}) {
  return { ...BASE_REQUEST, ...overrides };
}

function providerReply(content) {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => ({ choices: [{ message: { content } }] }),
    text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
  };
}

function captureFetch(responses) {
  const calls = [];

  return {
    calls,
    fetchImpl: async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      const next = responses[Math.min(calls.length - 1, responses.length - 1)];

      if (next instanceof Error) {
        throw next;
      }

      return next;
    },
  };
}

test('buildQuestionGenerationPrompt carries the exact JSON shape, topic, CEFR, count, and constraints', () => {
  assert.equal(typeof GENERATOR_SYSTEM_PROMPT, 'string');
  assert.match(GENERATOR_SYSTEM_PROMPT, /JSON/i);

  const prompt = buildQuestionGenerationPrompt(validRequest());

  assert.match(prompt, /second conditional/);
  assert.match(prompt, /B2/);
  assert.match(prompt, /mcq_single/);
  assert.match(prompt, /skill.*core/i);
  assert.match(prompt, /part.*1/i);
  assert.match(prompt, /"options"/);
  assert.match(prompt, /"correctAnswer"/);
  assert.match(prompt, /0-based/i);
  assert.match(prompt, /JSON array/i);
  assert.match(prompt, /2/);
  assert.match(prompt, /Aptis/i);
});

test('buildQuestionGenerationPrompt includes type-specific Aptis constraints', () => {
  const dropdown = makePrompt({
    skill: 'reading',
    part: 2,
    questionType: 'dropdown_cloze',
  });

  assert.match(dropdown, /dropdown_cloze/);
  assert.match(dropdown, /"dropdownSets"/);
  assert.match(dropdown, /"options"/);
  assert.match(dropdown, /"correctAnswer"/);
  assert.match(dropdown, /exactly.*option/i);

  const sentence = makePrompt({
    skill: 'reading',
    part: 2,
    questionType: 'sentence_order',
  });

  assert.match(sentence, /sentence_order/);
  assert.match(sentence, /"sentences"/);
  assert.match(sentence, /"order"/);
  assert.match(sentence, /unique/i);
  assert.match(sentence, /"isFixed"/);

  const shortFields = makePrompt({
    skill: 'writing',
    part: 1,
    questionType: 'short_fields',
  });

  assert.match(shortFields, /short_fields/);
  assert.match(shortFields, /"formFields"/);
  assert.match(shortFields, /"fieldId"/);
  assert.match(shortFields, /"label"/);
  assert.match(shortFields, /"minWords"/);
  assert.match(shortFields, /"maxWords"/);

  const essay = makePrompt({
    skill: 'writing',
    part: 2,
    questionType: 'essay_text',
  });

  assert.match(essay, /essay_text/);
  assert.match(essay, /20/);
  assert.match(essay, /30/);

  const speakingPart4 = makePrompt({
    skill: 'speaking',
    part: 4,
    questionType: 'audio_record',
  });

  assert.match(speakingPart4, /audio_record/);
  assert.match(speakingPart4, /"prepTimeSeconds": 60/);
  assert.match(speakingPart4, /"recordTimeSeconds": 120/);

  const speakingPart2 = makePrompt({
    skill: 'speaking',
    part: 2,
    questionType: 'audio_record',
  });

  assert.match(speakingPart2, /"prepTimeSeconds": 0/);
  assert.match(speakingPart2, /"recordTimeSeconds": 45/);
});

test('buildQuestionGenerationPrompt supports retry count and previous rejection notes', () => {
  const prompt = buildQuestionGenerationPrompt(validRequest(), {
    count: 1,
    previousErrors: ['mcq correctAnswer index out of range'],
  });

  assert.match(prompt, /1 Aptis question/i);
  assert.match(prompt, /previous/i);
  assert.match(prompt, /correctAnswer index out of range/);
  assert.match(prompt, /second conditional/);
});

test('parseGeneratedQuestions accepts arrays, question envelopes, fences, and prose-wrapped JSON', () => {
  const first = { prompt: 'One' };
  const second = { prompt: 'Two' };

  assert.deepEqual(parseGeneratedQuestions(JSON.stringify([first, second])), [first, second]);
  assert.deepEqual(parseGeneratedQuestions(JSON.stringify({ questions: [first] })), [first]);
  assert.deepEqual(parseGeneratedQuestions('```json\n' + JSON.stringify([first]) + '\n```'), [
    first,
  ]);
  assert.deepEqual(
    parseGeneratedQuestions('Here are your questions:\n' + JSON.stringify([first]) + '\nEnjoy!'),
    [first]
  );

  for (const invalid of [null, undefined, '', 'not json', '{"questions":"nope"}', '{}']) {
    assert.equal(parseGeneratedQuestions(invalid), null, String(invalid));
  }
});

test('validateGeneratedQuestion enforces JayContract, request match, and MCQ index integrity', () => {
  const valid = validateGeneratedQuestion(VALID_MCQ, validRequest());

  assert.equal(valid.valid, true);
  assert.equal(
    validateGeneratedQuestion({ ...VALID_MCQ, correctAnswer: 2 }, validRequest()).valid,
    true
  );

  for (const item of [
    { ...VALID_MCQ, correctAnswer: 3 },
    { ...VALID_MCQ, correctAnswer: -1 },
    { ...VALID_MCQ, correctAnswer: 1.5 },
    { ...VALID_MCQ, correctAnswer: 'had' },
    { ...VALID_MCQ, options: 'had, have' },
    { ...VALID_MCQ, prompt: '   ' },
    { ...VALID_MCQ, prompt: null },
    { ...VALID_MCQ, skill: 'reading' },
    { ...VALID_MCQ, part: 2 },
    { ...VALID_MCQ, questionType: 'short_fields' },
  ]) {
    assert.equal(
      validateGeneratedQuestion(item, validRequest()).valid,
      false,
      JSON.stringify(item)
    );
  }

  assert.equal(validateGeneratedQuestion(null, validRequest()).valid, false);
  assert.equal(
    validateGeneratedQuestion({ ...VALID_MCQ, questionType: 'unknown' }, validRequest()).valid,
    false
  );
});

test('validateGeneratedQuestion enforces dropdown keys in options and sentence-order uniqueness', () => {
  const dropdownRequest = validRequest({
    skill: 'reading',
    part: 2,
    questionType: 'dropdown_cloze',
  });
  const dropdown = {
    skill: 'reading',
    part: 2,
    questionType: 'dropdown_cloze',
    prompt: 'Complete the notice.',
    contextPassage: 'The library resumes normal hours next week.',
    dropdownSets: [
      { prompt: 'Gap 1', options: ['opens', 'closed'], correctAnswer: 'opens' },
      { prompt: 'Gap 2', options: ['until', 'during'], correctAnswer: 'until' },
    ],
  };

  assert.equal(validateGeneratedQuestion(dropdown, dropdownRequest).valid, true);
  assert.equal(
    validateGeneratedQuestion(
      {
        ...dropdown,
        dropdownSets: [{ prompt: 'Gap 1', options: ['opens', 'closed'], correctAnswer: 'later' }],
      },
      dropdownRequest
    ).valid,
    false
  );
  assert.equal(
    validateGeneratedQuestion({ ...dropdown, dropdownSets: [] }, dropdownRequest).valid,
    false
  );

  const sentenceRequest = validRequest({
    skill: 'reading',
    part: 2,
    questionType: 'sentence_order',
  });
  const sentence = {
    skill: 'reading',
    part: 2,
    questionType: 'sentence_order',
    prompt: 'Put the sentences in order.',
    sentences: [
      { order: 1, text: 'First.', isFixed: true },
      { order: 2, text: 'Second.' },
      { order: 3, text: 'Third.' },
    ],
  };

  assert.equal(validateGeneratedQuestion(sentence, sentenceRequest).valid, true);

  for (const sentences of [
    [],
    [
      { order: 1, text: 'First.' },
      { order: 1, text: 'Duplicate.' },
    ],
    [
      { order: 0, text: 'Zero.' },
      { order: 1, text: 'One.' },
    ],
    [{ order: 1.5, text: 'Float.' }],
    [{ order: 1, text: 'First.' }, null],
  ]) {
    assert.equal(
      validateGeneratedQuestion({ ...sentence, sentences }, sentenceRequest).valid,
      false,
      JSON.stringify(sentences)
    );
  }
});

test('validateGeneratedQuestion relies on JayContract for speaking part 4 prep timing', () => {
  const speakingRequest = validRequest({
    skill: 'speaking',
    part: 4,
    questionType: 'audio_record',
  });
  const base = {
    skill: 'speaking',
    part: 4,
    questionType: 'audio_record',
    prompt: 'Talk about a memorable journey.',
    prepTimeSeconds: 60,
    recordTimeSeconds: 120,
  };

  assert.equal(validateGeneratedQuestion(base, speakingRequest).valid, true);
  assert.equal(
    validateGeneratedQuestion({ ...base, prepTimeSeconds: 30 }, speakingRequest).valid,
    false
  );
});

test('generateQuestions returns valid items without retrying when the first response is complete', async () => {
  const second = {
    ...VALID_MCQ,
    prompt: 'Choose the correct option: If she ___ earlier, she would join.',
  };
  const provider = captureFetch([providerReply(JSON.stringify([VALID_MCQ, second]))]);
  const result = await generateQuestions(validRequest(), {
    env: ENV,
    fetchImpl: provider.fetchImpl,
  });

  assert.deepEqual(result, { questions: [VALID_MCQ, second], dropped: 0 });
  assert.equal(provider.calls.length, 1);
  assert.equal(provider.calls[0].body.model, 'generator-test-model');
  assert.equal(provider.calls[0].body.messages.length, 2);
  assert.equal(provider.calls[0].body.messages[0].role, 'system');
  assert.equal(provider.calls[0].body.messages[1].role, 'user');
  assert.match(provider.calls[0].body.messages[1].content, /second conditional/);
  assert.equal(
    provider.calls[0].body.messages.some((message) => message.role === 'system'),
    true
  );
});

test('generateQuestions drops invalid items and retries once for replacements', async () => {
  const invalidIndex = { ...VALID_MCQ, prompt: 'Bad index.', correctAnswer: 9 };
  const replacement = {
    ...VALID_MCQ,
    prompt: 'Replace: Choose the correct option: If they ___ earlier, they would catch it.',
  };
  const provider = captureFetch([
    providerReply(JSON.stringify([VALID_MCQ, invalidIndex])),
    providerReply(JSON.stringify([replacement])),
  ]);
  const result = await generateQuestions(validRequest(), {
    env: ENV,
    fetchImpl: provider.fetchImpl,
  });

  assert.deepEqual(result, { questions: [VALID_MCQ, replacement], dropped: 1 });
  assert.equal(provider.calls.length, 2);
  assert.match(provider.calls[1].body.messages[1].content, /previous/i);
  assert.match(provider.calls[1].body.messages[1].content, /correctAnswer|index|reject/i);
});

test('generateQuestions makes at most one retry and keeps only valid items', async () => {
  const invalid = { ...VALID_MCQ, correctAnswer: 9 };
  const provider = captureFetch([
    providerReply(JSON.stringify([invalid])),
    providerReply(JSON.stringify([invalid])),
  ]);
  const result = await generateQuestions(validRequest({ count: 1 }), {
    env: ENV,
    fetchImpl: provider.fetchImpl,
  });

  assert.deepEqual(result, { questions: [], dropped: 2 });
  assert.equal(provider.calls.length, 2);
});

test('generateQuestions retries a malformed response once and parses the replacement', async () => {
  const provider = captureFetch([
    providerReply('this is not JSON'),
    providerReply(JSON.stringify([VALID_MCQ])),
  ]);
  const result = await generateQuestions(validRequest({ count: 1 }), {
    env: ENV,
    fetchImpl: provider.fetchImpl,
  });

  assert.deepEqual(result, { questions: [VALID_MCQ], dropped: 1 });
  assert.equal(provider.calls.length, 2);
});

test('generateQuestions retries a short valid response to fill the requested count', async () => {
  const second = { ...VALID_MCQ, prompt: 'Second valid question.' };
  const provider = captureFetch([
    providerReply(JSON.stringify([VALID_MCQ])),
    providerReply(JSON.stringify([second])),
  ]);
  const result = await generateQuestions(validRequest(), {
    env: ENV,
    fetchImpl: provider.fetchImpl,
  });

  assert.deepEqual(result, { questions: [VALID_MCQ, second], dropped: 0 });
  assert.equal(provider.calls.length, 2);
});

test('generateQuestions ignores extra valid items beyond count', async () => {
  const second = { ...VALID_MCQ, prompt: 'Extra question.' };
  const provider = captureFetch([providerReply(JSON.stringify([VALID_MCQ, second]))]);
  const result = await generateQuestions(validRequest({ count: 1 }), {
    env: ENV,
    fetchImpl: provider.fetchImpl,
  });

  assert.deepEqual(result, { questions: [VALID_MCQ], dropped: 0 });
  assert.equal(provider.calls.length, 1);
});

test('generateQuestions propagates provider errors without swallowing them', async () => {
  const provider = captureFetch([
    {
      ok: false,
      status: 400,
      statusText: '400',
      json: async () => ({ error: { message: 'invalid model' } }),
      text: async () => JSON.stringify({ error: { message: 'invalid model' } }),
    },
  ]);

  await assert.rejects(
    () =>
      generateQuestions(validRequest({ count: 1 }), {
        env: ENV,
        fetchImpl: provider.fetchImpl,
      }),
    (error) =>
      error instanceof AiProviderError &&
      error.code === 'AI_REQUEST_REJECTED' &&
      error.status === 400
  );
  assert.equal(provider.calls.length, 1);
});
