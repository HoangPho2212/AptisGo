# Design Log #0031: Audio Upload Endpoint (AG-404)

**Ticket:** AG-404 [BE] - `POST /api/submissions/upload-audio` with `multer` (MP3/WebM, 10 MB)
**Status:** Implemented
**Depends on:** #0017 (submission Contract), #0021 (test detail), #0029 (placement close)
**Related:** ADS section 4, SAD section 1 storage strategy, STP TC06/TC07, FR05

## 1. Background

FR05 requires a student to record a Speaking answer and submit it with the rest
of an attempt. The ADS defines the upload prerequisite:

> `POST /api/submissions/upload-audio` - Upload student audio recording via
> `multer` (MP3/WebM, max 10MB), returns `mediaUrl` -
> `docx/04_ADS_API_Specification.md.md:26`

The SAD fixes the storage strategy:

> Local file streaming / multipart form uploads using `multer` with strict
> client-side compression caps (max 10MB per MP3/WebM audio container) -
> `docx/02_SAD_System_Architecture.md:8`

The STP adds two observable expectations:

- **TC06** - a 15 MB MP3 is blocked with "Audio file must not exceed 10MB".
- **TC07** - an attempt with audio plus writing reaches `pending_review`.

Today none of this exists. `multer` is not installed, no upload route is
registered, no directory is served, and the SPA only renders an
`AudioNotice` placeholder (`client/src/exam/ExamQuestionCard.jsx:220`). The
submission Contract already accepts a `mediaUrl` string for `audio_record`
questions and caps it at 2048 characters
(`server/src/validators/submissionValidator.js:3`), but no server component
can produce that URL. FR05 therefore stops at the first step.

## 2. Problem

1. **No way to turn a recording into a URL.** The client can hold a `Blob`,
   but `POST /api/submissions` only accepts JSON with a `mediaUrl` it cannot
   mint.
2. **The documented endpoint has no contract.** Status codes, field name,
   accepted MIME types, size boundary, filename policy, and orphan behaviour
   are all unspecified.
3. **Naive uploads are unsafe.** Trusting `originalname` allows path traversal
   and collisions; accepting any MIME allows scripts or oversized files;
   serving an untrusted file without `nosniff` or a controlled content type
   turns storage into a content-injection surface.
4. **The 10 MB cap must be enforced twice.** TC06 expects the client to block
   early, but a client-side check is bypassable, so the server must enforce the
   same limit and return the same message.
5. **Audio must play in the SPA.** The API runs on `:5000` and the Vite client
   on `:5173`; Helmet's default `Cross-Origin-Resource-Policy: same-origin`
   would block `<audio src="http://localhost:5000/...">`, so the public mount
   needs an explicit, narrow header override.

## 3. Questions and Answers

**Q1. Is this a new endpoint or a change to `POST /api/submissions`?**

A: A new endpoint. It is a prerequisite: the student uploads the file first,
receives `mediaUrl`, then includes that URL in the existing JSON submission.
`POST /api/submissions` keeps its contract and still rejects `mediaUrl` on
non-audio questions.

**Q2. Who may call it?**

A: Students only, matching the sibling submission route. Lecturers and admins
receive `403`; no token receives `401` with `WWW-Authenticate: Bearer`. Uploading
is an authoring action for a student's own attempt, not a review action.

**Q3. Which multipart field carries the file?**

A: Exactly one field named `audio`. It keeps the route unambiguous and makes
the missing-file error deterministic. Any other field, or more than one file,
is a client error.

**Q4. Which MIME types are accepted?**

A: `audio/mpeg` (MP3) and `audio/webm` (WebM), after normalizing case and
stripping parameters, because `MediaRecorder` emits
`audio/webm;codecs=opus`. `audio/mp3` is accepted as an explicit alias of
`audio/mpeg`, the same way AG-403 treats `placement` as an alias: real clients
send it, and mapping it is safer than silently rejecting a valid MP3. Any other
base type is rejected before the file is written.

