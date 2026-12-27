const test = require('node:test');
const assert = require('node:assert/strict');

const {
  MAX_MARKER_TOKENS,
  MAX_WRITING_ANSWER_CHARS,
  WRITING_MARKER_SYSTEM_PROMPT,
  buildWritingMarkerPrompt,
  gradePlacementWriting,
  parseWritingMarkerScore,
} = require('../server/src/services/placementWritingMarkerService');

const TEST_ID = '507f1f77bcf86cd799439a01';
const WRITING_ID = '507f1f77bcf86cd799439a02';
const SPEAKING_ID = '507f1f77bcf86cd799439a03';

const STUB_ENV = Object.freeze({
  AI_ENABLED: 'true',
  AI_BASE_URL: 'http://stub.example.test/v1',
  AI_API_KEY: 'stub-secret-key',
  AI_MODEL: 'stub-model',
});

const WRITING_QUESTION = {
  _id: WRITING_ID,
  skill: 'writing',
  part: 2,
  questionType: 'essay_text',
  prompt: 'Write a short email to your tutor explaining why you missed the workshop.',
  minWords: 20,
  maxWords: 30,
};

const SPEAKING_QUESTION = {
  _id: SPEAKING_ID,
  skill: 'speaking',
  part: 1,
  questionType: 'audio_record',
  prompt: 'Introduce yourself.',
};

const TEST = {
  _id: TEST_ID,
  title: 'Placement Diagnostic (demo)',
  type: 'diagnostic',
  questions: [WRITING_QUESTION],
};

function makeDetail(overrides = {}) {
  return {
    questionId: WRITING_ID,
    skill: 'writing',
    part: 2,
    questionType: 'essay_text',
    submittedAnswer: 'Dear tutor, I missed the workshop because I was unwell. I will catch up.',
    wordCount: 15,
    isCorrect: null,
    autoScore: 0,
    lecturerScore: null,
    lecturerFeedback: null,
    ...overrides,
  };
}

