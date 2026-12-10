# Design Log #0032: Speaking Capture and Upload (AG-405)

**Ticket:** AG-405 [FE] - Speaking capture + upload in the exam runner
**Status:** Proposed
**Depends on:** #0023 (timed mock exam), #0026 (autosave and submit confirmation), #0031 (audio upload endpoint)
**Related:** ADS section 4, SAD section 1 storage strategy, STP TC06/TC07, FR05, FR10 (partial), `contracts/JayContract.js#validateSpeakingTimerConfig`

## 1. Background

AG-404 delivered the upload prerequisite:

> `POST /api/submissions/upload-audio` - one MP3/WebM file up to 10 MB,
> returns `{ "mediaUrl": "/uploads/audio/<uuid>.<ext>" }`. - #0031

The submission Contract has accepted an optional `mediaUrl` for `audio_record`
questions since #0017, and the marking service already counts it as an answer
(`server/src/controllers/submissionController.js:23`,
`server/src/services/autoMarkingService.js:204`). What is missing is the
student side: the timed exam runner still renders a static notice:

> Recording arrives with FR05 (audio submission). This task is stored as
> unanswered so a lecturer reviews it. - `client/src/exam/ExamQuestionCard.jsx:221`

So FR05 still stops before the microphone. TC06 ("a 15 MB MP3 is blocked with
`Audio file must not exceed 10MB`") and TC07 ("audio plus writing reaches
`pending_review`") cannot be exercised from the SPA.

`ExamViewState` is the explicit, serializable state that drives the exam
(`client/src/exam/examViewState.js`). It already carries `answers`, `flags`, and
`playCounts`, is mirrored to `sessionStorage`, and is rebuilt on refresh. A
recording is a `Blob`: it cannot be serialized into that state, so the design
must decide when the Blob becomes a durable `mediaUrl`.

## 2. Problem

1. **No capture control.** `audio_record` renders an amber notice, not a
   recorder. There is no permission request, no preparation or recording
   timer, no stop, and no re-record.
2. **A Blob cannot survive a refresh.** Keeping the recording only in component
   memory would lose it on reload, while `sessionStorage` cannot hold binary
   data. The ViewState must point at something durable.
3. **The official timing rules are not applied.** Aptis Speaking Part 1 has no
   preparation and 30 seconds to record; Parts 2-3 have 45 seconds; Part 4 has
   60 seconds preparation and 120 seconds to record
   (`contracts/JayContract.js#validateSpeakingTimerConfig`). The demo paper also
   stores per-question `prepTimeSeconds` and `recordTimeSeconds`. Neither is
   used by the runner today.
4. **The upload lifecycle is invisible.** The runner cannot show "recording",
   "uploading", "uploaded", or "upload failed", and has no retry path. A
   failed upload would silently look like an unanswered question.
5. **TC06 must be blocked before the request.** The server rejects files over
   10 MB with `413`, but the client is expected to block first and show the
   same string.
6. **Answered state is media-blind.** `countAnsweredQuestions`,
   `questionStatuses`, and `buildSubmissionPayload` ignore `mediaUrl`, so a
   recorded answer would still show as unanswered and never reach the server.
7. **Microphones and blobs are resources.** A denied permission, an unsupported
   browser, an unmount, or an automatic submission must stop tracks and must
   not leave a dangling `MediaRecorder`.

## 3. Questions and Answers

**Q1. What is the scope of this ticket?**

A: The exam runner only: `audio_record` capture, client-side checks, upload,
ViewState/payload integration, and tests. No lecturer player, no file picker,
no server or schema change, and no changes to the listening player.

**Q2. When does the upload happen: at submit time or right after recording?**

A: Immediately after the recording stops. The upload turns a transient `Blob`
into a `mediaUrl` that can be stored in `sessionStorage`, restored after a
refresh, and submitted later. Uploading only at submit would lose the recording
on refresh and would make the submit request depend on a second request
succeeding first.

**Q3. Where is the uploaded URL stored in the ViewState?**

A: A new `audioUrls: Record<string, string>` record, keyed by question id, next
to `answers`, `flags`, and `playCounts`. `answers[questionId]` stays untouched
for `audio_record` because the server requires
`submittedAnswer: null` for that type.

**Q4. What does the submission payload look like?**

A: For an `audio_record` question with a URL:

```json
{ "questionId": "e6", "submittedAnswer": null, "mediaUrl": "/uploads/audio/<uuid>.webm" }
```

Without a URL the entry stays `{ "questionId": "e6", "submittedAnswer": null }`.
The server already validates `mediaUrl` (2048-character cap, `audio_record`
only) and persists it in `details`.

**Q5. Does an uploaded recording count as answered?**

A: Yes. `countAnsweredQuestions`, `questionStatuses`, and the palette count a
question when either `answerFor(...)` returns a value or a valid
`audioUrls[questionId]` exists. This matches the server's `isAnswered`, which
credits `mediaUrl` when `submittedAnswer` is `null`.

**Q6. Which timer values win: the question's or the official ones?**

A: The question's `prepTimeSeconds` and `recordTimeSeconds` when they are
finite and in range, otherwise the official Part defaults from
`JayContract.validateSpeakingTimerConfig`. The demo seed stores 30 seconds for
Part 1 and 60/45 for Part 2, so honouring the paper keeps the runner aligned
with the seeded content while still working for papers that omit the fields.

**Q7. Can the student pause or extend a recording?**

A: No. There is no pause control, the preparation phase starts recording
automatically when it reaches zero, and the recording stops automatically at
the limit. An explicit `Stop recording` button ends early and uploads what was
captured. This matches the official "cannot pause / cannot go back" rule.

**Q8. Which file size and MIME rules apply on the client?**

A: The blob is accepted up to `10,485,760` bytes inclusive. Anything larger is
blocked before `POST /api/submissions/upload-audio` with the exact TC06 string
`Audio file must not exceed 10MB`. The recorder requests
`audio/webm;codecs=opus` first, then `audio/webm`, then `audio/mpeg`, and stores
the base MIME (parameters stripped) so the server allowlist accepts it.

**Q9. What happens in a browser that only records `audio/mp4`?**

A: The recorder reports that the browser cannot record a supported format. The
AG-404 server acceptlist is MP3/WebM only; widening it to MP4 is a separate
server contract change, not a hidden client workaround. Chrome, Edge, and
Firefox produce WebM.

**Q10. What states does the recorder expose?**

A: `idle`, `requesting`, `preparing`, `recording`, `uploading`, `ready`, and
`error`. `requesting`, `preparing`, `recording`, and `uploading` are "busy":
the manual submit trigger is disabled while any recorder is busy so a student
cannot submit a half-captured answer. Automatic submission at the exam deadline
still proceeds with whatever URLs are already durable.

**Q11. What happens when the microphone is denied or missing?**

A: A denied permission shows `Microphone access was denied. Allow microphone
access in your browser and try again.` and a retry control. A missing
`MediaRecorder`, missing `getUserMedia`, or no supported MIME shows a stable
"cannot record in this browser" message. No API request is made.

**Q12. What happens when the upload fails?**

A: The blob is retained in component memory, the server's error message is
shown, and `Retry upload` re-sends the same blob. `Re-record` starts a new
capture. The previously uploaded URL, if any, is only replaced after the new
upload succeeds.

**Q13. Is the stored URL trusted after a refresh?**

A: No. Hydration keeps a URL only when it matches
`/uploads/audio/<uuid>.(mp3|webm)` and belongs to an `audio_record` question in
the loaded paper. A hand-edited `sessionStorage` record cannot inject an
arbitrary string into the submission payload.

**Q14. Is upload progress shown?**

A: No. The UI shows a pending "Uploading your recording…" status, not a
percentage. Axios upload progress in the browser needs `onUploadProgress`, and
the 10 MB ceiling keeps recordings short; a progress bar is separate polish.

**Q15. What happens to the recording when the exam is submitted or unmounted?**

A: If the submission begins while the recorder is still busy, capture is
cancelled, tracks are stopped, and the incomplete blob is discarded. On unmount
the recorder is stopped, tracks are released, and late events are ignored. A
completed upload is unaffected.

**Q16. Does the server or API contract change?**

A: No. The client consumes `POST /api/submissions/upload-audio` exactly as
delivered in #0031 and `POST /api/submissions` as delivered in #0022/#0023.

## 4. Design

### 4.1 End-to-end flow

```mermaid
sequenceDiagram
  participant S as Student
  participant R as SpeakingRecorder
  participant M as MediaRecorder
  participant API as Express API
  participant V as ExamViewState

  S->>R: Start preparation / recording
  R->>R: getUserMedia({ audio: true })
  R->>M: new MediaRecorder(stream, { mimeType })
  alt preparation > 0
    R->>R: countdown preparation
  end
  R->>M: start()
  M-->>R: dataavailable(chunks)
  R->>M: stop() (button or limit)
  M-->>R: stop
  R->>R: Blob + client 10 MB check
  R->>API: POST /api/submissions/upload-audio (FormData "audio")
  API-->>R: 201 { mediaUrl }
  R->>V: withAudioUrl(questionId, mediaUrl)
  Note over V: autosave stores audioUrls in sessionStorage
  S->>API: POST /api/submissions (mediaUrl in the answer)
```

### 4.2 Recorder state machine

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Requesting: Start preparation / Start recording
  Requesting --> Preparing: permission granted, prep > 0
  Requesting --> Recording: permission granted, prep = 0
  Requesting --> Error: denied / unsupported
  Preparing --> Recording: countdown reaches 0 or Start now
  Recording --> Uploading: Stop recording / limit reached
  Uploading --> Ready: 201 mediaUrl
  Uploading --> Error: 4xx/5xx or too large
  Error --> Uploading: Retry upload (blob retained)
  Error --> Requesting: Retry capture
  Ready --> Requesting: Re-record
```

### 4.3 Files and contracts

| File | Change |
| --- | --- |
| `client/src/exam/speakingRecorder.js` | New pure helpers: size cap, TC06 message, timer resolution, MIME selection, base MIME, extension, filename, support probe. |
| `client/src/exam/SpeakingRecorder.jsx` | New capture/upload component. |
| `client/src/exam/examViewState.js` | `audioUrls` state, `withAudioUrl`, `audioUrlFor`, answered rules, payload `mediaUrl`, hydration sanitizing. |
| `client/src/exam/examProgressStorage.js` | Persist and validate the optional `audioUrls` record. |
| `client/src/exam/api.js` | `uploadExamAudio(blob, { questionId })`. |
| `client/src/exam/ExamQuestionCard.jsx` | Replace `AudioNotice` with `SpeakingRecorder`; new props. |
| `client/src/exam/MockExamPage.jsx` | Wire uploads into the ViewState and block manual submit while busy. |
| `tests/speaking-recorder-utils.test.jsx` | Helper/contract tests, including JayContract pinning. |
| `tests/exam-speaking-recorder.test.jsx` | Screen-level capture, TC06, retry, permission, persistence, payload. |
| `tests/exam-view-state.test.jsx` | `audioUrls` transitions, answered count, payload, hydration. |
| `tests/exam-screen.test.jsx` | The old FR05 notice assertion becomes a recorder assertion. |

### 4.4 ViewState additions

```js
/**
 * @typedef {object} ExamViewState
 * @property {Record<string, string>} audioUrls
 */

export const UPLOADED_AUDIO_URL_PATTERN =
  /^\/uploads\/audio\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp3|webm)$/i;

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isUploadedAudioUrl(value);