The MIME value is client-supplied and therefore not trusted for execution
safety. The server never derives the response content type from the upload; it
derives the extension from the allowlisted MIME, serves that extension through
`express.static`, and relies on Helmet's `X-Content-Type-Options: nosniff` so a
spoofed payload cannot be interpreted as HTML or JavaScript. Magic-byte
sniffing is recorded as a trade-off, not silently omitted.

**Q5. Where are files stored and what is the URL shape?**

A: On local disk under `AUDIO_UPLOAD_DIR`, default `server/uploads/audio`
(already covered by `.gitignore`). The public URL is:

```text
/uploads/audio/<uuid>.<mp3|webm>
```

`mediaUrl` is a root-relative path so it survives host and port changes and
stays far below the 2048-character validator cap.

**Q6. How is the filename chosen?**

A: `crypto.randomUUID()` plus the extension mapped from the validated MIME.
The client's `originalname` is never stored, echoed, or used to build a path.
This removes path traversal, separator injection, reserved Windows names,
collisions, and accidental PII in filenames in one rule.

**Q7. What is the exact size limit and boundary?**

A: `10 * 1024 * 1024 = 10,485,760` bytes. A file of exactly 10,485,760 bytes is
accepted; 10,485,761 bytes is rejected. The limit applies to the file, not to
the whole multipart body, because multipart framing adds overhead.

**Q8. What does success return?**

A: `201 { "mediaUrl": "/uploads/audio/<uuid>.mp3" }`. `201` matches the
resource-creating semantics of `POST /api/submissions` and the fact that a new
file now exists. No filename, original name, size, or MIME is echoed, so the
client cannot come to depend on storage internals.

**Q9. What happens on a bad upload?**

A: Stable, machine-readable failures:

| Status | Body | When |
| --- | --- | --- |
| `400` | `{ "error": "Validation failed", "details": ["audio file is required"] }` | no `audio` part |
| `400` | `{ "error": "Validation failed", "details": ["audio must be an MP3 or WebM file"] }` | unsupported MIME |
| `400` | `{ "error": "Validation failed", "details": ["unexpected file field \"file\""] }` | wrong field name |
| `400` | `{ "error": "Validation failed", "details": ["audio must be uploaded one file at a time"] }` | more than one file |
| `413` | `{ "error": "Audio file must not exceed 10MB" }` | file exceeds the cap |

`413` is the HTTP meaning of "too large", and the message is identical to the
client-side TC06 string so the UI can surface either response unchanged.

**Q10. Are partial or rejected files left on disk?**

A: No. MIME rejection happens in `fileFilter`, before `diskStorage` writes
anything. When a size or file-count limit aborts an upload, Multer removes the
files it already wrote. The controller only reports success after Multer has
completed, so a `201` always points at a complete file.

**Q11. Can anyone fetch an uploaded recording?**

A: `GET /uploads/audio/<uuid>.<ext>` is public and unauthenticated. The URL
contains a 128-bit random UUID, so it works as a capability URL: unguessable,
but shareable by anyone who has it. This is acceptable for the demo and for a
lecturer playing a recording, and it avoids inventing a submission/ownership
link before the submission exists. The static mount sets
`Cross-Origin-Resource-Policy: cross-origin` so the Vite origin can play the
file; that override is scoped to this mount, not to the JSON API.

**Q12. Are orphaned files cleaned up?**

A: Not in this ticket. A student may upload and then abandon the attempt, so
the file stays on disk unreferenced. Deleting it automatically is unsafe
because the client may retry the submission with the same URL. Orphan sweeping
needs a reference link and a scheduled job; it is recorded as a trade-off and a
follow-up, not hidden.

**Q13. Does this ticket add client recording or a picker UI?**

A: No. The SPA still shows `AudioNotice`. This ticket closes the backend
prerequisite only; `MediaRecorder`, the 10 MB client pre-check, upload progress,
and the speaking renderer are a separate UI ticket.

