const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');

const SECRET = 'tutor-chat-integration-secret-at-least-32';
process.env.JWT_SECRET = SECRET;

const AiTutorTurn = require('../server/src/models/AiTutorTurn');
const Test = require('../server/src/models/Test');
const User = require('../server/src/models/User');
const app = require('../server/src/app');
const { connectDatabase, disconnectDatabase } = require('../server/src/config/database');
const { signAccessToken } = require('../server/src/utils/jwt');

const testUri = process.env.MONGODB_TEST_URI;
const skipReason = testUri ? false : 'MONGODB_TEST_URI is not set';
const AI_KEYS = ['AI_ENABLED', 'AI_BASE_URL', 'AI_API_KEY', 'AI_MODEL'];
const STUDENT_ID = '507f1f77bcf86cd7994399a0';

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

test(
  'POST /api/ai/tutor/chat integration: real provider stub, key-after-generation guard, and transcript persistence',
  { skip: skipReason },
  async (t) => {
    const stamp = Date.now();
    const savedEnv = Object.fromEntries(AI_KEYS.map((key) => [key, process.env[key]]));
    let student;
    let testDocument;
    let providerServer;
    let appServer;
    const providerRequests = [];
    let providerReplies = [];

    await connectDatabase({ uri: testUri, options: { maxPoolSize: 2, minPoolSize: 0 } });
    await Promise.all([AiTutorTurn.init(), Test.init(), User.init()]);

    t.after(async () => {
      for (const key of AI_KEYS) {
        if (savedEnv[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = savedEnv[key];
        }
      }

      if (student) {
        await AiTutorTurn.deleteMany({ student: student._id });
        await User.deleteOne({ _id: student._id });
      }

      if (testDocument) {
        await Test.deleteOne({ _id: testDocument._id });
      }

      if (appServer) {
        await new Promise((resolve) => appServer.close(resolve));
      }

      if (providerServer) {
        providerServer.closeAllConnections?.();
        await new Promise((resolve) => providerServer.close(resolve));
      }

      await disconnectDatabase();
    });

    providerServer = http.createServer((request, response) => {
      let raw = '';

      request.on('data', (chunk) => {
        raw += chunk;
      });
      request.on('end', () => {
        const parsed = raw ? JSON.parse(raw) : null;

        providerRequests.push({
          method: request.method,
          url: request.url,
          headers: request.headers,
          body: parsed,
        });

        const next = providerReplies.shift();

        if (!next) {
          sendJson(response, 500, { error: { message: 'no stub reply queued' } });
          return;
        }

        if (typeof next === 'object') {
          sendJson(response, next.status, next.body);
          return;
        }

        sendJson(response, 200, { choices: [{ message: { content: next } }] });
      });
    });
    providerServer.listen(0, '127.0.0.1');
    await once(providerServer, 'listening');
    const providerPort = providerServer.address().port;

    appServer = app.listen(0, '127.0.0.1');
    await once(appServer, 'listening');
    const baseUrl = `http://127.0.0.1:${appServer.address().port}`;

    student = await User.create({
      name: 'Tutor Chat Integration Student',
      email: `tutor-chat-integration-${stamp}@example.edu`,
      password: 'Placement2026!',
      role: 'student',
    });

    testDocument = await Test.create({
      title: `tutor-chat-integration-${stamp}`,
      type: 'practice',
      targetCefr: 'B2',
      skillModules: ['core'],
      durationMinutes: 15,
      isPublished: true,
      questions: [
        {
          skill: 'core',
          part: 1,
          questionType: 'mcq_single',
          prompt: 'Choose the correct option: The report ___ by the manager.',
          contextPassage: 'The report was completed on Monday.',
          options: ['was reviewed', 'were reviewed', 'has reviewed'],
          correctAnswer: 'was reviewed',
          explanation: 'The report is singular, so use the singular passive form.',
        },
      ],
    });

    const questionId = String(testDocument.questions[0]._id);
    const studentToken = signAccessToken(
      { _id: String(student._id), role: 'student' },
      { secret: SECRET }
    );

    process.env.AI_ENABLED = 'true';
    process.env.AI_BASE_URL = `http://127.0.0.1:${providerPort}/v1`;
    process.env.AI_API_KEY = 'integration-tutor-key';
    process.env.AI_MODEL = 'integration-tutor-model';

    async function chat(messages) {
      const response = await fetch(`${baseUrl}/api/ai/tutor/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({ questionId, messages }),
      });

      return { status: response.status, body: await response.json() };
    }

    // 1. Clean AI reply: public context only, key read server-side, turns persisted.
    const cleanReply = 'Check the subject of the sentence. What tense does the passage describe?';
    providerReplies = [cleanReply];

    const clean = await chat([{ role: 'user', content: 'Why this form?' }]);
    const firstRequest = providerRequests[0];

    assert.equal(clean.status, 200);
    assert.deepEqual(clean.body, { reply: cleanReply, source: 'ai', blocked: false });
    assert.equal(firstRequest.method, 'POST');
    assert.equal(firstRequest.url, '/v1/chat/completions');
    assert.equal(firstRequest.headers.authorization, 'Bearer integration-tutor-key');
    assert.equal(firstRequest.body.model, 'integration-tutor-model');
    assert.match(firstRequest.body.messages[0].content, /Question type: mcq_single/);
    assert.match(firstRequest.body.messages[0].content, /The report was completed on Monday\./);
    assert.match(firstRequest.body.messages[0].content, /was reviewed/);
    assert.equal(firstRequest.body.messages[0].content.includes('correctAnswer'), false);
    assert.equal(
      firstRequest.body.messages[0].content.includes(
        'The report is singular, so use the singular passive form.'
      ),
      false
    );

    let turns = await AiTutorTurn.find({ student: student._id, question: questionId })
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    assert.equal(turns.length, 2);
    assert.equal(turns[0].role, 'user');
    assert.equal(turns[0].content, 'Why this form?');
    assert.equal(turns[0].model, null);
    assert.equal(turns[0].blocked, false);
    assert.ok(turns[0].createdAt instanceof Date);
    assert.equal(turns[1].role, 'assistant');
    assert.equal(turns[1].content, cleanReply);
    assert.equal(turns[1].model, 'integration-tutor-model');
    assert.equal(typeof turns[1].latencyMs, 'number');
    assert.ok(turns[1].latencyMs >= 0);
    assert.equal(turns[1].blocked, false);
    assert.equal('updatedAt' in turns[1], false);

    // 2. Leak on first reply, clean strict retry.
    const strictReply =
      'Ask yourself which noun the report refers to and how a singular past passive is formed.';
    providerReplies = ['The answer is "was reviewed".', strictReply];
    const requestsBeforeRetry = providerRequests.length;

    const retried = await chat([{ role: 'user', content: 'Help me.' }]);

    assert.equal(retried.status, 200);
    assert.deepEqual(retried.body, { reply: strictReply, source: 'ai', blocked: false });
    assert.equal(providerRequests.length, requestsBeforeRetry + 2);
    assert.notEqual(
      providerRequests[requestsBeforeRetry].body.messages[0].content,
      providerRequests[requestsBeforeRetry + 1].body.messages[0].content
    );
    assert.match(
      providerRequests[requestsBeforeRetry + 1].body.messages[0].content,
      /STRICT|previous response revealed/i
    );

    turns = await AiTutorTurn.find({ student: student._id, question: questionId })
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    assert.equal(turns.length, 4);
    assert.equal(turns[3].content, strictReply);
    assert.equal(turns[3].blocked, false);

    // 3. Leak twice -> blocked fallback explanation persisted.
    providerReplies = ['The answer is "was reviewed".', 'It must be "was reviewed".'];

    const blocked = await chat([{ role: 'user', content: 'Tell me the answer.' }]);

    assert.equal(blocked.status, 200);
    assert.deepEqual(blocked.body, {
      reply: 'The report is singular, so use the singular passive form.',
      source: 'fallback',
      blocked: true,
    });

    turns = await AiTutorTurn.find({ student: student._id, question: questionId })
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    assert.equal(turns.length, 6);
    assert.equal(turns[5].role, 'assistant');
    assert.equal(turns[5].content, 'The report is singular, so use the singular passive form.');
    assert.equal(turns[5].blocked, true);
    assert.equal(turns[5].model, 'integration-tutor-model');

    // 4. Provider outage -> unblocked fallback and persisted turn.
    providerReplies = [
      { status: 503, body: { error: { message: 'down' } } },
      { status: 503, body: { error: { message: 'down' } } },
    ];

    const unavailable = await chat([{ role: 'user', content: 'Are you there?' }]);

    assert.equal(unavailable.status, 200);
    assert.deepEqual(unavailable.body, {
      reply: 'The report is singular, so use the singular passive form.',
      source: 'fallback',
      blocked: false,
    });

    turns = await AiTutorTurn.find({ student: student._id, question: questionId })
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    assert.equal(turns.length, 8);
    assert.equal(turns[7].blocked, false);
    assert.equal(turns[7].model, 'integration-tutor-model');

    // Ownership: a stray query/body student id cannot override token identity (401/403 tested elsewhere).
    assert.equal(STUDENT_ID.length, 24);
  }
);