function makeResult(overrides = {}) {
  return {
    details: [makeDetail()],
    skillScores: { core: 50, reading: 40, listening: 30, writing: null, speaking: null },
    autoScore: 120,
    manualScore: null,
    totalScore: null,
    status: 'pending_review',
    ...overrides,
  };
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

function providerError(status, message) {
  return {
    ok: false,
    status,
    statusText: String(status),
    json: async () => ({ error: { message } }),
    text: async () => JSON.stringify({ error: { message } }),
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

test('writing marker exports bounded token/size caps and a JSON rubric prompt', () => {
  assert.equal(MAX_WRITING_ANSWER_CHARS, 1200);
  assert.equal(MAX_MARKER_TOKENS, 80);
  assert.match(WRITING_MARKER_SYSTEM_PROMPT, /JSON/i);
  assert.match(WRITING_MARKER_SYSTEM_PROMPT, /0-50|0–50/);
  assert.match(WRITING_MARKER_SYSTEM_PROMPT, /A1/);
  assert.match(WRITING_MARKER_SYSTEM_PROMPT, /C1/);
  assert.match(WRITING_MARKER_SYSTEM_PROMPT, /short/i);
  assert.match(WRITING_MARKER_SYSTEM_PROMPT, /"score"/);

  const prompt = buildWritingMarkerPrompt(WRITING_QUESTION, '  My short email.  ');

  assert.match(prompt, /Write a short email to your tutor/i);
  assert.match(prompt, /20-30 words/i);
  assert.match(prompt, /My short email\./);
});

test('buildWritingMarkerPrompt truncates overlong responses to save tokens', () => {
  const longAnswer = `${'a'.repeat(MAX_WRITING_ANSWER_CHARS)}TAIL_MARKER`;
  const prompt = buildWritingMarkerPrompt(WRITING_QUESTION, longAnswer);

  assert.equal(prompt.includes('TAIL_MARKER'), false);
  assert.match(prompt, /a{1200}/);
});

test('parseWritingMarkerScore accepts strict integer JSON and fenced JSON only', () => {
  assert.equal(parseWritingMarkerScore('{"score": 38}'), 38);
  assert.equal(parseWritingMarkerScore('```json\n{"score": 0}\n```'), 0);
  assert.equal(parseWritingMarkerScore(' {"score": 50} '), 50);

  for (const invalid of [
    null,
    undefined,
    '',
    'not json',
    'I would give it 38',
    '{"score": "38"}',
    '{"score": 38.5}',
    '{"score": -1}',
    '{"score": 51}',
    '{"score": null}',
    '[]',
  ]) {
    assert.equal(parseWritingMarkerScore(invalid), null, String(invalid));
  }
});

test('gradePlacementWriting marks a short email via Gemini and completes the placement result', async () => {
  const stub = captureFetch([providerReply('{"score": 36}')]);
  const result = makeResult();
  const graded = await gradePlacementWriting({
    test: TEST,
    result,
    env: STUB_ENV,
    fetchImpl: stub.fetchImpl,
  });

  assert.equal(graded.applied, true);
  assert.equal(graded.score, 36);
  assert.equal(graded.result.status, 'completed');
  assert.equal(graded.result.skillScores.writing, 36);
  assert.deepEqual(graded.result.skillScores, {
    core: 50,
    reading: 40,
    listening: 30,
    writing: 36,
    speaking: null,
  });
  assert.equal(graded.result.autoScore, 120);
  assert.equal(graded.result.manualScore, null);
  assert.equal(graded.result.totalScore, 106);
  assert.equal(graded.result.details[0].submittedAnswer, makeDetail().submittedAnswer);

  assert.equal(stub.calls.length, 1);
  const [call] = stub.calls;

  assert.equal(call.url, 'http://stub.example.test/v1/chat/completions');
  assert.equal(call.body.model, 'stub-model');
  assert.equal(call.body.max_tokens, MAX_MARKER_TOKENS);
  assert.equal(call.body.temperature, 0);
  assert.equal(call.init.headers.Authorization, 'Bearer stub-secret-key');
  assert.equal(call.body.messages.length, 2);
  assert.equal(call.body.messages[0].role, 'system');
  assert.equal(call.body.messages[1].role, 'user');
  assert.match(call.body.messages[1].content, /Write a short email/i);
  assert.match(call.body.messages[1].content, /Dear tutor/i);
  assert.equal(JSON.stringify(graded).includes('stub-secret-key'), false);
});

test('gradePlacementWriting keeps pending review when another manual question remains', async () => {
  const stub = captureFetch([providerReply('{"score": 32}')]);
  const result = makeResult({
    details: [
      makeDetail(),
      makeDetail({
        questionId: SPEAKING_ID,
        skill: 'speaking',
        part: 1,
        questionType: 'audio_record',
        submittedAnswer: null,
        mediaUrl: '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm',
      }),
    ],
  });
  const graded = await gradePlacementWriting({
    test: { ...TEST, questions: [WRITING_QUESTION, SPEAKING_QUESTION] },
    result,
    env: STUB_ENV,
    fetchImpl: stub.fetchImpl,
  });

  assert.equal(graded.applied, true);
  assert.equal(graded.result.status, 'pending_review');
  assert.equal(graded.result.skillScores.writing, 32);
  assert.equal(graded.result.totalScore, null);
  assert.equal(stub.calls.length, 1);
});

test('gradePlacementWriting falls back safely on provider errors, invalid scores, and disabled AI', async () => {
  const original = makeResult();
  const cases = [
    {
      label: 'invalid score',
      env: STUB_ENV,
      responses: [providerReply('{"score": 99}')],
    },
    {
      label: 'malformed body',
      env: STUB_ENV,
      responses: [providerReply('not json')],
    },
    {
      label: 'provider error',
      env: STUB_ENV,
      responses: [providerError(400, 'bad model')],
    },
    {
      label: 'disabled',
      env: { AI_ENABLED: 'false' },
      responses: [],
    },
  ];

  for (const entry of cases) {
    const stub = captureFetch(entry.responses);
    const graded = await gradePlacementWriting({
      test: TEST,
      result: original,
      env: entry.env,
      fetchImpl: stub.fetchImpl,
    });

    assert.equal(graded.applied, false, entry.label);
    assert.equal(graded.result, original, entry.label);
    assert.equal(typeof graded.error, 'string', entry.label);
    assert.equal(graded.result.status, 'pending_review', entry.label);
    assert.equal(graded.result.skillScores.writing, null, entry.label);
    if (entry.label === 'disabled') {
      assert.equal(stub.calls.length, 0);
    }
  }
});

test('gradePlacementWriting does nothing without a non-empty writing answer', async () => {
  const stub = captureFetch([providerReply('{"score": 40}')]);
  const emptyResult = makeResult({ details: [makeDetail({ submittedAnswer: '   ' })] });
  const graded = await gradePlacementWriting({
    test: TEST,
    result: emptyResult,
    env: STUB_ENV,
    fetchImpl: stub.fetchImpl,
  });

  assert.equal(graded.applied, false);
  assert.equal(graded.result, emptyResult);
  assert.equal(stub.calls.length, 0);
});