**Q14. Does it touch the database?**

A: No. The upload is stateless: no `Submission` write, no user lookup beyond
the JWT guard, and no schema or index change. The returned URL becomes data
only when the student submits an attempt.

## 4. Design

### 4.1 Flow

```mermaid
sequenceDiagram
    participant C as Client
    participant R as submissionRoutes
    participant M as multer (audioUpload)
    participant K as submissionController
    participant D as Disk
    C->>R: POST /api/submissions/upload-audio (multipart "audio")
    R->>R: verifyToken + authorizeRoles('student')
    R->>M: audioUploadSingle
    alt unsupported MIME
        M-->>C: 400 audio must be an MP3 or WebM file
    else file too large
        M-->>C: 413 Audio file must not exceed 10MB
    else accepted
        M->>D: write <uuid>.<ext>
        M->>K: request.file
        K-->>C: 201 { mediaUrl: "/uploads/audio/<uuid>.<ext>" }
    end
    Note over C,D: later GET /uploads/audio/<uuid>.<ext> serves the file
```

### 4.2 Files and Contracts

**`server/src/config/audioUpload.js`** (new)

```js
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const AUDIO_FIELD_NAME = 'audio';
const PUBLIC_AUDIO_PATH = '/uploads/audio';
const AUDIO_MIME_EXTENSIONS = Object.freeze({
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/webm': '.webm',
});
const AUDIO_UPLOAD_DIR = resolveUploadDir();

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string} absolute upload directory
 */
function resolveUploadDir(env = process.env) {}

/**
 * @param {unknown} mimeType
 * @returns {string} lower-case base type without parameters
 */
function normalizeMimeType(mimeType) {}

/**
 * @param {unknown} mimeType
 * @returns {'.mp3' | '.webm' | null}
 */
function extensionForMimeType(mimeType) {}

/**
 * @param {unknown} mimeType
 * @returns {string | null} UUID filename, or null for an unsupported type
 */
function buildAudioFilename(mimeType) {}

/** @returns {import('multer').Multer} */
function createAudioUpload({ uploadDir = AUDIO_UPLOAD_DIR } = {}) {}

/** @returns {import('express').RequestHandler} */
const audioUploadSingle = createAudioUpload().single(AUDIO_FIELD_NAME);
```

Rules:

- `resolveUploadDir` returns `env.AUDIO_UPLOAD_DIR` resolved with `path.resolve`
  when set, otherwise `path.join(__dirname, '..', '..', 'uploads', 'audio')`.
- `createAudioUpload` uses `multer.diskStorage`; `destination` creates the
  directory with `fs.mkdir(..., { recursive: true })` per upload, so unrelated
  test files never create a repo directory.
- `filename` is `buildAudioFilename(file.mimetype)`; an unsupported type is
  rejected earlier by `fileFilter`.
- `fileFilter` accepts only an allowlisted base MIME; otherwise it calls
  `callback(new AudioUploadError('audio must be an MP3 or WebM file'))`.
- `limits` is `{ fileSize: MAX_AUDIO_BYTES, files: 1 }`.
- `AudioUploadError` carries `statusCode = 400` and is mapped by the central
  error handler.

**`server/src/controllers/submissionController.js`** (extend)

```js
const { PUBLIC_AUDIO_PATH } = require('../config/audioUpload');

const AUDIO_FILE_REQUIRED = 'audio file is required';

/**
 * POST /api/submissions/upload-audio
 *
 * Persists one already-validated audio file and returns its public URL.
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @returns {void}
 */
function uploadAudio(request, response) {}
```

Behaviour:

```js
function uploadAudio(request, response) {
  if (!request.file) {
    return response
      .status(400)
      .json({ error: VALIDATION_FAILED, details: [AUDIO_FILE_REQUIRED] });
  }

  return response
    .status(201)
    .json({ mediaUrl: `${PUBLIC_AUDIO_PATH}/${request.file.filename}` });
}
```

