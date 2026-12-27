# Design Log #0044: Placement Runner Support for All Question Types

**Ticket:** Follow-up fix from manual testing (placement runner vs mock exam)
**Status:** Implemented
**Depends on:** #0018 (placement runner), #0029 (placement submission/partial CEFR), #0032 (speaking capture), #0033 (lecturer grading), #0040 (tutor drawer added to exam card)
**Related:** FR02 placement diagnostic, FR04 marking, FR05 exam runner, FR06 lecturer review

## 1. Background

The placement runner (`/placement`) was built before the exam runner gained
Writing, Speaking, ordering, short-field, and listening renderers. Design log
#0018 explicitly deferred those types to FR05, and #0029 skipped unanswerable
Writing/Speaking questions when mapping `PlacementViewState.answers` to
`POST /api/submissions`.

The mock exam runner now supports all seven `JayContract` question types,
including listening playback and speaking recording/upload (`ExamQuestionCard`,
`SpeakingRecorder`, `ListeningAudioPlayer`). The demo placement diagnostic
(`server/src/seeds/demoData.js`) already contains Writing (`essay_text`) and
Speaking (`audio_record`) questions, and the API/serializer already returns all
question type fields and question ids. The placement UI still shows the stale
notice:

> This question type is not part of this runner yet. Answer it in the exam
> screen once audio and long-text support arrives (FR05).

This is confusing during manual testing: the same question types work in the
mock exam but the placement runner marks them unanswerable and skips them.

## 2. Problem

1. **Placement runner drops Writing/Speaking.** `isQuestionAnswerable` only
   accepts `mcq_single` and dropdown types, so `essay_text` and `audio_record`
   show an outdated notice and never reach the submission.
2. **Other supported types are also missing.** `sentence_order`, `short_fields`,
   and listening audio playback are not rendered by `PlacementQuestionCard`.
3. **Placement submission shape is incomplete.** `toPlacementAnswers` only maps
   MCQ and dropdown answers. The server submission validator already accepts all
   seven types (including `mediaUrl` for `audio_record`).
4. **Listening plays are not tracked.** The placement runner has no play limit
   state, so listening audio could not be delivered consistently with the exam.
5. **Saved progress schema needs the new answer/play state.** Extending
   `PlacementViewState` requires a versioned storage shape and restoration.
6. **Summary wording is stale.** After submission, the screen says Writing and
   Speaking "are not assessed in the placement runner"; with captured answers
   they are submitted for lecturer review, while the immediate CEFR baseline
   remains provisional until that review completes.

## 3. Questions and Answers

**Q1. What is the scope of this fix?**

A: `client/src/placement/placementViewState.js`,
`client/src/placement/PlacementQuestionCard.jsx`,
`client/src/placement/PlacementPage.jsx`,
`client/src/placement/placementProgressStorage.js`, and their tests. No backend
API contract changes are needed: the existing diagnostic endpoint exposes all
question types, and `POST /api/submissions` already validates/marks every type
and routes manual questions to `pending_review`.

**Q2. Which question types become answerable in placement?**

A: All seven `JayContract` types:

| Type | Placement UI | Stored answer |
| --- | --- | --- |
| `mcq_single` | radio options | existing `{ kind:'option', optionIndex }` |
| `dropdown_match` / `dropdown_cloze` | selects | existing `{ kind:'dropdowns', selections }` |
| `sentence_order` | ordered sentence list with up/down controls, fixed anchors | `{ kind:'sentences', order:[sentenceId...] }` |
| `short_fields` | one text input per form field | `{ kind:'fields', values:{fieldId:text} }` |
| `essay_text` | textarea with word count/limits | `{ kind:'essay', text }` |
| `audio_record` | `SpeakingRecorder` (record + upload) | `{ kind:'audio', mediaUrl }` |
| listening `mcq_single` | `ListeningAudioPlayer` + options | existing option answer + `playCounts` |

`isQuestionAnswerable` returns true for valid shapes of all seven types and
false for malformed/unknown questions. Existing MCQ/dropdown answer shapes stay
unchanged so old code/tests remain clear.

**Q3. How does placement handle Listening audio?**

A: Reuse `ListeningAudioPlayer` from `client/src/exam/ListeningAudioPlayer.jsx`
when `question.skill === 'listening'` and `question.mediaUrl` is non-empty.
`PlacementViewState` gains `playCounts: Record<string, number>` (reset on new
test/error), with helpers:

- `playsUsedFor(viewState, questionId)` — clamped to 0-2;
- `withTrackPlay(viewState, questionId)` — no-op unless status `ready`,
  question is a listening track, and plays `< LISTENING_PLAY_LIMIT` (2 from
  `examViewState.js`).