/**
 * @param {ExamViewState} viewState
 * @param {string} questionId
 * @param {string} mediaUrl
 * @returns {ExamViewState}
 */
export function withAudioUrl(viewState, questionId, mediaUrl);

/**
 * @param {ExamViewState} viewState
 * @param {string} questionId
 * @returns {string|null}
 */
export function audioUrlFor(viewState, questionId);
```

Rules:

- `createExamViewState`, `withExamTest`, and `withExamError` reset `audioUrls` to `{}`.
- `withAudioUrl` is a no-op unless the ViewState is `ready`, the question exists,
  its type is `audio_record`, and `mediaUrl` matches the upload URL shape.
- `withExamSubmitting`, `withExamSubmitted`, and `withSubmissionError` keep the
  record, exactly like `flags` and `playCounts`.
- `hydrateExamViewState` keeps only valid URLs for `audio_record` questions.
- `EXAM_VIEW_STATE_VERSION` stays `1`: the change is additive, old records have
  no `audioUrls`, and bumping the version would discard an in-progress attempt.

### 4.5 Recorder helpers

```js
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10,485,760
export const AUDIO_TOO_LARGE_MESSAGE = 'Audio file must not exceed 10MB';
export const AUDIO_FIELD_NAME = 'audio';
export const RECORDING_MIME_CANDIDATES = Object.freeze([
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mpeg',
]);
export const SPEAKING_TIMER_DEFAULTS = Object.freeze({
  1: { prepTimeSeconds: 0, recordTimeSeconds: 30 },
  2: { prepTimeSeconds: 0, recordTimeSeconds: 45 },
  3: { prepTimeSeconds: 0, recordTimeSeconds: 45 },
  4: { prepTimeSeconds: 60, recordTimeSeconds: 120 },
});