**`server/src/routes/submissionRoutes.js`** (extend)

```js
const { audioUploadSingle } = require('../config/audioUpload');
const { createSubmission, uploadAudio } = require('../controllers/submissionController');

// The literal path stays ahead of any future "/:id" route.
router.post('/upload-audio', verifyToken, authorizeRoles('student'), audioUploadSingle, uploadAudio);
router.post('/', verifyToken, authorizeRoles('student'), createSubmission);
```

**`server/src/app.js`** (extend)

```js
const { AUDIO_UPLOAD_DIR, PUBLIC_AUDIO_PATH } = require('./config/audioUpload');

app.use(
  PUBLIC_AUDIO_PATH,
  express.static(AUDIO_UPLOAD_DIR, {
    index: false,
    dotfiles: 'deny',
    immutable: true,
    maxAge: '1h',
    setHeaders(response) {
      response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  })
);
```

**`server/src/middleware/errorHandler.js`** (extend, before the JSON handlers)

```js
if (normalized.name === 'MulterError') {
  if (normalized.code === 'LIMIT_FILE_SIZE') {
    return sendError(response, 413, 'Audio file must not exceed 10MB');
  }

  if (normalized.code === 'LIMIT_FILE_COUNT') {
    return sendError(response, 400, 'Validation failed', [
      'audio must be uploaded one file at a time',
    ]);
  }

  if (normalized.code === 'LIMIT_UNEXPECTED_FILE') {
    return sendError(response, 400, 'Validation failed', [
      `unexpected file field "${normalized.field}"`,
    ]);
  }

  return sendError(response, 400, 'Validation failed', [normalized.message]);
}

if (normalized.name === 'AudioUploadError') {
  return sendError(response, 400, 'Validation failed', [normalized.message]);
}
```

**`server/package.json`** - add `multer` to `dependencies`.
**`server/.env.example`** - document `AUDIO_UPLOAD_DIR`.

### 4.3 Contract - `POST /api/submissions/upload-audio`

- Auth: `Authorization: Bearer <student JWT>`.
- Content type: `multipart/form-data`.
- Field: `audio`, exactly one file.
- Accepted base MIME: `audio/mpeg`, `audio/mp3` (alias), `audio/webm`.
  Parameters are ignored, so `audio/webm;codecs=opus` is accepted.
- Maximum file size: `10,485,760` bytes (inclusive).
- Filename: `<uuid v4>.<mp3|webm>`, generated server-side.

Success `201`:

```json
{ "mediaUrl": "/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm" }
```

Failures:

| Status | Body | When |
| --- | --- | --- |
| `400` | `{ "error": "Validation failed", "details": ["audio file is required"] }` | no `audio` part |
| `400` | `{ "error": "Validation failed", "details": ["audio must be an MP3 or WebM file"] }` | unsupported MIME |
| `400` | `{ "error": "Validation failed", "details": ["unexpected file field \"file\""] }` | wrong field name |
| `400` | `{ "error": "Validation failed", "details": ["audio must be uploaded one file at a time"] }` | two files |
| `401` | `{ "error": "Authentication required" }` + `WWW-Authenticate: Bearer` | missing token |
| `401` | `{ "error": "Invalid or expired token" }` + `WWW-Authenticate: Bearer` | bad/expired token |
| `403` | `{ "error": "Forbidden" }` | lecturer or admin |
| `413` | `{ "error": "Audio file must not exceed 10MB" }` | file > 10,485,760 bytes |
| `500` | `{ "error": "Internal Server Error" }` | unexpected disk failure via the central handler |

Response rules:

- Exactly one key, `mediaUrl`, and it always starts with `/uploads/audio/`.
- The stored basename matches `^[0-9a-f-]{36}\.(mp3|webm)$`.
- No `originalname`, absolute path, `size`, or `mimetype` key is returned.

Static read `GET /uploads/audio/<uuid>.<ext>`:

