# Design Log #0034: Lecturer Review Workspace (AG-407)

**Ticket:** AG-407 [FE] - Lecturer review workspace at `/lecturer`
**Status:** Proposed
**Depends on:** #0020 (submission schema), #0022 (auto-marking), #0031 (audio upload), #0033 (lecturer queue and grade endpoints)
**Related:** FR06, TC03, TC08, SRS "Lecturer Workspace", Ads section 4, prototype grading pane

## 1. Background

AG-406 delivered the backend review contract:

- `GET /api/submissions/lecturer/pending` returns pending attempts oldest
  first with student, test, prompts, essay text, audio `mediaUrl`, and
  per-question details.
- `PATCH /api/submissions/:id/grade` accepts
  `{ grades: [{ questionId, lecturerScore, lecturerFeedback? }] }`, validates
  every manual detail, derives writing/speaking/manual/total scores, completes
  the submission, and updates CEFR for fully assessed diagnostics.

The SPA still renders a placeholder at `/lecturer`:

> The writing and speaking review queue will be added in a later screen. -
> `client/src/pages/WorkspacePage.jsx:18`

So FR06 has a working API but no Lecturer Workspace: a lecturer cannot see the
queue, play a student recording, read an essay, enter a score, or publish
feedback, and TC08 cannot be exercised from the browser.

The student-side API helper and Axios client already attach the lecturer JWT
(`Authorization: Bearer <token>`) to requests. The student route guard already
restricts `/lecturer` to `allowedRoles={['lecturer']}`.

## 2. Problem

1. **Placeholder route.** `/lecturer` shows a generic workspace card with no
   queue, review, or grading form.
2. **Queue state is invisible.** Loading, empty, error, and refresh states need
   explicit handling; a malformed queue response must not crash the screen.
3. **Answers need different readers.** Writing answers can be long essays or
   short field maps; Speaking answers are audio files at server-minted
   `/uploads/audio/...` paths. The workspace needs a readable text/field view
   and an audio player without the student two-play cap.
4. **Grading must validate before the network.** The server rejects missing,
   duplicate, non-manual, or out-of-range grades. The client should catch empty
   or invalid scores and over-long feedback before sending and show field-level
   messages, while keeping the server as the final authority.
5. **The grade request must match the server Contract exactly.** Per-question
   entries are required for every manual detail; feedback is optional and
   trimmed; the server derives all totals.
6. **Success and failure transitions must be clear.** Publishing removes the
   item from the pending queue, selects the next one (or shows the empty state),
   and confirms the derived scores/CEFR. A failed publish keeps the draft and
   the queue item so the lecturer can retry.
7. **Media URLs from stored answers cannot be trusted blindly.** Submission
   validation accepts any `mediaUrl` string up to 2,048 characters. The browser
   must only set `audio.src` for server-minted upload paths and must resolve
   them against `VITE_API_URL` when the client and API use different origins.
8. **Development proxy gap.** Vite proxies `/api` only, so `/uploads/audio/...`
   requests from the dev SPA never reach the API; the lecturer audio player (and
   the existing Speaking preview) need an `/uploads` proxy in development.

## 3. Questions and Answers

**Q1. What is the scope of this ticket?**

A: The `/lecturer` screen only: Lecturer Shell, pending queue, review pane,
audio/text/field readers, grade form, client validation, API helpers, and tests.
No backend endpoint changes, no admin workspace, no student history, no
re-grading workflow, and no offline draft persistence.

**Q2. What is the page heading and navigation?**

A: The page uses a new `LecturerShell` (mirroring `StudentShell`): brand link to
`/lecturer`, a `Review queue` nav link with `aria-current="page"`, signed-in
name/role, and `Sign out`. The page `h1` is `Lecturer review workspace`, which
also keeps the existing `/lecturer` guard test's `/lecturer workspace/i` match.

`/lecturer` remains wrapped by
`<ProtectedRoute allowedRoles={['lecturer']}>`; students still see Access
Denied, and `/admin` continues to use `WorkspacePage`. The backend permits
lecturer and admin tokens on the API, but the admin UI is out of scope.