The page passes `playsUsed` and `onPlayStarted` to the card. The same two-play
limit as the exam applies.

**Q4. How do Writing and Speaking answers get submitted?**

A: `toPlacementAnswers` emits the exact `POST /api/submissions` shapes:

| Question type | Submitted entry |
| --- | --- |
| `mcq_single` | `{ questionId, submittedAnswer: optionIndex }` |
| dropdowns | `{ questionId, submittedAnswer: { setId: optionIndex } }` |
| `sentence_order` | `{ questionId, submittedAnswer: [sentenceId...] }` in chosen order |
| `short_fields` | `{ questionId, submittedAnswer: { fieldId: trimmedText } }` |
| `essay_text` | `{ questionId, submittedAnswer: trimmedText }` |
| `audio_record` | `{ questionId, submittedAnswer: null, mediaUrl: uploadedUrl }` |

Only answered questions are included (matching `canFinishPlacement` gating).
Audio URLs must match the server-minted `/uploads/audio/<uuid>.(mp3|webm)`
pattern via `isUploadedAudioUrl` from `examViewState.js`; invalid stored values
are ignored/not treated as answered.

`isQuestionAnswered` rules mirror the exam:
- `sentence_order`: valid permutation containing every sentence id exactly once
  (any order counts as answered; initial shuffled order alone is not answered
  until stored/moved);
- `short_fields`: at least one known field has non-empty trimmed text;
- `essay_text`: non-empty trimmed text;
- `audio_record`: valid uploaded `mediaUrl`.

**Q5. How is the placement UI rendered?**

A: `PlacementQuestionCard` is extended with the same input/renderer styles as
`ExamQuestionCard`:

- listening audio player (`ListeningAudioPlayer`) for listening tracks;
- sentence-order list with `Move up` / `Move down` controls and `Fixed` labels,
  using deterministic initial order from `initialSentenceOrder(question)`;
- short-field inputs;
- essay textarea with `Write N–M words` hint and live word count;
- `SpeakingRecorder` with uploaded audio preview and `onUploaded` /
  `onBusyChange` callbacks.

The stale "not part of this runner yet" notice is removed for supported types
(only malformed/unknown questions fall back to a neutral unavailable notice).

`PlacementPage` wires all new handlers into `PlacementViewState`, tracks
`audioBusy` with a `Set`/boolean like `MockExamPage`, and disables/guards
`Finish diagnostic` while a recording/upload is busy (showing
`Finish or stop your recording before submitting.`). Navigation and form
controls remain available.

**Q6. What changes in the placement summary wording?**

A: `PlacementSummary` no longer says Writing/Speaking are not assessed by the
runner. For a provisional result it says:

> This baseline is provisional because Writing and Speaking are graded by a
> lecturer after submission. A lecturer review completes the four-skill profile.

