const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const SECRET = 'test-authoring-integration-secret-at-least-32';
process.env.JWT_SECRET = SECRET;

const { connectDatabase, disconnectDatabase } = require('../server/src/config/database');
const Test = require('../server/src/models/Test');
const app = require('../server/src/app');
const { signAccessToken } = require('../server/src/utils/jwt');

const testUri = process.env.MONGODB_TEST_URI;
const skipReason = testUri ? false : 'MONGODB_TEST_URI is not set';
const ADMIN_ID = '507f1f77bcf86cd7994395a0';
const STUDENT_ID = '507f1f77bcf86cd7994395a1';

async function withServer(run) {
  const server = app.listen(0, '127.0.0.1');

  try {
    await once(server, 'listening');
    const { port } = server.address();
    return await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function tokenFor(role, id) {
  return signAccessToken({ _id: id, role }, { secret: SECRET });
}

async function request(baseUrl, path, { method = 'GET', token, body } = {}) {
  const headers = {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  return { status: response.status, body: await response.json() };
}

test(
  'Admin test authoring: create draft, read with answers, update preserving question ids, student stays answer-free',
  { skip: skipReason },
  async (t) => {
    const stamp = Date.now();
    const createdIds = [];

    await connectDatabase({ uri: testUri, options: { maxPoolSize: 2, minPoolSize: 0 } });
    await Test.init();

    t.after(async () => {
      if (createdIds.length > 0) {
        await Test.deleteMany({ _id: { $in: createdIds } });
      }

      await disconnectDatabase();
    });

    const adminToken = tokenFor('admin', ADMIN_ID);
    const studentToken = tokenFor('student', STUDENT_ID);

    await withServer(async (baseUrl) => {
      const created = await request(baseUrl, '/api/tests', {
        method: 'POST',
        token: adminToken,
        body: {
          title: `Authoring Draft ${stamp}`,
          description: 'Integration authoring test.',
          type: 'mock',
          targetCefr: 'C1',
          skillModules: ['core', 'reading'],
          durationMinutes: 60,
          isPublished: false,
          questions: [
            {
              skill: 'core',
              part: 1,
              questionType: 'mcq_single',
              prompt: 'Choose the correct verb.',
              options: ['am', 'is', 'are'],
              correctAnswer: 'is',
            },
            {
              skill: 'reading',
              part: 2,
              questionType: 'dropdown_cloze',
              prompt: 'Complete the notice.',
              dropdownSets: [
                { prompt: 'Gap 1', options: ['opens', 'closed'], correctAnswer: 'opens' },
              ],
            },
          ],
        },
      });

      assert.equal(created.status, 201);
      createdIds.push(created.body.id);

      const createdQuestion = created.body.questions[0];
      const createdDropdown = created.body.questions[1];

      assert.equal(created.body.title, `Authoring Draft ${stamp}`);
      assert.equal(created.body.isPublished, false);
      assert.equal(created.body.questionCount, 2);
      assert.match(createdQuestion.id, /^[0-9a-f]{24}$/i);
      assert.equal(createdQuestion.correctAnswer, 'is');
      assert.match(createdDropdown.dropdownSets[0].id, /^[0-9a-f]{24}$/i);
      assert.equal(createdDropdown.dropdownSets[0].correctAnswer, 'opens');

      const defaultProjection = await Test.findById(created.body.id).lean();

      assert.equal(defaultProjection.questions[0].correctAnswer, undefined);
      assert.equal(defaultProjection.questions[1].dropdownSets[0].correctAnswer, undefined);

      const withAnswers = await Test.findById(created.body.id)
        .select('+questions.correctAnswer +questions.dropdownSets.correctAnswer')
        .lean();

      assert.equal(withAnswers.questions[0].correctAnswer, 'is');
      assert.equal(withAnswers.questions[1].dropdownSets[0].correctAnswer, 'opens');

      const adminRead = await request(baseUrl, `/api/tests/admin/${created.body.id}`, {
        token: adminToken,
      });

      assert.equal(adminRead.status, 200);
      assert.equal(adminRead.body.isPublished, false);
      assert.equal(adminRead.body.questions[0].correctAnswer, 'is');

      const studentDraftRead = await request(baseUrl, `/api/tests/${created.body.id}`, {
        token: studentToken,
      });

      assert.equal(studentDraftRead.status, 404);
      assert.deepEqual(studentDraftRead.body, { error: 'Test not found' });

      const studentAdminRead = await request(baseUrl, `/api/tests/admin/${created.body.id}`, {
        token: studentToken,
      });

      assert.equal(studentAdminRead.status, 403);
      assert.deepEqual(studentAdminRead.body, { error: 'Forbidden' });

      const updated = await request(baseUrl, `/api/tests/${created.body.id}`, {
        method: 'PUT',
        token: adminToken,
        body: {
          title: `Authoring Published ${stamp}`,
          description: 'Updated description.',
          type: 'mock',
          targetCefr: 'B2',
          skillModules: ['core', 'reading', 'speaking'],
          durationMinutes: 45,
          isPublished: true,
          questions: [
            {
              id: createdQuestion.id,
              skill: 'core',
              part: 1,
              questionType: 'mcq_single',
              prompt: 'Edited prompt.',
              options: ['was', 'were', 'are'],
              correctAnswer: 'are',
            },
            {
              id: createdDropdown.id,
              skill: 'reading',
              part: 2,
              questionType: 'dropdown_cloze',
              prompt: 'Complete the edited notice.',
              dropdownSets: [
                { prompt: 'Gap 1', options: ['opens', 'closed'], correctAnswer: 'closed' },
              ],
            },
            {
              skill: 'speaking',
              part: 1,
              questionType: 'audio_record',
              prompt: 'Introduce yourself.',
              recordTimeSeconds: 30,
            },
          ],
        },
      });

      assert.equal(updated.status, 200);
      assert.equal(updated.body.title, `Authoring Published ${stamp}`);
      assert.equal(updated.body.isPublished, true);
      assert.equal(updated.body.questionCount, 3);
      assert.equal(updated.body.questions[0].id, createdQuestion.id);
      assert.equal(updated.body.questions[0].correctAnswer, 'are');
      assert.equal(updated.body.questions[1].id, createdDropdown.id);
      assert.equal(updated.body.questions[1].dropdownSets[0].correctAnswer, 'closed');
      assert.match(updated.body.questions[2].id, /^[0-9a-f]{24}$/i);
      assert.notEqual(updated.body.questions[2].id, createdQuestion.id);
      assert.equal(updated.body.questions[2].correctAnswer, null);
      assert.equal(updated.body.questions[2].recordTimeSeconds, 30);
      assert.equal(updated.body.createdAt, created.body.createdAt);

      const stored = await Test.findById(created.body.id).lean();

      assert.equal(stored.title, `Authoring Published ${stamp}`);
      assert.equal(stored.isPublished, true);
      assert.equal(String(stored.questions[0]._id), createdQuestion.id);
      assert.equal(String(stored.questions[1]._id), createdDropdown.id);
      assert.equal(stored.questions.length, 3);

      const studentRead = await request(baseUrl, `/api/tests/${created.body.id}`, {
        token: studentToken,
      });

      assert.equal(studentRead.status, 200);
      assert.equal(studentRead.body.title, `Authoring Published ${stamp}`);
      assert.equal(studentRead.body.questionCount, 3);
      assert.equal(JSON.stringify(studentRead.body).includes('correctAnswer'), false);
      assert.equal(studentRead.body.questions[2].recordTimeSeconds, 30);
    });
  }
);