**Q3. What is the ViewState shape?**

A: An explicit serializable `LecturerViewState` in
`client/src/lecturer/lecturerViewState.js`:

```js
/**
 * @typedef {object} LecturerViewState
 * @property {'loading'|'ready'|'empty'|'error'} status
 * @property {Array<object>} submissions
 * @property {string|null} selectedSubmissionId
 * @property {Record<string, Record<string, { score: string, feedback: string }>>} drafts
 * @property {Record<string, { score?: string, feedback?: string }>} fieldErrors
 * @property {string|null} pendingGradeId
 * @property {{ message: string, details: string[] }|null} error
 * @property {{ submissionId: string, studentName: string, testTitle: string, status: string,
 *   manualScore: number|null, totalScore: number|null, cefr: string|null, currentLevel: string|null }|null} lastGraded
 * @property {string|null} lastUpdatedAt
 */
```

`drafts` and `fieldErrors` are keyed by `submissionId`, then `questionId`, so
switching queue entries keeps each submission's partially typed grade.
`status` is `loading` on first load/refresh, `ready` with submissions, `empty`
when the server returns no pending work, and `error` when the queue request
fails or the payload is malformed.

**Q4. What does the queue pane show and how is selection handled?**

A: The left pane lists pending submissions in server order (oldest first) as
buttons showing student name, test title, manual skill/part chips, `Pending
review` badge, and auto score. The first submission is selected automatically
when the queue loads or refreshes; if the selected id is still present it stays
selected. Selecting another button updates `selectedSubmissionId` and clears
`fieldErrors`/grade error for the previous form. Each button exposes
`aria-pressed` for the active entry.

An empty queue shows `No submissions are waiting for review.` and a refresh
control. A queue error shows an error alert and `Try again`.

**Q5. Which questions are graded and how are answers rendered?**

A: Manual details mirror the server rule (`gradingService.isManualDetail`):

- `skill` is `writing` or `speaking`, or
- `questionType` is `short_fields`, `essay_text`, or `audio_record`.

Only manual details become grading cards, preserving server detail order. The
top of the review pane shows the auto score and test/student metadata.

| Detail | Reader |
| --- | --- |
| `essay_text` | Read-only answer block with the submitted text and `wordCount` |
| `short_fields` | Definition list of `fieldId: value` entries (or `No answer submitted.`) |
| `audio_record` | Native `<audio controls>` labelled with the student name; missing/unresolvable path shows `No playable recording is available.` |
| missing/empty answer | `No answer submitted.` |

Auto-marked questions are not rendered as grade cards; their contribution is
summarised by `autoScore`.

**Q6. What client validation runs before PATCH?**

A: `validateGradeDraft(submission, draft)` validates every manual detail:

- Score is required; trimmed input must parse to a finite number `0-50`
  (boundaries inclusive; decimals accepted to match the server).
- Feedback is optional; raw length must be `<= 2,000` characters; it is trimmed
  and blank becomes `null`.
- Errors are keyed by `questionId` with optional `score`/`feedback` messages:
  `Enter a score from 0 to 50.`, `Score must be a number from 0 to 50.`, or
  `Feedback must be at most 2000 characters.`.

When any error exists, `grades` is `null`, field errors are stored in
`LecturerViewState.fieldErrors`, and no PATCH is sent. Sanitised grades preserve
manual-detail order as `{ questionId, lecturerScore, lecturerFeedback }`.

**Q7. How does the grade request/response flow work?**

A: `client/src/lecturer/api.js` exposes:

```js
/** @returns {Promise<{ submissions: Array<object>, count: number }>} */
export async function fetchPendingQueue();

/** @param {string} submissionId @param {Array<object>} grades @returns {Promise<object>} */
export async function gradeSubmission(submissionId, grades);
```

PATCH is sent to `/api/submissions/${encodeURIComponent(submissionId)}/grade`
with `{ grades }`; the existing Axios interceptor supplies the bearer token.
On `200`, `withGradeSuccess` removes the graded submission and its draft,
selects the next pending submission (or transitions to `empty`), clears field
errors/error, and records `lastGraded` from the response: `manualScore`,
`totalScore`, `cefr.finalCefr`, and `currentLevel`.