When the returned submission status is `pending_review`, it additionally says
that Writing and Speaking responses were submitted to the lecturer review queue.
The `Assessed: ...` chips and `/goals` link remain. The server's provisional
`cefr` and `currentLevel` update behavior is unchanged (#0029).

**Q7. What is the stored progress version and shape?**

A: `PLACEMENT_VIEW_STATE_VERSION` becomes `2`. Stored progress adds:
- `playCounts` object (optional in the validator for tolerance, defaults `{}`);
- answers using the new tagged shapes above.

Version 1 saved progress is discarded on read (as before for version mismatches),
so stale attempts from the old two-type runner cannot corrupt the new state.
`savePlacementProgress` includes `playCounts`; `hydratePlacementViewState`
restores it (default `{}`), answers, current index, and finished result.

**Q8. Are there backend changes?**

A: None expected. Existing server behavior for a diagnostic containing manual
questions is already correct: `markSubmission` sets `status: 'pending_review'`
and null writing/speaking scores; `createSubmission` computes the provisional
CEFR from auto-marked skills (`reading`/`listening` with core context) and
persists it; after a lecturer grades the pending diagnostic, `gradeSubmission`
evaluates the full four-skill profile when all skills are present. We will add
a live/local round-trip check with the seeded diagnostic and a submitted
Writing/Speaking answer to confirm.

## 4. Design

### 4.1 Files

| File | Change |
| --- | --- |
| `client/src/placement/placementViewState.js` | Version 2, `playCounts`, all-type answerability/answer helpers, all-type `toPlacementAnswers`, play-limit helpers. |
| `client/src/placement/placementProgressStorage.js` | Persist/validate/restore version 2 `playCounts`. |
| `client/src/placement/PlacementQuestionCard.jsx` | Render listening player, sentence order, short fields, essay, speaking recorder; remove stale notice. |
| `client/src/placement/PlacementPage.jsx` | Wire all handlers, audio busy state, plays, summary wording. |
| `tests/screen-fixtures.jsx` | Extend fixtures with full all-type placement test (existing `PLACEMENT_TEST` retained/updated for all types as applicable). |
| `tests/placement-view-state.test.jsx` | New type answerability/answer shape, play limit, version 2/storage, all-type payload tests. |
| `tests/placement-screen.test.jsx` | New interaction tests for writing, speaking, sentence order, short fields, listening player, full submission payload, updated summary. |
| `tests/goal-screen.test.jsx` | Update stored answerable count if fixture changes. |

### 4.2 ViewState signatures

```js
export const PLACEMENT_VIEW_STATE_VERSION = 2;

export function withSentenceMove(viewState, questionId, index, direction);
export function withFieldAnswer(viewState, questionId, fieldId, value);
export function withEssayAnswer(viewState, questionId, text);
export function withAudioAnswer(viewState, questionId, mediaUrl);
export function sentenceOrderForPlacement(question, answer);
export function audioUrlFor(viewState, questionId);
export function playsUsedFor(viewState, questionId);
export function withTrackPlay(viewState, questionId);
```

All existing exports remain; `isQuestionAnswerable`, `isQuestionAnswered`,
`countAnswerableQuestions`, `countAnsweredQuestions`, `toPlacementAnswers`,
`createPlacementViewState`, `withPlacementTest`, `withPlacementError`, and
`hydratePlacementViewState` are extended for the new state/types.

## 5. Implementation Plan

TDD order:

1. Update/extend `tests/placement-view-state.test.jsx` and
   `tests/screen-fixtures.jsx` for version 2, all-type answerability, answer
   shapes/payload mapping, play limit, hydration/validation. Run focused red.
2. Extend `client/src/placement/placementViewState.js` and
   `placementProgressStorage.js`; re-run green.
3. Extend `tests/placement-screen.test.jsx` for listening/sentence/short/essay/
   speaking UI, full submission payload, audio busy guard, updated summary and
   stored progress; run red.
4. Extend `PlacementQuestionCard.jsx` and `PlacementPage.jsx`; wire handlers;
   re-run focused UI tests green.
5. Run full gates: `npm run test:ui`, `npm test`, `npm run test:jest`,
   `npm run lint`, `npm run format:check`, `npm --prefix client run build`.
6. Live-verify against running local demo DB/API (or temporary DB): submit a
   diagnostic attempt containing answers for all types, confirm `201` with
   provisional CEFR and `pending_review`; verify lecturer queue shows it; clean
   up transient submission/restore demo state if needed. Do not print secrets.
7. Update README + design log results, commit on `fix/placement-all-question-types`,
   merge into `develop` (`--no-ff`), push both.

## 6. Examples

### Writing and Speaking

✅ Placement question `essay_text` shows a textarea; the student types a
response; `toPlacementAnswers` sends `{ questionId, submittedAnswer: text }`.
Speaking shows `SpeakingRecorder`; a successful upload stores
`{ kind:'audio', mediaUrl }` and submits `{ questionId, submittedAnswer: null,
mediaUrl }`.

Reason: same question types and server submission shapes as the mock exam.

❌ Keeping the notice "not part of this runner yet" while the mock exam records
Speaking and accepts essays.

Reason: inconsistent student experience and the seeded diagnostic already has
these questions.

### Answer gating

✅ Student types an essay answer and uploads a speaking recording; all
answerable questions are answered; `Finish diagnostic` becomes enabled.

Reason: placement completion requires all answerable questions.

❌ Enabling Finish because an audio question was skipped as unanswerable.

Reason: the student would lose the Writing/Speaking evidence and submit an
incomplete diagnostic.

### Listening plays

✅ Listening track plays twice; the third play is disabled and labeled
`No plays remaining`.

Reason: matches the official two-play Aptis limit and exam runner.

❌ Unlimited replay in placement.

Reason: inconsistent with the exam contract and play-count storage.

### Summary

✅ After submission: `Provisional level: B2`, note that Writing and Speaking are
graded by a lecturer after submission, and a pending-review note when the
submission status is `pending_review`.

Reason: truthful about the provisional baseline and the review queue.

❌ Saying Writing and Speaking "are not assessed" after the runner just
collected and submitted those answers.

Reason: stale wording from the old two-type runner.

## 7. Trade-offs

- **Frontend-only fix.** Backend submit/grade contracts already support all
  types, so no API/schema change is needed; the server remains authoritative for
  marking and CEFR evaluation.
- **Placement remains untimed.** Unlike the mock exam, placement continues to
  capture one question at a time without a countdown; this fix only adds the
  missing question renderers/answers and listening play tracking.
- **Tagged answer shapes remain.** Existing `{ kind:'option' }` /
  `{ kind:'dropdowns' }` shapes are kept and new kinds are added rather than
  rewriting stored answers to the exam's plain shape, minimising churn in
  existing placement tests/logic.
- **Version bump.** Saved placement progress from version 1 is intentionally
  discarded; this avoids mixing old unsupported-type answers with the new
  answerable set. Unsaved work is unaffected.
- **Audio upload dependency.** Speaking capture reuses the existing
  `SpeakingRecorder`/upload endpoint; microphone permission and the 10 MB limit
  behave the same as the mock exam.
- **No AI tutor drawer in placement.** `PlacementQuestionCard` does not add the
  exam's `Ask AI tutor` button; this fix is about completing all question types
  in the placement runner.

## 8. Implementation Results

### Delivered

- `client/src/placement/placementViewState.js` bumped to
  `PLACEMENT_VIEW_STATE_VERSION = 2` and now supports:
  - all seven question types in `isQuestionAnswerable` / `isQuestionAnswered`;
  - tagged answer shapes for `sentence_order`, `short_fields`, `essay_text`, and
    `audio_record`;
  - `withSentenceMove`, `withFieldAnswer`, `withEssayAnswer`, `withAudioAnswer`,
    `sentenceOrderForPlacement`, and `audioUrlFor`;
  - `playCounts`, `playsUsedFor`, and `withTrackPlay` enforcing the two-play
    listening limit;
  - complete `toPlacementAnswers` mapping (including audio
    `{ submittedAnswer: null, mediaUrl }`).
- `client/src/placement/placementProgressStorage.js` version 2 persistence keeps
  `playCounts` alongside answers and tolerates an omitted `playCounts` field.
- `client/src/placement/PlacementQuestionCard.jsx` now renders listening audio
  (`ListeningAudioPlayer`), sentence ordering with fixed anchors, short-field
  inputs, essay textarea with live word count, and `SpeakingRecorder`; the old
  "not part of this runner yet" notice is removed for valid types.
- `client/src/placement/PlacementPage.jsx` wires all handlers, tracks audio
  busy state and blocks Finish while a recording/upload is active, passes play
  counts, and updates the provisional summary to say Writing and Speaking are
  graded by a lecturer after submission plus a pending-review queue note.
- `tests/screen-fixtures.jsx` adds `PLACEMENT_ALL_TYPES_TEST`;
  `tests/placement-view-state.test.jsx` and `tests/placement-screen.test.jsx`
  cover all new types, play limits, version 2 storage, full submission payload,
  and the updated summary; `tests/goal-screen.test.jsx` expects 2 of 3 captured
  answers for the updated answerable count.
- No backend files changed.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Placement ViewState tests | `npx vitest run tests/placement-view-state.test.jsx` | 22/22 passed |
| Placement screen tests | `npx vitest run tests/placement-screen.test.jsx` | 12/12 passed |
| Goal screen | `npx vitest run tests/goal-screen.test.jsx` | 8/8 passed |
| UI tests | `npm run test:ui` | 335/335 passed (26 files) |
| Node tests | `npm test` | 490 passed, 22 skipped, 0 failed (512 total) |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | succeeded |

Focused placement checks were run after formatting and all passed.

### Live API round-trip

Using the running local API/demo DB with a temporary student account (cleaned
up afterwards), the seeded placement diagnostic was fetched and submitted with
all 6 question types including an essay response and an uploaded-pattern audio
`mediaUrl`:

```text
placementSubmit: status=201 submissionStatus=pending_review questionCount=6 answeredCount=6
cefr: finalCefr=A1 provisional=true assessed=reading,listening unassessed=writing,speaking currentLevel=A1
types: mcq_single,mcq_single,dropdown_cloze,mcq_single,essay_text,audio_record
history: status=200 count=1 currentLevel=A1
cleanup: submissionExists=false userExists=false
```

This confirms the backend accepts the new Writing/Speaking answer shapes,
returns `pending_review`, computes the provisional receptive-skill CEFR, and
that the temporary user/submission were removed. (The arbitrary low answers
explain the A1 provisional level in this check.)

### Deviations from the plan

- No material deviations. A direct sentence-order answer is stored as
  `{ kind:'sentences', order }`; the UI uses `initialSentenceOrder(question)` for
  rendering and only marks the question answered once an order is stored/moved,
  matching the mock exam rule.
- The placement page does not add the mock exam's `Ask AI tutor` button.

### Remaining

- Publishing/editing saved drafts and other admin items are outside this fix.
- A manual browser walkthrough of recording/uploading audio on `/placement` is
  still useful to confirm microphone permissions in the tester's browser; the
  component and upload flow are shared with the tested mock exam runner.
