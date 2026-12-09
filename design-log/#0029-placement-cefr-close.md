# Design Log #0029: Placement Marking and CEFR Persistence (FR02 close)

**Ticket:** AG-402 [BE] (with the placement screen wiring required to close FR02)
**Status:** Implemented
**Depends on:** #0014 (placement payload), #0015 (diagnostic evaluation service), #0022 (submission auto-marking), #0028 (demo seed)
**Related:** FR02 placement diagnostic, FR04 auto-marking, NFR02 answer confidentiality

## 1. Background

The repository already has every ingredient for FR02 except the connection between
them:

- `GET /api/tests/placement` returns the newest published diagnostic without answer
  keys (#0014).
- `PlacementPage` captures Core, Reading, and Listening answers in a
  `PlacementViewState` and shows “answers stay in this browser tab” (#0018).
- `POST /api/submissions` marks any published test deterministically from the stored
  answer keys and persists a `Submission` (#0022).
- `evaluateDiagnosticForUser` validates five 0–50 skill scores, maps them through
  `calculateCefrProfile`, and atomically writes `User.currentLevel` (#0015).

The missing link is the placement submission: the browser never posts the answers,
the diagnostic submission never evaluates CEFR, and `User.currentLevel` therefore
stays `UNTESTED` after a real placement attempt.

## 2. Problem

1. **FR02 is not observable.** A student can complete the placement runner, but no
   server request marks the answers and no CEFR baseline is produced.
2. **The client is the only holder of the answers.** A refresh keeps them in
   `sessionStorage`, but no durable attempt exists.
3. **Full CEFR evaluation cannot run at placement time.** The placement runner
   collects only auto-marked questions. Writing and Speaking are `null` until FR06,
   and #0022 explicitly refused to pass `0` for both because that would pin every
   student to A1.
4. **There is no partial evaluation mode.** #0015 Q2 anticipated one (“A future
   ticket can add an explicit partial-diagnostic mode if placement omits subjective
   skills”) but it was never built.
5. **There is no client contract for submitting placement answers.** The existing
   `POST /api/submissions` body is defined, but the placement screen does not
   translate `PlacementViewState.answers` into it and cannot display a result.

## 3. Questions and Answers

**Q1. Is this a new endpoint or an extension of the existing submission endpoint?**

A: It extends `POST /api/submissions`. The ADS defines submission as the single
attempt endpoint, and reusing it gives the placement attempt a durable `Submission`
row, answer validation, and deterministic marking for free. The controller branches
only when the stored test has `type: 'diagnostic'`.

**Q2. Who marks the diagnostic?**

A: The server. The client sends option indexes and dropdown selections only. The
controller reads the test with `+questions.correctAnswer
+questions.dropdownSets.correctAnswer` and calls `markSubmission`. No client-supplied
score or level is accepted, preserving NFR02 and the #0015 security boundary.

**Q3. How is CEFR computed when Writing and Speaking are ungraded?**

A: With a new **partial** mode. `calculatePartialCefrProfile(scores, assessedSkills)`
in `contracts/JayContract.js` resolves only the assessed skills with the same
threshold table and Core borderline modifier as `calculateCefrProfile`. For
placement, the assessed skills are the Reading and Listening skills that actually
have questions in the diagnostic. Writing and Speaking are reported as
`unassessedSkills`, and the result is marked `provisional: true`.

The official 0–200 four-skill `scaledTotal` is deliberately **not** produced, because
two of the four skills are unknown. Returning `0` for them would fabricate an A1.

**Q4. Which skills are assessed?**

A: The controller derives them from the stored diagnostic:

```js
const assessedSkills = ['reading', 'listening'].filter((skill) =>
  test.questions.some((question) => question.skill === skill)
);
```

Core is not a CEFR skill; it is used only as the borderline modifier. A diagnostic
with neither Reading nor Listening cannot produce a CEFR level and is rejected with
`422`, rather than silently returning A1 from empty scores.

**Q5. Where is the level persisted?**

A: `User.currentLevel`, using the same atomic write as #0015:

```js
User.findByIdAndUpdate(
  userId,
  { $set: { currentLevel: evaluation.finalCefr } },
  { returnDocument: 'after', runValidators: true }
);
```

A retake overwrites the previous baseline; each attempt remains its own `Submission`.

**Q6. What status does the submission get?**

A: The existing marking rules. A diagnostic that contains Writing or Speaking
questions becomes `pending_review`; a diagnostic made only of auto-marked questions
becomes `completed`. The CEFR baseline is still persisted immediately from the
assessed receptive skills, and the response says so.

**Q7. What does the response look like?**

A: The normal submission summary plus `cefr` and `currentLevel`:

```json
{
  "id": "6b18c0034ec3d013d176d5db",
  "test": { "id": "6af2ba7e4d51845a81047e51", "title": "Placement Diagnostic (demo)", "type": "diagnostic" },
  "status": "pending_review",
  "autoScore": 125,
  "skillScores": { "core": 50, "reading": 50, "listening": 50, "writing": null, "speaking": null },
  "cefr": {
    "finalCefr": "C1",
    "provisional": true,
    "assessedSkills": ["reading", "listening"],
    "unassessedSkills": ["writing", "speaking"],
    "coreScore": 50,
    "borderlineElevated": false,
    "skillCefr": { "reading": "C1", "listening": "C1" }
  },
  "currentLevel": "C1"
}
```

Non-diagnostic submissions return `"cefr": null` and leave `currentLevel` untouched.

**Q8. How does the browser build the submission body?**

A: `toPlacementAnswers(viewState)` returns an array in question order:

| Question type | Submitted shape |
| --- | --- |
| `mcq_single` | `optionIndex` (integer) |
| `dropdown_match`, `dropdown_cloze` | `{ "<dropdownSetId>": optionIndex }` |

Only answered, answerable questions are included. Unanswerable Writing and Speaking
questions are skipped, matching the runner. A submission with zero answers never
reaches the network because `canFinishPlacement` gates the button.

**Q9. What does the student see while and after submitting?**

A: The Finish button enters a `submitting` state and is disabled to prevent double
submission. On success the summary shows the provisional level, the assessed skills,
and an explicit “Writing and Speaking are not assessed here” note, then links to
`/goals`. On failure it shows the server message and a retry action without losing
answers.

**Q10. Does a refresh keep the result?**

A: Yes. `placementProgressStorage` stores the evaluation next to the answers. A saved
progress object is only treated as `finished` when it has both `completedAt` and a
result; older saved objects reopen as `ready`, so a stale “finished” screen cannot
claim a level that was never computed.

**Q11. Does the signed-in user object update?**

A: Yes. `AuthProvider` gains `updateUser(patch)`, which merges the patch into the
current session user, rewrites session storage, and re-renders consumers. The
placement page calls it with `{ currentLevel: result.currentLevel }`, so the goals
screen’s baseline card is correct without a re-login.

**Q12. Does this change the answer-key exposure?**

A: No. The response contains only scores, the CEFR summary, and the usual submission
metadata. It never includes `correctAnswer`, dropdown keys, or per-question
correctness. The existing answer-free placement serializer is unchanged.

## 4. Design

### 4.1 Flow

```mermaid
sequenceDiagram
    participant B as PlacementPage
    participant A as POST /api/submissions
    participant DB as MongoDB
    B->>A: { testId, answers[] }
    A->>DB: Test.findOne({_id, isPublished}).select(keys)
    A->>A: validateAnswersForTest + markSubmission
    alt test.type === 'diagnostic'
        A->>A: evaluatePlacementScores(skillScores, assessedSkills)
        A->>DB: User.findByIdAndUpdate({currentLevel})
        A->>A: build cefr response
    end
    A->>DB: Submission.create(...)
    A-->>B: 201 summary + cefr + currentLevel
    B->>B: withPlacementResult + updateUser
```

### 4.2 Contract: `contracts/JayContract.js`

```js
const CEFR_SKILLS = Object.freeze(['reading', 'listening', 'writing', 'speaking']);

/**
 * @param {{ reading?: number, listening?: number, writing?: number, speaking?: number }} scores
 * @param {string[]} assessedSkills
 * @returns {{
 *   assessedSkills: string[],
 *   skillScores: Record<string, number>,
 *   skillCefr: Record<string, string>,
 *   coreScore: number,
 *   borderlineElevated: boolean,
 *   provisional: true,
 *   finalCefr: 'A1' | 'A2' | 'B1' | 'B2' | 'C1'
 * }}
 * @throws {TypeError} when assessedSkills is empty or contains an unknown skill
 */
function calculatePartialCefrProfile(scores, assessedSkills) {}
```

Validation rules:

- `assessedSkills` must be a non-empty array of unique values from `CEFR_SKILLS`.
- Scores default to `0`, matching `calculateCefrProfile`.
- The Core modifier is `scores.core >= 35`.
- `finalCefr` is the lowest resolved level among assessed skills.
- `provisional` is always `true`.

`calculateCefrProfile` is refactored to share the per-skill resolver but keeps its
existing return shape and semantics.

### 4.3 Service: `server/src/services/diagnosticEvaluationService.js`

```js
const PLACEMENT_AUTO_SKILLS = Object.freeze(['reading', 'listening']);

/**
 * @param {{ core: number, reading: number, listening: number }} scores
 * @param {string[]} [assessedSkills]
 * @returns {object} partial CEFR evaluation
 */
function evaluatePlacementScores(scores, assessedSkills = PLACEMENT_AUTO_SKILLS) {}

/**
 * @param {string|ObjectId} userId
 * @param {{ core: number, reading: number, listening: number }} scores
 * @param {string[]} [assessedSkills]
 * @returns {Promise<{ user: object, evaluation: object }>}
 */
async function evaluatePlacementForUser(userId, scores, assessedSkills) {}
```

- `evaluatePlacementScores` requires `core`, `reading`, and `listening` to be finite
  numbers from 0 to 50, then calls `calculatePartialCefrProfile`.
- `evaluatePlacementForUser` persists `currentLevel` and throws
  `DiagnosticEvaluationError('User not found', 404)` when the update matches nothing.

### 4.4 Controller: `server/src/controllers/submissionController.js`

After `markSubmission`:

```js
const isDiagnostic = test.type === 'diagnostic';
const assessedSkills = isDiagnostic
  ? PLACEMENT_AUTO_SKILLS.filter((skill) =>
      test.questions.some((question) => question.skill === skill)
    )
  : [];
const placement = isDiagnostic
  ? await evaluatePlacementForUser(
      request.user.id,
      {
        core: result.skillScores.core,
        reading: result.skillScores.reading,
        listening: result.skillScores.listening,
      },
      assessedSkills
    )
  : null;
```

Then `Submission.create` stores the normal marking result, and the response gains:

```js
cefr: placement?.evaluation ?? null,
currentLevel: placement?.user?.currentLevel ?? null,
```

If `assessedSkills` is empty, `evaluatePlacementScores` throws
`DiagnosticEvaluationError(..., 422)` before a submission is written.

### 4.5 Client state: `client/src/placement/placementViewState.js`

New `PlacementViewState` fields:

| Field | Type | Default | Rule |
| --- | --- | --- | --- |
| `submitStatus` | `'idle' \| 'submitting' \| 'error'` | `'idle'` | `canFinishPlacement` is false while `submitting` |
| `submitError` | `{ message: string, details: string[] } \| null` | `null` | set only after a failed post |
| `result` | `object \| null` | `null` | the server submission summary, including `cefr` |

New functions:

```js
function withPlacementSubmitting(viewState): PlacementViewState;
function withPlacementResult(viewState, result, now = new Date()): PlacementViewState;
function withPlacementSubmitError(viewState, error): PlacementViewState;
function toPlacementAnswers(viewState): Array<{ questionId: string, submittedAnswer: unknown }>;
```

`withPlacementResult` calls `finishPlacement` and attaches `result`; it is a no-op
when the finish gate is closed. `withPlacementSubmitError` keeps `status: 'ready'`
and all answers, so retry is possible.

### 4.6 Client API: `client/src/placement/api.js`

```js
export async function submitPlacement(testId, answers) {
  const { data } = await apiClient.post('/api/submissions', { testId, answers });
  return data;
}
```

### 4.7 Session update: `client/src/auth/AuthProvider.jsx`

```js
const updateUser = useCallback((patch) => {
  setSession((current) => {
    if (!current) return current;
    const next = { ...current, user: { ...current.user, ...patch } };
    saveSession(next);
    return next;
  });
}, []);
```

Exposed as `updateUser` on the auth context.

## 5. Implementation Plan

TDD order (each step red before green):

1. `tests/aptis-contract.test.js`: partial CEFR boundaries, Core bump, unassessed
   exclusion, empty/unknown skill rejection. Run and observe failure.
2. Implement `calculatePartialCefrProfile` in `contracts/JayContract.js`.
3. `tests/diagnostic-evaluation.test.js`: placement score validation, assessed-skill
   filtering, 422 when nothing assessable; integration test for persisted
   `currentLevel`. Run red.
4. Implement `evaluatePlacementScores` and `evaluatePlacementForUser`.
5. `tests/submission-controller.test.js`: diagnostic submission returns `cefr`,
   persists `currentLevel`, keeps answer keys out of the response; mock submissions
   return `cefr: null`. Run red.
6. Wire the diagnostic branch in `submissionController.js`.
7. `tests/placement-view-state.test.jsx`: new state transitions and answer mapping.
8. `tests/placement-screen.test.jsx`: finish posts the exact body, shows the level,
   updates the session user, retries after failure, hydrates a stored result.
9. Implement the client state, API, screen, storage, and `updateUser`.
10. Full gates: `npm test` with and without `MONGODB_TEST_URI`, `npm run test:ui`,
    `npm run test:jest`, lint, format, build.
11. Verify against the local demo database with the seeded placement paper.
12. Append `## 8. Implementation Results` and update the README.

## 6. Examples

### Partial score set

✅

```js
calculatePartialCefrProfile(
  { core: 40, reading: 42, listening: 36, writing: 0, speaking: 0 },
  ['reading', 'listening']
);
// finalCefr: 'B2', listening elevated by Core, provisional: true
```

Reason: Writing and Speaking are excluded because they were not assessed.

❌

```js
calculateCefrProfile({ core: 40, reading: 42, listening: 36, writing: 0, speaking: 0 });
// finalCefr: 'A1'
```

Reason: Passing `0` for ungraded skills invents an A1 result.

### Submission status

✅

```json
{ "status": "pending_review", "cefr": { "finalCefr": "B2", "provisional": true } }
```

Reason: the diagnostic contains Writing/Speaking, so the attempt still needs FR06,
but the receptive baseline is available now.

❌

```json
{ "status": "completed", "cefr": { "finalCefr": "B2" } }
```

Reason: it claims the subjective work was graded when it was not.

### Client retry

✅

```js
setViewState((current) => withPlacementSubmitError(current, error));
// status stays 'ready', answers remain, only submitError is set
```

❌

```js
setViewState(withPlacementError(current, error));
// clears the test and answers, forcing the student to restart
```

Reason: a transport failure must not destroy captured answers.

### Stored result

✅

```js
status: saved.completedAt && saved.result ? 'finished' : 'ready'
```

❌

```js
status: saved.completedAt ? 'finished' : 'ready'
```

Reason: an older saved object without a result would show a finished screen with no
CEFR level.

## 7. Trade-offs

- **Partial CEFR instead of full CEFR.** Placement closes FR02 now, but the baseline
  is provisional until FR06 grades Writing and Speaking. The response says so
  explicitly.
- **One endpoint, two behaviours.** Branching `POST /api/submissions` on
  `test.type === 'diagnostic'` avoids a second marking path, at the cost of a
  type-dependent response (`cefr` is `null` for mock/practice).
- **No official 0–200 total for placement.** `totalScore` stays `null` for
  `pending_review`, and the partial evaluation has no `scaledTotal`, because two
  skills are unknown. This is honest but means placement cannot display a 200-point
  aggregate.
- **Session storage, not a new GET endpoint.** The result survives a tab refresh
  without adding a placement-history route. A real history screen remains future
  work.
- **Retakes overwrite `currentLevel`.** That matches the one-baseline product rule;
  the attempt history lives in `Submission`.
- **Writing/Speaking questions remain in the demo diagnostic.** The runner skips
  them, the submission queues for review, and the CEFR uses only what the student
  could actually answer.

## 8. Implementation Results

Implemented on `feature/AG-402` as designed, with four deviations worth recording.

### Delivered

- `contracts/JayContract.js`: `calculatePartialCefrProfile` plus shared
  `mapSkillToCefr`, `resolveSkillCefr`, and `lowestCefr` helpers;
  `calculateCefrProfile` keeps its exact return shape.
- `server/src/services/diagnosticEvaluationService.js`:
  `PLACEMENT_AUTO_SKILLS`, `PLACEMENT_UNASSESSED_SKILLS`,
  `validatePlacementScores`, `normalizeAssessedSkills`, `evaluatePlacementScores`,
  and `evaluatePlacementForUser`.
- `server/src/controllers/submissionController.js`: diagnostic branch that
  computes assessed skills from the stored paper, evaluates the baseline, and
  returns `cefr` + `currentLevel`; non-diagnostics return `null` for both.
- `client/src/placement/placementViewState.js`: `submitStatus`, `submitError`,
  `result`, `toPlacementAnswers`, `withPlacementSubmitting`,
  `withPlacementResult`, `withPlacementSubmitError`.
- `client/src/placement/api.js`: `submitPlacement`.
- `client/src/placement/placementProgressStorage.js`: stores `result` and accepts
  saved records with or without it.
- `client/src/auth/AuthProvider.jsx`: `updateUser(patch)`.
- `client/src/placement/PlacementPage.jsx`: finish posts answers, renders the
  provisional level, assessed skills, error retry, and stored-result hydration.

### Deviations from the plan

1. **`withPlacementResult` does not call `finishPlacement`.** `finishPlacement`
   uses `canFinishPlacement`, which is false while `submitStatus` is
   `'submitting'`, so calling it after `withPlacementSubmitting` would silently
   no-op. The function now re-checks "all answerable questions answered" and
   writes `status: 'finished'`, `completedAt`, and `result` directly.
2. **`unassessedSkills` moved to the service.** `calculatePartialCefrProfile`
   returns only the assessed view (as specified in 4.2); the service adds the
   Writing/Speaking complement so the contract stays a pure skill resolver.
3. **Stale dropdown selections are dropped.** `toPlacementAnswers` re-walks the
   question's current `dropdownSets` and ignores saved keys for sets that no
   longer exist, rather than forwarding the raw saved map.
4. **No new fields on `Submission`.** `finalCefr` and the provisional profile are
   persisted on `User.currentLevel` and returned in the response only; the
   attempt row keeps its existing marking shape. This keeps #0020/#0022 schema
   Contracts untouched.

### Verification

| Gate | Result |
| --- | --- |
| `node --test "tests/*.test.js"` (no DB) | 276 passed, 16 skipped, 292 total |
| `node --test "tests/*.test.js"` with `MONGODB_TEST_URI` | 292/292 passed |
| `npm run test:ui` | 205/205 passed (16 files) |
| `npm run test:jest` | 7/7 passed |
| `npm run lint` | clean (root, client, server) |
| `npm run format:check` | clean |
| `npm --prefix client run build` | built, 422.90 kB JS / 128.49 kB gzip |

End-to-end against `aptis-go-demo` on a local server:

- `student@aptisgo.demo` started at `UNTESTED`.
- `GET /api/tests/placement` returned `6af2ba7e4d51845a81047e51` with no answer
  keys.
- Submitting the four answerable items returned `201`, `pending_review`,
  `autoScore: 150`, `skillScores.core/reading/listening = 50`, a provisional
  `C1` profile with `assessedSkills: [reading, listening]`, and
  `currentLevel: C1`; the body contained no `correctAnswer` or dropdown key.
- A wrong retake resolved `A1` and overwrote `currentLevel`; a correct retake
  restored `C1`.
- Verification rows and the temporary baseline were removed afterwards, leaving
  the demo student at `UNTESTED` with zero submissions so the FR02 demo can be
  shown from the start.

### Remaining

- FR06 still owns Writing/Speaking grading. When it lands, the full
  `calculateCefrProfile` can replace the provisional placement profile after
  review.
- There is still no placement-history endpoint; a stored result survives a tab
  refresh only through `sessionStorage`.