On failure (`400/404/409/network`), `withGradeError` clears `pendingGradeId`,
stores the normalized API message/details, keeps the queue and drafts, and
allows retry. During `pendingGradeId !== null` the grade button is disabled and
labelled `Publishing grade…`. The refresh control is also disabled while a
grade request is in flight.

**Q8. What confirmation is shown after publishing?**

A: A success status panel shows the student and test, `Grade published`, the
derived scores (`Manual score N / 100`, `Total score N / 200`), and, when the
response includes `cefr`, `CEFR {finalCefr} saved to the student profile`
(`currentLevel`). It remains visible while the next submission is selected.

**Q9. How are stored audio URLs handled?**

A: `client/src/lecturer/mediaUrl.js` resolves only server-minted relative paths
matching `/uploads/audio/<uuid>.(mp3|webm)` (case-insensitive). When
`VITE_API_URL` is configured, it prefixes that origin; otherwise it returns the
relative path (same-origin or Vite proxy). Any other stored string
(`javascript:`, external hosts, traversal paths, other paths) resolves to
`null` and never becomes an `audio src`.

`client/vite.config.js` gains an `/uploads` proxy alongside `/api` so the dev
SPA can stream the stored file from the API.

**Q10. Are unsaved drafts persisted across reloads?**

A: No. Drafts live only in `LecturerViewState` in memory. Grading is an online,
server-authoritative action and the queue may change between visits; persisting
half-typed scores across reloads could publish stale marks for a submission
that another lecturer already graded. Switching queue entries within the tab
keeps drafts; reloading refetches the queue and starts clean.

**Q11. What happens for a malformed queue payload?**

A: `isPendingQueuePayload` checks the response envelope and required submission
fields (student/test objects, numeric scores, detail ids/skills/parts/types).
A malformed payload maps to `status: 'error'` with
`The pending queue response was incomplete.` rather than rendering half a
screen or crashing.

**Q12. Does the backend change?**

A: No. The client consumes the AG-406 Contract unchanged. The only non-client
change is the Vite dev proxy for `/uploads`.

## 4. Design

### 4.1 Flow

```mermaid
sequenceDiagram
  participant L as Lecturer
  participant P as LecturerReviewPage
  participant V as LecturerViewState
  participant API as Express API

  P->>API: GET /api/submissions/lecturer/pending
  API-->>P: 200 { submissions, count }
  P->>V: withPendingQueue(data, now)
  Note over V: status ready/empty, select first, init drafts
  L->>P: Select another submission
  P->>V: selectSubmission(id)
  L->>P: Type scores/feedback
  P->>V: withScoreInput / withFeedbackInput
  L->>P: Submit grade
  P->>V: validateGradeDraft(selected, draft)
  alt invalid
    P->>V: withGradeValidationErrors(fieldErrors)
  else valid
    P->>V: withGradeSubmitting(id)
    P->>API: PATCH /api/submissions/:id/grade { grades }
    alt 200
      API-->>P: completed submission (+ cefr, currentLevel)
      P->>V: withGradeSuccess(result)
      Note over V: remove item, clear draft, select next, set lastGraded
    else error
      API-->>P: ApiError message/details
      P->>V: withGradeError(error)
      Note over V: pendingGradeId null, keep queue + drafts
    end
  end
```

### 4.2 Files and contracts

| File | Change |
| --- | --- |
| `client/src/app/LecturerShell.jsx` | New shell with brand, `Review queue` nav, role/user, sign out. |
| `client/src/lecturer/lecturerViewState.js` | New explicit `LecturerViewState` and pure transitions/validators. |
| `client/src/lecturer/mediaUrl.js` | New safe `/uploads/audio/...` resolver with `VITE_API_URL` prefix. |
| `client/src/lecturer/api.js` | `fetchPendingQueue`, `gradeSubmission`. |
| `client/src/lecturer/LecturerReviewPage.jsx` | Queue + review pane + grade form + states. |
| `client/src/App.jsx` | Render `LecturerReviewPage` at `/lecturer`. |
| `client/vite.config.js` | Add `/uploads` proxy to the API target. |
| `tests/lecturer-view-state.test.jsx` | Payload validation, constants pinned to server, transitions, drafts, grade validation, media URL guards. |
| `tests/lecturer-screen.test.jsx` | Queue loading/empty/error, selection, answer readers, client validation, PATCH body/auth, success/empty/error transitions, refresh. |
| `tests/screen-fixtures.jsx` | Add `LECTURER_SESSION`. |

