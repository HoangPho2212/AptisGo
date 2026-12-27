const test = require('node:test');
const assert = require('node:assert/strict');

const { connectDatabase, disconnectDatabase } = require('../server/src/config/database');
const Test = require('../server/src/models/Test');
const User = require('../server/src/models/User');
const { serializePlacementTest } = require('../server/src/controllers/testController');
const { verifyPassword } = require('../server/src/utils/password');
const {
  DEMO_PASSWORD,
  DEMO_TESTS,
  DEMO_USERS,
  buildDemoTestDocuments,
} = require('../server/src/seeds/demoData');
const { seedDemo } = require('../server/src/seeds/seedDemo');

const testUri = process.env.MONGODB_TEST_URI;
const skipReason = testUri ? false : 'MONGODB_TEST_URI is not set';

const SEEDED_EMAILS = DEMO_USERS.map((user) => user.email);
const SEEDED_TITLES = DEMO_TESTS.map((entry) => entry.title);
const ANSWER_KEY_PROJECTION = '+questions.correctAnswer +questions.dropdownSets.correctAnswer';

async function withDatabase(callback) {
  await connectDatabase({ uri: testUri, options: { maxPoolSize: 2, minPoolSize: 0 } });

  try {
    return await callback();
  } finally {
    await disconnectDatabase();
  }
}

async function removeSeededDocuments() {
  await withDatabase(async () => {
    await User.deleteMany({ email: { $in: SEEDED_EMAILS } });
    await Test.deleteMany({ title: { $in: SEEDED_TITLES } });
  });
}

function questionTypesOf(questions) {
  return [...new Set(questions.map((question) => question.questionType))].sort();
}

