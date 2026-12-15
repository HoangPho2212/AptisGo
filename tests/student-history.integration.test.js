const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const SECRET = 'student-history-integration-secret-at-least-32';
process.env.JWT_SECRET = SECRET;

const { connectDatabase, disconnectDatabase } = require('../server/src/config/database');
const Submission = require('../server/src/models/Submission');
const Test = require('../server/src/models/Test');
const User = require('../server/src/models/User');
const app = require('../server/src/app');
const { signAccessToken } = require('../server/src/utils/jwt');

const testUri = process.env.MONGODB_TEST_URI;
const skipReason = testUri ? false : 'MONGODB_TEST_URI is not set';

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

test(
  'GET /api/submissions/student/history isolates students, orders newest first, and returns feedback',
  { skip: skipReason },
  async (t) => {
    const stamp = Date.now();
    const studentIds = [];
    const testIds = [];

    await connectDatabase({ uri: testUri, options: { maxPoolSize: 2, minPoolSize: 0 } });
    await Promise.all([Test.init(), Submission.init(), User.init()]);

    t.after(async () => {
      await Submission.deleteMany({ student: { $in: studentIds } });

      if (testIds.length > 0) {
        await Test.deleteMany({ _id: { $in: testIds } });
      }

      await User.deleteMany({ _id: { $in: studentIds } });
      await disconnectDatabase();
    });

    const [studentA, studentB, emptyStudent] = await Promise.all([
      User.create({
        name: 'History Student A',
        email: `history-a-${stamp}@example.edu`,
        password: 'Placement2026!',
        role: 'student',
        currentLevel: 'B2',
      }),
      User.create({
        name: 'History Student B',
        email: `history-b-${stamp}@example.edu`,
        password: 'Placement2026!',
        role: 'student',
      }),
      User.create({
        name: 'History Empty Student',
        email: `history-empty-${stamp}@example.edu`,
        password: 'Placement2026!',
        role: 'student',
      }),
    ]);
    studentIds.push(studentA._id, studentB._id, emptyStudent._id);

    const testDoc = await Test.create({
      title: `history-test-${stamp}`,
      type: 'mock',
      targetCefr: 'B2',
      skillModules: ['core', 'reading', 'writing', 'speaking'],
      durationMinutes: 30,
      questions: [
        {
          skill: 'core',
          part: 1,
          questionType: 'mcq_single',
          prompt: 'Choose the correct verb.',
          options: ['go', 'goes'],
          correctAnswer: 'goes',
        },
        {
          skill: 'reading',
          part: 1,
          questionType: 'mcq_single',
          prompt: 'Read the notice.',
          options: ['opens', 'closes'],
          correctAnswer: 'opens',
        },
        {
          skill: 'writing',
          part: 2,
          questionType: 'essay_text',
          prompt: 'Write a notice for the student club.',
        },
        {
          skill: 'speaking',
          part: 1,
          questionType: 'audio_record',
          prompt: 'Introduce yourself.',
        },
      ],
    });
    testIds.push(testDoc._id);
    const [coreQuestion, readingQuestion, writingQuestion, speakingQuestion] = testDoc.questions;

    const older = await Submission.create({
      student: studentA._id,
      test: testDoc._id,
      status: 'pending_review',
      autoScore: 50,
      skillScores: { core: 50, reading: 50, listening: 0, writing: null, speaking: null },
      details: [
        {
          questionId: coreQuestion._id,
          skill: 'core',
          part: 1,
          questionType: 'mcq_single',
          submittedAnswer: 1,
          isCorrect: true,
          autoScore: 1,
        },
        {
          questionId: writingQuestion._id,
          skill: 'writing',
          part: 2,
          questionType: 'essay_text',
          submittedAnswer: 'A pending essay.',
          wordCount: 3,
        },
        {
          questionId: speakingQuestion._id,
          skill: 'speaking',
          part: 1,
          questionType: 'audio_record',
          submittedAnswer: null,
          mediaUrl: '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm',
        },
      ],
    });

    const newer = await Submission.create({
      student: studentA._id,
      test: testDoc._id,
      status: 'completed',
      autoScore: 75,
      manualScore: 80,
      totalScore: 155,
      skillScores: { core: 50, reading: 25, listening: 0, writing: 36, speaking: 44 },
      details: [
        {
          questionId: coreQuestion._id,
          skill: 'core',
          part: 1,
          questionType: 'mcq_single',
          submittedAnswer: 1,
          isCorrect: true,
          autoScore: 1,
        },
        {
          questionId: readingQuestion._id,
          skill: 'reading',
          part: 1,
          questionType: 'mcq_single',
          submittedAnswer: 0,
          isCorrect: false,
          autoScore: 0,
        },
        {
          questionId: writingQuestion._id,
          skill: 'writing',
          part: 2,
          questionType: 'essay_text',
          submittedAnswer: 'A graded essay.',
          wordCount: 3,
          lecturerScore: 36,
          lecturerFeedback: 'Clear structure.',
        },
        {
          questionId: speakingQuestion._id,
          skill: 'speaking',
          part: 1,
          questionType: 'audio_record',
          submittedAnswer: null,
          mediaUrl: '/uploads/audio/4a1d3b2f-2c7d-4e8a-8b9c-1e2f3a4b5c6d.webm',
          lecturerScore: 44,
          lecturerFeedback: 'Fluent delivery.',
        },
      ],
    });

    await Submission.create({
      student: studentB._id,
      test: testDoc._id,
      status: 'completed',
      autoScore: 100,
      skillScores: { core: 50, reading: 50, listening: 0, writing: null, speaking: null },
      details: [
        {
          questionId: readingQuestion._id,
          skill: 'reading',
          part: 1,
          questionType: 'mcq_single',
          submittedAnswer: 0,
          isCorrect: true,
          autoScore: 1,
        },
      ],
    });

    await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/submissions/student/history`, {
        headers: { Authorization: `Bearer ${tokenFor('student', String(studentA._id))}` },
      });
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.count, 2);
      assert.equal(body.currentLevel, 'B2');
      assert.deepEqual(
        body.submissions.map((entry) => entry.id),
        [String(newer._id), String(older._id)],
        'newest attempt comes first'
      );
      assert.equal(body.submissions[0].status, 'completed');
      assert.equal(body.submissions[0].test.title, `history-test-${stamp}`);
      assert.equal(body.submissions[0].details[2].prompt, 'Write a notice for the student club.');
      assert.equal(body.submissions[0].details[2].lecturerFeedback, 'Clear structure.');
      assert.equal(body.submissions[0].details[3].lecturerScore, 44);
      assert.equal(body.submissions[0].details[3].lecturerFeedback, 'Fluent delivery.');
      assert.equal(body.submissions[1].status, 'pending_review');
      assert.equal(body.submissions[1].skillScores.writing, null);
      assert.equal(JSON.stringify(body).includes('submittedAnswer'), false);
      assert.equal(JSON.stringify(body).includes('/uploads/audio/'), false);

      const emptyResponse = await fetch(`${baseUrl}/api/submissions/student/history`, {
        headers: { Authorization: `Bearer ${tokenFor('student', String(emptyStudent._id))}` },
      });
      const emptyBody = await emptyResponse.json();

      assert.equal(emptyResponse.status, 200);
      assert.deepEqual(emptyBody, {
        submissions: [],
        count: 0,
        currentLevel: 'UNTESTED',
      });
    });
  }
);