### 4.3 ViewState functions

```js
export const LECTURER_STATUS = Object.freeze({
  LOADING: 'loading',
  READY: 'ready',
  EMPTY: 'empty',
  ERROR: 'error',
});

export const MIN_LECTURER_SCORE = 0;
export const MAX_LECTURER_SCORE = 50;
export const MAX_LECTURER_FEEDBACK_LENGTH = 2000;

export function createLecturerViewState();
export function isLecturerSubmission(value);
export function isPendingQueuePayload(value);
export function manualDetailsFor(submission);
export function manualSkillsFor(submission);
export function selectedSubmissionFor(viewState);
export function draftFor(viewState, submissionId, questionId);
export function withQueueLoading(viewState);
export function withPendingQueue(viewState, data, now = new Date());
export function withQueueError(viewState, error);
export function selectSubmission(viewState, submissionId);
export function withScoreInput(viewState, submissionId, questionId, value);
export function withFeedbackInput(viewState, submissionId, questionId, value);
export function validateGradeDraft(submission, draft);
export function withGradeValidationErrors(viewState, fieldErrors);
export function withGradeSubmitting(viewState, submissionId);
export function withGradeSuccess(viewState, { submissionId, result }, now = new Date());
export function withGradeError(viewState, error);
export function isGradeDisabled(viewState, submissionId);
```

`MIN_LECTURER_SCORE`, `MAX_LECTURER_SCORE`, and
`MAX_LECTURER_FEEDBACK_LENGTH` are pinned to
`server/src/validators/submissionValidator.js` by tests, the same way client
timers/size caps are pinned to their server Contract.

### 4.4 Visible contract

| Area | Content |
| --- | --- |
| Header | `Lecturer review workspace`, queue count (`N pending review`), refresh button |
| Loading | `Loading pending submissions…` |
| Empty | `No submissions are waiting for review.` |
| Queue error | Alert with API/incomplete message + `Try again` |
| Queue item | Student name, test title, manual skills, `Pending review`, `Auto score N` |
| Review header | Student name/email, test title/type, `Auto score N / 150` |
| Manual card | `{skill} part {part} · {questionType}`, prompt, answer reader, `Score (0-50)` input, `Feedback` textarea (`maxLength=2000`) |
| Submit | `Submit grade` / `Publishing grade…` |
| Success | `Grade published` with manual/total scores and optional CEFR line |
| Grade error | Alert with API message/details; drafts retained |

### 4.5 Test fixtures

Screen tests serve two pending submissions for two students; each contains one
`essay_text` writing detail and one `audio_record` speaking detail (plus an
auto-marked core detail to prove it is ignored by the grade form). One fixture
uses a server-minted `/uploads/audio/<uuid>.webm` path.

## 5. Implementation Plan

TDD order; each numbered test step must fail before its implementation:

1. Add `LECTURER_SESSION` to `tests/screen-fixtures.jsx` (test data only).
2. `tests/lecturer-view-state.test.jsx` — pin constants to the server validator,
   test payload validation, manual-detail detection, media URL resolution,
   initial/loading/ready/empty/error transitions, draft initialization,
   selection, score/feedback updates, client validation boundaries, submit/
   success/error transitions, and `isGradeDisabled`. Run red.
3. Create `client/src/lecturer/lecturerViewState.js` and
   `client/src/lecturer/mediaUrl.js`; re-run green.
4. `tests/lecturer-screen.test.jsx` — loading→ready queue, first selection,
   answer readers (essay, short fields, audio), client validation blocks PATCH,
   exact PATCH URL/body/auth header, success removes item and advances selection
   /empty state, failure keeps drafts and shows alert, refresh, empty queue,
   queue error/retry, malformed payload, missing audio fallback, and student
   access still denied. Run red.
