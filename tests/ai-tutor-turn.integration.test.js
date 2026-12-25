const test = require('node:test');
const assert = require('node:assert/strict');

const AiTutorTurn = require('../server/src/models/AiTutorTurn');
const Test = require('../server/src/models/Test');
const User = require('../server/src/models/User');
const { connectDatabase, disconnectDatabase } = require('../server/src/config/database');

const testUri = process.env.MONGODB_TEST_URI;
const skipReason = testUri ? false : 'MONGODB_TEST_URI is not set';

test(
  'AiTutorTurn integration: persists question provenance and ordered transcript turns',
  { skip: skipReason },
  async (t) => {
    const stamp = Date.now();
    let user;
    let testDocument;

    await connectDatabase({ uri: testUri, options: { maxPoolSize: 2, minPoolSize: 0 } });
    await Promise.all([AiTutorTurn.init(), Test.init(), User.init()]);

    t.after(async () => {
      if (user) {
        await AiTutorTurn.deleteMany({ student: user._id });
        await User.deleteOne({ _id: user._id });
      }

      if (testDocument) {
        await Test.deleteOne({ _id: testDocument._id });
      }

      await disconnectDatabase();
    });

    user = await User.create({
      name: 'Tutor Integration Student',
      email: `tutor-integration-${stamp}@example.edu`,
      password: 'Placement2026!',
      role: 'student',
    });

    testDocument = await Test.create({
      title: `tutor-transcript-${stamp}`,
      type: 'practice',
      targetCefr: 'B2',
      skillModules: ['core'],
      durationMinutes: 15,
      isPublished: false,
      questions: [
        {
          skill: 'core',
          part: 1,
          questionType: 'mcq_single',
          prompt: 'Choose the correct verb.',
          options: ['am', 'is', 'are'],
          correctAnswer: 'is',
          explanation: 'Use "is" with a third-person singular subject.',
          aiGenerated: true,
          model: 'gemini-3.5-flash-lite',
          promptVersion: 'qgen-v1',
        },
      ],
    });

    const questionId = testDocument.questions[0]._id;
    const created = await AiTutorTurn.create([
      {
        student: user._id,
        question: questionId,
        role: 'user',
        content: '  Explain why "is" is correct.  ',
      },
      {
        student: user._id,
        question: questionId,
        role: 'assistant',
        content: 'Check the subject before choosing the verb.',
        model: 'gemini-3.5-flash-lite',
        latencyMs: 812.5,
        blocked: false,
      },
      {
        student: user._id,
        question: questionId,
        role: 'assistant',
        content: 'This reply was blocked.',
        model: null,
        latencyMs: 0,
        blocked: true,
      },
    ]);

    assert.equal(created.length, 3);

    const transcript = await AiTutorTurn.find({
      student: user._id,
      question: questionId,
    })
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    assert.deepEqual(
      transcript.map((turn) => turn._id.toString()),
      created.map((turn) => turn._id.toString()),
      'transcript reads in chronological insertion order'
    );
    assert.equal(transcript[0].content, 'Explain why "is" is correct.');
    assert.equal(transcript[0].model, null);
    assert.equal(transcript[0].latencyMs, 0);
    assert.equal(transcript[0].blocked, false);
    assert.ok(transcript[0].createdAt instanceof Date);
    assert.equal('updatedAt' in transcript[0], false);

    assert.equal(transcript[1].role, 'assistant');
    assert.equal(transcript[1].model, 'gemini-3.5-flash-lite');
    assert.equal(transcript[1].latencyMs, 812.5);
    assert.equal(transcript[1].blocked, false);
    assert.equal(transcript[2].blocked, true);
    assert.equal(transcript[2].model, null);

    const storedTest = await Test.findById(testDocument._id).lean();
    const storedQuestion = storedTest.questions[0];

    assert.equal(storedQuestion.explanation, 'Use "is" with a third-person singular subject.');
    assert.equal(storedQuestion.aiGenerated, true);
    assert.equal(storedQuestion.model, 'gemini-3.5-flash-lite');
    assert.equal(storedQuestion.promptVersion, 'qgen-v1');
    assert.equal(storedQuestion.correctAnswer, undefined);

    const withAnswer = await Test.findById(testDocument._id)
      .select('+questions.correctAnswer')
      .lean();

    assert.equal(withAnswer.questions[0].correctAnswer, 'is');

    const indexes = await AiTutorTurn.collection.indexes();
    const keys = indexes.map((index) => Object.keys(index.key).join(','));

    assert.ok(keys.includes('student,question,createdAt'));
    assert.ok(keys.includes('student,createdAt'));
  }
);