/**
 * @param {object} question
 * @returns {{ prepTimeSeconds: number, recordTimeSeconds: number }}
 */
export function speakingTimersFor(question);

/**
 * @param {(type: string) => boolean} isTypeSupported
 * @returns {string|null}
 */
export function selectRecordingMimeType(isTypeSupported);

/**
 * @param {string} mimeType
 * @returns {'audio/webm'|'audio/mpeg'|null}
 */
export function baseAudioMimeType(mimeType);

/**
 * @param {string} mimeType
 * @returns {'webm'|'mp3'|null}
 */
export function extensionForAudioMime(mimeType);

/**
 * @param {string} questionId
 * @param {Blob} blob
 * @returns {string}
 */
export function buildRecordingFilename(questionId, blob);
```

`SPEAKING_TIMER_DEFAULTS` is pinned to
`JayContract.validateSpeakingTimerConfig` in the test, the same way the
listening player pins `LISTENING_PLAY_LIMIT`.

### 4.6 Component contract

```jsx
<SpeakingRecorder
  question={question}
  questionId={question.id}
  mediaUrl={audioUrl}
  disabled={!isReady}
  onUploaded={(mediaUrl) => setViewState((current) => withAudioUrl(current, question.id, mediaUrl))}
  onBusyChange={(busy) => trackBusy(question.id, busy)}