test(
  'seedDemo creates demo accounts and the question bank, then updates them in place',
  { skip: skipReason, timeout: 120000 },
  async (t) => {
    await removeSeededDocuments();
    t.after(removeSeededDocuments);

    const first = await seedDemo({ uri: testUri, password: DEMO_PASSWORD });

    assert.equal(first.dryRun, false);
    assert.equal(first.usesDefaultPassword, true);
    assert.deepEqual([...first.users.created].sort(), [...SEEDED_EMAILS].sort());
    assert.deepEqual(first.users.updated, []);
    assert.deepEqual([...first.tests.created].sort(), [...SEEDED_TITLES].sort());
    assert.deepEqual(first.tests.updated, []);
    assert.deepEqual(first.duplicates, []);

    const snapshot = await withDatabase(async () => {
      const users = await User.find({ email: { $in: SEEDED_EMAILS } }).select('+password');
      const tests = await Test.find({ title: { $in: SEEDED_TITLES } });

      assert.equal(users.length, DEMO_USERS.length);
      assert.equal(tests.length, DEMO_TESTS.length);

      for (const expected of DEMO_USERS) {
        const stored = users.find((user) => user.email === expected.email);

        assert.ok(stored, `${expected.email} must exist`);
        assert.equal(stored.name, expected.name);
        assert.equal(stored.role, expected.role);
        assert.equal(stored.studentId, expected.studentId);
        assert.notEqual(stored.password, DEMO_PASSWORD, 'the password must be hashed');
        assert.equal(await verifyPassword(DEMO_PASSWORD, stored.password), true);
      }

      const byTitle = new Map(tests.map((entry) => [entry.title, entry]));

      for (const expected of DEMO_TESTS) {
        const stored = byTitle.get(expected.title);

        assert.ok(stored, `${expected.title} must exist`);
        assert.equal(stored.type, expected.type);
        assert.equal(stored.targetCefr, expected.targetCefr);
        assert.equal(stored.durationMinutes, expected.durationMinutes);
        assert.equal(stored.isPublished, true);
        assert.equal(stored.questions.length, expected.questions.length);
        assert.deepEqual(questionTypesOf(stored.questions), questionTypesOf(expected.questions));

        for (const question of stored.questions) {
          assert.match(String(question._id), /^[0-9a-f]{24}$/);
        }
      }

      const diagnostic = byTitle.get('Placement Diagnostic (demo)');
      assert.equal(diagnostic.questions.length, 5);
      assert.equal(
        diagnostic.questions.some((question) => question.questionType === 'audio_record'),
        false
      );
      assert.equal(byTitle.get('Mock Exam B2 (demo)').questions.length, 8);
      assert.equal(byTitle.get('Practice Booster B1 (demo)').questions.length, 4);

      const withKeys = await Test.findOne({ title: 'Placement Diagnostic (demo)' })
        .select(ANSWER_KEY_PROJECTION)
        .lean();
      const coreQuestion = withKeys.questions.find(
        (question) => question.questionType === 'mcq_single' && question.skill === 'core'
      );
      const listeningQuestion = withKeys.questions.find(
        (question) => question.skill === 'listening'
      );
      const clozeQuestion = withKeys.questions.find(
        (question) => question.questionType === 'dropdown_cloze'
      );

      assert.equal(coreQuestion.correctAnswer, 'goes');
      assert.equal(listeningQuestion.correctAnswer, 'At a train station');
      assert.equal(clozeQuestion.dropdownSets[0].correctAnswer, 'opens');

      const placement = await Test.findOne({ type: 'diagnostic', isPublished: true })
        .sort({ createdAt: -1, _id: -1 })
        .select('-questions.correctAnswer -questions.dropdownSets.correctAnswer')
        .lean();
      const serialized = JSON.stringify(serializePlacementTest(placement));

      assert.equal(serialized.includes('correctAnswer'), false);
      assert.equal(serialized.includes('/audio/demo-listening.wav'), true);

      return {
        userIds: Object.fromEntries(users.map((user) => [user.email, String(user._id)])),
        testIds: Object.fromEntries(tests.map((entry) => [entry.title, String(entry._id)])),
        questionIds: Object.fromEntries(
          tests.map((entry) => [
            entry.title,
            entry.questions.map((question) => String(question._id)),
          ])
        ),
      };
    });

    const second = await seedDemo({ uri: testUri, password: DEMO_PASSWORD });

    assert.equal(second.dryRun, false);
    assert.deepEqual(second.users.created, []);
    assert.deepEqual([...second.users.updated].sort(), [...SEEDED_EMAILS].sort());
    assert.deepEqual(second.tests.created, []);
    assert.deepEqual([...second.tests.updated].sort(), [...SEEDED_TITLES].sort());
    assert.deepEqual(second.duplicates, []);

    const afterSecondRun = await withDatabase(async () => {
      const users = await User.find({ email: { $in: SEEDED_EMAILS } }).select('+password');
      const tests = await Test.find({ title: { $in: SEEDED_TITLES } });

      assert.equal(users.length, DEMO_USERS.length);
      assert.equal(tests.length, DEMO_TESTS.length);

      for (const user of users) {
        assert.equal(await verifyPassword(DEMO_PASSWORD, user.password), true);
      }

      for (const entry of tests) {
        assert.deepEqual(
          entry.questions.map((question) => String(question._id)),
          snapshot.questionIds[entry.title]
        );
        assert.equal(String(entry._id), snapshot.testIds[entry.title]);
      }

      for (const user of users) {
        assert.equal(String(user._id), snapshot.userIds[user.email]);
      }

      return buildDemoTestDocuments();
    });

    assert.equal(afterSecondRun.length, 3, 'a second run must not duplicate the bank');

    const dryRun = await seedDemo({ uri: testUri, password: DEMO_PASSWORD, dryRun: true });

    assert.equal(dryRun.dryRun, true);
    assert.deepEqual(dryRun.users.created, []);
    assert.deepEqual(dryRun.tests.created, []);

    await withDatabase(async () => {
      assert.equal(await User.countDocuments({ email: { $in: SEEDED_EMAILS } }), 3);
      assert.equal(await Test.countDocuments({ title: { $in: SEEDED_TITLES } }), 3);
    });
  }
);

test('seedDemo refuses a remote host and an unusable password', { skip: skipReason }, async () => {
  await assert.rejects(
    () =>
      seedDemo({
        uri: 'mongodb://db.example.com:27017/aptis-go-test',
        password: DEMO_PASSWORD,
      }),
    /allow-remote/i
  );

  await assert.rejects(
    () => seedDemo({ uri: testUri, password: 'short' }),
    /at least 8 characters/i
  );

  await assert.rejects(
    () => seedDemo({ uri: 'postgres://127.0.0.1:5432/aptis-go-test', password: DEMO_PASSWORD }),
    /must start with mongodb/i
  );
});
