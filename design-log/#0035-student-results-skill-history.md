# Design Log #0035: Student Results and Skill History (AG-408)

**Ticket:** AG-408 [FE] - Student results and skill history screen
**Status:** Proposed
**Depends on:** #0020 (submission schema), #0022 (auto-marking), #0029 (placement CEFR close), #0033 (lecturer queue and grade endpoints)
**Related:** FR02, FR06, FR09, ADS `GET /api/submissions/student/history`, SRS "reviews qualitative instructor feedback"

## 1. Background

Students can take the diagnostic placement, timed mock exams, and practice
papers. Every attempt creates a `Submission` with test reference, status,
per-skill 0-50 scores, `autoScore`, `manualScore`, `totalScore`, per-question
`details`, and timestamps (#0020, #0022). Lecturers grade Writing/Speaking and
write per-question `lecturerFeedback` (#0033, #0034).

The ADS defines the read endpoint for the student's own history:

> `GET /api/submissions/student/history` - Retrieve student's past submissions
> and skill score history[cite: 1].

That endpoint is **not implemented yet**: #0033 explicitly deferred it, and
`server/src/routes/submissionRoutes.js` only mounts upload-audio, lecturer
queue, grade, and create. On the client, there is no history route either:
students can see a submission summary only immediately after an exam; once
they leave the result panel or review a graded submission, prior scores,
per-skill trends, and lecturer feedback are inaccessible.

## 2. Problem

1. **No history endpoint.** The SPA has no read path for past submissions, even
   though the `{ student: 1, createdAt: -1 }` index exists for it.
2. **No results screen.** A student cannot see prior attempts, skill scores
   over time, or qualitative lecturer feedback after the immediate attempt ends.
3. **No skill history view.** FR09 asks for skill-by-skill score charts and
   historical feedback progress; the submission documents hold the data but
   nothing aggregates latest/best/trend per skill.
4. **Feedback is invisible after grading.** Lecturer `lecturerFeedback` is
   stored on graded details (#0033) and only visible to the lecturer UI; the
   student cannot read it.
5. **Cross-student isolation.** A history read must derive the student id only
   from the verified JWT and never accept a query/body student id.
6. **Mixed states must be readable.** Writing/Speaking remain `null` while a
   submission is `pending_review`; the screen must say "awaiting review" rather
   than display `0` and must keep graded attempts in the trend.
7. **Empty and malformed responses.** A new student has no submissions; an
   incomplete payload must fall back to an error state with retry rather than
   crashing.

## 3. Questions and Answers

**Q1. Is this ticket FE-only, or does it include the history endpoint?**

A: The screen cannot work without the ADS history endpoint, which no earlier
ticket implemented. AG-408 therefore includes the minimal backend read endpoint
`GET /api/submissions/student/history` plus the FE screen. No submission write,
marking, or grading behavior changes.

**Q2. Who may call history, and how is ownership enforced?**

A: `verifyToken` followed by `authorizeRoles('student')`. Missing/invalid token
→ `401 { "error": "Authentication required" }`; lecturer/admin token →
`403 { "error": "Forbidden" }`. The query always filters
`Submission.find({ student: request.user.id })`; no query parameter, body field,
or path id can select another student. Results are newest first:
`{ createdAt: -1, _id: -1 }`, matching the existing index.

**Q3. What does history return?**

A: `200`:

```json
{
  "submissions": [ { "...": "one allowlisted attempt" } ],
  "count": 1,
  "currentLevel": "B2"
}
```

An empty history is `200 { "submissions": [], "count": 0, "currentLevel": ... }`,
not `404`. `currentLevel` comes from the authenticated `User` document
(`UNTESTED` for a new account, `null` if the user reference is missing).

**Q4. What is one history attempt?**

A: Submission summary plus allowlisted details for feedback:

```json
{
  "id": "6b20e840c8c53422876d0395",
  "status": "completed",
  "test": { "id": "6b18c0034ec3d013d176d5dc", "title": "Mock Exam B2 (demo)", "type": "mock" },
  "autoScore": 88,
  "manualScore": 82,
  "totalScore": 120,
  "skillScores": { "core": 50, "reading": 13, "listening": 25, "writing": 38, "speaking": 44 },
  "questionCount": 8,
  "answeredCount": 8,
  "details": [
    {
      "questionId": "6b18c0034ec3d013d176d5e3",
      "skill": "writing",
      "part": 4,
      "questionType": "essay_text",
      "prompt": "Write an email to a language school asking about evening classes.",
      "wordCount": 12,
      "lecturerScore": 38,
      "lecturerFeedback": "Clear structure; add a closing line."
    }
  ],
  "createdAt": "2026-12-15T09:00:00.000Z",
  "updatedAt": "2026-12-15T09:00:00.000Z"
}
```

The test is populated with `title type questions._id questions.prompt`; each
detail's `prompt` is joined by `questionId`. Details include **only** the
allowlisted feedback fields above — no `submittedAnswer`, `mediaUrl`,
`correctAnswer`, `isCorrect`, `__v`, or raw Mongo ids. `autoScore`/`manualScore`/
`totalScore` and `skillScores` are passed through from the stored server
authority.

**Q5. What route and navigation does the screen use?**

A: `client/src/history/HistoryPage.jsx` at `/history` inside
`<ProtectedRoute allowedRoles={['student']}>`. `StudentShell` gains a `History`
nav item (`/history`) with `active="history"`. The page heading is
`Results & skill history`. Lecturers/admin visiting `/history` get Access
Denied; students visiting `/lecturer` remain denied (existing test).

**Q6. What is `HistoryViewState`?**

A: Explicit serializable state in `client/src/history/historyViewState.js`:

```js
/**
 * @typedef {object} HistoryViewState
 * @property {'loading'|'ready'|'empty'|'error'} status
 * @property {Array<object>} submissions
 * @property {string|null} currentLevel
 * @property {{ message: string, details: string[] }|null} error
 * @property {string|null} lastUpdatedAt
 */
```

Transitions:

- `createHistoryViewState()` → `loading`, empty submissions, null currentLevel/error/lastUpdatedAt.
- `withHistoryLoading(viewState)` → `loading`, clears error, keeps existing data during refresh.
- `withHistoryPayload(viewState, data, now)` → validates `data`; `ready` when
  submissions exist, `empty` when none; stores submissions/currentLevel and
  `lastUpdatedAt`; malformed payload maps to `error` with
  `The submission history response was incomplete.`
- `withHistoryError(viewState, error)` → `error` with normalized message/details
  (fallback `Something went wrong. Please try again.`).

**Q7. Which payload fields are validated?**

A: `isHistoryPayload(value)` requires:

- `submissions` array, `count` finite number, `currentLevel` `null` or string.
- Each submission: non-empty string `id`, string `status`, populated `test`
  (`id`/`title`/`type` nullable strings), finite `autoScore`, nullable finite
  `manualScore`/`totalScore`, `skillScores` with finite `core`/`reading`/
  `listening` and nullable finite `writing`/`speaking`, integer
  `questionCount`/`answeredCount`, `details` array, ISO strings
  `createdAt`/`updatedAt`.
- Each detail: non-empty string `questionId`, string `skill`, finite `part`,
  string `questionType`, nullable string `prompt`, finite `wordCount`, nullable
  finite `lecturerScore`, nullable string `lecturerFeedback`.

**Q8. How is skill history computed and displayed?**

A: A pure client helper `buildSkillHistory(submissions)` scans attempts for each
skill in `SKILLS = ['core', 'reading', 'listening', 'writing', 'speaking']`:

```js
/**
 * @param {Array<object>} submissions
 * @returns {Record<string, {
 *   skill: string,
 *   history: Array<{ submissionId: string, createdAt: string, score: number }>,
 *   latest: number | null,
 *   best: number | null,
 *   scoredAttempts: number,
 *   awaitingCount: number
 * }>}
 */
function buildSkillHistory(submissions);
```

- Server submissions are newest first; `history` is chronological oldest→newest
  and includes only attempts where `skillScores[skill]` is a finite number.
- `latest` is the most recent scored value, `best` is `max(history)`,
  `scoredAttempts` is the scored count.
- `awaitingCount` counts `pending_review` attempts that have a detail for that
  skill and a `null` skill score, so Writing/Speaking show
  `Awaiting lecturer review` instead of `0`.
- Each skill card shows latest (`Latest 42 / 50` or `Awaiting lecturer review` /
  `No scored attempt yet`), best (`Best 44 / 50`), scored count, a `ProgressBar`
  with `percent = latest * 2` labelled `<Skill> latest score` (0-50 mapped to
  0-100), and `Score trend: 38 → 42` when there are scored attempts.

**Q9. How are attempts and feedback rendered?**

A: Each attempt appears newest first as a section/card:

- test title, type badge, formatted UTC submitted date (`15 Dec 2026`),
  status label (`Completed` / `Pending review`).
- scores: `Auto 88 / 150`, `Manual 82 / 100` (or `Manual awaiting review`),
  `Total 120 / 200` (or `Total pending review`).
- five skill values (`Core 50`, `Writing 38`, or `Writing awaiting review` / `—`).
- `Lecturer feedback` list built from details with non-empty
  `lecturerFeedback`: each entry shows skill/part, `Score N / 50` when
  `lecturerScore` is numeric, prompt when present, and the feedback quote. If
  none: `Awaiting lecturer review.` for pending submissions, otherwise
  `No lecturer feedback for this attempt.`

**Q10. What are the loading, empty, and error states?**

A: Loading: `Loading your results…` (`role="status"`). Queue error: `AuthAlert`
with API/incomplete message and `Try again`. Empty: `No submissions yet.` with a
link to `/placement` and `/student`. A `Refresh` button refetches history and is
disabled while loading. Current baseline line: `Current CEFR baseline: B2` when
`currentLevel` is a level, otherwise `Current CEFR baseline: Not evaluated yet`.

**Q11. Does the screen expose audio or full answers?**

A: No. The history API deliberately omits `submittedAnswer` and `mediaUrl`; the
screen focuses on results, skill trends, and lecturer feedback. A future result
detail/answer review ticket can add them with its own privacy contract. No
correct answers are ever stored in `Submission` details or returned.

**Q12. Do existing endpoints change?**

A: No. Only a new `GET /api/submissions/student/history` route/controller/
serializer and the student SPA route/screen are added. `POST /api/submissions`,
lecturer endpoints, uploads, and exam payloads are unchanged.

## 4. Design

### 4.1 Flow

```mermaid
sequenceDiagram
  participant S as Student
  participant P as HistoryPage
  participant V as HistoryViewState
  participant API as Express API
  participant DB as MongoDB

  S->>P: Open /history
  P->>API: GET /api/submissions/student/history (student JWT)
  API->>DB: Submission.find({student: token.sub}).sort({createdAt:-1}).populate(test)
  API->>DB: User.findById(token.sub).select('currentLevel')
  DB-->>API: attempts + currentLevel
  API-->>P: 200 { submissions, count, currentLevel }
  P->>V: withHistoryPayload(data, now)
  Note over V: status ready/empty; validate payload
  P->>P: buildSkillHistory(submissions) + feedback details
  P-->>S: skill cards, score trend, attempt cards, feedback
```

### 4.2 Files and contracts

| File | Change |
| --- | --- |
| `server/src/controllers/submissionController.js` | Add `getStudentHistory`, `serializeStudentHistoryDetail`, `serializeStudentHistorySubmission`. |
| `server/src/routes/submissionRoutes.js` | Mount `GET /student/history` with `verifyToken`, `authorizeRoles('student')`. |
| `client/src/history/historyViewState.js` | New `HistoryViewState`, payload validation, transitions, skill history aggregation, feedback helper. |
| `client/src/history/api.js` | `fetchSubmissionHistory()`. |
| `client/src/history/HistoryPage.jsx` | `/history` results, skill trend, attempt and feedback UI. |
| `client/src/app/StudentShell.jsx` | Add `History` nav item. |
| `client/src/App.jsx` | Mount `/history` inside student-only `ProtectedRoute`. |
| `tests/student-history-controller.test.js` | Controller ownership/filter/sort/serializer/currentLevel. |
| `tests/student-history-routes.test.js` | 401, lecturer/admin 403, student 200, envelope. |
| `tests/student-history.integration.test.js` | Opt-in local MongoDB isolation, newest-first, graded feedback, currentLevel. |
| `tests/history-view-state.test.jsx` | Payload validation, transitions, skill aggregation, awaiting counts, feedback extraction. |
| `tests/history-screen.test.jsx` | Route/render, loading/empty/error/retry/refresh, skill bars/trends, attempts, feedback, student guard. |

### 4.3 Backend signatures

```js
const HISTORY_DETAIL_PROJECTION = 'title type questions._id questions.prompt';
const HISTORY_SORT = Object.freeze({ createdAt: -1, _id: -1 });

/**
 * @param {object} detail
 * @param {Map<string, string | null>} prompts
 * @returns {object}
 */
function serializeStudentHistoryDetail(detail, prompts = new Map());

/**
 * @param {object} submission
 * @returns {object}
 */
function serializeStudentHistorySubmission(submission);

/**
 * GET /api/submissions/student/history
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @returns {Promise<void>}
 */
async function getStudentHistory(request, response);
```

`getStudentHistory` runs two reads (`Submission.find` populated and
`User.findById(...).select('currentLevel').lean()`), serializes with an explicit
allowlist, and returns `{ submissions, count, currentLevel }`.

### 4.4 Client signatures

```js
// client/src/history/historyViewState.js
export const HISTORY_STATUS = Object.freeze({ LOADING:'loading', READY:'ready', EMPTY:'empty', ERROR:'error' });
export const SKILLS = Object.freeze(['core', 'reading', 'listening', 'writing', 'speaking']);
export const INCOMPLETE_HISTORY_MESSAGE = 'The submission history response was incomplete.';
export const DEFAULT_ERROR_MESSAGE = 'Something went wrong. Please try again.';
export const EMPTY_HISTORY_MESSAGE = 'No submissions yet.';

export function isHistoryPayload(value);
export function createHistoryViewState();
export function withHistoryLoading(viewState);
export function withHistoryPayload(viewState, data, now = new Date());
export function withHistoryError(viewState, error);
export function buildSkillHistory(submissions);
export function feedbackForSubmission(submission);
export function statusLabelFor(status);
export function skillLabelFor(skill);

// client/src/history/api.js
export async function fetchSubmissionHistory();
```

### 4.5 Visible contract

| Area | Content |
| --- | --- |
| Shell/nav | `History` link active at `/history`; `StudentShell` brand/name/sign-out unchanged |
| Header | `Results & skill history`, `Current CEFR baseline: <level>` or `Not evaluated yet`, `Refresh` button |
| Loading | `Loading your results…` |
| Error | `AuthAlert` message/details + `Try again` |
| Empty | `No submissions yet.` + link to placement/workspace |
| Skill history | Heading `Skill history`; five cards: Core, Reading, Listening, Writing, Speaking with latest/best/trend/ProgressBar |
| Attempt history | Heading `Attempt history`; `N attempts`; newest-first cards with test, date, status, scores, skill values, feedback |

## 5. Implementation Plan

TDD order; each numbered test step must fail before its implementation:

1. `tests/student-history-controller.test.js` — stub `Submission.find` chain
   (`sort/populate/lean`) and `User.findById`; assert student filter, newest
   sort, prompt populate, allowlisted serializer (no submittedAnswer/mediaUrl/
   correctAnswer/__v), feedback fields, currentLevel, empty list, missing user.
   Run red.
2. Add serializers and `getStudentHistory` to
   `server/src/controllers/submissionController.js`; wire route; run green.
3. `tests/student-history-routes.test.js` — 401 missing token, lecturer/admin
   403, student 200 envelope; `tests/student-history.integration.test.js` —
   opt-in local Mongo isolation/order/graded feedback/currentLevel. Run red then
   green after route/controller wiring.
4. `tests/history-view-state.test.jsx` — payload validation, initial/loading/
   ready/empty/error transitions, `buildSkillHistory` (latest/best/chronological
   trend, null/pending handling), `feedbackForSubmission`, label helpers. Run red.
5. Create `client/src/history/historyViewState.js` and `api.js`; re-run green.
6. `tests/history-screen.test.jsx` — loading→ready, baseline, skill cards/bars/
   trends, attempts and feedback, pending wording, empty, error/retry, refresh,
   malformed payload, nav active, lecturer denied. Run red.
7. Create `client/src/history/HistoryPage.jsx`, add `History` nav to
   `StudentShell`, mount `/history` in `App.jsx`; run green.
8. Full gates: `node --test "tests/*.test.js"` with and without
   `MONGODB_TEST_URI`, `npm run test:ui`, `npm run test:jest`, `npm run lint`,
   `npm run format:check`, `npm --prefix client run build`.
9. Live verify against local `aptis-go-demo`: create/verify history for the demo
   student with temporary server or script (submit/graded attempt), confirm
   `GET /api/submissions/student/history` and cleanup to zero submissions /
   `UNTESTED`. Document any browser-automation limitation.
10. Update `README.md` (status, TOC, history API, student screens section,
    layout, tests, roadmap, design-log table), append
    `## 8. Implementation Results` to this log, commit on `feature/AG-408`,
    merge into `develop`, and push both branches.

## 6. Examples

### Ownership

✅ Student A token calls `GET /api/submissions/student/history` → only Student A's
attempts, even if the request includes `?student=student-b` (ignored).

Reason: ownership comes from `request.user.id`; query parameters are not read.

❌ Adding `student` filter from `request.query.student`.

Reason: any student could read another student's scores and feedback.

### Pending vs graded skill values

✅ `{ status: 'pending_review', skillScores: { writing: null, speaking: null } }`
→ Writing/Speaking cards show `Awaiting lecturer review`, not `0`.

Reason: null means ungraded; zero would claim a real score.

❌ `Math.round((skillScores.writing ?? 0) * 2)` → progress bar at 0% and
`Latest 0 / 50`.

Reason: fabricates a zero for an ungraded skill.

### Skill trend order

✅ Attempts newest first `[42, 38]` → history chronological `38 → 42`, `latest: 42`,
`best: 42`.

Reason: trend reads left-to-right over time and latest is the newest scored value.

❌ `history = submissions.map(...)` in newest-first order → trend `42 → 38`,
`latest: 38`.

Reason: reverses progress and reports the oldest score as latest.

### Feedback

✅ Graded detail `{ skill:'writing', part:4, lecturerScore:38,
lecturerFeedback:'Clear structure.' }` → `Lecturer feedback` card with score and
quote.

Reason: student can act on the lecturer's qualitative feedback after leaving the
exam.

❌ Rendering feedback from `skillScores` only (no per-question detail).

Reason: scores alone lose the targeted feedback and prompt context.

### Empty/error states

✅ `{ submissions: [], count: 0, currentLevel: 'UNTESTED' }` → `No submissions yet.` with links.

Reason: a new student sees a clear next step, not a broken chart.

❌ `{ submissions: 'bad' }` → rendering `submissions.map(...)`.

Reason: crashes the screen; malformed payload must show an error with retry.

## 7. Trade-offs

- **Backend endpoint added in a FE ticket.** Unavoidable because the ADS history
  read was never implemented; keeping it read-only and allowlisted minimizes
  scope.
- **No submitted answers or audio in history.** Reduces payload and privacy
  surface; a future answer-review screen can add its own contract. Feedback and
  prompts are enough for skill history.
- **Skill trend computed client-side.** The API returns raw attempts and the
  client derives latest/best/trend; one endpoint serves both the table and
  charts without a second aggregation contract. Payload sizes are small for a
  student's attempt count.
- **Two queries per history read.** Submissions plus `User.currentLevel`; this
  keeps the baseline accurate even after a lecturer grades a diagnostic without
  refreshing the student's session.
- **UTC date formatting.** Dates display in UTC to keep tests and cross-timezone
  behavior deterministic; users see the date/day unambiguously.
- **Native ProgressBar reuse.** The existing accessible progress bar component
  provides charts without adding a chart library.
- **No pagination.** A student's attempt count in this product is small; the
  index supports newest-first reads. Pagination can be added if history volume
  grows.

## 8. Implementation Results

### Delivered

- `server/src/controllers/submissionController.js`: `getStudentHistory`,
  `serializeStudentHistoryDetail`, `serializeStudentHistorySubmission`, and
  `HISTORY_SORT`; token-scoped `Submission.find({ student })` newest first with
  populated prompts, plus `User.currentLevel`, returning an allowlisted payload
  without `submittedAnswer`, `mediaUrl`, `isCorrect`, `correctAnswer`, or `__v`.
- `server/src/routes/submissionRoutes.js`: student-only
  `GET /api/submissions/student/history` (`verifyToken`,
  `authorizeRoles('student')`).
- `client/src/history/historyViewState.js`: explicit `HistoryViewState`,
  payload validation, loading/ready/empty/error transitions,
  `buildSkillHistory`, `feedbackForSubmission`, skill/status labels.
- `client/src/history/api.js`: `fetchSubmissionHistory`.
- `client/src/history/HistoryPage.jsx`: `Results & skill history` screen with
  baseline, Refresh, loading/empty/error states, five skill cards with
  latest/best/trend/ProgressBar/awaiting counts, attempt cards with score and
  skill breakdowns, and lecturer feedback quotes.
- `client/src/app/StudentShell.jsx`: added `History` nav item; `client/src/App.jsx`
  mounts `/history` inside the student-only `ProtectedRoute`.
- Backend tests: `tests/student-history-controller.test.js` (4),
  `tests/student-history-routes.test.js` (4),
  `tests/student-history.integration.test.js` (1, opt-in local MongoDB).
- Frontend tests: `tests/history-view-state.test.jsx` (12) and
  `tests/history-screen.test.jsx` (6).
- README status, TOC, Student history API section, Results and skill history
  screen section, route table, layout, test inventory, testing table, roadmap,
  and design-log table updated.

### Deviations from the plan

- No functional deviations from the designed Contract.
- `tests/student-history.integration.test.js` creates its own users, test, and
  submissions with unique timestamped emails/titles and deletes them in
  `t.after`, so it remains isolated when integration suites run concurrently
  against `aptis-go-test`.
- One test expectation in the ViewState suite was corrected during
  implementation: a newer pending submission with reading 50 correctly becomes
  `reading.latest = 50` while its null writing score leaves the older scored
  writing value as latest; the test now pins that behavior.
- No live browser automation was available. The screen was verified through the
  real router and Axios adapter in jsdom; the history API and graded-feedback
  path were live-verified against local `aptis-go-demo` below. No demo database
  records were left behind.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Node tests, no DB | `node --test "tests/*.test.js"` | 365 passed, 19 skipped, 0 failed (384 total) |
| Node tests, local DB | `$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"; npm test` | 384/384 passed |
| UI tests | `npm run test:ui` | 288/288 passed (22 files) |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | 467.46 kB JS / 138.20 kB gzip |

Focused runs: `student-history-controller` 4/4, `student-history-routes` 4/4,
`student-history.integration` 1/1, `history-view-state` 12/12,
`history-screen` 6/6.

### Live verification against `aptis-go-demo`

A temporary in-process API (local MongoDB, temporary `JWT_SECRET`) logged in as
the seeded student and lecturer:

```text
before: submissions=0 studentLevel=UNTESTED
initialHistory: status=200 count=0 currentLevel=UNTESTED
lecturerHistoryAccess: status=403
pendingHistory: count=1 status=pending_review writing=null promptPresent=true allowlisted=true
gradedHistory: count=1 status=completed manualScore=82 totalScore=120
  writing=38 speaking=44 feedbackDetails=3 currentLevel=UNTESTED
cleanup: submissions=0 restored=true
```

The verification submission was deleted, the demo database returned to zero
submissions, and the demo student remained `UNTESTED`. No token or secret was
printed or committed.

### Remaining

- Manual browser walkthrough of `/history` against a running client/API remains
  a follow-up, as does optional PDF export and chronological chart visuals beyond
  the current latest-score bars/trend text.
- Answer-detail review (submitted essays/recordings/explanations) and lecturer
  workspace analytics remain later tickets.