/>
```

Visible contract:

| State | Text and controls |
| --- | --- |
| Idle, prep > 0 | `Start preparation`, helper with both durations |
| Idle, prep = 0 | `Start recording`, helper with the record duration |
| Requesting | `Requesting microphone access…` |
| Preparing | `Preparation time: m:ss`, `Start recording now` |
| Recording | `Recording… m:ss of m:ss`, `Stop recording`, progress bar |
| Uploading | `Uploading your recording…` |
| Ready | `Recording uploaded.`, native audio player for the URL, `Re-record` |
| Error | Message, `Retry upload` (blob retained) or `Try again` |

No control uses `role="timer"`; the exam countdown remains the only timer role.
The recorder progress bar is labelled `Recording progress`.

### 4.7 API helper

```js
/**
 * @param {Blob} blob
 * @param {{ questionId?: string }} [options]
 * @returns {Promise<string>} the stored `/uploads/audio/...` URL
 */
export async function uploadExamAudio(blob, { questionId = 'answer' } = {}) {
  if (!(blob instanceof Blob) || blob.size === 0) {
    throw new Error('A non-empty audio recording is required.');
  }

  if (blob.size > MAX_AUDIO_BYTES) {
    throw new Error(AUDIO_TOO_LARGE_MESSAGE);
  }

  const form = new FormData();
  form.append(AUDIO_FIELD_NAME, blob, buildRecordingFilename(questionId, blob));

  const { data } = await apiClient.post('/api/submissions/upload-audio', form);

  return data?.mediaUrl;
}
```

The helper validates the returned URL with `isUploadedAudioUrl` before the
ViewState accepts it.

### 4.8 Submit integration

`MockExamPage` keeps `audioBusyIds` (a `Set` of question ids) derived from
`onBusyChange`. The manual trigger is disabled while the set is non-empty and
shows `Finish or stop your recording before submitting.` The `submit` callback
also checks a busy ref so a dialog opened earlier cannot race a new recording.
Automatic submission ignores the guard: at the deadline the exam must close,
and only already-uploaded URLs are sent.

## 5. Implementation Plan

TDD order; each numbered test step must fail before its implementation:

1. `tests/speaking-recorder-utils.test.jsx` - timer defaults pinned to
   `JayContract.validateSpeakingTimerConfig`, question overrides, 10 MB cap
   pinned to `server/src/config/audioUpload.js`, TC06 string, MIME candidates
   and base/extension mapping, filename sanitizing, support probe. Run red.
2. Create `client/src/exam/speakingRecorder.js`; run the helper suite green.
3. `tests/exam-view-state.test.jsx` - `audioUrls` in the initial state,
   `withAudioUrl` guard rails, answered count/palette, payload `mediaUrl`,
   hydration acceptance/rejection, persistence, clearing for a new attempt.
   Run red.
4. Update `client/src/exam/examViewState.js` and
   `client/src/exam/examProgressStorage.js`; re-run green.
5. `tests/exam-speaking-recorder.test.jsx` - unsupported browser, denied
   permission, preparation then recording, auto-stop at the limit, early stop,
   upload FormData/auth/URL, TC06 block with no request, upload failure and
   retry, re-record replacement, busy callback, restored URL, payload. Run red.
6. Add `client/src/exam/api.js#uploadExamAudio`,
   `client/src/exam/SpeakingRecorder.jsx`, and wire
   `ExamQuestionCard.jsx` / `MockExamPage.jsx`; re-run green.
