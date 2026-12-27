const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DEMO_PASSWORD,
  DEMO_TESTS,
  DEMO_USERS,
  SeedValidationError,
  assertDemoPassword,
  buildDemoTestDocuments,
  resolveDemoPassword,
  stableObjectId,
  validateDemoData,
} = require('../server/src/seeds/demoData');
const {
  describeMongoTarget,
  mongoHostIsLocal,
  parseSeedArgs,
} = require('../server/src/seeds/seedDemo');

const QUESTION_TYPES = [
  'mcq_single',
  'dropdown_match',
  'dropdown_cloze',
  'sentence_order',
  'short_fields',
  'essay_text',
  'audio_record',
];
const MANUAL_TYPES = ['short_fields', 'essay_text', 'audio_record'];
const HEX_24 = /^[0-9a-f]{24}$/;

function cloneUsers() {
  return structuredClone(DEMO_USERS);
}

function cloneTests() {
  return structuredClone(DEMO_TESTS);
}

function testByType(tests, type) {
  return tests.find((entry) => entry.type === type);
}

test('seed data: three demo accounts cover the three workspace roles', () => {
  assert.equal(DEMO_USERS.length, 3);
  assert.deepEqual(
    DEMO_USERS.map((user) => user.role),
    ['student', 'lecturer', 'admin']
  );
  assert.deepEqual(
    DEMO_USERS.map((user) => user.email),
    ['student@aptisgo.demo', 'lecturer@aptisgo.demo', 'admin@aptisgo.demo']
  );

  const [student, lecturer, admin] = DEMO_USERS;

  assert.match(student.studentId, /^[A-Za-z0-9-]{4,20}$/);
  assert.equal(lecturer.studentId, null);
  assert.equal(admin.studentId, null);

  for (const user of DEMO_USERS) {
    assert.match(user.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/);
    assert.ok(user.name.length > 0 && user.name.length <= 80);
  }
});

test('seed data: the default demo password is usable and is not a hash', () => {
  assert.equal(DEMO_PASSWORD, 'Placement2026!');
  assert.ok(DEMO_PASSWORD.length >= 8);
  assert.ok(Buffer.byteLength(DEMO_PASSWORD) <= 72);
  assert.equal(DEMO_PASSWORD.startsWith('$2'), false);
});

test('resolveDemoPassword prefers a non-empty DEMO_SEED_PASSWORD override', () => {
  assert.equal(resolveDemoPassword({}), DEMO_PASSWORD);
  assert.equal(resolveDemoPassword({ DEMO_SEED_PASSWORD: '' }), DEMO_PASSWORD);
  assert.equal(resolveDemoPassword({ DEMO_SEED_PASSWORD: '   ' }), DEMO_PASSWORD);
  assert.equal(resolveDemoPassword({ DEMO_SEED_PASSWORD: 'AnotherDemo2026!' }), 'AnotherDemo2026!');
});

test('assertDemoPassword enforces the 8-character and 72-byte bounds', () => {
  assert.equal(assertDemoPassword('Demo2026!'), 'Demo2026!');
  assert.equal(assertDemoPassword('a'.repeat(72)), 'a'.repeat(72));

  assert.throws(() => assertDemoPassword('short'), TypeError);
  assert.throws(() => assertDemoPassword('a'.repeat(73)), TypeError);
  assert.throws(() => assertDemoPassword('đ'.repeat(37)), TypeError);
  assert.throws(() => assertDemoPassword(''), TypeError);
  assert.throws(() => assertDemoPassword(undefined), TypeError);
  assert.throws(() => assertDemoPassword(12345678), TypeError);
});

test('stableObjectId returns the same 24-hex id for the same seed', () => {
  const first = stableObjectId('aptis-go-demo:mock-b2:question:3');
  const second = stableObjectId('aptis-go-demo:mock-b2:question:3');

  assert.equal(first, second);
  assert.match(first, HEX_24);
  assert.notEqual(first, stableObjectId('aptis-go-demo:mock-b2:question:4'));
});

test('buildDemoTestDocuments keeps the three published papers separate', () => {
  const documents = buildDemoTestDocuments();

  assert.equal(documents.length, 3);
  assert.deepEqual(
    documents.map((document) => [document.title, document.type, document.durationMinutes]),
    [
      ['Placement Diagnostic (demo)', 'diagnostic', 25],
      ['Mock Exam B2 (demo)', 'mock', 40],
      ['Practice Booster B1 (demo)', 'practice', 20],
    ]
  );

  for (const document of documents) {
    assert.equal(document.isPublished, true);
    assert.ok(document.questions.length > 0);
    assert.equal(Object.hasOwn(document, 'key'), false, 'the internal key must not be persisted');
  }

  const diagnostic = testByType(documents, 'diagnostic');
  const writing = diagnostic.questions.find((question) => question.skill === 'writing');

  assert.equal(diagnostic.questions.length, 5);
  assert.equal(
    diagnostic.questions.some((question) => question.skill === 'speaking'),
    false,
    'placement must not include Speaking'
  );
  assert.equal(diagnostic.skillModules.includes('speaking'), false);
  assert.equal(writing.questionType, 'essay_text');
  assert.equal(writing.part, 2);
  assert.match(writing.prompt, /short email/i);
  assert.equal(writing.minWords, 20);
  assert.equal(writing.maxWords, 30);
  assert.equal(testByType(documents, 'mock').questions.length, 8);
  assert.equal(testByType(documents, 'practice').questions.length, 4);
});