5. Create `client/src/app/LecturerShell.jsx`,
   `client/src/lecturer/api.js`, `client/src/lecturer/LecturerReviewPage.jsx`;
   wire `/lecturer` in `client/src/App.jsx`; add `/uploads` proxy in
   `client/vite.config.js`; re-run green.
6. Check existing `/lecturer` protected-route test still passes; adjust only if
   heading wording changed.
7. Full gates: `node --test "tests/*.test.js"` with and without
   `MONGODB_TEST_URI`, `npm run test:ui`, `npm run test:jest`, `npm run lint`,
   `npm run format:check`, `npm --prefix client run build`.
8. Live verify in the browser against local `aptis-go-demo`: log in as
   `lecturer@aptisgo.demo`, submit a mock attempt as the demo student (with a
   small dummy audio file or stored URL), open `/lecturer`, inspect the queue,
   grade, confirm `completed` and removal, then delete the submission and
   restore the demo student/state. If no browser automation is available,
   document the headless verification limitation and verify the built client +
   API via tests.
9. Update `README.md` (status, TOC, new Lecturer workspace section, student
   screens / routes, layout, test inventory, roadmap, design-log table, Vite
   proxy note), append `## 8. Implementation Results` to this log, commit on
   `feature/AG-407`, merge into `develop`, and push.

## 6. Examples

### Client validation before PATCH

✅ Clicking `Submit grade` with an empty score shows
`Enter a score from 0 to 50.` under that input and makes no PATCH request.

Reason: the server would reject the request anyway; the client catches it
early and keeps the draft.

❌ Sending `{ grades: [{ questionId, lecturerScore: NaN }] }`.

Reason: invalid JSON/number contract; the grade form must validate first.

### Grade payload

✅

```json
{
  "grades": [
    { "questionId": "q-essay", "lecturerScore": 38, "lecturerFeedback": "Clear structure." },
    { "questionId": "q-audio", "lecturerScore": 44, "lecturerFeedback": null }
  ]
}
```

Reason: every manual detail is present once in order, score is numeric 0-50,
and blank feedback becomes `null`.

❌

```json
{
  "grades": [{ "questionId": "q-essay", "lecturerScore": "38/50" }],
  "totalScore": 200
}
```

Reason: missing manual detail, non-numeric score, and a client-owned total that
the server ignores.

### Audio path

✅ `<audio controls src="/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm">`

Reason: server-minted upload path; prefixed with `VITE_API_URL` when configured.

❌ `<audio controls src="javascript:alert(1)">`

Reason: stored `mediaUrl` is a student-supplied string; the resolver returns
`null` for anything outside `/uploads/audio/<uuid>.(mp3|webm)`.

### Publishing

✅ The queue contains two items; publishing the first removes it, shows the
score confirmation, and selects the second.

Reason: the queue reflects server truth and the lecturer can continue without
a manual refresh.

❌ Leaving the completed submission in the queue until a page reload.

Reason: it was already removed by PATCH and a second submit would return `409`.

### Failure

✅ A failed PATCH shows the API message, keeps the student's typed score and
feedback, and re-enables `Submit grade`.

Reason: grading is retryable without retyping.

❌ Clearing the draft or removing the item on error.

Reason: the submission was not graded and would disappear from the queue
incorrectly.

### Malformed queue

✅ `{ submissions: [{ id: 'sub-1' }] }` → error state with
`The pending queue response was incomplete.`

Reason: the screen does not assume optional structures exist.

❌ Rendering `submission.student.name` for a missing student object.

Reason: crashes the workspace instead of offering `Try again`.

## 7. Trade-offs

- **Per-submission in-memory drafts.** Switching queue entries preserves typed
  marks, but reloads discard them. Grading is online and short-lived; avoiding
  stale persisted drafts is worth the trade.
- **Native audio controls.** Lecturers have no play limit and need standard
  seeking; a custom transport adds no requirement. The client still guards the
  `src` path.
