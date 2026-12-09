const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const SECRET = 'test-list-integration-secret-at-least-32';
process.env.JWT_SECRET = SECRET;

const { connectDatabase, disconnectDatabase } = require('../server/src/config/database');
const Test = require('../server/src/models/Test');
const app = require('../server/src/app');
const { signAccessToken } = require('../server/src/utils/jwt');

const testUri = process.env.MONGODB_TEST_URI;
const skipReason = testUri ? false : 'MONGODB_TEST_URI is not set';
const STUDENT_ID = '507f1f77bcf86cd7994390d1';

/**
 * @param {{
 *   title: string,
 *   type: 'diagnostic'|'mock'|'practice',
 *   targetCefr: 'B1'|'B2'|'C1',
 *   isPublished: boolean,
 *   questionCount?: number
 * }} input
 * @returns {object}
 */
function createTest({ title, type, targetCefr, isPublished, questionCount = 1 }) {
  return {
    title,
    description: `List integration ${type}`,
    type,
    targetCefr,
    skillModules: ['core', 'reading'],
    durationMinutes: 30,
    isPublished,
    questions: Array.from({ length: questionCount }, (_value, index) => ({
      skill: 'core',
      part: 1,
      questionType: 'mcq_single',
      prompt: `Question ${index + 1}`,
      options: ['am', 'is', 'are'],
      correctAnswer: 'is',
    })),
  };
}

test(
  'GET /api/tests lists only published papers, filters by type, and hides answers',
  { skip: skipReason },
  async (t) => {
    const stamp = Date.now();
    const titles = {
      diagnostic: `list-diagnostic-${stamp}`,
      mock: `list-mock-${stamp}`,
      practice: `list-practice-${stamp}`,
      unpublished: `list-unpublished-${stamp}`,
    };

    await connectDatabase({ uri: testUri, options: { maxPoolSize: 2, minPoolSize: 0 } });
    await Test.init();

    // Insertion order is also the newest-first order: practice, mock, diagnostic.
    const diagnostic = await Test.create(
      createTest({
        title: titles.diagnostic,
        type: 'diagnostic',
        targetCefr: 'B2',
        isPublished: true,
        questionCount: 3,
      })
    );
    const mock = await Test.create(
      createTest({
        title: titles.mock,
        type: 'mock',
        targetCefr: 'B2',
        isPublished: true,
        questionCount: 2,
      })
    );
    const practice = await Test.create(
      createTest({
        title: titles.practice,
        type: 'practice',
        targetCefr: 'B1',
        isPublished: true,
      })
    );
    await Test.create(
      createTest({
        title: titles.unpublished,
        type: 'mock',
        targetCefr: 'B2',
        isPublished: false,
      })
    );

    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;
    const token = signAccessToken({ _id: STUDENT_ID, role: 'student' }, { secret: SECRET });

    const originalFind = Test.find;
    let findCalls = 0;

    Test.find = function countedFind(...args) {
      findCalls += 1;
      return originalFind.apply(this, args);
    };

    t.after(async () => {
      Test.find = originalFind;
      await Test.deleteMany({ title: { $in: Object.values(titles) } });
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      await disconnectDatabase();
    });

    const request = (url) =>
      fetch(`${baseUrl}${url}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

    const warmup = await request('/api/tests');
    assert.equal(warmup.status, 200);
    findCalls = 0;

    const started = performance.now();
    const listResponse = await request('/api/tests');
    const elapsedMs = performance.now() - started;
    const listBody = await listResponse.json();

    t.diagnostic(
      `test list response ${elapsedMs.toFixed(1)}ms with ${findCalls} Test.find call(s)`
    );

    assert.equal(listResponse.status, 200);
    assert.equal(findCalls, 1, 'the list route must issue exactly one Test.find query');
    assert.ok(elapsedMs < 500, `test list took ${elapsedMs.toFixed(1)}ms, expected <500ms`);
    assert.equal(listBody.count, listBody.tests.length);

    const ours = listBody.tests.filter((item) => Object.values(titles).includes(item.title));

    assert.deepEqual(
      ours.map((item) => item.title),
      [titles.practice, titles.mock, titles.diagnostic],
      'published papers must be newest first'
    );
    assert.equal(
      ours.some((item) => item.title === titles.unpublished),
      false,
      'unpublished papers must not be listed'
    );
    assert.deepEqual(
      ours.map((item) => item.questionCount),
      [1, 2, 3]
    );
    assert.deepEqual(
      ours.map((item) => item.id),
      [practice._id.toString(), mock._id.toString(), diagnostic._id.toString()]
    );

    for (const item of listBody.tests) {
      assert.deepEqual(Object.keys(item).sort(), [
        'description',
        'durationMinutes',
        'id',
        'questionCount',
        'skillModules',
        'targetCefr',
        'title',
        'type',
      ]);
      assert.match(item.id, /^[0-9a-f]{24}$/);
      assert.ok(['diagnostic', 'mock', 'practice'].includes(item.type));
    }

    const serialized = JSON.stringify(listBody);
    assert.equal(serialized.includes('correctAnswer'), false);
    assert.equal(serialized.includes('dropdownSets'), false);
    assert.equal(serialized.includes('"questions"'), false);
    assert.equal(serialized.includes('"isPublished"'), false);
    assert.equal(serialized.includes('"createdAt"'), false);
    assert.equal(serialized.includes('"_id"'), false);

    findCalls = 0;
    const filtered = await request('/api/tests?type=mock');
    const filteredBody = await filtered.json();

    assert.equal(filtered.status, 200);
    assert.equal(findCalls, 1);
    assert.ok(filteredBody.tests.some((item) => item.title === titles.mock));
    assert.ok(filteredBody.tests.every((item) => item.type === 'mock'));
    assert.equal(
      filteredBody.tests.some((item) => item.title === titles.practice),
      false
    );

    const alias = await request('/api/tests?type=placement');
    const aliasBody = await alias.json();

    assert.equal(alias.status, 200);
    assert.ok(aliasBody.tests.some((item) => item.title === titles.diagnostic));
    assert.ok(aliasBody.tests.every((item) => item.type === 'diagnostic'));

    findCalls = 0;
    const invalid = await request('/api/tests?type=essay');

    assert.equal(invalid.status, 400);
    assert.equal(findCalls, 0, 'validation must reject before the database call');
  }
);
