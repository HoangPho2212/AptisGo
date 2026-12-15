# Design Log #0033: Lecturer Queue and Grade Endpoints (AG-406)

**Ticket:** AG-406 [BE] - Lecturer pending queue and grading endpoints
**Status:** Proposed
**Depends on:** #0020 (submission schema), #0022 (auto-marking), #0029 (diagnostic CEFR close), #0031 (audio upload), #0032 (speaking capture)
**Related:** ADS section 4, FR06, TC03, TC08, NFR01, NFR02

## 1. Background

Submissions with Writing or Speaking questions are stored as `pending_review` with
`manualScore: null` and `totalScore: null` (#0022). The ADS defines the two
lecturer endpoints that close the hybrid evaluation loop:

> `GET /api/submissions/lecturer/pending` - [Lecturer Only] Fetch list of
> submissions pending review[cite: 1].
>
> `PATCH /api/submissions/:id/grade` - [Lecturer Only] Post scores for
> Speaking/Writing, append qualitative feedback, compute final `totalScore`, and
> update status to `completed`[cite: 1].

The model already carries the fields these endpoints need (#0020):
`status`, `skillScores.writing` / `skillScores.speaking`,
`details[].lecturerScore` (0-50), and `details[].lecturerFeedback` (max 2,000
characters). #0022 also deferred the diagnostic CEFR evaluation to this ticket:

> No CEFR evaluation wiring. `evaluateDiagnosticForUser` needs Writing and
> Speaking scores; calling it now would pass `0` for both and pin every pending
> submission to A1. The FR06 grading ticket owns that call. - #0022

Today no route lists pending work and no route can move a submission out of
`pending_review`, so TC07 stops at the queue boundary and TC08 cannot run.

## 2. Problem

1. **No queue.** A lecturer cannot discover which submissions await review, who
   submitted them, which test they belong to, or what they wrote/recorded.
2. **No grading path.** `Status: pending_review` is terminal. There is no
   validated way to set per-question lecturer scores and feedback, derive
   `skillScores.writing` / `skillScores.speaking`, compute `manualScore` and
   `totalScore`, and mark the attempt `completed`.
3. **No server-side score authority.** Accepting a client-supplied `manualScore`,
   `totalScore`, or `status` would let a caller fabricate a grade. The server must
   derive every score from validated per-question marks and the stored
   `skillScores`.
4. **Wrong-role callers must be blocked.** The STP TC03 requires a student token
   to receive `403` on the lecturer queue; lecturers and admins are the allowed
   roles per the CSG.
5. **Stale state must be explicit.** Grading an already-completed or unknown
   submission needs a deterministic `409` / `404`, and two concurrent grade
   requests must not overwrite each other.
6. **Diagnostics still need a final CEFR.** A graded diagnostic with all four
   official skills should update `User.currentLevel` with the full profile,
   closing the #0022 gap.
7. **Student answer confidentiality.** The queue is the only place that returns
   stored essay text and recording URLs; the serializer must allowlist fields and
   never expose answer keys or internal Mongoose fields.

## 3. Questions and Answers

**Q1. What is the scope of this ticket?**

A: Two backend endpoints under `/api/submissions`:

- `GET /api/submissions/lecturer/pending`
- `PATCH /api/submissions/:id/grade`

plus the validator, pure grading service, controller wiring, tests, and
documentation. No lecturer UI, no student history, no schema change, and no
answer-file deletion. The existing `POST /api/submissions` and
`POST /api/submissions/upload-audio` contracts are unchanged.

**Q2. Who may call the endpoints?**

A: `verifyToken` followed by `authorizeRoles('lecturer', 'admin')` on both
routes, matching the CSG rule "guard administrative or lecturer routes using
`requireRole(['lecturer', 'admin'])`". A student token gets
`403 { "error": "Forbidden" }`; a missing/invalid token gets `401`.

The STP TC03 row prints the literal `"Access forbidden: Requires lecturer role"`.
That wording predates the shared guard; #0005 and #0009 already recorded the
mismatch and chose `{ "error": "Forbidden" }` for every role failure. AG-406
keeps that single middleware Contract instead of adding a route-specific error
shape. TC03's HTTP status (`403`) and security boundary are now exercised against
the real route.

**Q3. What does "pending" mean and in what order are submissions returned?**

A: `GET /api/submissions/lecturer/pending` reads `Submission.find({ status:
'pending_review' })` sorted oldest first: `{ createdAt: 1, _id: 1 }`. This matches
the existing index `{ status: 1, createdAt: 1 }` and #0020's FIFO fairness rule.
No query parameters, pagination, or status override are added in this ticket.

Response `200`:

```json
{
  "submissions": [ { "...": "see Q4" } ],
  "count": 1
}
```

The envelope mirrors `GET /api/tests` (`{ tests, count }`). An empty queue is
`200 { "submissions": [], "count": 0 }`, never `404`.

**Q4. What does one queue entry contain?**

A: Everything the grading form needs, allowlisted from the populated Submission
and its Test:

```json
{
  "id": "6b18c0034ec3d013d176d5de",
  "status": "pending_review",
  "student": { "id": "6b18c0034ec3d013d176d5c1", "name": "Demo Student", "email": "student@aptisgo.demo" },
  "test": { "id": "6b18c0034ec3d013d176d5dc", "title": "Mock Exam B2 (demo)", "type": "mock" },
  "autoScore": 125,
  "manualScore": null,
  "totalScore": null,
  "skillScores": { "core": 50, "reading": 50, "listening": 25, "writing": null, "speaking": null },
  "questionCount": 8,
  "answeredCount": 8,
  "details": [
    {
      "questionId": "6b18c0034ec3d013d176d5e3",
      "skill": "writing",
      "part": 4,
      "questionType": "essay_text",
      "prompt": "Write an email to a language school asking about evening classes.",
      "submittedAnswer": "Dear Sir, ...",
      "mediaUrl": null,
      "wordCount": 98,
      "isCorrect": null,
      "autoScore": 0,
      "lecturerScore": null,
      "lecturerFeedback": null
    }
  ],
  "createdAt": "2026-12-15T09:00:00.000Z",
  "updatedAt": "2026-12-15T09:00:00.000Z"
}
```

`student` and `test` are populated (`name email` and `title type` plus question
ids/prompts). Each detail's `prompt` is joined from the populated test by
`questionId`; an unpopulated or deleted reference leaves the field `null` rather
than failing the queue. Answer keys, `isPublished`, `__v`, and raw Mongo `_id`
fields are never serialized.

**Q5. What is the grade request body?**

A: Per-question grades, because the model stores lecturer marks and feedback on
each `details[]` item:

```json
{
  "grades": [
    {
      "questionId": "6b18c0034ec3d013d176d5e3",
      "lecturerScore": 38,
      "lecturerFeedback": "Clear structure; expand the closing paragraph."
    },
    {
      "questionId": "6b18c0034ec3d013d176d5e4",
      "lecturerScore": 44
    }
  ]
}
```

Rules:

| Field | Rule |
| --- | --- |
| `body` | JSON object; unknown top-level fields ignored |
| `grades` | non-empty array of JSON objects |
| `grades[i].questionId` | 24-character hexadecimal id of a **manual** detail in this submission |
| `grades[i].lecturerScore` | required finite number, `0 <= score <= 50` |
| `grades[i].lecturerFeedback` | optional string of at most 2,000 characters; trimmed, blank becomes `null` |

Every manual detail in the submission must appear exactly once. A grade for an
unknown question, an auto-marked question, or a duplicate is rejected. Because
`markSubmission` stores a detail for every question in the test (including
unanswered manual questions), the lecturer must also grade a skipped essay or
recording; the correct mark is `0`.

**Q6. Which skill score does each per-question mark produce?**

A: The same scale philosophy as auto-marking: each manual module is 0-50.

- `skillScores.writing = round(mean(lecturerScore of writing details))` when the
  submission has writing details; otherwise it stays `null`.
- `skillScores.speaking = round(mean(lecturerScore of speaking details))` when the
  submission has speaking details; otherwise it stays `null`.
- `manualScore = (skillScores.writing ?? 0) + (skillScores.speaking ?? 0)` (0-100).
- `totalScore = reading + listening + (writing ?? 0) + (speaking ?? 0)` (0-200);
  Core is excluded, matching #0022.
- `status = 'completed'`.
- Core/Reading/Listening scores and auto-marked details are never recomputed.

Multiple writing or speaking questions therefore average into their 0-50 module
score instead of summing past the schema bound.

**Q7. Is `lecturerFeedback` per item or one comment for the submission?**

A: Per item, because `details[].lecturerFeedback` is the only feedback field in
the AG-301 schema. The model intentionally deferred `lecturerComment`. A
single-question writing/speaking submission has exactly one feedback slot; a
multi-question paper can receive targeted feedback per task.

**Q8. What failures can the grade endpoint return?**

A:

| Status | Body | When |
| --- | --- | --- |
| `400` | `{ "error": "Invalid identifier" }` | `:id` is not a 24-hex ObjectId |
| `400` | `{ "error": "Validation failed", "details": [...] }` | malformed body, bad score/id/feedback, missing/duplicate/auto/unknown grade |
| `401` | `{ "error": "Authentication required" }` | missing/invalid token |
| `403` | `{ "error": "Forbidden" }` | student token |
| `404` | `{ "error": "Submission not found" }` | no submission with that id |
| `409` | `{ "error": "Submission is not pending review" }` | status is `completed` or `in_progress`, or a concurrent grade already completed it |
| `200` | updated lecturer submission + `cefr` / `currentLevel` | grading succeeded |

Structural body validation runs before any database read, matching
`POST /api/submissions`. Grading an already-completed submission is a conflict,
not an upsert; re-grading would be a separate workflow and is out of scope.

**Q9. Is grading atomic?**

A: Yes at the document transition. After reading, validating, and computing the
new document, the controller writes with:

```js
Submission.findOneAndUpdate(
  { _id: id, status: 'pending_review' },
  { $set: { status: 'completed', skillScores, manualScore, totalScore, details } },
  { returnDocument: 'after', runValidators: true }
)
```

If another request graded the same submission first, the filter no longer
matches and the result is `null`, which maps to the same `409`. The Mongoose
schema still validates every written score and feedback length.

**Q10. What does the response look like?**

A: The same allowlisted lecturer submission shape as a queue entry, plus
`cefr` and `currentLevel`:

```json
{
  "id": "6b18c0034ec3d013d176d5de",
  "status": "completed",
  "student": { "id": "6b18c0034ec3d013d176d5c1", "name": "Demo Student", "email": "student@aptisgo.demo" },
  "test": { "id": "6b18c0034ec3d013d176d5dc", "title": "Mock Exam B2 (demo)", "type": "mock" },
  "autoScore": 125,
  "manualScore": 82,
  "totalScore": 157,
  "skillScores": { "core": 50, "reading": 50, "listening": 25, "writing": 38, "speaking": 44 },
  "cefr": null,
  "currentLevel": null
}
```

`details` now carry the persisted `lecturerScore` and `lecturerFeedback`.
Non-diagnostic submissions always return `cefr: null` and `currentLevel: null`.

**Q11. Does grading a diagnostic update the student CEFR?**

A: Yes, closing the #0022 deferral. When the populated test has `type:
'diagnostic'` and the submission's details contain questions for all four CEFR
skills (`reading`, `listening`, `writing`, `speaking`), the controller calls
`evaluateDiagnosticForUser(studentId, skillScores)`. That validates the five
0-50 scores, applies the full profile (including the 0-200 `scaledTotal` and Core
borderline modifier), and persists `User.currentLevel`. The response appends the
full `cefr` profile and the persisted `currentLevel`.

If a diagnostic test lacks one of the four CEFR skills, a full official profile
cannot be produced; the grade still completes with `cefr: null` and
`currentLevel: null`, leaving the existing provisional placement baseline
untouched. This avoids inventing a zero for an unassessed skill, matching #0029.

**Q12. Does the queue expose answer keys or internal fields?**

A: No. Submissions store no correct answers; the populated test selects only
`title type questions._id questions.prompt`, and the serializer allowlists every
field. The queue is restricted to lecturer/admin tokens, so student essay text
and audio URLs are only visible to the review role.

**Q13. Does the schema or any existing endpoint change?**

A: No. `Submission` already has every field written here. `POST
/api/submissions`, `POST /api/submissions/upload-audio`, and the student UI are
untouched.

## 4. Design

### 4.1 Flow

```mermaid
sequenceDiagram
  participant L as Lecturer
  participant API as Express API
  participant DB as MongoDB
  participant U as User

  L->>API: GET /api/submissions/lecturer/pending
  API->>DB: Submission.find({status:'pending_review'}).sort({createdAt:1}).populate(...)
  DB-->>API: pending submissions
  API-->>L: 200 { submissions, count }

  L->>API: PATCH /api/submissions/:id/grade { grades }
  API->>API: validate id + body
  API->>DB: findById(id).populate(student,test)
  DB-->>API: submission
  API->>API: check pending_review, apply grades, derive scores
  API->>DB: findOneAndUpdate({_id, status:'pending_review'}, {$set:{...completed}})
  alt diagnostic with all 4 CEFR skills
    API->>U: findByIdAndUpdate(student, {$set:{currentLevel}})
  end
  API-->>L: 200 updated submission (+ cefr, currentLevel)
```

### 4.2 Files and contracts

| File | Change |
| --- | --- |
| `server/src/validators/submissionValidator.js` | Add `validateGradeBody(body)` and `MAX_SCORE`/`MIN_SCORE` if not already local. |
| `server/src/services/gradingService.js` | New pure `isManualDetail`, `applyGrades(submission, grades)` returning `{ errors, value }`. |
| `server/src/controllers/submissionController.js` | Add `listPendingSubmissions`, `gradeSubmission`, `serializeLecturerSubmission`, `serializeLecturerDetail`. |
| `server/src/routes/submissionRoutes.js` | Mount `GET /lecturer/pending` and `PATCH /:id/grade` with `verifyToken`, `authorizeRoles('lecturer','admin')`. |
| `tests/submission-grade-validator.test.js` | Unit tests for `validateGradeBody`. |
| `tests/grading-service.test.js` | Unit tests for manual-detail selection, score derivation, and errors. |
| `tests/submission-lecturer-controller.test.js` | Controller tests with stubbed Mongoose queries. |
| `tests/submission-lecturer-routes.test.js` | HTTP guard/validation tests without a DB. |
| `tests/submission-lecturer.integration.test.js` | Opt-in local Mongo TC07 queue → TC08 grade flow, FIFO order, conflict, and diagnostic CEFR. |

### 4.3 Signatures

```js
// server/src/validators/submissionValidator.js
/**
 * @param {unknown} body
 * @returns {{
 *   value: { grades: Array<{ questionId: string, lecturerScore: number, lecturerFeedback: string | null }> },
 *   errors: string[]
 * }}
 */
function validateGradeBody(body);

// server/src/services/gradingService.js
/**
 * @param {object} detail
 * @returns {boolean}
 */
function isManualDetail(detail);

/**
 * @param {object} submission
 * @param {Array<{ questionId: string, lecturerScore: number, lecturerFeedback: string | null }>} grades
 * @returns {{
 *   errors: string[],
 *   value?: {
 *     details: Array<object>,
 *     skillScores: { core: number, reading: number, listening: number, writing: number | null, speaking: number | null },
 *     manualScore: number,
 *     totalScore: number,
 *     status: 'completed'
 *   }
 * }}
 */
function applyGrades(submission, grades);

// server/src/controllers/submissionController.js
async function listPendingSubmissions(request, response);
async function gradeSubmission(request, response);
function serializeLecturerDetail(detail, prompts);
function serializeLecturerSubmission(submission);
```

### 4.4 Constants

```js
const PENDING_STATUS = 'pending_review';
const COMPLETED_STATUS = 'completed';
const PENDING_QUEUE_SORT = Object.freeze({ createdAt: 1, _id: 1 });
const LECTURER_POPULATE = [
  { path: 'student', select: 'name email' },
  { path: 'test', select: 'title type questions._id questions.prompt' },
];
const CEFR_SKILLS = Object.freeze(['reading', 'listening', 'writing', 'speaking']);
```

`isManualDetail` mirrors `autoMarkingService.isManualQuestion` using the exported
`MANUAL_SKILLS` (`writing`, `speaking`) and `MANUAL_QUESTION_TYPES`
(`short_fields`, `essay_text`, `audio_record`).

## 5. Implementation Plan

TDD order; each numbered test step must fail before its implementation:

1. `tests/submission-grade-validator.test.js` — valid body, optional/trimmed
   feedback, ignored extra fields, malformed body/grades/entries/ids/scores/
   feedback, boundaries 0/50 and 2,000 characters. Run red.
2. Add `validateGradeBody` to `server/src/validators/submissionValidator.js`;
   re-run green.
3. `tests/grading-service.test.js` — `isManualDetail`, per-skill rounded mean,
   single-skill manualScore/totalScore, auto details untouched, unknown/auto/
   duplicate/missing-grade errors, no input mutation. Run red.
4. Create `server/src/services/gradingService.js`; re-run green.
5. `tests/diagnostic-evaluation.test.js` — no service change planned; controller
   tests stub `User.findByIdAndUpdate` and assert `evaluateDiagnosticForUser` is
   driven with all five scores.
6. `tests/submission-lecturer-controller.test.js` — queue filter/sort/populate/
   serializer; grade invalid id/body before DB, 404, 409 (`completed`,
   `in_progress`, race), semantic 400, success persistence filter/options/result,
   diagnostic CEFR success and partial-skill skip. Run red.
7. Add the serializer, queue, and grade handlers to
   `server/src/controllers/submissionController.js`; re-run green.
8. `tests/submission-lecturer-routes.test.js` — `401`, student `403` on both
   routes (TC03), admin allowed, lecturer invalid id/body, unknown route order.
   Run red.
9. Mount both routes in `server/src/routes/submissionRoutes.js`; re-run green.
10. `tests/submission-lecturer.integration.test.js` — opt-in local Mongo flow:
    pending queue with student/test/prompt/details, FIFO ordering, grade to
    `completed` with persisted feedback and scores, queue removal, second grade
    `409`, and diagnostic CEFR update. Run red, then implement any wiring gaps.
11. Full gates: `node --test "tests/*.test.js"` with and without
    `MONGODB_TEST_URI`, `npm run test:ui`, `npm run test:jest`, `npm run lint`,
    `npm run format:check`, `npm --prefix client run build`.
12. Live verify against local `aptis-go-demo` with the demo student/lecturer
    accounts using a temporary API process; clean up the verification
    submission and restore any modified records.
13. Update `README.md` (status, TOC, Submission API lecturer queue/grade section,
    layout, tests, roadmap, docs table, TC03 note), append
    `## 8. Implementation Results` to this log, commit on `feature/AG-406`, merge
    into `develop`, and push.

## 6. Examples

### Queue access

✅ Student calls `GET /api/submissions/lecturer/pending` → `403 { "error": "Forbidden" }`.

Reason: the lecturer/admin guard blocks the student token before any query.

❌ Adding a route that returns `200 { submissions: [] }` to students.

Reason: pending submissions contain other students' essay text and audio URLs.

### Grade payload

✅

```json
{
  "grades": [
    { "questionId": "6b18c0034ec3d013d176d5e3", "lecturerScore": 38, "lecturerFeedback": "Clear structure." }
  ]
}
```

Reason: per-question marks are validated against the submission and folded into
the writing/speaking module scores.

❌

```json
{
  "status": "completed",
  "manualScore": 100,
  "totalScore": 200,
  "skillScores": { "writing": 50, "speaking": 50 }
}
```

Reason: status and totals are server-owned; unknown fields are ignored, and
without grades the request is rejected.

### Skill folding

✅ Two writing details graded 30 and 41 → `skillScores.writing = 36`
(`Math.round(35.5)`), `manualScore = 36`, `totalScore = reading + listening + 36`.

Reason: each 0-50 module is the rounded mean of its question marks.

❌ Summing the two writing marks into `skillScores.writing = 71`.

Reason: violates the 0-50 module bound and the official scale.

### Missing grade

✅ A submission has writing and speaking details; the body grades only writing →
`400 Validation failed` listing the missing speaking `questionId`.

Reason: `completed` means every required skill has a score.

❌ Marking the submission `completed` with `speaking: null` and `totalScore`
computed as if speaking were zero.

Reason: an ungraded skill would silently become a zero score; `totalScore` must
only exist when every required score is known.

### Conflict

✅ A completed submission graded again → `409 { "error": "Submission is not pending review" }`.

Reason: the atomic filter matches only `pending_review`.

❌ Overwriting an existing grade with a late request.

Reason: race or accidental re-grade would destroy published feedback.

### Diagnostic CEFR

✅ Graded diagnostic with reading/listening/writing/speaking details →
`User.currentLevel` updated and response includes the full `cefr` profile.

Reason: all four official skills now have scores, closing the #0022 deferral.

❌ Calling `evaluateDiagnosticForUser` with `speaking: null` when the diagnostic
has no speaking question.

Reason: partial diagnostics must not invent a zero; they keep `cefr: null` and
the provisional baseline.

## 7. Trade-offs

- **Two queries per grade (read, then atomic update).** Needed for validation
  and score derivation; the `status: 'pending_review'` filter preserves
  correctness under concurrency. A single aggregation update would be harder to
  validate and test.
- **Per-question grades averaged per skill.** Keeps per-item feedback and the
  existing `details[].lecturerScore` field honest, at the cost of a rounding
  step. An alternative skill-level body would have less precision.
- **No re-grade endpoint.** Simplifies the state machine and protects published
  feedback; a future amendment workflow can add a dedicated route.
- **Feedback is optional.** The schema allows `null`, so a lecturer can grade
  without a comment; the UI ticket may require feedback if desired. The TC08
  happy path supplies both.
- **Full CEFR only when all four skills exist.** Avoids adding a second partial
  evaluation service; the demo diagnostic and typical full papers have all four
  skills. Partial diagnostics keep their provisional baseline.
- **Queue returns full details for all questions.** A single request is enough
  for the grading pane, at the cost of a larger payload for long papers; no
  pagination is added until a real volume requires it.
- **Unanswered manual questions must be graded `0`.** Keeps `completed` honest;
  the alternative of auto-zeroing could hide an accidental skipped item.
- **TC03 wording stays `Forbidden`.** Consistent with every other guarded route;
  the STP text discrepancy is already documented in #0009.

## 8. Implementation Results

### Delivered

- `server/src/validators/submissionValidator.js` now exports `validateGradeBody`
  with the structural grade rules (grades array, 24-hex ids, finite 0-50 scores,
  optional trimmed feedback up to the shared 2,000-character cap) plus the
  score/feedback bounds.
- `server/src/services/gradingService.js` provides the pure `isManualDetail` and
  `applyGrades` logic: manual-detail matching, per-skill rounded means,
  `manualScore`, `totalScore`, and completed status without mutating the stored
  submission.
- `server/src/controllers/submissionController.js` adds
  `listPendingSubmissions`, `gradeSubmission`, `serializeLecturerDetail`, and
  `serializeLecturerSubmission` with populated student/test summaries, joined
  prompt text, FIFO sorting, atomic `pending_review` transition, and diagnostic
  CEFR evaluation.
- `server/src/routes/submissionRoutes.js` mounts `GET /lecturer/pending` and
  `PATCH /:id/grade` with `verifyToken` and `authorizeRoles('lecturer', 'admin')`.
- Tests: `tests/submission-grade-validator.test.js` (7),
  `tests/grading-service.test.js` (7),
  `tests/submission-lecturer-controller.test.js` (15),
  `tests/submission-lecturer-routes.test.js` (9), and
  `tests/submission-lecturer.integration.test.js` (1, opt-in local MongoDB).
- README status, TOC, new "Lecturer queue and grade API" section, layout, test
  inventory, TC03 note, roadmap, and design-log table updated.

### Deviations from the plan

- Integration queue assertions filter to the test student's submissions.
  `node --test` runs integration suites concurrently against the shared
  `aptis-go-test` database, where other suites can create pending submissions
  transiently; asserting the exact global queue count was flaky. The test still
  proves FIFO ordering, exclusion of completed submissions, and queue removal
  after grading for its own records.
- The unknown/non-manual grade error includes the offending `questionId`
  (`grades[0].questionId <id> is not a manual question in this submission`) so a
  caller gets the failing id, not only the index.
- No change to `diagnosticEvaluationService.js`: the grade handler reuses
  `evaluateDiagnosticForUser` for fully assessed diagnostics and skips full
  evaluation for partial diagnostics. No `tests/diagnostic-evaluation.test.js`
  change was needed.
- The queue populates and returns question `prompt` text (from the test's
  embedded questions). This was in the design contract and kept the lecturer
  payload self-contained, but it is slightly more than the ADS minimum
  ("Fetch list of submissions pending review").
- The Postman collection remains auth-only (TC01-TC03); the new lecturer routes
  are verified by Node route/controller/integration suites and the live demo
  check below. Adding a Postman request was not required by AG-406.
- Live demo verification used the seeded mock paper so the demo student's CEFR
  baseline stayed untouched; the diagnostic grade ? `User.currentLevel` path is
  covered by the opt-in integration test.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Node tests, no DB | `node --test "tests/*.test.js"` | 357 passed, 18 skipped, 0 failed (375 total) |
| Node tests, local DB | `$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"; npm test` | 375/375 passed |
| UI tests | `npm run test:ui` | 233/233 passed |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | 434.82 kB JS / 131.63 kB gzip |

Focused runs: `submission-grade-validator` 7/7, `grading-service` 7/7,
`submission-lecturer-controller` 15/15, `submission-lecturer-routes` 9/9,
`submission-lecturer.integration` 1/1.

### Live verification against `aptis-go-demo`

A temporary in-process API (local MongoDB, temporary `JWT_SECRET`) logged in as
the seeded student and lecturer:

```text
before: submissions=0 studentLevel=UNTESTED
submit: status=201 reviewStatus=pending_review autoScore=88 manualScore=null totalScore=null
queue: count=1 ownFound=true studentEmail=student@aptisgo.demo testTitle=Mock Exam B2 (demo)
       essayPromptPresent=true mediaUrlPresent=true
grade: manualDetails=3 grades=3
graded: status=completed manualScore=82 totalScore=120 writing=38 speaking=44 feedback=true
after: queueRemoved=true storedCompleted=true studentLevelUnchanged=true
cleanup: submissions=0 restored=true
```

The verification submission was deleted and the demo database returned to zero
submissions with the student still `UNTESTED`. No token or secret was printed or
committed.

### Remaining

- Lecturer workspace UI (queue table, audio player, essay reader, grade form) is
  a separate frontend ticket.
- Student history (`GET /api/submissions/student/history`) and re-grading are out
  of scope and remain future work.
- TC03's literal wording (`Access forbidden: Requires lecturer role`) still
  differs from the shared `403 { "error": "Forbidden" }`; the HTTP status and
  route guard are now verified against the real queue route.