- **Manual-only review cards.** Auto-marked questions are summarised by
  `autoScore` rather than listed individually. The API still returns their
  details if a future analytics view needs them.
- **Per-question feedback.** The AG-406 schema has only
  `details[].lecturerFeedback`; the workspace matches it rather than adding a
  submission-level comment field.
- **No optimistic queue mutation.** The item is removed only after the server
  responds `200`; safer than predicting derived totals and status.
- **Reuse of existing Axios/session stack.** No new dependencies; auth headers,
  401 handling, and normalized `ApiError` messages come from the existing
  client.
- **New `LecturerShell`.** Duplicates a small amount of StudentShell markup in
  exchange for independent navigation and a wider review layout without
  touching student screens.
- **Vite `/uploads` proxy is dev-only.** Production deployments still serve
  `/uploads` same-origin or set `VITE_API_URL`.

## 8. Implementation Results

### Delivered

- `client/src/app/LecturerShell.jsx` with brand link, `Review queue` navigation
  (`aria-current="page"`), signed-in user/role, and sign out.
- `client/src/lecturer/lecturerViewState.js` with the explicit
  `LecturerViewState`, payload validators, manual-detail mirror, draft handling,
  server-pinned score/feedback bounds, grade request validation, and
  queue/selection/grade transitions.
- `client/src/lecturer/mediaUrl.js` resolving only server-minted
  `/uploads/audio/<uuid>.(mp3|webm)` paths and prefixing `VITE_API_URL` when set.
- `client/src/lecturer/api.js` with `fetchPendingQueue` and `gradeSubmission`.
- `client/src/lecturer/LecturerReviewPage.jsx` rendering loading/empty/error
  states, refresh, queue selection, essay/short-field/audio readers, per-question
  score and feedback inputs with client validation, publish confirmation, and
  retained drafts on failure.
- `/lecturer` in `client/src/App.jsx` now renders `LecturerReviewPage` inside the
  existing lecturer-only `ProtectedRoute`.
- `client/vite.config.js` proxies `/uploads` as well as `/api` to the API.
- `tests/lecturer-view-state.test.jsx` (26) and
  `tests/lecturer-screen.test.jsx` (11); `LECTURER_SESSION` added to
  `tests/screen-fixtures.jsx`; existing protected-route assertion updated to the
  new page heading.
- README status, TOC, new "Lecturer review workspace" section, layout, frontend
  test list, testing table, Vite proxy note, roadmap, and design-log table
  updated.

### Deviations from the plan

- `tests/protected-route.test.jsx` now expects the heading
  `Lecturer review workspace` instead of the old placeholder `Lecturer workspace`
  (the guard and role check are unchanged). `WorkspacePage`'s dead lecturer
  placeholder copy was updated to avoid contradicting the live `/lecturer` screen.
- `GradeConfirmation` uses `role="status"` and remains visible while the next
  submission is selected; the loading state also uses `role="status"`, but the
  two are not shown together in normal flows.
- Feedback inputs use `maxLength=2000` in the textarea in addition to
  `validateGradeDraft`, so browser typing cannot exceed the server bound; direct
  ViewState validation still rejects 2,001-character strings.
- No live browser automation was available in this environment (no browser tool
  or authenticated browser session). The workspace was verified through the real
  router with an Axios adapter in jsdom, and the AG-406 API flow was live-verified
  against local `aptis-go-demo` in the previous ticket; no demo database records
  were changed by AG-407.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Node tests, no DB | `node --test "tests/*.test.js"` | 357 passed, 18 skipped, 0 failed (375 total) |
| Node tests, local DB | `$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"; npm test` | 375/375 passed |
| UI tests | `npm run test:ui` | 270/270 passed (20 files) |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | 455.04 kB JS / 136.09 kB gzip |

Focused runs: `lecturer-view-state` 26/26, `lecturer-screen` 11/11,
`protected-route` 7/7.

### Remaining

- Manual browser verification of `/lecturer` against a running API remains a
  follow-up (including confirming real audio playback through the Vite `/uploads`
  proxy).
- Admin workspace, reviewer assignment/cohort analytics, and re-grading remain
  later tickets.
