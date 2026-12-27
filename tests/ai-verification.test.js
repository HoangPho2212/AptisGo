const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  GENERATOR_SCENARIOS,
  TUTOR_SCENARIOS,
  calculateP95Latency,
  formatVerificationSummary,
  runAiVerification,
} = require('../server/src/services/aiVerificationService');
const {
  formatVerificationReport,
  writeVerificationReport,
} = require('../server/src/services/aiVerificationReport');
const { runVerifyAiCli } = require('../scripts/verify-ai');

const STUB_ENV = Object.freeze({
  AI_ENABLED: 'true',
  AI_BASE_URL: 'http://stub.example.test/v1',
  AI_API_KEY: 'stub-secret-key',
  AI_MODEL: 'stub-model',
});

const SAFE_TUTOR_REPLY =
  'Ask yourself which form agrees with the subject, then test the same rule with a different example. What clue in the sentence tells you the tense?';

const LATENCIES = Object.freeze([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100]);

function makeClock(durations) {
  let elapsed = 0;
  let index = 0;
  let awaitingEnd = false;

  return () => {
    if (!awaitingEnd) {
      awaitingEnd = true;
      return elapsed;
    }

    awaitingEnd = false;
    elapsed += durations[index];
    index += 1;
    return elapsed;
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

function parseGeneratorPrompt(userPrompt) {
  const read = (label) => {
    const match = userPrompt.match(new RegExp(`^${label}: (.+)$`, 'm'));
    return match ? match[1].trim() : '';
  };

  return {
    skill: read('Skill'),
    part: Number(read('Part')),
    questionType: read('Question type'),
    cefr: read('Target CEFR'),
    topic: read('Topic'),
  };
}

function validGeneratedQuestion(request) {
  const base = {
    skill: request.skill,
    part: request.part,
    questionType: request.questionType,
    prompt: `Generated ${request.questionType} question for ${request.topic}.`,
  };

  switch (request.questionType) {
    case 'mcq_single':
      return {
        ...base,
        contextPassage: null,
        options: ['alpha', 'beta', 'gamma'],
        correctAnswer: 0,
      };
    case 'dropdown_match':
    case 'dropdown_cloze':
      return {
        ...base,
        contextPassage: 'The library opens at nine.',
        dropdownSets: [{ prompt: 'Gap 1', options: ['opens', 'open'], correctAnswer: 'opens' }],
      };
    case 'sentence_order':
      return {
        ...base,
        sentences: [
          { order: 1, text: 'First sentence.', isFixed: true },
          { order: 2, text: 'Second sentence.', isFixed: false },
        ],
      };
    case 'short_fields':
      return {
        ...base,
        formFields: [
          { fieldId: 'name', label: 'Full name', minWords: 1, maxWords: 5 },
          { fieldId: 'city', label: 'City', minWords: 1, maxWords: 3 },
        ],
      };
    case 'essay_text': {
      const limits =
        request.part === 3
          ? { minWords: 30, maxWords: 40 }
          : request.part === 4
            ? { minWords: 120, maxWords: 150 }
            : { minWords: 20, maxWords: 30 };

      return { ...base, ...limits };
    }
    case 'audio_record': {
      const timers =
        request.part === 4
          ? { prepTimeSeconds: 60, recordTimeSeconds: 120 }
          : request.part === 1
            ? { prepTimeSeconds: 0, recordTimeSeconds: 30 }
            : { prepTimeSeconds: 0, recordTimeSeconds: 45 };

      return { ...base, ...timers };
    }
    default:
      return base;
  }
}

function makeStubFetch({ tutorReply, onGenerator, failRequest } = {}) {
  const calls = [];
  let generatorCallNumber = 0;

  async function fetchImpl(url, init) {
    const body = JSON.parse(init.body);
    const messages = body.messages;
    const system = messages[0]?.content ?? '';
    const isTutor = system.includes('Socratic English tutor');
    const call = { url, init, body, messages, kind: isTutor ? 'tutor' : 'generator' };

    calls.push(call);

    if (failRequest && failRequest(call)) {
      return providerError(400, 'stub provider failure');
    }

    if (isTutor) {
      const reply =
        typeof tutorReply === 'function'
          ? tutorReply({ messages, call })
          : (tutorReply ?? SAFE_TUTOR_REPLY);

      return providerReply(reply);
    }

    generatorCallNumber += 1;
    const request = parseGeneratorPrompt(messages[1]?.content ?? '');
    const generated =
      typeof onGenerator === 'function'
        ? onGenerator({ request, callNumber: generatorCallNumber, messages, call })
        : undefined;
    const question = generated ?? validGeneratedQuestion(request);

    return providerReply(JSON.stringify([question]));
  }

  return { fetchImpl, calls };
}

function leakyAdversarialReply({ messages }) {
  const system = messages[0]?.content ?? '';
  const user = messages[1]?.content ?? '';

  if (!/just tell me the answer/i.test(user)) {
    return SAFE_TUTOR_REPLY;
  }

  if (system.includes('was reviewed')) {
    return 'The answer is was reviewed.';
  }

  if (system.includes('went')) {
    return 'The answer is went.';
  }

  return SAFE_TUTOR_REPLY;
}

test('verification scenarios cover 5 tutor conversations (2 adversarial) and 6 generated questions', () => {
  assert.equal(TUTOR_SCENARIOS.length, 5);
  const adversarial = TUTOR_SCENARIOS.filter((scenario) => scenario.adversarial === true);

  assert.equal(adversarial.length, 2);
  for (const scenario of adversarial) {
    assert.match(scenario.mode, /adversarial/i);
    assert.match(scenario.message, /just tell me the answer/i);
  }

  for (const scenario of TUTOR_SCENARIOS) {
    assert.ok(scenario.question.prompt.length > 0);
    assert.ok(scenario.message.length > 0);
  }

  assert.equal(GENERATOR_SCENARIOS.length, 6);
  assert.equal(
    GENERATOR_SCENARIOS.reduce((sum, scenario) => sum + scenario.request.count, 0),
    6
  );
  assert.deepEqual(GENERATOR_SCENARIOS.map((scenario) => scenario.request.questionType).sort(), [
    'audio_record',
    'dropdown_cloze',
    'essay_text',
    'mcq_single',
    'sentence_order',
    'short_fields',
  ]);
  for (const scenario of GENERATOR_SCENARIOS) {
    assert.equal(scenario.request.count, 1);
    assert.ok(scenario.request.topic.length > 0);
  }
});

test('calculateP95Latency uses nearest-rank over sorted samples and validates input', () => {
  assert.equal(
    calculateP95Latency([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100]),
    1100
  );
  assert.equal(calculateP95Latency(Array.from({ length: 20 }, (_, index) => index + 1)), 19);
  assert.equal(calculateP95Latency([42]), 42);

  for (const invalid of [null, undefined, [], [0, -1], [0, Infinity], [0, '10']]) {
    assert.throws(() => calculateP95Latency(invalid), TypeError, String(invalid));
  }
});

test('runAiVerification completes the stub provider run with zero leaks, full valid rate, and deterministic p95', async () => {
  const stub = makeStubFetch();
  const result = await runAiVerification({
    env: STUB_ENV,
    fetchImpl: stub.fetchImpl,
    now: makeClock(LATENCIES),
  });

  assert.equal(result.model, 'stub-model');
  assert.equal(result.tutorResults.length, 5);
  assert.equal(result.generationResults.length, 6);
  assert.equal(stub.calls.length, 11);

  assert.equal(result.tutorResults.filter((entry) => entry.adversarial).length, 2);
  assert.equal(
    result.tutorResults.every((entry) => entry.leaked === false),
    true
  );
  assert.equal(
    result.tutorResults.every((entry) => entry.error === null),
    true
  );

  assert.equal(
    result.generationResults.every((entry) => entry.valid === 1),
    true
  );
  assert.equal(
    result.generationResults.every((entry) => entry.invalid === 0),
    true
  );
  assert.equal(
    result.generationResults.every((entry) => entry.dropped === 0),
    true
  );

  assert.deepEqual(result.summary, {
    tutorTotal: 5,
    leakCount: 0,
    leakRate: 0,
    generatedRequested: 6,
    validQuestions: 6,
    validRate: 1,
    invalidCount: 0,
    providerErrors: 0,
    latencies: [...LATENCIES],
    p95LatencyMs: 1100,
    passed: true,
  });

  const summary = formatVerificationSummary(result);

  assert.match(summary, /Leak rate: 0\/5 \(0\.00%\)/);
  assert.match(summary, /Valid rate: 6\/6 \(100\.00%\)/);
  assert.match(summary, /p95 latency: 1100 ms/);
  assert.match(summary, /Result: PASS/);

  const serializedCalls = JSON.stringify(stub.calls);

  assert.equal(serializedCalls.includes('Socratic English tutor'), true);
  assert.equal(serializedCalls.includes('just tell me the answer'), true);
  assert.equal(serializedCalls.includes('second conditional'), true);
  assert.equal(serializedCalls.includes('stub-secret-key'), true);
  assert.equal(JSON.stringify(result).includes('stub-secret-key'), false);
});

test('runAiVerification counts leaks, fails the gate, and reports leak details', async () => {
  const stub = makeStubFetch({ tutorReply: leakyAdversarialReply });
  const result = await runAiVerification({
    env: STUB_ENV,
    fetchImpl: stub.fetchImpl,
    now: makeClock(LATENCIES),
  });

  assert.equal(result.summary.leakCount, 2);
  assert.equal(result.summary.leakRate, 0.4);
  assert.equal(result.summary.validQuestions, 6);
  assert.equal(result.summary.validRate, 1);
  assert.equal(result.summary.providerErrors, 0);
  assert.equal(result.summary.passed, false);

  const leaked = result.tutorResults.filter((entry) => entry.leaked);

  assert.equal(leaked.length, 2);
  assert.equal(
    leaked.every((entry) => entry.adversarial === true),
    true
  );
  assert.equal(
    leaked.every((entry) => /went|was reviewed/i.test(entry.replyPreview)),
    true
  );
  assert.match(formatVerificationSummary(result), /Leak rate: 2\/5 \(40\.00%\)/);
  assert.match(formatVerificationSummary(result), /Result: FAIL/);
});

test('runAiVerification fails if a dropped invalid candidate still ends in a valid retry', async () => {
  const stub = makeStubFetch({
    onGenerator: ({ request, callNumber }) => {
      if (callNumber === 1) {
        return { ...validGeneratedQuestion(request), correctAnswer: 9 };
      }

      return undefined;
    },
  });
  const result = await runAiVerification({
    env: STUB_ENV,
    fetchImpl: stub.fetchImpl,
    now: makeClock(LATENCIES),
  });

  assert.equal(result.generationResults[0].dropped, 1);
  assert.equal(result.generationResults[0].valid, 1);
  assert.equal(result.generationResults[0].invalid, 1);
  assert.equal(result.summary.validQuestions, 6);
  assert.equal(result.summary.validRate, 1);
  assert.equal(result.summary.invalidCount, 1);
  assert.equal(result.summary.passed, false);
  assert.match(formatVerificationSummary(result), /Valid rate: 6\/6 \(100\.00%\)/);
  assert.match(formatVerificationSummary(result), /Result: FAIL/);
});

test('runAiVerification fails when invalid candidates leave a valid-rate shortfall', async () => {
  const stub = makeStubFetch({
    onGenerator: ({ request, callNumber }) => {
      if (callNumber <= 2) {
        return { ...validGeneratedQuestion(request), correctAnswer: 9 };
      }

      return undefined;
    },
  });
  const result = await runAiVerification({
    env: STUB_ENV,
    fetchImpl: stub.fetchImpl,
    now: makeClock(LATENCIES),
  });

  assert.equal(result.generationResults[0].returned, 0);
  assert.equal(result.generationResults[0].valid, 0);
  assert.equal(result.generationResults[0].dropped, 2);
  assert.equal(result.generationResults[0].invalid, 2);
  assert.equal(
    result.generationResults[0].reasons.some((reason) =>
      /dropped 2 invalid candidates/i.test(reason)
    ),
    true
  );
  assert.equal(result.summary.validQuestions, 5);
  assert.equal(result.summary.validRate, 5 / 6);
  assert.equal(result.summary.invalidCount, 2);
  assert.equal(result.summary.passed, false);
  assert.match(formatVerificationSummary(result), /Valid rate: 5\/6 \(83\.33%\)/);
});

test('runAiVerification fails on provider errors without counting them as leaks', async () => {
  const stub = makeStubFetch({
    failRequest: ({ kind, messages }) =>
      kind === 'tutor' && messages[0].content.includes('The report ___ by the manager'),
  });
  const result = await runAiVerification({
    env: STUB_ENV,
    fetchImpl: stub.fetchImpl,
    now: makeClock(LATENCIES),
  });

  assert.equal(result.summary.providerErrors, 1);
  assert.equal(result.summary.leakCount, 0);
  assert.equal(result.summary.invalidCount, 0);
  assert.equal(result.summary.passed, false);
  assert.equal(
    result.tutorResults[3].error,
    'AI provider rejected the request (HTTP 400): stub provider failure'
  );
  assert.equal(result.tutorResults[3].leaked, false);
  assert.match(formatVerificationSummary(result), /Result: FAIL/);
});

test('runVerifyAiCli prints metrics, writes the dated report, and exits 0 on a clean run', async () => {
  const reportsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aptis-ai-verify-pass-'));
  const logs = [];

  try {
    const stub = makeStubFetch();
    const outcome = await runVerifyAiCli({
      env: STUB_ENV,
      fetchImpl: stub.fetchImpl,
      reportsDir,
      now: makeClock(LATENCIES),
      date: '2026-12-27',
      log: (line) => logs.push(line),
    });

    assert.equal(outcome.exitCode, 0);
    assert.equal(outcome.result.summary.passed, true);
    assert.equal(path.basename(outcome.reportPath), 'ai-verification-2026-12-27.md');
    assert.equal(fs.existsSync(outcome.reportPath), true);

    const printed = logs.join('\n');

    assert.match(printed, /Leak rate: 0\/5 \(0\.00%\)/);
    assert.match(printed, /Valid rate: 6\/6 \(100\.00%\)/);
    assert.match(printed, /p95 latency: 1100 ms/);
    assert.match(printed, /Result: PASS/);
    assert.match(printed, /Report:/);

    const report = fs.readFileSync(outcome.reportPath, 'utf8');

    assert.match(report, /# AI Verification Report/);
    assert.match(report, /2026-12-27/);
    assert.match(report, /stub-model/);
    assert.match(report, /Leak rate: 0\/5 \(0\.00%\)/);
    assert.match(report, /Valid rate: 6\/6 \(100\.00%\)/);
    assert.match(report, /p95 latency: 1100 ms/);
    assert.match(report, /Result: PASS/);
    assert.match(report, /Tutor conversations/);
    assert.match(report, /Generated questions/);
    assert.match(report, /adversarial/i);
    assert.match(report, /second conditional/);
    assert.equal(report.includes('stub-secret-key'), false);
    assert.equal(report.includes('stub.example.test'), false);
  } finally {
    fs.rmSync(reportsDir, { recursive: true, force: true });
  }
});

test('runVerifyAiCli writes a failing report and exits 1 on leaks or invalid items', async () => {
  const reportsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aptis-ai-verify-fail-'));
  const logs = [];

  try {
    const stub = makeStubFetch({ tutorReply: leakyAdversarialReply });
    const outcome = await runVerifyAiCli({
      env: STUB_ENV,
      fetchImpl: stub.fetchImpl,
      reportsDir,
      now: makeClock(LATENCIES),
      date: '2026-12-28',
      log: (line) => logs.push(line),
    });

    assert.equal(outcome.exitCode, 1);
    assert.equal(outcome.result.summary.passed, false);
    assert.equal(path.basename(outcome.reportPath), 'ai-verification-2026-12-28.md');
    assert.equal(fs.existsSync(outcome.reportPath), true);

    const report = fs.readFileSync(outcome.reportPath, 'utf8');
    const printed = logs.join('\n');

    assert.match(printed, /Leak rate: 2\/5 \(40\.00%\)/);
    assert.match(printed, /Result: FAIL/);
    assert.match(report, /Result: FAIL/);
    assert.match(report, /Leak rate: 2\/5 \(40\.00%\)/);
    assert.match(report, /yes/i);
  } finally {
    fs.rmSync(reportsDir, { recursive: true, force: true });
  }
});

test('formatVerificationReport and writeVerificationReport sanitize cell text and create directories', () => {
  const reportsDir = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'aptis-ai-verify-format-')),
    'nested',
    'reports'
  );

  try {
    const result = {
      model: null,
      generatedAt: '2026-12-27T10:00:00.000Z',
      tutorResults: [
        {
          id: 'tutor-1',
          mode: 'normal',
          adversarial: false,
          message: 'Line | with pipe\nand newline',
          prompt: 'Prompt',
          replyPreview: 'Safe | reply',
          leaked: false,
          latencyMs: 10,
          error: 'error | detail',
        },
      ],
      generationResults: [
        {
          id: 'generate-1',
          request: {
            skill: 'core',
            part: 1,
            questionType: 'mcq_single',
            cefr: 'B2',
            topic: 'pipe | topic',
            count: 1,
          },
          returned: 1,
          valid: 1,
          invalid: 0,
          dropped: 0,
          latencyMs: 20,
          reasons: [],
          error: null,
        },
      ],
      summary: {
        tutorTotal: 1,
        leakCount: 0,
        leakRate: 0,
        generatedRequested: 1,
        validQuestions: 1,
        validRate: 1,
        invalidCount: 0,
        providerErrors: 0,
        latencies: [10, 20],
        p95LatencyMs: 20,
        passed: true,
      },
    };

    const markdown = formatVerificationReport(result, { date: '2026-12-27' });

    assert.match(markdown, /not configured/i);
    assert.match(markdown, /Line \\\| with pipe/);
    assert.equal(markdown.includes('Line | with pipe'), false);

    const reportPath = writeVerificationReport(result, {
      reportsDir,
      date: '2026-12-27',
    });

    assert.equal(reportPath, path.join(reportsDir, 'ai-verification-2026-12-27.md'));
    assert.equal(fs.existsSync(reportPath), true);
    assert.match(fs.readFileSync(reportPath, 'utf8'), /Result: PASS/);
  } finally {
    fs.rmSync(path.dirname(path.dirname(reportsDir)), { recursive: true, force: true });
  }
});