7. Update `tests/exam-screen.test.jsx` from the FR05 notice to the recorder.
8. Focused suite:
   `npx vitest run tests/speaking-recorder-utils.test.jsx tests/exam-speaking-recorder.test.jsx tests/exam-view-state.test.jsx tests/exam-screen.test.jsx`.
9. Full gates: `node --test "tests/*.test.js"` with and without
   `MONGODB_TEST_URI`, `npm run test:ui`, `npm run test:jest`, `npm run lint`,
   `npm run format:check`, `npm --prefix client run build`.
10. Live verify against `aptis-go-demo` in Chrome: record a Speaking answer,
    confirm the upload and the `pending_review` submission, then remove the
    verification rows and upload.
11. Update the README (status, TOC, exam-runner section, layout, tests,
    roadmap, design-log table), append `## 8. Implementation Results`, commit on
    `feature/AG-405`, merge into `develop`, and push.

## 6. Examples

### Start a recording

✅ The student clicks `Start preparation`, sees the official countdown, and
recording starts automatically. The blob is uploaded once, and the returned URL
is stored as `audioUrls.e6`.

Reason: the ViewState stays serializable, a refresh keeps the answer, and the
submission has no dependency on a live Blob.

❌ Keeping the `Blob` only in component state and uploading during
`POST /api/submissions`.

Reason: a refresh loses the recording, and a second network call inside the
submit path can leave a submission without audio.

### Client size check

✅ A 10,485,760-byte blob uploads; a 10,485,761-byte blob shows
`Audio file must not exceed 10MB` and makes no request.

Reason: the boundary matches #0031 exactly, and the TC06 string is shown before
the network.

❌ Sending every blob and relying on the server's `413`.

Reason: TC06 expects the client to block early, and a large body wastes an
upload round-trip.

### Answer payload

✅

```json
{ "questionId": "e6", "submittedAnswer": null, "mediaUrl": "/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm" }
```

Reason: `audio_record` requires `submittedAnswer: null`, and the server counts
the `mediaUrl` as the answer.

❌ `{ "questionId": "e6", "submittedAnswer": "/uploads/audio/..." }`

Reason: the server rejects a non-null `submittedAnswer` for `audio_record`.

### Re-record

✅ The old URL stays active while the new recording uploads; the new URL
replaces it only after `201`.

Reason: a failed re-record must not erase a valid answer.

❌ Clearing the URL before the new upload succeeds.

Reason: a network failure would turn an answered question back into an
unanswered one.

### Submit while recording

✅ The manual submit button is disabled with
`Finish or stop your recording before submitting.`

Reason: a half-recorded answer must not be silently omitted.

❌ Letting the dialog submit while `MediaRecorder` is still capturing.

Reason: the payload would contain no `mediaUrl` for that question.

### Restored URL

✅ `audioUrls: { "e6": "/uploads/audio/<uuid>.webm" }` hydrates and is sent.

Reason: the URL belongs to an `audio_record` question and matches the upload
URL shape.

❌ `audioUrls: { "e1": "javascript:alert(1)" }` hydrates.

Reason: wrong question type and wrong URL shape; the guard drops it.

## 7. Trade-offs

- **Immediate upload.** A student who abandons the attempt leaves an orphaned
  file. #0031 already records that orphan sweeping is out of scope. The benefit
  is a refresh-safe, serializable answer and a submit that only sends JSON.
- **No upload progress percentage.** The status is binary. A progress bar needs
  a real XHR upload observer and adds little at this size.
- **WebM-first MIME choice.** The server accepts MP3/WebM only; Safari's
  `audio/mp4` is reported as unsupported rather than silently rejected by the
  API. Supporting MP4 is a server contract change.