- `200` with the stored bytes, `Content-Type: audio/mpeg` or `audio/webm`,
  `Accept-Ranges: bytes`, and `Cross-Origin-Resource-Policy: cross-origin`.
- `404` from the normal not-found handler for an unknown name.
- No directory listing (`index: false`), dotfiles denied.

### 4.4 Error mapping and cleanup

Multer writes the file before a trailing limit error can occur, so the error
handler must not assume a clean directory. Multer's own abort path removes files
it wrote when an error is raised; the route never deletes a file after a
successful `201`. The tests assert the directory is empty after every rejected
request, which is the observable guarantee the controller relies on.

## 5. Implementation Plan

TDD order; each numbered step must fail before its implementation:

1. `tests/audio-upload-config.test.js` - constants, MIME normalization and
   parameters, extension mapping, alias, UUID filename, env-resolved directory.
   Run and observe red (module missing).
2. Create `server/src/config/audioUpload.js`, then install `multer`.
3. `tests/audio-upload-routes.test.js` - `401`, lecturer/admin `403`, missing
   file `400`, unsupported MIME `400`, wrong field `400`, two files `400`,
   oversize `413`, exact-10 MB boundary `201`, WebM with parameters `201`,
   unsafe original names ignored, static `GET` content type/CORP/bytes, no
   persisted file after rejection. Run red.
4. Add `uploadAudio`, the route, the static mount, and the error mapping.
5. Re-run the focused suites until green.
6. Full gates: `node --test "tests/*.test.js"` with and without
   `MONGODB_TEST_URI`, `npm run test:ui`, `npm run test:jest`, `npm run lint`,
   `npm run format:check`, `npm --prefix client run build`.
7. Verify against local `aptis-go-demo`: upload a small MP3 and a WebM, fetch
   both URLs, check the 10 MB boundary, unsupported MIME, anonymous, and
   lecturer responses.
8. Update the README (status, TOC, API section, layout, tests, environment,
   roadmap, design-log table), append `## 8. Implementation Results`, commit on
   `feature/AG-404`, merge into `develop`, and push.

## 6. Examples

### Accepted upload

✅

```bash
curl -X POST http://localhost:5000/api/submissions/upload-audio \
  -H "Authorization: Bearer <student-token>" \
  -F "audio=@answer.webm;type=audio/webm"
```

```json
{ "mediaUrl": "/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm" }
```

Reason: the base MIME is allowlisted, the file is under 10 MB, exactly one
`audio` part arrived, and the stored name is server-generated.

### MediaRecorder MIME parameters

✅ `audio/webm;codecs=opus` -> stored as `<uuid>.webm`

Reason: parameters describe the codec, not a different container; normalizing
them prevents a valid browser recording from being rejected.

❌ Rejecting `audio/webm;codecs=opus` because it is not literally `audio/webm`

Reason: the most common browser recording MIME would fail even though it is a
WebM file.

### Size boundary

✅ A 10,485,760-byte file -> `201` with `mediaUrl`

Reason: the cap is inclusive, matching "max 10MB".

❌ A 10,485,761-byte file -> `201`

Reason: the server would accept more than the documented limit and TC06 would
only hold for clients that implement the check.

✅ A 10,485,761-byte file -> `413 { "error": "Audio file must not exceed 10MB" }`

Reason: the server enforces the same cap and message the client shows.

### MIME

✅ `audio/mpeg` -> `<uuid>.mp3`; `audio/mp3` -> `<uuid>.mp3`; `audio/webm` ->
`<uuid>.webm`

Reason: all three map to an allowlisted container extension.

❌ `text/html` or `application/pdf` -> `201`

Reason: unsupported content would be stored and later served; `nosniff` reduces
execution risk but does not make the upload valid.

### Filenames

✅ `originalname: "../../etc/passwd.mp3"` -> stored as
`/uploads/audio/<uuid>.mp3`

Reason: the original name never reaches the path or the response.

❌ Storing `../../etc/passwd.mp3` or `C:\Windows\evil.mp3`

