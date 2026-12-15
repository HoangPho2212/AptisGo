const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const SECRET = 'submission-lecturer-integration-secret-at-least-32';
process.env.JWT_SECRET = SECRET;

const { connectDatabase, disconnectDatabase } = require('../server/src/config/database');
const Submission = require('../server/src/models/Submission');
const Test = require('../server/src/models/Test');
const User = require('../server/src/models/User');
const app = require('../server/src/app');
const { signAccessToken } = require('../server/src/utils/jwt');

const testUri = process.env.MONGODB_TEST_URI;
const skipReason = testUri ? false : 'MONGODB_TEST_URI is not set';
const LECTURER_ID = '507f1f77bcf86cd7994390f1';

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

async function call(baseUrl, path, { method = 'GET', token, body } = {}) {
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
  'Lecturer queue and grading: TC07 pending flow, TC08 completion, conflict, and diagnostic CEFR',
  { skip: skipReason },
  async (t) => {
    const stamp = Date.now();
    const testIds = [];
    let student;
    let mockTest;
    let diagnosticTest;
    let practiceTest;

    await connectDatabase({ uri: testUri, options: { maxPoolSize: 2, minPoolSize: 0 } });
    await Promise.all([Test.init(), Submission.init(), User.init()]);

    t.after(async () => {
      if (testIds.length > 0) {
        await Submission.deleteMany({ test: { $in: testIds } });
        await Test.deleteMany({ _id: { $in: testIds } });
      }

      if (student) {
        await User.deleteOne({ _id: student._id });
      }

      await disconnectDatabase();
    });

    student = await User.create({
      name: 'Integration Student',
      email: `lecturer-queue-${stamp}@example.edu`,
      password: 'Placement2026!',
      role: 'student',
    });

    practiceTest = await Test.create({
      title: `lecturer-practice-${stamp}`,
      type: 'practice',
      targetCefr: 'B1',
      skillModules: ['core'],
      durationMinutes: 10,
      questions: [
        {
          skill: 'core',
          part: 1,
          questionType: 'mcq_single',
          prompt: 'Choose the correct verb.',
          options: ['go', 'goes'],
          correctAnswer: 'goes',
        },
      ],
    });
    testIds.push(practiceTest._id);

    mockTest = await Test.create({
      title: `lecturer-mock-${stamp}`,
      type: 'mock',
      targetCefr: 'B2',
      skillModules: ['core', 'writing', 'speaking'],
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
          skill: 'writing',
          part: 2,
          questionType: 'essay_text',
          prompt: 'Write a notice for the student club.',
          minWords: 20,
          maxWords: 60,
        },
        {
          skill: 'speaking',
          part: 1,
          questionType: 'audio_record',
          prompt: 'Introduce yourself and your study routine.',
          recordTimeSeconds: 30,
        },
      ],
    });
    testIds.push(mockTest._id);

    diagnosticTest = await Test.create({
      title: `lecturer-diagnostic-${stamp}`,
      type: 'diagnostic',
      targetCefr: 'B2',
      skillModules: ['core', 'reading', 'listening', 'writing', 'speaking'],
      durationMinutes: 30,
      questions: [
        {
          skill: 'core',
          part: 1,
          questionType: 'mcq_single',
          prompt: 'Core look.',
          options: ['opens', 'closes'],
          correctAnswer: 'opens',
        },
        {
          skill: 'reading',
          part: 1,
          questionType: 'mcq_single',
          prompt: 'Read and choose.',
          options: ['opens', 'closes'],
          correctAnswer: 'opens',
        },
        {
          skill: 'listening',
          part: 1,
          questionType: 'mcq_single',
          prompt: 'Listen and choose.',
          options: ['bank', 'station'],
          correctAnswer: 'station',
        },
        {
          skill: 'writing',
          part: 1,
          questionType: 'essay_text',
          prompt: 'Write a message to your tutor.',
        },
        {
          skill: 'speaking',
          part: 1,
          questionType: 'audio_record',
          prompt: 'Describe your study routine.',
          recordTimeSeconds: 30,
        },
      ],
    });
    testIds.push(diagnosticTest._id);

    const [coreQuestion, essayQuestion, audioQuestion] = mockTest.questions;
    const [, , , diagnosticEssay, diagnosticAudio] = diagnosticTest.questions;
    const studentId = String(student._id);
    const studentToken = tokenFor('student', studentId);
    const lecturerToken = tokenFor('lecturer', LECTURER_ID);

    await withServer(async (baseUrl) => {
      const first = await call(baseUrl, '/api/submissions', {
        method: 'POST',
        token: studentToken,
        body: {
          testId: String(mockTest._id),
          answers: [
            { questionId: String(coreQuestion._id), submittedAnswer: 1 },
            {
              questionId: String(essayQuestion._id),
              submittedAnswer: 'This is a notice for the student club meeting on Friday.',
            },
            {
              questionId: String(audioQuestion._id),
              submittedAnswer: null,
              mediaUrl: '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm',
            },
          ],
        },
      });

      assert.equal(first.status, 201);
      assert.equal(first.body.status, 'pending_review');

      const second = await call(baseUrl, '/api/submissions', {
        method: 'POST',
        token: studentToken,
        body: {
          testId: String(mockTest._id),
          answers: [
            {
              questionId: String(essayQuestion._id),
              submittedAnswer: 'A second pending essay for queue ordering.',
            },
          ],
        },
      });

      assert.equal(second.status, 201);
      assert.equal(second.body.status, 'pending_review');

      const objective = await call(baseUrl, '/api/submissions', {
        method: 'POST',
        token: studentToken,
        body: {
          testId: String(practiceTest._id),
          answers: [{ questionId: String(practiceTest.questions[0]._id), submittedAnswer: 1 }],
        },
      });

      assert.equal(objective.status, 201);
      assert.equal(objective.body.status, 'completed');

      const forbiddenGrade = await call(baseUrl, `/api/submissions/${first.body.id}/grade`, {
        method: 'PATCH',
        token: studentToken,
        body: {
          grades: [{ questionId: String(essayQuestion._id), lecturerScore: 40 }],
        },
      });

      assert.equal(forbiddenGrade.status, 403);

      const queue = await call(baseUrl, '/api/submissions/lecturer/pending', {
        token: lecturerToken,
      });

      assert.equal(queue.status, 200);
      assert.equal(queue.body.count, queue.body.submissions.length);

      const ownQueue = queue.body.submissions.filter((entry) => entry.student.id === studentId);

      assert.deepEqual(
        ownQueue.map((entry) => entry.id),
        [first.body.id, second.body.id],
        'only this student pending submissions appear, oldest first'
      );
      assert.equal(
        queue.body.submissions.some((entry) => entry.id === objective.body.id),
        false,
        'a completed submission must not appear in the queue'
      );

      const queued = ownQueue[0];

      assert.deepEqual(queued.student, {
        id: studentId,
        name: 'Integration Student',
        email: `lecturer-queue-${stamp}@example.edu`,
      });
      assert.deepEqual(queued.test, {
        id: String(mockTest._id),
        title: `lecturer-mock-${stamp}`,
        type: 'mock',
      });
      assert.equal(queued.autoScore, 50);
      assert.equal(queued.manualScore, null);
      assert.equal(queued.totalScore, null);
      assert.equal(queued.questionCount, 3);
      assert.equal(queued.answeredCount, 3);
      assert.equal(queued.details[1].prompt, 'Write a notice for the student club.');
      assert.equal(
        queued.details[1].submittedAnswer,
        'This is a notice for the student club meeting on Friday.'
      );
      assert.equal(queued.details[1].wordCount, 11);
      assert.equal(
        queued.details[2].mediaUrl,
        '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm'
      );
      assert.equal(JSON.stringify(queue.body).includes('correctAnswer'), false);
      assert.equal(JSON.stringify(queue.body).includes('__v'), false);

      const graded = await call(baseUrl, `/api/submissions/${first.body.id}/grade`, {
        method: 'PATCH',
        token: lecturerToken,
        body: {
          grades: [
            {
              questionId: String(essayQuestion._id),
              lecturerScore: 38,
              lecturerFeedback: 'Clear structure; add a closing line.',
            },
            {
              questionId: String(audioQuestion._id),
              lecturerScore: 44,
              lecturerFeedback: 'Fluent delivery.',
            },
          ],
        },
      });

      assert.equal(graded.status, 200);
      assert.equal(graded.body.id, first.body.id);
      assert.equal(graded.body.status, 'completed');
      assert.deepEqual(graded.body.skillScores, {
        core: 50,
        reading: 0,
        listening: 0,
        writing: 38,
        speaking: 44,
      });
      assert.equal(graded.body.manualScore, 82);
      assert.equal(graded.body.totalScore, 82);
      assert.equal(graded.body.details[1].lecturerScore, 38);
      assert.equal(graded.body.details[1].lecturerFeedback, 'Clear structure; add a closing line.');
      assert.equal(graded.body.details[2].lecturerScore, 44);
      assert.equal(graded.body.details[2].lecturerFeedback, 'Fluent delivery.');
      assert.equal(graded.body.details[0].lecturerScore, null);
      assert.equal(graded.body.cefr, null);
      assert.equal(graded.body.currentLevel, null);

      const stored = await Submission.findById(first.body.id).lean();

      assert.equal(stored.status, 'completed');
      assert.equal(stored.manualScore, 82);
      assert.equal(stored.totalScore, 82);
      assert.equal(stored.skillScores.writing, 38);
      assert.equal(stored.skillScores.speaking, 44);
      assert.equal(stored.details[1].lecturerFeedback, 'Clear structure; add a closing line.');
      assert.equal(stored.details[2].lecturerScore, 44);

      const afterGrade = await call(baseUrl, '/api/submissions/lecturer/pending', {
        token: lecturerToken,
      });

      assert.equal(afterGrade.status, 200);
      assert.deepEqual(
        afterGrade.body.submissions
          .filter((entry) => entry.student.id === studentId)
          .map((entry) => entry.id),
        [second.body.id]
      );
      assert.equal(
        afterGrade.body.submissions.some((entry) => entry.id === first.body.id),
        false
      );

      const conflict = await call(baseUrl, `/api/submissions/${first.body.id}/grade`, {
        method: 'PATCH',
        token: lecturerToken,
        body: {
          grades: [
            { questionId: String(essayQuestion._id), lecturerScore: 40 },
            { questionId: String(audioQuestion._id), lecturerScore: 40 },
          ],
        },
      });

      assert.equal(conflict.status, 409);
      assert.deepEqual(conflict.body, { error: 'Submission is not pending review' });

      const diagnostic = await call(baseUrl, '/api/submissions', {
        method: 'POST',
        token: studentToken,
        body: {
          testId: String(diagnosticTest._id),
          answers: [
            { questionId: String(diagnosticTest.questions[0]._id), submittedAnswer: 0 },
            { questionId: String(diagnosticTest.questions[1]._id), submittedAnswer: 0 },
            { questionId: String(diagnosticTest.questions[2]._id), submittedAnswer: 1 },
            {
              questionId: String(diagnosticEssay._id),
              submittedAnswer: 'I study every evening after class.',
            },
            {
              questionId: String(diagnosticAudio._id),
              submittedAnswer: null,
              mediaUrl: '/uploads/audio/4a1d3b2f-2c7d-4e8a-8b9c-1e2f3a4b5c6d.webm',
            },
          ],
        },
      });

      assert.equal(diagnostic.status, 201);
      assert.equal(diagnostic.body.status, 'pending_review');
      assert.equal(diagnostic.body.currentLevel, 'C1');

      const diagnosticGrade = await call(baseUrl, `/api/submissions/${diagnostic.body.id}/grade`, {
        method: 'PATCH',
        token: lecturerToken,
        body: {
          grades: [
            {
              questionId: String(diagnosticEssay._id),
              lecturerScore: 40,
              lecturerFeedback: 'Well organised.',
            },
            {
              questionId: String(diagnosticAudio._id),
              lecturerScore: 42,
              lecturerFeedback: 'Good range.',
            },
          ],
        },
      });

      assert.equal(diagnosticGrade.status, 200);
      assert.equal(diagnosticGrade.body.status, 'completed');
      assert.equal(diagnosticGrade.body.manualScore, 82);
      assert.equal(diagnosticGrade.body.totalScore, 182);
      assert.equal(diagnosticGrade.body.cefr.scaledTotal, 182);
      assert.equal(diagnosticGrade.body.cefr.finalCefr, 'B2');
      assert.equal(diagnosticGrade.body.cefr.borderlineElevated, false);
      assert.equal(diagnosticGrade.body.currentLevel, 'B2');

      const updatedStudent = await User.findById(student._id).lean();

      assert.equal(updatedStudent.currentLevel, 'B2');
    });
  }
);