- **Official timers are defaults, paper values win.** This keeps the seeded demo
  paper (60-second Part 2 preparation) intact, but a badly authored paper can
  exceed the official timings. The server seed validator already bounds
  `recordTimeSeconds` to 10-120.
- **Manual submit is blocked while busy; automatic submission is not.** At the
  exam deadline the attempt must close. A recording still in progress is
  discarded, which is the same outcome as running out of time mid-answer.
- **No file picker.** TC06's "select a file" wording is satisfied by the client
  size guard on the captured blob; uploading an existing file is a separate
  fallback UI.
- **No pause or scrubbing controls.** This follows the official rule and keeps
  the recorder small. Students can listen to the uploaded result before
  re-recording.
- **Native audio element for preview.** It is the student's own recording, not
  an official listening track, so the two-play custom transport is unnecessary.

## 8. Implementation Results

### Delivered

- `client/src/exam/speakingRecorder.js` with the 10 MB cap, TC06 message, `audio`
  field name, official JayContract timer defaults, per-paper timer overrides,
  MIME candidate order, base MIME/extension mapping, support probe, and safe
  filename builder.
- `client/src/exam/SpeakingRecorder.jsx` with `idle`, `requesting`, `preparing`,
  `recording`, `uploading`, and `error` states, preparation/recording tickers,
  automatic stop at the limit, early stop, upload-on-stop, retry, re-record, and
  busy notifications.
- `ExamViewState` now carries `audioUrls`, `withAudioUrl`, `audioUrlFor`,
  `isUploadedAudioUrl`, answered-count/palette credit for uploaded audio,
  `mediaUrl` in the submission payload, and hydration sanitizing.
- `examProgressStorage` persists the optional `audioUrls` record and accepts
  records written before it existed.
- `api.js#uploadExamAudio` validates the blob, blocks oversize captures before
  the request, posts one multipart `audio` part, and rejects a response that is
  not a server-minted upload URL.
- `ExamQuestionCard` renders the recorder for `audio_record` instead of the FR05
  notice, and `MockExamPage` stores the URL, blocks manual submission while a
  recorder is busy, and resets busy state for a new attempt.
- Tests: `tests/speaking-recorder-utils.test.jsx` (8),
  `tests/exam-speaking-recorder.test.jsx` (12), plus 10 new
  `tests/exam-view-state.test.jsx` cases and the updated
  `tests/exam-screen.test.jsx` assertion.

### Deviations from the plan

- The static "unsupported browser" block is a plain note rather than
  `role="alert"`. Keeping it as an alert made the exam screen report two alerts
  whenever a submission error banner was also present. Interactive permission
  and format failures still use `role="alert"`.
- `uploadExamAudio` sends `Content-Type: multipart/form-data` explicitly. The
  shared Axios client defaults to JSON, and Axios 1.x otherwise converts
  `FormData` into a JSON object, so Multer would see no file.
- The component keeps a local preview URL as an immediate fallback while the
  parent applies `withAudioUrl`; it is cleared when the `mediaUrl` prop returns
  to `null` for a new attempt. The durable source of truth remains
  `ExamViewState.audioUrls`.
- Preparation is clamped to 0-120 seconds and recording to 10-120 seconds before
  falling back to the official part defaults, matching the existing seed
  validator bounds rather than accepting any integer.
- No live microphone run was possible in this headless environment. Capture is
  covered with a stubbed `MediaRecorder`, `getUserMedia`, `URL`, and audio
  element under jsdom; manual Chrome verification remains a follow-up.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Node tests, no DB | `node --test "tests/*.test.js"` | 319 passed, 17 skipped, 0 failed |
| Node tests, local DB | `$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"; npm test` | 336/336 passed |
| UI tests | `npm run test:ui` | 233/233 passed |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | 434.82 kB JS / 131.63 kB gzip |

Focused runs: `speaking-recorder-utils` 8/8, `exam-speaking-recorder` 12/12,
`exam-view-state` 55/55, `exam-screen` 18/18.

### Remaining

- Lecturer review/playback of the stored `mediaUrl` is separate FR05 work.
- A manual Chrome run with a real microphone should confirm permission prompts,
  device selection, and playback of the uploaded WebM.
- Orphaned recordings from abandoned attempts are still not swept; that remains
  out of scope as recorded in #0031.
