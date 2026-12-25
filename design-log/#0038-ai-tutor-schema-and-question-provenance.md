# Design Log #0038: Question Hint/Provenance Fields and AiTutorTurn Transcript Schema (AG-502)

**Ticket:** AG-502 [DB] - Question hint/provenance fields + AiTutorTurn transcript collection (schema)
**Status:** Proposed
**Depends on:** #0012 (embedded Test/Question schema), #0037 (AI provider runtime)
**Related:** FR08 (question authoring), AI tutor features, fallback hints when AI is unavailable

## 1. Background

`Test` embeds `QuestionSubDocSchema` (#0012). Questions currently carry
`skill`, `part`, `questionType`, `prompt`, `contextPassage`, `mediaUrl`,
timing/word fields, question-type structures, and hidden `correctAnswer` /
`dropdownSets.correctAnswer` paths. There is no stored fallback hint/explanation
and no provenance metadata describing whether a question or hint was generated
by AI.

AG-501 added an env-driven OpenAI-compatible provider runtime. The next AI tutor
feature needs two database foundations:

1. **Question-level hint and provenance** on the embedded sub-document:
   - `explanation` — admin-authored fallback hint/explanation,
   - `aiGenerated` — whether AI generated the question,
   - `model` — provider model identifier used for generation,
   - `promptVersion` — prompt template version used for generation.
2. **An immutable tutor transcript collection** `AiTutorTurn` recording every
   student/AI turn:
   `{ student, question, role, content, model, latencyMs, blocked, createdAt }`.

Like AG-301 (#0020), this is a `[DB]` ticket: schema, validation, indexes, model
tests, and optional persistence integration tests. No HTTP routes or consumers
are added here.

## 2. Problem

1. **No fallback hint storage.** When AI is disabled, unreachable, or blocked,
   the tutor needs an admin-authored explanation to display; the `Test`
   document has nowhere to store it.
2. **No provenance.** Once questions or explanations can be AI-assisted, the
   bank cannot distinguish human-authored content from AI-generated content or
   record which model/prompt version produced it for audit and reproducibility.
3. **No transcript persistence.** Every tutor turn must be recorded with the
   student, question, role, content, model, latency, and blocked flag; without a
   dedicated collection, transcripts would either be lost or bloat the Test or
   User documents.
4. **Embedded question reference shape.** Questions live inside `Test`, not in
   their own collection. The transcript still stores a `question` ObjectId (the
   embedded question's `_id`), which ties turns to a question without a broken
   `ref` path.
5. **Growth and querying.** Transcript lookups need indexes for a student's
   conversation on one question in chronological order and for recent turns
   across questions.
6. **Schema compatibility.** Existing tests, seeds, and admin authoring payloads
   do not include the new fields; defaults (`null`/`false`) must keep them valid
   and backward compatible without changing existing API contracts.

## 3. Questions and Answers

**Q1. What exact fields are added to `QuestionSubDocSchema`?**

A: In `server/src/models/Question.js`:

| Field | Type | Default | Rules |
| --- | --- | --- | --- |
| `explanation` | String | `null` | trimmed; admin-authored fallback hint/explanation |
| `aiGenerated` | Boolean | `false` | whether AI generated the question |
| `model` | String | `null` | trimmed provider model identifier |
| `promptVersion` | String | `null` | trimmed prompt template version identifier |

All four remain visible on normal reads (they are not `select: false`; only
answer-bearing `correctAnswer` paths stay hidden). Existing questions validate
with the defaults and round-trip unchanged.

**Q2. Why is `promptVersion` a String rather than a Number?**

A: Prompt versions are labels such as `qgen-v1`, `hint-v2`, or a date/tag; a
string also accepts numeric-looking labels (`"1"`), while remaining explicit in
JSON. It defaults to `null` for human-authored questions that have no prompt.

**Q3. Why not put `select: false` on provenance fields?**

A: Answers are hidden to prevent leakage to students; provenance and fallback
hints are not answer keys. A future delivery serializer can choose which fields
to expose, while the schema keeps them available for admin and tutor logic.

**Q4. What is the `AiTutorTurn` schema?**

A: New `server/src/models/AiTutorTurn.js`:

| Field | Type | Default | Rules |
| --- | --- | --- | --- |
| `student` | ObjectId (ref `User`) | required | owner of the turn |
| `question` | ObjectId | required | embedded question `_id` |
| `role` | String | required | enum `user`, `assistant` |
| `content` | String | required | trimmed, non-empty turn text |
| `model` | String | `null` | trimmed model id (nullable for user turns) |
| `latencyMs` | Number | `0` | non-negative finite number |
| `blocked` | Boolean | `false` | whether the turn was blocked by policy/limits |
| `createdAt` | Date | automatic | creation timestamp only |

`AI_TUTOR_TURN_ROLES = Object.freeze(['user', 'assistant'])` is exported from
the model module as the single source of truth, matching the enum style of
`Submission` and `User`.

**Q5. Why only `user` and `assistant` roles?**

A: A transcript records actual conversation turns, not the server's system
prompt. System instructions are configuration/prompt-version concerns and can
be reconstructed from `model`/`promptVersion`; storing them would expose them
to transcript readers and mix configuration with conversation history.

**Q6. Why no `updatedAt` on `AiTutorTurn`?**

A: Turns are immutable transcript records: once a user message or assistant
reply is recorded, it is never edited. The schema uses
`timestamps: { createdAt: true, updatedAt: false }`, so every turn has
`createdAt` (as the ticket lists) and no misleading mutable `updatedAt`.

**Q7. Why is `model` nullable on turns?**

A: User turns do not inherently have a model; assistant turns should record the
provider model id (`null` if unknown/blocked before a provider call). The field
is still present on every document with `null` default, matching the "records
{ ... model ... } for every turn" shape.

**Q8. What validation do the new fields have?**

A:

- `explanation`: Mongoose String cast; trimmed; `null` when omitted. No
  arbitrary character cap beyond Mongoose's normal string handling.
- `aiGenerated`: Mongoose Boolean cast; default `false`.
- `model` / `promptVersion`: trimmed Strings or `null`.
- `AiTutorTurn.student` / `question`: required ObjectIds; invalid values fail
  casting/validation.
- `role`: required and strictly `user` or `assistant`; any other value fails
  with `role must be one of: user, assistant`.
- `content`: required, trimmed; empty/whitespace-only fails `content is required`.
- `latencyMs`: Number default 0, minimum 0 (`latencyMs must be at least 0`);
  non-numeric values fail casting.
- `blocked`: Boolean default `false`.

**Q9. Which indexes are created?**

A: On `AiTutorTurn`:

- `{ student: 1, question: 1, createdAt: 1 }` — chronological transcript for
  one student's question, the primary tutor-history query.
- `{ student: 1, createdAt: -1 }` — recent turns across all questions for a
  student.

`student` and `question` also remain individually queryable; no redundant
single-field indexes are added. `Test` indexes are unchanged.

**Q10. Are admin authoring or student delivery APIs changed?**

A: No. This `[DB]` ticket adds schema fields and the transcript model only.
Existing admin authoring serializers/validators keep their current allowlists,
so `explanation`/provenance fields are not yet exposed through
`POST/PUT /api/tests`, and the student test detail still omits answer-bearing
fields. A later ticket can wire those fields into authoring, tutor endpoints,
and answer-review responses. Existing tests remain green because new question
fields default to `null`/`false`.

**Q11. How is persistence tested?**

A: A schema unit test uses `new Test(...)` and `validate()` for defaults,
field types, enum rejection, and indexes; a second test validates
`AiTutorTurn` units (required refs, role enum, content, latency, blocked,
createdAt, indexes, exported roles). An opt-in MongoDB integration test persists
a `Test` with provenance and a multi-turn `AiTutorTurn` sequence, then reads
them back to verify document shape, index/query ordering, and cleanup.

**Q12. Does this affect existing API or seed documents?**

A: No. Mongoose applies the new defaults; existing seed/test documents remain
valid with `explanation: null`, `aiGenerated: false`, `model: null`, and
`promptVersion: null`. No migration is required because missing paths are
treated with defaults on new documents and absent values serialize as
`undefined`/`null` as existing serializers choose.

## 4. Design

### 4.1 ER sketch

```mermaid
erDiagram
    USER ||--o{ AI_TUTOR_TURN : owns
    TEST ||--o{ QUESTION : embeds
    QUESTION ||--o{ AI_TUTOR_TURN : referenced_by_question_id
    TEST {
        ObjectId _id PK
        string title
        string type
        Question[] questions
    }
    QUESTION {
        ObjectId _id PK
        string prompt
        string explanation "nullable admin fallback hint"
        boolean aiGenerated "default false"
        string model "nullable provenance"
        string promptVersion "nullable provenance"
    }
    AI_TUTOR_TURN {
        ObjectId _id PK
        ObjectId student FK
        ObjectId question "embedded question _id"
        string role "user | assistant"
        string content
        string model "nullable"
        number latencyMs ">= 0"
        boolean blocked
        date createdAt
    }
```

### 4.2 Files and contracts

| File | Change |
| --- | --- |
| `server/src/models/Question.js` | Add `explanation`, `aiGenerated`, `model`, `promptVersion` fields with defaults and trimming. |
| `server/src/models/AiTutorTurn.js` | New model/schema for tutor turns with role enum, required refs/content, latency bounds, blocked flag, createdAt, indexes, exports. |
| `tests/question-provenance-model.test.js` | Unit tests for new Question fields, defaults, trimming, casting, and backward compatibility on `Test`. |
| `tests/ai-tutor-turn-model.test.js` | Unit tests for AiTutorTurn schema, defaults, enums, bounds, timestamps, indexes. |
| `tests/ai-tutor-turn.integration.test.js` | Opt-in MongoDB persistence and chronological transcript query. |

### 4.3 Model contract

```js
// server/src/models/Question.js (subdocument additions)
explanation: { type: String, default: null, trim: true }
aiGenerated: { type: Boolean, default: false }
model: { type: String, default: null, trim: true }
promptVersion: { type: String, default: null, trim: true }

// server/src/models/AiTutorTurn.js
const AI_TUTOR_TURN_ROLES = Object.freeze(['user', 'assistant']);

const aiTutorTurnSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'student is required'],
    },
    question: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, 'question is required'],
    },
    role: {
      type: String,
      enum: {
        values: AI_TUTOR_TURN_ROLES,
        message: 'role must be one of: user, assistant',
      },
      required: [true, 'role is required'],
    },
    content: {
      type: String,
      required: [true, 'content is required'],
      trim: true,
    },
    model: { type: String, default: null, trim: true },
    latencyMs: {
      type: Number,
      default: 0,
      min: [0, 'latencyMs must be at least 0'],
    },
    blocked: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

aiTutorTurnSchema.index({ student: 1, question: 1, createdAt: 1 });
aiTutorTurnSchema.index({ student: 1, createdAt: -1 });

module.exports = mongoose.model('AiTutorTurn', aiTutorTurnSchema);
module.exports.AI_TUTOR_TURN_ROLES = AI_TUTOR_TURN_ROLES;
```

## 5. Implementation Plan

TDD order; each numbered test step must fail before its implementation:

1. `tests/question-provenance-model.test.js` — validate defaults on a normal
   Test question (`explanation: null`, `aiGenerated: false`, `model: null`,
   `promptVersion: null`), explicit values, trimming, AI metadata values,
   persistence shape in `Test.questions`, and no `select: false` regression on
   `correctAnswer`. Run red.
2. Add the four fields to `server/src/models/Question.js`; re-run green and
   existing `tests/test-model.test.js`/`tests/test-authoring-*` suites.
3. `tests/ai-tutor-turn-model.test.js` — required `student`/`question`, role
   enum user/assistant, content required/trimmed, defaults
   (`model: null`, `latencyMs: 0`, `blocked: false`), non-negative latency,
   `createdAt` present/`updatedAt` absent, indexes, exported roles. Run red.
4. Create `server/src/models/AiTutorTurn.js`; re-run green.
5. `tests/ai-tutor-turn.integration.test.js` — opt-in local MongoDB: create
   Test with provenance question + student + several turns, read back defaults/
   fields, query transcript sorted by `{ student, question, createdAt }`, assert
   indexes exist; clean up. Run with `MONGODB_TEST_URI`.
6. Full gates: `node --test "tests/*.test.js"` with and without
   `MONGODB_TEST_URI`, `npm run test:ui`, `npm run test:jest`, `npm run lint`,
   `npm run format:check`, `npm --prefix client run build`.
7. Update `README.md` (status, layout, model/test inventory, testing table,
   roadmap, design-log table), append `## 8. Implementation Results` to this
   log, commit on `feature/AG-502`, merge into `develop`, and push both.

## 6. Examples

### Fallback hint and provenance on a question

✅

```js
{
  skill: 'core',
  part: 1,
  questionType: 'mcq_single',
  prompt: 'Choose the correct option.',
  options: ['am', 'is', 'are'],
  correctAnswer: 'is',
  explanation: 'Use "is" with a third-person singular subject.',
  aiGenerated: true,
  model: 'gemini-3.5-flash-lite',
  promptVersion: 'qgen-v1'
}
```

Reason: the hint is stored for fallback display and provenance records how the
item was produced.

❌ Storing the hint in `prompt` or `correctAnswer` as a workaround.

Reason: `prompt` is the student-facing question, and `correctAnswer` is a hidden
answer key that a tutor hint would leak.

### Backward-compatible default

✅ Existing question objects without the new keys validate and read back with
`explanation: null`, `aiGenerated: false`, `model: null`, `promptVersion: null`.

Reason: seeds/admin payloads/tests keep working with no migration.

❌ Requiring `model` and `promptVersion` on every question.

Reason: human-authored questions have no generation model/prompt; they must
remain valid.

### Transcript turn

✅

```js
{
  student: studentId,
  question: questionId,
  role: 'assistant',
  content: 'Try checking the subject-verb agreement in the second sentence.',
  model: 'gemini-3.5-flash-lite',
  latencyMs: 842,
  blocked: false
}
```

→ stored with automatic `createdAt` and no `updatedAt`.

Reason: every turn is recorded with model/latency/blocked status and immutable
creation time.

❌ `role: 'system'` in a transcript, or a negative `latencyMs`.

Reason: transcript roles are conversation turns only (`user`/`assistant`), and
latency is a non-negative duration.

### Question reference

✅ `question: embeddedQuestion._id` (ObjectId) with `student: user._id`.

Reason: embedded questions have `_id`s inside `Test.questions`; this reference
links turns without inventing a non-existent `Question` collection.

❌ Adding `ref: 'Question'` assuming a separate collection.

Reason: questions are embedded, not a standalone model.

## 7. Trade-offs

- **Schema-only ticket.** No routes or serializers change yet; the next ticket
  wires explanation/provenance into authoring and tutor endpoints. Existing
  admin/student contracts stay stable.
- **Nullable provenance.** Human-authored questions have no model/prompt
  version, so fields are nullable rather than fabricated.
- **String prompt version.** Flexible for labels/dates/numbers-as-strings; no
  type ambiguity in JSON.
- **No `updatedAt` on turns.** Turns are append-only; only `createdAt` is
  meaningful and the ticket names only `createdAt`.
- **No content maxlength yet.** Keeps transcript storage faithful to the model
  response/student message; if abuse becomes a concern, a length cap can be
  added with a clear Contract later.
- **Embedded question reference without `ref`.** Mongoose cannot populate an
  embedded sub-document path directly; consumers join via the Test document.
- **Two transcript indexes.** Covers chronological per-question history and
  recent cross-question activity; avoids extra redundant single-field indexes.

## 8. Implementation Results

### Delivered

- `server/src/models/Question.js`: added `explanation` (trimmed string,
  default `null`), `aiGenerated` (boolean, default `false`), `model` (trimmed
  string, default `null`), and `promptVersion` (trimmed string, default `null`)
  to the embedded question sub-document; all remain visible on normal reads and
  `correctAnswer` paths stay `select: false`.
- `server/src/models/AiTutorTurn.js`: new transcript model with required
  `student` (`ref: User`), required embedded-question `question` ObjectId,
  required `role` enum (`user` / `assistant`, exported as
  `AI_TUTOR_TURN_ROLES`), required trimmed `content`, nullable trimmed `model`,
  non-negative `latencyMs` default `0`, `blocked` default `false`, automatic
  `createdAt` only (`timestamps: { createdAt: true, updatedAt: false }`), and
  indexes `{ student: 1, question: 1, createdAt: 1 }` and
  `{ student: 1, createdAt: -1 }`.
- Tests: `tests/question-provenance-model.test.js` (5),
  `tests/ai-tutor-turn-model.test.js` (7), and
  `tests/ai-tutor-turn.integration.test.js` (1, opt-in MongoDB).
- README status, TOC, new schema section, layout, test inventory, testing
  table, roadmap, and design-log table updated.

### Deviations from the plan

- No functional deviations from the designed schema.
- No API validators/serializers/routes were changed, as planned for this
  `[DB]` ticket; admin authoring and student/tutor delivery wiring remains for
  later tickets. Existing admin authoring payloads remain accepted and existing
  tests remain green because of the new defaults.
- Integration verification ran against a temporary user-space `mongod` on
  `127.0.0.1:27017` because the pre-existing Windows MongoDB service remains
  stopped/unwritable in this environment; the temporary transcript data and
  test/user documents were removed by the test cleanup.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Node tests, no DB | `node --test "tests/*.test.js"` | 428 passed, 21 skipped, 0 failed (449 total) |
| Node tests, local DB | `$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"; npm test` | 449/449 passed |
| UI tests | `npm run test:ui` | 288/288 passed (22 files) |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | 467.46 kB JS / 138.20 kB gzip |

Focused runs: `question-provenance-model` 5/5, `ai-tutor-turn-model` 7/7,
`ai-tutor-turn.integration` 1/1.

### Remaining

- Admin authoring API wiring for `explanation`/provenance fields and tutor
  endpoint/turn-writing logic are future tickets.
- A content length cap on `AiTutorTurn.content` can be added later if needed.