Reason: path traversal and absolute paths escape the upload directory or break
on Windows.

### Field and count

✅ One `audio` part -> processed.

❌ `file=@answer.mp3` -> `400 unexpected file field "file"`

Reason: the contract names one field; a typo should be reported, not silently
stored.

❌ `audio=@a.mp3` and `audio=@b.mp3` -> `400 audio must be uploaded one file at
a time`

Reason: one response carries one `mediaUrl`; two files would make it ambiguous
which one was accepted.

### Roles and anonymous

✅ Student token -> `201`; lecturer/admin -> `403`; no token -> `401`.

Reason: uploads are an authoring action for a student attempt.

## 7. Trade-offs

- **Disk storage, not memory.** Disk matches the SAD's local-file strategy and
  keeps a 10 MB body out of the Node heap. It adds a directory and a public
  mount, which are both gitignored and scoped.
- **Server-generated UUID names.** The client loses a human-readable filename,
  but traversal, collisions, and PII are impossible by construction.
- **Allowlist plus explicit `audio/mp3` alias.** Being stricter would reject
  real MP3 uploads that send the non-standard label; being looser would accept
  arbitrary content.
- **No magic-byte sniffing.** The MIME header is still client-controlled.
  Serving a fixed extension-derived content type with `nosniff` and no inline
  HTML/JS rendering makes a spoofed payload inert; sniffing would add a second
  read and cleanup path for marginal demo value. Revisit if uploads become
  publicly linkable or processed by another service.
- **Public capability URLs.** Unauthenticated reads are simpler than inventing
  an ownership check before a submission exists, and the 128-bit UUID is
  unguessable. Anyone with the URL can play the file, which is acceptable for
  the demo and for a lecturer reviewing a shared attempt.
- **`413` for oversize.** It is more precise than `400`, and the body keeps the
  TC06 wording so the client can display it directly.
- **No orphan cleanup.** Files from abandoned attempts remain. Automatic
  deletion would race with a retried submission; a reference link plus a
  scheduled sweep is a later ticket.
- **No client recorder in this ticket.** The SPA keeps its placeholder; the
  endpoint is ready for the FR05 UI ticket and for Postman/API checks now.
- **No database write.** The endpoint cannot fail on a missing test or user
  record; it is purely a storage contract.

## 8. Implementation Results

Implemented on `feature/AG-404` as designed. No schema, migration, or client change was required.

### Delivered

- `server/src/config/audioUpload.js` - `MAX_AUDIO_BYTES`, `AUDIO_MIME_EXTENSIONS`,
  `AudioUploadError`, `resolveUploadDir`, `normalizeMimeType`,
  `extensionForMimeType`, `buildAudioFilename`, `createAudioUpload`, and
  `audioUploadSingle`.
- `server/src/controllers/submissionController.js` - `uploadAudio` and
  `AUDIO_FILE_REQUIRED`.
- `server/src/routes/submissionRoutes.js` - `POST /upload-audio` registered ahead
  of `/` and any future `/:id`.
- `server/src/app.js` - `express.static` mount at `/uploads/audio`.
- `server/src/middleware/errorHandler.js` - multer and `AudioUploadError`
  mappings.
- `server/package.json` / `server/package-lock.json` - `multer@^2.5.0`.
- `server/.env.example` - `AUDIO_UPLOAD_DIR`.
- `tests/audio-upload-config.test.js` - 8 cases.
- `tests/audio-upload-routes.test.js` - 11 cases.
- `tests/error-handler.test.js` - 3 multer/audio mapping cases.
- `design-log/#0031-audio-upload-endpoint.md` and README updates.

### Deviations from the plan

1. **The WebM response content type is pinned explicitly.** `send` maps `.webm`
   to `video/webm`, while these files are audio-only. The static mount's
   `setHeaders` now writes `audio/webm` for `.webm` and `audio/mpeg` for `.mp3`,
   so the response does not depend on the MIME database.