test('buildDemoTestDocuments stamps deterministic ids on every sub-document', () => {
  const first = buildDemoTestDocuments();
  const second = buildDemoTestDocuments();

  assert.deepEqual(first, second, 'two builds must be byte-identical');

  for (const document of first) {
    for (const question of document.questions) {
      assert.match(String(question._id), HEX_24);

      for (const set of question.dropdownSets ?? []) {
        assert.match(String(set._id), HEX_24);
      }

      for (const sentence of question.sentences ?? []) {
        assert.match(String(sentence._id), HEX_24);
      }

      for (const field of question.formFields ?? []) {
        assert.match(String(field._id), HEX_24);
      }
    }
  }
});

test('buildDemoTestDocuments covers all seven question renderers', () => {
  const documents = buildDemoTestDocuments();
  const covered = new Set(
    documents.flatMap((document) => document.questions.map((question) => question.questionType))
  );

  assert.deepEqual([...covered].sort(), [...QUESTION_TYPES].sort());
});

test('every seeded question satisfies its own answer contract', () => {
  for (const document of buildDemoTestDocuments()) {
    for (const question of document.questions) {
      assert.ok(question.prompt.length > 0);

      if (question.questionType === 'mcq_single') {
        assert.ok(question.options.length >= 2);
        assert.ok(question.options.includes(question.correctAnswer));
      }

      if (
        question.questionType === 'dropdown_match' ||
        question.questionType === 'dropdown_cloze'
      ) {
        assert.ok(question.dropdownSets.length >= 1);

        for (const set of question.dropdownSets) {
          assert.ok(set.options.length >= 2);
          assert.ok(set.options.includes(set.correctAnswer));
        }
      }

      if (question.questionType === 'sentence_order') {
        assert.ok(question.sentences.length >= 3);
        assert.deepEqual(
          question.sentences.map((sentence) => sentence.order),
          question.sentences.map((_sentence, index) => index + 1)
        );
        assert.equal(question.sentences[0].isFixed, true);
        assert.equal(question.correctAnswer, undefined);
      }

      if (question.questionType === 'short_fields') {
        assert.ok(question.formFields.length >= 1);
        assert.equal(
          new Set(question.formFields.map((field) => field.fieldId)).size,
          question.formFields.length
        );
      }

      if (question.questionType === 'essay_text') {
        assert.ok(question.minWords < question.maxWords);
      }

      if (question.questionType === 'audio_record') {
        assert.ok(question.recordTimeSeconds >= 10 && question.recordTimeSeconds <= 120);
      }

      if (question.skill === 'listening') {
        assert.match(question.mediaUrl, /^\/audio\//);
      }

      if (MANUAL_TYPES.includes(question.questionType)) {
        assert.equal(question.correctAnswer, undefined);
      }
    }
  }
});

test('validateDemoData accepts the shipped demo data', () => {
  assert.doesNotThrow(() => validateDemoData());
});

test('validateDemoData rejects account problems', () => {
  const duplicateEmail = cloneUsers();
  duplicateEmail[1].email = duplicateEmail[0].email;
  assert.throws(() => validateDemoData({ users: duplicateEmail }), /duplicate email/i);

  const badRole = cloneUsers();
  badRole[0].role = 'teacher';
  assert.throws(() => validateDemoData({ users: badRole }), /role/i);

  const missingStudentId = cloneUsers();
  missingStudentId[0].studentId = null;
  assert.throws(() => validateDemoData({ users: missingStudentId }), /studentId/i);

  const badEmail = cloneUsers();
  badEmail[2].email = 'admin@';
  assert.throws(() => validateDemoData({ users: badEmail }), /email/i);
});

test('validateDemoData rejects malformed tests and answer keys', () => {
  const duplicateTitle = cloneTests();
  duplicateTitle[1].title = duplicateTitle[0].title;
  duplicateTitle[1].type = duplicateTitle[0].type;
  assert.throws(() => validateDemoData({ tests: duplicateTitle }), /duplicate test/i);

  const emptyQuestions = cloneTests();
  emptyQuestions[2].questions = [];
  assert.throws(() => validateDemoData({ tests: emptyQuestions }), /questions/i);

  const missingType = cloneTests();
  const mock = testByType(missingType, 'mock');
  mock.questions = mock.questions.filter((question) => question.questionType !== 'dropdown_match');
  assert.throws(() => validateDemoData({ tests: missingType }), /dropdown_match/i);

  const wrongKey = cloneTests();
  const mcq = testByType(wrongKey, 'diagnostic').questions.find(
    (question) => question.questionType === 'mcq_single'
  );
  mcq.correctAnswer = 'not-an-option';
  assert.throws(() => validateDemoData({ tests: wrongKey }), /correctAnswer/i);

  const duplicateOrder = cloneTests();
  const sequence = testByType(duplicateOrder, 'mock').questions.find(
    (question) => question.questionType === 'sentence_order'
  );
  sequence.sentences[1].order = sequence.sentences[0].order;
  assert.throws(() => validateDemoData({ tests: duplicateOrder }), /sentence/i);

  const duplicateField = cloneTests();
  const fields = testByType(duplicateField, 'mock').questions.find(
    (question) => question.questionType === 'short_fields'
  );
  fields.formFields[1].fieldId = fields.formFields[0].fieldId;
  assert.throws(() => validateDemoData({ tests: duplicateField }), /fieldId/i);

  const missingMedia = cloneTests();
  const listening = testByType(missingMedia, 'diagnostic').questions.find(
    (question) => question.skill === 'listening'
  );
  listening.mediaUrl = null;
  assert.throws(() => validateDemoData({ tests: missingMedia }), /mediaUrl/i);

  const manualKey = cloneTests();
  const essay = testByType(manualKey, 'mock').questions.find(
    (question) => question.questionType === 'essay_text'
  );
  essay.correctAnswer = 'anything';
  assert.throws(() => validateDemoData({ tests: manualKey }), /correctAnswer/i);

  const looseEssay = cloneTests();
  const essayLimits = testByType(looseEssay, 'mock').questions.find(
    (question) => question.questionType === 'essay_text'
  );
  essayLimits.minWords = 100;
  essayLimits.maxWords = 100;
  assert.throws(() => validateDemoData({ tests: looseEssay }), /minWords/i);

  const unpublished = cloneTests();
  unpublished[0].isPublished = false;
  assert.throws(() => validateDemoData({ tests: unpublished }), /isPublished/i);
});

test('parseSeedArgs understands dry-run, remote opt-in, and help', () => {
  assert.deepEqual(parseSeedArgs([]), { dryRun: false, allowRemote: false, help: false });
  assert.deepEqual(parseSeedArgs(['--dry-run']), {
    dryRun: true,
    allowRemote: false,
    help: false,
  });
  assert.deepEqual(parseSeedArgs(['--allow-remote', '--dry-run']), {
    dryRun: true,
    allowRemote: true,
    help: false,
  });
  assert.deepEqual(parseSeedArgs(['--help']), { dryRun: false, allowRemote: false, help: true });
});

test('parseSeedArgs rejects unknown flags and positional arguments', () => {
  assert.throws(() => parseSeedArgs(['--force']), /unknown option/i);
  assert.throws(() => parseSeedArgs(['seed']), /unexpected argument/i);
});

test('mongoHostIsLocal accepts loopback hosts only', () => {
  assert.equal(mongoHostIsLocal('mongodb://127.0.0.1:27017/aptis-go-demo'), true);
  assert.equal(mongoHostIsLocal('mongodb://localhost:27017/aptis-go-demo'), true);
  assert.equal(mongoHostIsLocal('mongodb://[::1]:27017/aptis-go-demo'), true);
  assert.equal(mongoHostIsLocal('mongodb://user:secret@127.0.0.1:27017/aptis-go'), true);

  assert.equal(mongoHostIsLocal('mongodb+srv://user:secret@cluster.mongodb.net/aptis-go'), false);
  assert.equal(mongoHostIsLocal('mongodb://db.example.com:27017/aptis-go'), false);
  assert.equal(mongoHostIsLocal('mongodb://127.0.0.1:27017,db.example.com/aptis-go'), false);
  assert.equal(mongoHostIsLocal('http://127.0.0.1:27017/aptis-go'), false);
  assert.equal(mongoHostIsLocal(''), false);
  assert.equal(mongoHostIsLocal(undefined), false);
});

test('describeMongoTarget reports host and database without credentials', () => {
  assert.equal(
    describeMongoTarget('mongodb://127.0.0.1:27017/aptis-go-demo'),
    '127.0.0.1:27017/aptis-go-demo'
  );
  assert.equal(
    describeMongoTarget(
      'mongodb://demo:SuperSecret123@cluster.mongodb.net/aptis-go?retryWrites=true'
    ),
    'cluster.mongodb.net/aptis-go'
  );

  const described = describeMongoTarget(
    'mongodb+srv://demo:SuperSecret123@cluster.mongodb.net/aptis-go'
  );
  assert.equal(described.includes('SuperSecret123'), false);
  assert.equal(described, 'cluster.mongodb.net/aptis-go');
});

test('SeedValidationError is a named error so callers can distinguish bad data', () => {
  const error = new SeedValidationError(['first', 'second']);

  assert.ok(error instanceof Error);
  assert.equal(error.name, 'SeedValidationError');
  assert.match(error.message, /first/);
  assert.match(error.message, /second/);
});