2. **MIME rejection uses `AudioUploadError`, not a synthetic `MulterError`.**
   `fileFilter` reports the domain failure, and the central handler maps it to
   `400 Validation failed`; multer's own `LIMIT_*` codes stay reserved for its
   real limits.
3. **The upload directory is resolved once for the default middleware.**
   `audioUploadSingle` captures `AUDIO_UPLOAD_DIR` at module load, so tests set
   `AUDIO_UPLOAD_DIR` before requiring `app`. `createAudioUpload({ uploadDir })`
   remains available for explicit instances.
4. **`audio/mp3` is an explicit alias of `audio/mpeg`.** It maps to `.mp3` and
   is never echoed; responses only expose the generated URL.
5. **The pre-existing placement integration test was made deterministic.**
   Concurrent integration files create published diagnostics, so the test now
   creates its paper with a far-future `createdAt`. Its assertions were not
   weakened or removed; only the race was removed. This was surfaced by the
   larger suite, not caused by the upload code.
6. **No integration test file was added.** The route suite exercises the real
   Express app, real multipart parsing, real disk writes, and the real static
   mount against a temporary directory, so a database round-trip would not add
   upload coverage.

### Verification

| Gate | Result |
| --- | --- |
| `node --test "tests/*.test.js"` (no DB) | 319 passed, 17 skipped, 336 total |
| `node --test "tests/*.test.js"` with `MONGODB_TEST_URI` | 336/336 passed |
| `npm run test:ui` | 205/205 passed (16 files) |
| `npm run test:jest` | 7/7 passed |
| `npm run lint` | clean (root, client, server) |
| `npm run format:check` | clean after `npm run format` |
| `npm --prefix client run build` | built, 422.90 kB JS / 128.49 kB gzip |

TDD sequence observed:

1. Config test failed with a missing module, then passed 8/8 after adding
   `audioUpload.js` and installing `multer`.
2. Route test failed with a missing module/route, then passed 11/11.
3. The first green run exposed a test bug (the unsafe-name loop expected one
   file after three uploads) and a real contract gap (`.webm` served as
   `video/webm`); both were fixed, then the suite passed.

Live verification against `aptis-go-demo` (temporary server on `:5057` with a
temporary `AUDIO_UPLOAD_DIR`):

- Synthetic MP3 (`ID3` header plus bytes) -> `201`, URL
  `/uploads/audio/<uuid>.mp3`; `GET` returned `200`, `audio/mpeg`,
  `Cross-Origin-Resource-Policy: cross-origin`, `X-Content-Type-Options:
  nosniff`, and the exact bytes.
- WebM with `audio/webm;codecs=opus` -> `201` and served as `audio/webm`.
- Exactly `10,485,760` bytes -> `201`; `10,485,761` bytes -> `413 Audio file
  must not exceed 10MB` with no partial file.
- `text/html` -> `400 audio must be an MP3 or WebM file`.
- Wrong field `file` -> `400 unexpected file field "file"`.
- No file -> `400 audio file is required`.
- Anonymous -> `401`; lecturer -> `403`.
- Uploaded an MP3, then submitted it with an essay answer against the demo mock
  `6b18c0034ec3d013d176d5dc` -> `201`, `status: pending_review`,
  `manualScore: null`, `totalScore: null`, `answeredCount: 2` (TC07 server
  side).
- Deleted the verification `Submission`; the demo student returned to 0
  submissions and `currentLevel: UNTESTED`. The temporary upload directory was
  removed.

### Remaining

- The SPA still shows `AudioNotice`; `MediaRecorder`, the client-side 10 MB
  pre-check, and upload progress are the separate FR05 UI ticket.
- Orphaned uploads from abandoned attempts are not swept.
- MIME is header-based, not magic-byte sniffed; the fixed extension-derived
  content type plus `nosniff` keeps a spoofed payload inert.
- The public mount is an unauthenticated capability URL; link it to a
  submission/ownership check when the review flow needs one.
