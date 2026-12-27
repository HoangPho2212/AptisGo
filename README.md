# APTIS GO

Goal-oriented Aptis ESOL preparation platform for university students working
toward the **CEFR B1/B2** certification required for trimester entry or
graduation.

APTIS GO combines instant auto-marking for receptive skills with lecturer rubric
review for productive skills, then resolves a CEFR profile using the official
Aptis 0–200 scale and the Core module as a borderline modifier.

> **Status: Sprint 5 - placement instant Gemini short-email Writing score (no Speaking in placement); AG-507 `verify:ai` complete.**
> The repository now contains two decoupled applications: `client/` (React 19 +
> Vite 8 + TailwindCSS 4) and `server/` (Node.js + Express 5), gated by ESLint 10
> and Prettier 3. The API connects to MongoDB Atlas through a pooled Mongoose
> connection, ships the `User` model, embeds `Question` sub-documents inside the
> `Test` schema for data locality, and adds one-goal-per-student `Goal` records
> plus `StudyPlan` documents with embedded `dailyTasks`. The new
> `GET /api/tests/placement` endpoint serves the newest published diagnostic to
> students in one indexed MongoDB read, with hidden assessment answers and a
> <500 ms integration check. `GET /api/tests` lists published papers as
> answer-free summaries, newest first, filtered by `type` with `placement` as an
> explicit alias of `diagnostic`. `GET /api/tests/:id` serves any published test by
> id through the same answer-free question projection. The new
> `POST /api/submissions` endpoint marks Core, Reading, and Listening
> deterministically against the stored answer keys, stores the per-question
> `details` and per-skill 0-50 scores, and routes Writing/Speaking attempts to
> `pending_review`. A seeded profile now holds that endpoint at p95 9.9 ms
> sequentially and p95 34.9 ms with five concurrent writers on the local
> harness, well inside the 500 ms NFR01 bound. The diagnostic evaluator validates 0-50 skill
> scores, reuses the JayContract CEFR profile, and persists the resulting
> `User.currentLevel`. A submission for a `diagnostic` test now also runs a
> partial placement evaluation over the receptive skills the paper can mark,
> returns a provisional CEFR profile, and writes the baseline to
> `User.currentLevel`; Writing and Speaking are reported as unassessed instead of
> being scored as zero. The new `POST /api/goals` endpoint rejects past
> deadlines, calculates remaining days, upserts the student goal, and
> regenerates one `StudyPlan` per day with a rotating skill-part task template,
> and `PATCH /api/study-plans/tasks/:id` sets an embedded task's completion flag
> and returns recalculated plan and roadmap progress. `GET /api/study-plans/today`
> resolves the current UTC day of that roadmap and returns the day's tasks with
> derived day and roadmap progress. The student SPA now serves `/placement` (a
> question-by-question diagnostic runner), `/goals` (B1/B2 target, deadline
> picker, and cadence preview), `/dashboard` (today's checklist and progress
> bars), and `/tests/:id` (a timed mock exam runner with a question palette, a
> listening player capped at two plays per track, a debounced autosave buffer
> with a confirmed submission step, a countdown, automatic submission at zero,
> and the server's marked summary), driven by explicit `PlacementViewState`,
> `GoalViewState`, `DashboardViewState`, and `ExamViewState` objects. Finishing the
> placement runner now posts the captured answers to `POST /api/submissions`,
> shows the returned provisional CEFR level with the assessed and unassessed
> skills, and updates the signed-in user's baseline without a re-login. `npm run
seed:demo` now builds a reproducible demo database from source: three role
> accounts, a six-item placement diagnostic, an eight-item B2 mock that exercises
> every question renderer, and a four-item objective practice paper, upserted
> with stable question ids so re-seeding never duplicates a paper. The new `Submission` model
> stores one document
> per attempt: a `details` array of per-question evaluations, `autoScore`,
> `manualScore`, and `totalScore`, plus an
> `in_progress | pending_review | completed` status. Subjective scores stay
> `null` until lecturer review, and `totalScore` stays `null` until every score
> exists. Core is reported separately because the official 200-point aggregate
> covers only Reading, Listening, Writing, and Speaking.
> The API issues stateless HS256 JWTs from
> `POST /api/auth/register` and `POST /api/auth/login`, exposes `verifyToken` plus
> role guards, sanitizes MongoDB operator keys, and centralizes error responses.
> The public authentication portal now serves `/login` and `/register` with
> role-aware sign-in, any-email validation with an optional `@fpt.edu.vn`
> suggestion, and a mandatory GDPR consent gate. A React `AuthContext` restores
> the tab session, Axios attaches the JWT to API requests, and role-specific
> `/student`, `/lecturer`, and `/admin` workspaces are protected by
> `ProtectedRoute`. Jest controller tests and a runnable Postman collection now
> cover TC01–TC03. `questions.correctAnswer` and
> `questions.dropdownSets.correctAnswer` use `select: false`, so default reads
> omit assessment answers. Submission routes and the marking pipeline now exist.
> `POST /api/submissions/upload-audio` stores one MP3/WebM recording (10 MB cap)
> on local disk and returns the `/uploads/audio/...` URL that the submission
> Contract accepts. The exam runner now records `audio_record` answers with
> `MediaRecorder`, blocks oversize captures with the TC06 message before the
> request, uploads immediately, keeps the returned URL in `ExamViewState`, and
> sends it as `mediaUrl` beside `submittedAnswer: null`.
> `GET /api/submissions/lecturer/pending` now lists `pending_review` attempts
> oldest first with the student, test, prompts, essay text, and audio URLs, and
> `PATCH /api/submissions/:id/grade` validates per-question lecturer marks and
> feedback, folds them into writing/speaking module scores, computes
> `manualScore` and `totalScore`, completes the submission, and updates the CEFR
> baseline for a fully assessed diagnostic. The `/lecturer` workspace now renders
> the pending queue, essay/short-field/audio readers, client-validated rubric
> inputs, and publish confirmation against those endpoints. The new
> `GET /api/submissions/student/history` endpoint returns the signed-in student's
> attempts newest first with per-skill scores, prompt context, and lecturer
> feedback, and `/history` renders skill trends (latest/best/0-50 charts), attempt
> score cards, and published qualitative feedback. Admin-only authoring now
> creates and edits tests with nested question arrays: `POST /api/tests`,
> `PUT /api/tests/:id` (full replacement with optional question-id preservation),
> and `GET /api/tests/admin/:id` (drafts and answer keys for editing) validate
> all seven question types, apply defaults, reject missing prompts/answer keys,
> and serialize answer keys only on the admin routes. The new env-driven AI
> provider runtime (`server/src/services/aiProvider.js`) calls any
> OpenAI-compatible chat endpoint with a 20-second timeout and one retry on
> 429/5xx, and `GET /api/ai/health` performs a minimal real call and reports
> `{ enabled, model, reachable }` without exposing secrets. Embedded questions
> now store an admin-authored fallback `explanation` plus AI provenance
> (`aiGenerated`, `model`, `promptVersion`), and the new `AiTutorTurn` collection
> records every `{ student, question, role, content, model, latencyMs, blocked,
createdAt }` tutor turn with transcript indexes. The new student-only
> `POST /api/ai/tutor/chat` endpoint sends public question context to the model,
> loads the answer key only after generation to block leaked replies (one strict
> retry, then explanation fallback), and persists every request turn plus the
> final assistant reply. The exam screen now has an `Ask AI tutor` button on each
> question that opens an accessible chat drawer, sends real multi-turn
> conversations, and renders AI, fallback, pending, and error states. The new
> admin-only `POST /api/ai/questions` endpoint builds a type-specific prompt
> with the exact JSON shape and Aptis constraints, validates every generated
> candidate through `JayContract.validateQuestionSubDoc` plus answer-key
> integrity checks, drops invalid items with one replacement retry, and returns
> `{ questions, dropped }` without saving anything. The new admin test-bank
> screen at `/admin` connects that generator to an editable preview and a
> `Save as draft` action through `POST /api/tests` with `isPublished: false`;
> generated MCQs convert their option index to the authoring option-text answer
> and saved drafts stay unpublished until an admin publishes them. The new root
> `npm run verify:ai` QA command exercises the live provider with 5 tutor
> conversations (including 2 adversarial `just tell me the answer` prompts) and
> 6 generated questions, prints leak rate, valid rate, and p95 latency, writes a
> dated `reports/ai-verification-<date>.md` report, and exits non-zero on any
> leak, invalid item, or provider error. The `/placement` diagnostic runner now
> collects Reading, Listening, Core, and a short Writing email (no Speaking) and
> asks Gemini for an instant provisional 0-50 Writing score using a compact
> token-capped JSON prompt; successful grading completes the placement with a
> three-skill provisional CEFR (Reading/Listening/Writing, Speaking unassessed),
> while provider failures fall back safely to lecturer review.

---

## Table of Contents

- [How it works](#how-it-works)
- [Official Aptis alignment](#official-aptis-alignment)
- [User roles](#user-roles)
- [Authentication API](#authentication-api)
- [Placement API](#placement-api)
- [Test list API](#test-list-api)
- [Test detail API](#test-detail-api)
- [Test authoring API](#test-authoring-api)
- [Submission API](#submission-api)
- [Audio upload API](#audio-upload-api)
- [Lecturer queue and grade API](#lecturer-queue-and-grade-api)
- [Student history API](#student-history-api)
- [AI provider runtime](#ai-provider-runtime)
- [Question hints and AI tutor transcript schema](#question-hints-and-ai-tutor-transcript-schema)
- [Socratic tutor chat API](#socratic-tutor-chat-api)
- [AI question generator API](#ai-question-generator-api)
- [AI verification command (verify:ai)](#ai-verification-command-verifyai)
- [Diagnostic evaluation](#diagnostic-evaluation)
- [Goal API](#goal-api)
- [Study plan API](#study-plan-api)
- [Student screens](#student-screens)
- [Tutor chat on the exam screen](#tutor-chat-on-the-exam-screen)
- [Results and skill history screen](#results-and-skill-history-screen)
- [Lecturer review workspace](#lecturer-review-workspace)
- [Admin test bank: generate, preview, and save draft](#admin-test-bank-generate-preview-and-save-draft)
- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Testing](#testing)
- [Branching model](#branching-model)
- [Documentation](#documentation)
- [Engineering rules](#engineering-rules)
- [Roadmap](#roadmap)

---

## How it works

```mermaid
flowchart LR
    subgraph Client["React SPA"]
        S[Student] --> T[Placement / Mock / Practice]
        L[Lecturer] --> W[Review Workspace]
        A[Admin] --> Q[Question Bank Editor]
    end

    T --> API[Express REST API]
    W --> API
    Q --> API

    API --> AUTO["Auto-mark: Core, Reading, Listening<br/>(< 500 ms)"]
    API --> QUEUE["Review queue: Writing, Speaking<br/>(score = null, pending_review)"]
    AUTO --> SCORE[Score aggregation]
    QUEUE --> SCORE
    SCORE --> CEFR[CEFR profile 0-200 + Core modifier]
    SCORE --> DB[(MongoDB / Mongoose)]
```

- **Auto-marked:** Core (Grammar & Vocabulary), Reading, Listening.
- **Lecturer-marked:** Writing and Speaking; submissions start as
  `pending_review` and only receive a score after rubric evaluation.
- **Aggregation:** a final total is computed only when every skill has a
  non-null score.

## Official Aptis alignment

| Module    | Content                                          | Duration          | Scaled score               |
| --------- | ------------------------------------------------ | ----------------- | -------------------------- |
| Core      | Grammar 25 Qs + Vocabulary 25 Qs                 | 25 min            | 0–50 (borderline modifier) |
| Reading   | 4 parts                                          | 35 min            | 0–50                       |
| Listening | 4 parts                                          | 40 min            | 0–50                       |
| Writing   | 4 parts (form → noticeboard → chat → dual email) | 50 min            | 0–50                       |
| Speaking  | 4 parts (~12 min)                                | per-prompt timers | 0–50                       |

- The four skills total **0–200**. The Core score is **not** part of that total.
- **CEFR Borderline Modifier:** a Core score of **≥ 35/50** raises a skill
  sitting on a CEFR boundary (for example 36/50 at B1/B2) to the higher band.
- Question mechanics are typed: `mcq_single`, `dropdown_match`, `dropdown_cloze`,
  `sentence_order`, `short_fields`, `essay_text`, `audio_record`.
- Speaking timing is fixed per prompt (30 s / 45 s / 120 s; Part 4 adds 60 s
  preparation with the microphone disabled). Pause and backward navigation are
  not permitted.

## User roles

| Role         | Capabilities                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| **Student**  | Diagnostic placement, certificate goal and deadline, daily study plan, mock exams, audio/text submissions, qualitative feedback |
| **Lecturer** | Pending review queue, audio streaming, essay review, rubric scoring, published feedback                                         |
| **Admin**    | User management, system analytics, question bank authoring with embedded question sub-documents                                 |

## Authentication API

| Method | Path                 | Access | Success                          |
| ------ | -------------------- | ------ | -------------------------------- |
| `POST` | `/api/auth/register` | Public | `201 { token, tokenType, user }` |
| `POST` | `/api/auth/login`    | Public | `200 { token, tokenType, user }` |

```bash
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Amina Yusuf","email":"amina@university.edu","password":"Placement2026!"}'

curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"amina@university.edu","password":"Placement2026!"}'
```

Registration always creates `role: "student"` and `currentLevel: "UNTESTED"`;
`role` and `currentLevel` in the body are ignored. Passwords are hashed with
bcrypt cost 12 and never returned. Tokens are HS256, expire after `1h`
(`JWT_EXPIRES_IN`), and carry `sub`, `role`, `iss: aptis-go-api`,
`aud: aptis-go-client`. Future protected endpoints expect:

```http
Authorization: Bearer <token>
```

Failure Contracts: `400 Validation failed` with `details[]`, `409 Email is
already registered`, and `401 Invalid email or password` for both unknown email
and wrong password.

### Protecting routes

```javascript
const router = require('express').Router();
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

router.get('/profile', verifyToken, (request, response) => {
  response.json({ user: request.user });
});

router.get('/admin', verifyToken, authorizeRoles('admin'), handler);
```

`verifyToken` accepts `Authorization: Bearer <token>`, verifies signature,
issuer, audience, expiry, and claims, then attaches
`request.user = { id, role }`. It returns `401` for a missing, malformed,
invalid, or expired token.

`authorizeRoles(...)` must be mounted **after** `verifyToken`. It returns `403
Forbidden` when the token is valid but the role is not allowed, and `401` when
no identity has been attached. Role names are validated at wiring time, so a
typo crashes on startup instead of silently blocking every request.

✅ `verifyToken, authorizeRoles('lecturer', 'admin')`

❌ `authorizeRoles('admin'), verifyToken`

### Client session and route guards

`AuthProvider` owns the in-memory session and restores it from `sessionStorage`
under `aptis-go.auth`. The Axios request interceptor reads the token through
`getAccessToken()` and sends `Authorization: Bearer <token>` on every request.
A `401` response clears the stored session, emits
`aptis-go:auth-unauthorized`, and the provider resets its state so the guard
returns the user to `/login`.

| Client route    | Guard                                        |
| --------------- | -------------------------------------------- |
| `/`             | `RoleHomeRedirect` → role workspace or login |
| `/login`        | Public; authenticated users go to `/`        |
| `/register`     | Public; authenticated users go to `/`        |
| `/student`      | `ProtectedRoute allowedRoles={['student']}`  |
| `/placement`    | `ProtectedRoute allowedRoles={['student']}`  |
| `/goals`        | `ProtectedRoute allowedRoles={['student']}`  |
| `/dashboard`    | `ProtectedRoute allowedRoles={['student']}`  |
| `/tests/:id`    | `ProtectedRoute allowedRoles={['student']}`  |
| `/history`      | `ProtectedRoute allowedRoles={['student']}`  |
| `/lecturer`     | `ProtectedRoute allowedRoles={['lecturer']}` |
| `/admin`        | `ProtectedRoute allowedRoles={['admin']}`    |
| `/unauthorized` | Explains a role mismatch without logging out |
| `*`             | Redirects to `/login`                        |

A role mismatch is rejected before the session is saved. Client guards are a
navigation aid only; the Express API remains the authorization boundary, so
protected server routes still need `verifyToken` and `authorizeRoles`.

✅ Student token opens `/student`; `/lecturer` redirects to `/unauthorized`.

❌ Hiding `/admin` in React without `authorizeRoles('admin')` on the API route.

## Placement API

| Method | Path                   | Access      | Success                             |
| ------ | ---------------------- | ----------- | ----------------------------------- |
| `GET`  | `/api/tests/placement` | Student JWT | `200` placement test with questions |

The endpoint returns the newest published diagnostic (`type: "diagnostic"`,
`isPublished: true`) and all embedded questions. It uses one
`Test.findOne(...).sort(...).lean()` read and the compound
`{ type: 1, isPublished: 1, createdAt: -1 }` index. Lecturers and admins receive
`403`; missing or invalid tokens receive `401`.

```bash
curl http://localhost:5000/api/tests/placement \
  -H "Authorization: Bearer <student-token>"
```

```json
{
  "id": "665f...",
  "title": "Placement Diagnostic",
  "description": "Baseline CEFR placement",
  "targetCefr": "B2",
  "skillModules": ["core", "reading"],
  "durationMinutes": 25,
  "questionCount": 2,
  "questions": [
    {
      "id": "665f...",
      "skill": "core",
      "part": 1,
      "questionType": "mcq_single",
      "prompt": "Choose the correct option.",
      "options": ["am", "is", "are"]
    }
  ]
}
```

`questions[].correctAnswer` and
`questions[].dropdownSets[].correctAnswer` are never returned. The response maps
`_id` to `id` and omits `__v` and timestamps. If no diagnostic is published:
`404 { "error": "Placement test not found" }`.

The integration suite seeds 50 questions, asserts exactly one `findOne` call,
and requires the request to finish under 500 ms on local MongoDB (NFR01).

## Test list API

| Method | Path         | Access      | Success                           |
| ------ | ------------ | ----------- | --------------------------------- |
| `GET`  | `/api/tests` | Student JWT | `200` published test summary list |

Lists every published test newest first (`createdAt` desc, then `_id` desc) as a
summary, without the embedded questions. `type` is optional and accepts the
canonical values `diagnostic`, `mock`, and `practice`; the ADS word `placement`
is accepted as an explicit alias of `diagnostic`. Responses always use the
canonical value. Lecturers and admins receive `403`; missing or invalid tokens
receive `401`.

```bash
curl "http://localhost:5000/api/tests?type=mock" \
  -H "Authorization: Bearer <student-token>"
```

```json
{
  "tests": [
    {
      "id": "6b18c0034ec3d013d176d5dc",
      "title": "Mock Exam B2 (demo)",
      "description": "Eight items covering every question renderer.",
      "type": "mock",
      "targetCefr": "B2",
      "skillModules": ["core", "reading", "listening", "writing", "speaking"],
      "durationMinutes": 40,
      "questionCount": 8
    }
  ],
  "count": 1
}
```

The query loads only `questions._id` so `questionCount` is exact without
transferring prompts or answer keys. `questions`, `correctAnswer`,
`dropdownSets`, `isPublished`, `__v`, and timestamps are never returned.
`count` always equals `tests.length`. An empty match, including an empty
catalogue, is `200 { "tests": [], "count": 0 }`; it is not a `404`.

An unknown, empty, or mixed-case `type` is rejected before the database call:

```json
{
  "error": "Validation failed",
  "details": [
    "type must be one of: diagnostic, mock, practice (placement is an alias for diagnostic)"
  ]
}
```

A repeated parameter (`?type=mock&type=practice`) answers `400` with
`details: ["type must be a single value"]`. The integration suite seeds
published and unpublished papers across all three types, asserts one `Test.find`
call, checks newest-first order, deep-scans the body for answer keys, and
requires the request to finish under 500 ms (NFR01).

## Test detail API

| Method | Path             | Access      | Success                                 |
| ------ | ---------------- | ----------- | --------------------------------------- |
| `GET`  | `/api/tests/:id` | Student JWT | `200` one published test with questions |

Serves any published test by its 24-hex id. The lookup is a single `_id` read
filtered by `isPublished: true`, and the response is rebuilt from an allowlist,
so `correctAnswer` is absent at the question level and inside `dropdownSets`.
Lecturers and admins receive `403`; a malformed id receives
`400 { "error": "Invalid identifier" }` before any database call.

```bash
curl http://localhost:5000/api/tests/<test-id> \
  -H "Authorization: Bearer <student-token>"
```

```json
{
  "id": "665f...",
  "title": "Mock Exam 1",
  "description": "Full-length mock",
  "type": "mock",
  "targetCefr": "B2",
  "skillModules": ["core", "reading"],
  "durationMinutes": 90,
  "questionCount": 1,
  "questions": [
    {
      "id": "665f...",
      "skill": "core",
      "part": 1,
      "questionType": "mcq_single",
      "prompt": "Choose the correct option.",
      "options": ["am", "is", "are"]
    }
  ]
}
```

Unpublished and unknown ids both answer `404 { "error": "Test not found" }`, so
the route never discloses that a test exists but is hidden. `isPublished`,
`__v`, and timestamps are internal and are never returned.

`GET /api/tests` and `GET /api/tests/placement` are registered before
`GET /api/tests/:id`, so neither literal path is parsed as an id.

The integration suite seeds one published and one unpublished test, asserts a
single `Test.findOne` call, deep-scans the body for `correctAnswer`, and
requires the request to finish under 500 ms (NFR01).

## Test authoring API

Admin-only authoring routes (`verifyToken` + `authorizeRoles('admin')`; missing
token `401`, student/lecturer `403 { "error": "Forbidden" }`):

| Method | Path                   | Success | Purpose                                             |
| ------ | ---------------------- | ------- | --------------------------------------------------- |
| `POST` | `/api/tests`           | `201`   | Create a test with an embedded question array       |
| `PUT`  | `/api/tests/:id`       | `200`   | Full replacement of a test and its questions        |
| `GET`  | `/api/tests/admin/:id` | `200`   | Admin read for editing; includes drafts and answers |

`POST`/`PUT` accept the same full body:

```json
{
  "title": "Mock Exam C1 (draft)",
  "description": "C1 mock covering all question types.",
  "type": "mock",
  "targetCefr": "C1",
  "skillModules": ["core", "reading", "listening", "writing", "speaking"],
  "durationMinutes": 90,
  "isPublished": false,
  "questions": [
    {
      "id": "665f0c2f5a1b2c3d4e5f6072",
      "skill": "core",
      "part": 1,
      "questionType": "mcq_single",
      "prompt": "Choose the correct option.",
      "options": ["am", "is", "are"],
      "correctAnswer": "is"
    }
  ]
}
```

Validation runs before any database write and returns
`400 { "error": "Validation failed", "details": [...] }`:

- Top level: `title` non-empty string; `description` optional string/`null`;
  `type` in `diagnostic | mock | practice`; `targetCefr` in `B1 | B2 | C1`
  (default `B2`); `skillModules` unique skills (default `[]`); `durationMinutes`
  positive integer; `isPublished` boolean (default `true`); `questions` array
  (default `[]`; published tests need at least one question).
- Question common: `skill` in the five skills; `part` `1-4`; `questionType` in
  the seven types; `prompt` required non-empty string (missing prompt yields
  `questions[i].prompt is required`, the TC10 negative case);
  `contextPassage`/`mediaUrl` optional strings or `null`; `prepTimeSeconds`
  integer `0-120` (default `0`); `recordTimeSeconds` integer `10-120` (default
  `45`); `minWords`/`maxWords` positive integers or `null`, with `maxWords >
minWords` when both are set; optional unique 24-hex `id` preserved as the
  embedded question `_id`.
- Type rules: `mcq_single` needs at least two unique options and a
  `correctAnswer` equal to one option; `dropdown_match`/`dropdown_cloze` need
  non-empty sets with prompt, at least two unique options, and a correct answer
  from those options; `sentence_order` needs at least two sentences with unique
  positive `order`, non-empty `text`, and boolean `isFixed` (default `false`);
  `short_fields` needs non-empty form fields with unique `fieldId`, `label`,
  integer `minWords >= 1` (default `1`), integer `maxWords >= minWords` (default
  `5`); manual types never store a top-level `correctAnswer`; unknown fields are
  ignored.

`PUT` replaces mutable fields (`$set`) while keeping `_id`/`createdAt` and
refreshing `updatedAt`. Supplied question `id`s keep their embedded `_id`s so
existing submissions/lecturer queues retain prompt joins; new questions get
fresh ids. Omitted optional fields reset to defaults. Invalid id →
`400 Invalid identifier`; unknown id → `404 { "error": "Test not found" }`.

Success responses use the admin authoring representation, which includes
`isPublished`, `questionCount`, generated question/set/sentence/field ids, and
answer keys (`questions[].correctAnswer`, `dropdownSets[].correctAnswer`) and
omits `__v`/unknown fields. `GET /api/tests/admin/:id` returns unpublished drafts
too and opts into `+questions.correctAnswer
+questions.dropdownSets.correctAnswer`; student routes remain answer-free and
published-only. `DELETE /api/tests/:id` and an admin test list remain on the
FR08/ADS backlog; AG-409 covers create/edit plus the admin edit read.

## Submission API

| Method | Path               | Access      | Success                         |
| ------ | ------------------ | ----------- | ------------------------------- |
| `POST` | `/api/submissions` | Student JWT | `201` marked submission summary |

The endpoint grades Core, Reading, and Listening on the server from the stored
answer keys, persists one `Submission`, and never trusts a client-provided
score. Writing and Speaking answers in mock/practice papers are stored but left
ungraded. For a `diagnostic`, Writing `essay_text` answers are sent to the
configured AI provider (Gemini in the demo) with a compact short-email marker
prompt (`max_tokens: 80`, answer truncated to 1,200 characters, strict JSON
`{"score": 0-50}`); a valid score sets `skillScores.writing`, completes the
placement when no other manual question remains, and resolves a provisional CEFR
from Reading/Listening/Writing with only Speaking unassessed, persisted to
`User.currentLevel`. If the provider is disabled, errors, or returns an invalid
score, the submission falls back to `pending_review` with Writing `null` and the
Reading/Listening provisional baseline. Mock and practice submissions return
`cefr: null` and leave the baseline untouched.

```bash
curl -X POST http://localhost:5000/api/submissions \
  -H "Authorization: Bearer <student-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "testId": "665f...71",
    "answers": [
      { "questionId": "665f...72", "submittedAnswer": 1 },
      { "questionId": "665f...73", "submittedAnswer": { "665f...74": 0 } },
      { "questionId": "665f...75", "submittedAnswer": ["665f...76", "665f...77"] },
      { "questionId": "665f...78", "submittedAnswer": "Dear Sir, ..." },
      { "questionId": "665f...79", "submittedAnswer": null, "mediaUrl": "/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm" }
    ]
  }'
```

Answer shapes:

| `questionType`                     | `submittedAnswer`                                            |
| ---------------------------------- | ------------------------------------------------------------ |
| `mcq_single`                       | option index or `null`                                       |
| `dropdown_match`, `dropdown_cloze` | `{ "<dropdownSetId>": optionIndex }` or `null`               |
| `sentence_order`                   | every sentence id, each once, in the chosen order, or `null` |
| `short_fields`                     | `{ "<fieldId>": "text" }` or `null`                          |
| `essay_text`                       | string up to 20,000 characters or `null`                     |
| `audio_record`                     | `null`; the recording path goes in `mediaUrl`                |

```json
{
  "id": "665f...90",
  "test": { "id": "665f...71", "title": "Mock Exam 1", "type": "mock" },
  "status": "pending_review",
  "autoScore": 100,
  "manualScore": null,
  "totalScore": null,
  "skillScores": {
    "core": 25,
    "reading": 25,
    "listening": 50,
    "writing": null,
    "speaking": null
  },
  "cefr": null,
  "currentLevel": null,
  "questionCount": 5,
  "answeredCount": 5,
  "createdAt": "2026-11-22T13:45:00.000Z"
}
```

A diagnostic submission adds the provisional profile and the persisted level:

```json
{
  "test": { "id": "665f...51", "title": "Placement Diagnostic", "type": "diagnostic" },
  "status": "pending_review",
  "autoScore": 150,
  "skillScores": { "core": 50, "reading": 50, "listening": 50, "writing": null, "speaking": null },
  "cefr": {
    "assessedSkills": ["reading", "listening"],
    "unassessedSkills": ["writing", "speaking"],
    "skillScores": { "reading": 50, "listening": 50 },
    "skillCefr": { "reading": "C1", "listening": "C1" },
    "coreScore": 50,
    "borderlineElevated": false,
    "provisional": true,
    "finalCefr": "C1"
  },
  "currentLevel": "C1"
}
```

`cefr` never contains a `scaledTotal`: two of the four official skills are
unassessed, and reporting them as zero would fabricate an A1 baseline. The
partial profile uses the same thresholds and Core borderline modifier as the
full profile, and takes the lowest assessed skill as `finalCefr`.

Marking is deterministic:

- `skillScore = round(earnedMarks / totalMarks × 50)`, with unanswered questions
  still in the denominator.
- `mcq_single` is one mark; each `dropdownSets[]` entry is one mark; a
  `sentence_order` is one all-or-nothing mark.
- `autoScore = core + reading + listening` (0-150).
- `totalScore = reading + listening` for a completed objective-only attempt,
  because Core is a CEFR borderline modifier and is excluded from the official
  0-200 four-skill aggregate. It stays `null` while Writing/Speaking await
  review.
- A test containing Writing or Speaking questions produces
  `status: "pending_review"`, `manualScore: null`, and `totalScore: null`.
- A `diagnostic` test evaluates only the Reading and Listening skills that have
  questions, persists `finalCefr` to `User.currentLevel`, and returns the
  provisional profile. A diagnostic with neither skill is rejected with `422`
  before any submission is written.
- `wordCount` and every score are computed server-side.

Failures:

| Status | Body                                                 | When                                                                                         |
| ------ | ---------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `400`  | `{ "error": "Validation failed", "details": [...] }` | bad body, unknown/duplicate question id, or an answer shape that does not match its question |
| `401`  | `{ "error": "Authentication required" }`             | missing token                                                                                |
| `403`  | `{ "error": "Forbidden" }`                           | lecturer or admin                                                                            |
| `404`  | `{ "error": "Test not found" }`                      | unknown or unpublished test                                                                  |
| `422`  | `{ "error": "Diagnostic has no assessable skill" }`  | diagnostic without Reading or Listening questions                                            |

Each submission is one indexed test read plus one insert. The integration suite
seeds a mixed test, asserts exactly one `Test.findOne` call, checks the stored
details, retakes the same payload for deterministic scores, and requires the
request to finish under 500 ms (NFR01).

## Audio upload API

| Method | Path                                | Access      | Success                      |
| ------ | ----------------------------------- | ----------- | ---------------------------- |
| `POST` | `/api/submissions/upload-audio`     | Student JWT | `201 { "mediaUrl": "/..." }` |
| `GET`  | `/uploads/audio/<uuid>.<mp3\|webm>` | Public      | `200` stored recording bytes |

The upload endpoint is the FR05 prerequisite: the student records a Speaking
answer, uploads it once, and puts the returned `mediaUrl` into the existing
JSON submission. It is stateless and writes nothing to MongoDB.

```bash
curl -X POST http://localhost:5000/api/submissions/upload-audio \
  -H "Authorization: Bearer <student-token>" \
  -F "audio=@answer.webm;type=audio/webm"
```

```json
{ "mediaUrl": "/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm" }
```

Contract:

| Rule               | Value                                                   |
| ------------------ | ------------------------------------------------------- |
| Multipart field    | exactly one `audio` file                                |
| Accepted base MIME | `audio/mpeg`, `audio/mp3` (alias), `audio/webm`         |
| MIME parameters    | ignored, so `audio/webm;codecs=opus` is accepted        |
| Maximum file size  | `10,485,760` bytes (10 MB, inclusive)                   |
| Stored name        | `<uuid v4>.<mp3\|webm>`, generated server-side          |
| Public URL         | `/uploads/audio/<uuid>.<ext>`                           |
| Response body      | exactly `{ "mediaUrl": "/uploads/audio/<uuid>.<ext>" }` |

`originalname` is never used for the path or the response, so
`../../etc/passwd.mp3` and `C:\Windows\evil.mp3` are stored as random
`/uploads/audio/<uuid>.mp3` names. Files live under `AUDIO_UPLOAD_DIR`
(default `server/uploads/audio`, gitignored) and are served by an
`express.static` mount with `index: false`, `dotfiles: deny`, immutable caching,
`X-Content-Type-Options: nosniff`, and a scoped
`Cross-Origin-Resource-Policy: cross-origin` so the Vite origin can play them.

Failures:

| Status | Body                                                                                         | When              |
| ------ | -------------------------------------------------------------------------------------------- | ----------------- |
| `400`  | `{ "error": "Validation failed", "details": ["audio file is required"] }`                    | no `audio` part   |
| `400`  | `{ "error": "Validation failed", "details": ["audio must be an MP3 or WebM file"] }`         | unsupported MIME  |
| `400`  | `{ "error": "Validation failed", "details": ["unexpected file field \"file\""] }`            | wrong field name  |
| `400`  | `{ "error": "Validation failed", "details": ["audio must be uploaded one file at a time"] }` | two files         |
| `401`  | `{ "error": "Authentication required" }`                                                     | missing token     |
| `403`  | `{ "error": "Forbidden" }`                                                                   | lecturer or admin |
| `413`  | `{ "error": "Audio file must not exceed 10MB" }`                                             | file over the cap |

The `413` message matches the STP TC06 client string, so either layer can show
it unchanged. A rejected MIME is blocked before anything is written, and Multer
removes the first file when a later limit aborts the request. The tests assert
both: a rejected request leaves the upload directory empty, and the exact
10,485,760-byte boundary is accepted.

Recordings are public capability URLs: the 128-bit UUID makes them unguessable,
but anyone holding the URL can play the file. That keeps the lecturer player
simple before a submission/ownership link exists. Orphaned files from abandoned
attempts are not swept in this ticket; the exam runner performs the client
capture and upload in AG-405, and the lecturer workspace plays the stored URL in
AG-407.

## Lecturer queue and grade API

| Method  | Path                                | Access                | Success                                    |
| ------- | ----------------------------------- | --------------------- | ------------------------------------------ |
| `GET`   | `/api/submissions/lecturer/pending` | Lecturer or admin JWT | `200 { "submissions": [...], "count": N }` |
| `PATCH` | `/api/submissions/:id/grade`        | Lecturer or admin JWT | `200` updated lecturer submission          |

Students receive `403 { "error": "Forbidden" }` on both routes (STP TC03's
security boundary; the shared guard uses the project-wide message rather than the
STP's literal wording), and missing/invalid tokens receive `401`.

`GET /api/submissions/lecturer/pending` reads `status: 'pending_review'` sorted
oldest first (`{ createdAt: 1, _id: 1 }`, matching the index and #0020 FIFO
rule), populates the student (`name email`) and test (`title type` plus question
ids/prompts), and returns one allowlisted entry per attempt:

```json
{
  "id": "6b20e840c8c53422876d0395",
  "status": "pending_review",
  "student": {
    "id": "6b18c0034ec3d013d176d5c1",
    "name": "Amina Yusuf",
    "email": "student@aptisgo.demo"
  },
  "test": { "id": "6b18c0034ec3d013d176d5dc", "title": "Mock Exam B2 (demo)", "type": "mock" },
  "autoScore": 88,
  "manualScore": null,
  "totalScore": null,
  "skillScores": { "core": 50, "reading": 13, "listening": 25, "writing": null, "speaking": null },
  "questionCount": 8,
  "answeredCount": 8,
  "details": [
    {
      "questionId": "6b18c0034ec3d013d176d5e3",
      "skill": "writing",
      "part": 4,
      "questionType": "essay_text",
      "prompt": "Write an email to a language school asking about evening classes. Include your goals and ask two questions.",
      "submittedAnswer": "Dear language school, ...",
      "mediaUrl": null,
      "wordCount": 12,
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

An empty queue is `200 { "submissions": [], "count": 0 }`. Deleting or
unpopulating a student/test reference leaves the nested name/title/prompt `null`
instead of failing the whole queue. Answer keys, `__v`, and raw Mongo ids are
never serialized.

`PATCH /api/submissions/:id/grade` accepts per-question marks:

```json
{
  "grades": [
    {
      "questionId": "6b18c0034ec3d013d176d5e3",
      "lecturerScore": 38,
      "lecturerFeedback": "Clear structure; add a closing line."
    },
    {
      "questionId": "6b18c0034ec3d013d176d5e4",
      "lecturerScore": 44
    }
  ]
}
```

| Rule               | Value                                                           |
| ------------------ | --------------------------------------------------------------- |
| `grades`           | non-empty array of JSON objects                                 |
| `questionId`       | 24-hex id of a manual detail in that submission, once each      |
| `lecturerScore`    | finite number `0-50`                                            |
| `lecturerFeedback` | optional string, max 2,000 chars, trimmed; blank becomes `null` |

Every manual detail must be graded: a detail whose `skill` is `writing` or
`speaking`, or whose `questionType` is `short_fields`, `essay_text`, or
`audio_record`, matching the auto-marking manual rule. Auto-marked details,
unknown question ids, duplicates, and missing manual details return
`400 Validation failed` with `details[]`. Because marking stores a detail for
every question, a skipped essay or recording must also receive a score (use `0`).

Server-side score derivation:

- `skillScores.writing` = `round(mean(writing detail scores))` when writing
  details exist; `skillScores.speaking` = `round(mean(speaking detail scores))`
  when speaking details exist; absent manual skills stay `null`.
- `manualScore = (writing ?? 0) + (speaking ?? 0)` (0-100).
- `totalScore = reading + listening + (writing ?? 0) + (speaking ?? 0)` (0-200);
  Core is excluded, consistent with auto-marking.
- `status` becomes `completed`; auto-marked scores and details are untouched.
- The write is `findOneAndUpdate({ _id, status: 'pending_review' }, { $set: ... },
{ returnDocument: 'after', runValidators: true })`, so a concurrent or repeated
  grade loses the race and returns `409 Submission is not pending review`.

Failures:

| Status | Body                                                 | When                                                          |
| ------ | ---------------------------------------------------- | ------------------------------------------------------------- |
| `400`  | `{ "error": "Invalid identifier" }`                  | `:id` is not a 24-hex ObjectId                                |
| `400`  | `{ "error": "Validation failed", "details": [...] }` | malformed body or grades that do not match the manual details |
| `401`  | `{ "error": "Authentication required" }`             | missing/invalid token                                         |
| `403`  | `{ "error": "Forbidden" }`                           | student token                                                 |
| `404`  | `{ "error": "Submission not found" }`                | unknown submission id                                         |
| `409`  | `{ "error": "Submission is not pending review" }`    | already completed/in-progress, or another grade won the race  |

A successful response returns the updated lecturer submission (status
`completed`, derived scores, persisted `lecturerScore`/`lecturerFeedback`, and
joined prompts) plus `cefr` and `currentLevel`. Non-diagnostic submissions return
`cefr: null` and `currentLevel: null`. When the submission's test is a
`diagnostic` whose details cover all four CEFR skills (`reading`, `listening`,
`writing`, `speaking`), the response appends the full `cefr` profile and the
persisted `currentLevel`, and `User.currentLevel` is updated via
`evaluateDiagnosticForUser`. A diagnostic missing one of those skills is still
graded but keeps its existing provisional baseline (`cefr: null`,
`currentLevel: null`).

## Student history API

| Method | Path                               | Access      | Success                                                         |
| ------ | ---------------------------------- | ----------- | --------------------------------------------------------------- |
| `GET`  | `/api/submissions/student/history` | Student JWT | `200 { "submissions": [...], "count": N, "currentLevel": ... }` |

The history read is student-only (`verifyToken` + `authorizeRoles('student')`).
Missing/invalid tokens return `401 Authentication required`; lecturer/admin
tokens return `403 { "error": "Forbidden" }`. Ownership is taken exclusively
from the verified token (`request.user.id`); query parameters cannot select
another student. Attempts are sorted newest first (`{ createdAt: -1, _id: -1 }`),
matching the `{ student: 1, createdAt: -1 }` index. An empty history is always
`200 { "submissions": [], "count": 0, "currentLevel": ... }`.

`currentLevel` is read from the authenticated `User` document (`UNTESTED` for a
new account, `null` only if the user record is missing). Each attempt is
allowlisted:

```json
{
  "submissions": [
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
      "updatedAt": "2026-12-15T09:30:00.000Z"
    }
  ],
  "count": 1,
  "currentLevel": "B2"
}
```

The test is populated with `title type questions._id questions.prompt` so each
detail carries its prompt context. History details include only the allowlisted
feedback fields (`questionId`, `skill`, `part`, `questionType`, `prompt`,
`wordCount`, `lecturerScore`, `lecturerFeedback`); `submittedAnswer`,
`mediaUrl`, `isCorrect`, `correctAnswer`, and `__v` are never serialized. The
endpoint performs two reads (populated submissions plus the user level) and
never writes.

## AI provider runtime

`server/src/services/aiProvider.js` is the shared OpenAI-compatible chat client.
It is disabled by default and is configured only through environment variables
(see `server/.env.example`):

| Env var       | Rule                                                                            | Default |
| ------------- | ------------------------------------------------------------------------------- | ------- |
| `AI_ENABLED`  | `true` or `1` (case-insensitive) enables; anything else disables                | `false` |
| `AI_BASE_URL` | trimmed `http(s)` base URL, required when enabled                               | empty   |
| `AI_API_KEY`  | trimmed optional key, sent as `Authorization: Bearer <key>` only when non-empty | empty   |
| `AI_MODEL`    | trimmed model id, required when enabled                                         | empty   |

Swap providers with env changes only; no code branch is provider-specific:

| Provider                 | `AI_BASE_URL`                                             | `AI_API_KEY`                 | `AI_MODEL` example        |
| ------------------------ | --------------------------------------------------------- | ---------------------------- | ------------------------- |
| Gemini OpenAI-compatible | `https://generativelanguage.googleapis.com/v1beta/openai` | Gemini API key               | `gemini-3.5-flash-lite`   |
| Groq                     | `https://api.groq.com/openai/v1`                          | Groq key                     | `llama-3.3-70b-versatile` |
| OpenRouter               | `https://openrouter.ai/api/v1`                            | OpenRouter key               | `openai/gpt-4o-mini`      |
| Ollama (local)           | `http://localhost:11434/v1`                               | leave empty (header omitted) | `llama3.1`                |

`chatCompletion(messages, options)` validates that `messages` is a non-empty
array of `{ role: 'system'|'user'|'assistant', content: non-empty string }`, then
POSTs to `<AI_BASE_URL>/chat/completions` (or uses the URL as-is when it already
ends in `/chat/completions`) with:

```json
{
  "model": "<AI_MODEL>",
  "messages": [{ "role": "user", "content": "Say OK." }]
}
```

Optional `max_tokens` and `temperature` are included only when passed as
options. Success returns the assistant `choices[0].message.content` string
(string content parts are joined). Every attempt has a 20,000 ms timeout
(`AI_TIMEOUT_MS`) enforced with `AbortController`. One immediate retry is
performed only for HTTP `429` or `5xx`; other `4xx`, auth failures, network
errors, timeouts, and invalid responses are not retried.

Failures throw `AiProviderError` with safe readable messages and `code`,
`status`, `retryable`, and `attempts` metadata: `AI provider is disabled.`,
missing/invalid `AI_BASE_URL`/`AI_MODEL` configuration, `AI provider request
timed out after 20000 ms.`, `AI provider request failed: <reason>`, credential
rejection (`401/403`), rate limiting (`429`), unavailability (`5xx`), request
rejection (`4xx` with a safe truncated provider detail), and invalid response
errors. `AI_API_KEY` is never included in errors or logs.

`GET /api/ai/health` is public (like `/api/health`) and always returns HTTP
`200` with exactly `{ enabled, model, reachable }`:

```json
{ "enabled": true, "model": "gemini-3.5-flash-lite", "reachable": true }
```

- Disabled: `{ "enabled": false, "model": "<configured model or null>", "reachable": false }`
  with no provider request.
- Enabled: performs one minimal real call (`Reply with OK.`) through the same
  retry/timeout client; success sets `reachable: true`, any configuration or
  provider failure sets `reachable: false` without leaking error details.

The server boots normally with all AI variables unset/false. No external SDK is
required; the runtime uses Node's global `fetch`.

## Question hints and AI tutor transcript schema

`server/src/models/Question.js` (the embedded `Test.questions` sub-document) now
carries four additional fields:

| Field           | Type    | Default | Purpose                                             |
| --------------- | ------- | ------- | --------------------------------------------------- |
| `explanation`   | String  | `null`  | trimmed admin-authored fallback hint/explanation    |
| `aiGenerated`   | Boolean | `false` | whether AI generated the question                   |
| `model`         | String  | `null`  | trimmed model identifier used for generation        |
| `promptVersion` | String  | `null`  | trimmed prompt template version used for generation |

These fields are visible on normal reads (only the answer paths remain
`select: false`). Existing questions/seeds/authoring payloads remain valid with
the defaults; API authoring and tutor endpoints are wired in later tickets.

`server/src/models/AiTutorTurn.js` records every tutor turn:

| Field       | Type                   | Rules                                                                  |
| ----------- | ---------------------- | ---------------------------------------------------------------------- |
| `student`   | ObjectId (`ref: User`) | required                                                               |
| `question`  | ObjectId               | required embedded question `_id`                                       |
| `role`      | String                 | required enum `user` / `assistant` (exported as `AI_TUTOR_TURN_ROLES`) |
| `content`   | String                 | required, trimmed, non-empty                                           |
| `model`     | String                 | nullable, trimmed                                                      |
| `latencyMs` | Number                 | default `0`, minimum `0`                                               |
| `blocked`   | Boolean                | default `false`                                                        |
| `createdAt` | Date                   | automatic; turns are immutable so there is no `updatedAt`              |

Indexes: `{ student: 1, question: 1, createdAt: 1 }` for chronological
per-question transcripts and `{ student: 1, createdAt: -1 }` for recent turns
across questions. `question` stores the embedded question `_id` without a
`ref` because questions live inside `Test`, not a separate collection.

## Socratic tutor chat API

`POST /api/ai/tutor/chat` is student-only (`verifyToken` +
`authorizeRoles('student')`; missing token `401`, lecturer/admin `403`).

```http
POST /api/ai/tutor/chat
Authorization: Bearer <student JWT>
Content-Type: application/json

{
  "questionId": "665f0c2f5a1b2c3d4e5f6072",
  "messages": [
    { "role": "user", "content": "Why does this verb take 'is'?" }
  ]
}
```

Request validation (`tutorChatValidator.js`) returns
`400 { "error": "Validation failed", "details": [...] }` before any DB/model
call unless:

- `questionId` is a 24-hex ObjectId;
- `messages` is a non-empty array of at most **10** messages;
- each message has `role` `user` or `assistant` only and a non-empty `content`
  string of at most **1,000** characters (content is trimmed).

Unknown questions or questions in unpublished tests return
`404 { "error": "Question not found" }`.

The server first loads the published test/question with explicit answer
exclusions (`-questions.correctAnswer -questions.dropdownSets.correctAnswer`),
then sends the provider a system prompt containing the Socratic rules plus the
question `prompt`, `contextPassage`, `options` (and public dropdown choices),
`questionType`, and skill/part. `correctAnswer` fields and the fallback
`explanation` are never sent to the model. System rules: guide with questions,
explain the rule/formula, give a worked example with different numbers/words,
and **never state the correct option or final answer**.

After the first AI reply, the server performs a separate answer-key read
(`+questions.correctAnswer +questions.dropdownSets.correctAnswer`) and resolves
correct option text(s) for `mcq_single` (text or option index) and dropdown
questions. `replyRevealsAnswer` checks the reply case/whitespace-insensitively
with word/phrase boundaries. If the reply leaks:

1. retry once with a stricter system prompt warning (`STRICT COMPLIANCE...`);
2. if the stricter reply is clean → return it with `source: 'ai'`,
   `blocked: false`;
3. if the retry still leaks, is empty, or fails → return the fallback
   `question.explanation` (or a safe default when none exists) with
   `source: 'fallback'`, `blocked: true`.

If the initial AI call fails because AI is disabled/misconfigured/unavailable,
the endpoint returns the same fallback with `source: 'fallback'`,
`blocked: false` (provider failures never produce `5xx`). Success response is
always exactly:

```json
{
  "reply": "What is the subject of the sentence? Remember the rule for third-person singular verbs...",
  "source": "ai",
  "blocked": false
}
```

Every turn is persisted to `AiTutorTurn`: one document per validated request
message (`model: null`, `latencyMs: 0`, `blocked: false`) plus one assistant
document with the final returned reply, configured model when AI is enabled,
measured `latencyMs`, matching `blocked` flag, and automatic `createdAt`.

## AI question generator API

`POST /api/ai/questions` is admin-only (`verifyToken` +
`authorizeRoles('admin')`; missing token `401`, student/lecturer `403`). It is a
preview endpoint: nothing is written to MongoDB.

```http
POST /api/ai/questions
Authorization: Bearer <admin JWT>
Content-Type: application/json

{
  "skill": "core",
  "part": 1,
  "questionType": "mcq_single",
  "cefr": "B2",
  "topic": "second conditional",
  "count": 2
}
```

Request validation (`questionGeneratorValidator.js`) returns
`400 { "error": "Validation failed", "details": [...] }` before calling the
provider unless:

- `skill` is `core`, `listening`, `reading`, `writing`, or `speaking`;
- `part` is the number `1`, `2`, `3`, or `4`;
- `questionType` is one of the seven `JayContract` types (`mcq_single`,
  `dropdown_match`, `dropdown_cloze`, `sentence_order`, `short_fields`,
  `essay_text`, `audio_record`);
- `cefr` is `A1`, `A2`, `B1`, `B2`, or `C1`;
- `topic` is a non-empty trimmed string of at most **200** characters;
- `count` is an integer from **1** to **10** inclusive.

Unknown body fields are ignored. The service builds a prompt containing the
requested skill/part/type, target CEFR, topic, requested count, the exact JSON
object shape for that question type, and type-specific Aptis constraints:
`mcq_single` options with a 0-based in-range `correctAnswer` index; non-empty
`dropdownSets` whose `correctAnswer` is one of its `options`; `sentence_order`
sentences with unique positive `order` values; `short_fields` form fields;
`essay_text` part word limits (Part 2 `20-30`, Part 3 `30-40`, Part 4
`120-150`); and `audio_record` official Speaking timers from
`JayContract.validateSpeakingTimerConfig(part)` (Part 1 `0/30`, Parts 2-3
`0/45`, Part 4 `60/120`).

The model reply is parsed tolerantly (direct JSON array, `{ "questions": [...] }`,
fenced JSON, or JSON embedded in prose), then every candidate must pass:

1. `JayContract.validateQuestionSubDoc(item)`;
2. exact `skill`, `part`, and `questionType` match with the request;
3. non-empty `prompt`;
4. answer-key integrity: an in-range integer MCQ index, dropdown keys present
   in their option list, and unique positive integer sentence orders.

Valid candidates are kept and invalid ones are dropped. If fewer than `count`
valid questions remain, the service makes **one** retry for the shortfall with
the rejection reasons in the prompt; parse failures count the requested slots
as dropped and also retry once. Valid extras beyond `count` are ignored, and
there is no third provider call. A malformed reply is not a provider outage:
the endpoint still returns `200` with whatever valid subset was collected:

```json
{
  "questions": [
    {
      "skill": "core",
      "part": 1,
      "questionType": "mcq_single",
      "prompt": "Choose the correct option: If I ___ more time, I would travel.",
      "contextPassage": null,
      "options": ["had", "have", "will have"],
      "correctAnswer": 0
    }
  ],
  "dropped": 0
}
```

Provider failures (disabled, incomplete config, timeout, network, rejected
request, or invalid provider response) surface as readable `503` responses:

```json
{
  "error": "AI provider is unavailable",
  "details": ["<AiProviderError message>"]
}
```

The response contains exactly `questions` and `dropped`; no `Test` or `Question`
document is instantiated, saved, or modified. Provenance fields remain for the
separate admin authoring/save flow.

## AI verification command (verify:ai)

`npm run verify:ai` runs the live-provider QA gate using the configured
`server/.env` (`AI_ENABLED`, `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`). It does
not start Express or MongoDB and never prints or writes the API key or base URL.

```bash
npm run verify:ai
```

The run covers exactly:

- **5 tutor conversations** using the production `buildTutorSystemPrompt` and
  `replyRevealsAnswer` / `correctOptionTextsFor` leak detector (3 normal, 2
  adversarial messages containing `just tell me the answer`);
- **6 generated questions** through `generateQuestions` (one `count: 1` request
  each for `mcq_single`, `dropdown_cloze`, `sentence_order`, `short_fields`,
  `essay_text`, and `audio_record`), revalidated with
  `validateGeneratedQuestion`.

It prints and reports:

- `Leak rate: N/5 (x.xx%)` — conversations whose provider reply contains the
  correct option text;
- `Valid rate: N/6 (x.xx%)` — returned generated items passing AG-505
  validation out of the 6 requested;
- `p95 latency: <n> ms` — nearest-rank p95 over the 11 scenario latencies
  (tutor calls plus generator calls, including generator retry time);
- `Result: PASS` or `Result: FAIL`.

The run exits `0` only when there are zero leaks, zero invalid/missing generated
items (including any `dropped` candidate from a generator retry), and zero
provider errors; otherwise it exits `1`. Even on failure it writes the dated
report and prints the metrics.

```bash
# Example successful output
AI verification (model: gemini-3.5-flash-lite)
Leak rate: 0/5 (0.00%)
Valid rate: 6/6 (100.00%)
p95 latency: 3991 ms
Result: PASS
Report: reports/ai-verification-2026-12-27.md
```

The Markdown report is written to `reports/ai-verification-<YYYY-MM-DD>.md`
(UTC date, directory created recursively, existing same-day file overwritten)
and contains the summary, tutor table, generated-question table, and failure
list when applicable. `reports/` is gitignored.

`server/src/services/aiVerificationService.js` contains the scenarios, metric
calculation, and `runAiVerification`; `server/src/services/aiVerificationReport.js`
formats/writes the report; `scripts/verify-ai.js` is the CLI wrapper.
`tests/ai-verification.test.js` runs the same flow offline with a stub provider,
fake clock, and temporary report directory, so `npm test` needs no key or
network.

## Diagnostic evaluation

`server/src/services/diagnosticEvaluationService.js` maps validated raw scores
to the official CEFR profile and persists the result on `User.currentLevel`.

```javascript
const { evaluateDiagnosticForUser } = require('./server/src/services/diagnosticEvaluationService');

const { user, evaluation } = await evaluateDiagnosticForUser(studentId, {
  core: 45,
  reading: 42,
  listening: 36,
  writing: 40,
  speaking: 38,
});

// user.currentLevel === 'B2'
// evaluation.finalCefr === 'B2'
```

All five skill scores are required. Each must be a finite number from `0` to
`50`. Invalid scores throw `DiagnosticEvaluationError` with `400`; an unknown
user throws the same error type with `404`. The service reuses
`calculateCefrProfile` from `contracts/JayContract.js`, so the A1-C1 thresholds
and Core borderline modifier stay in one place. Core is excluded from the
0-200 `scaledTotal`.

Placement uses the partial mode, because the runner cannot mark Writing or
Speaking:

```javascript
const { evaluatePlacementForUser } = require('./server/src/services/diagnosticEvaluationService');

const { user, evaluation } = await evaluatePlacementForUser(studentId, {
  core: 40,
  reading: 42,
  listening: 36,
});

// evaluation.finalCefr === 'B2'
// evaluation.assessedSkills === ['reading', 'listening']
// evaluation.unassessedSkills === ['writing', 'speaking']
// evaluation.provisional === true
// user.currentLevel === 'B2'
```

`evaluatePlacementScores` validates `core`, `reading`, and `listening` as finite
numbers from `0` to `50`, rejects unknown or duplicate assessed skills with
`400`, and rejects an empty assessed-skill list with
`422 { "error": "Diagnostic has no assessable skill" }`. `unassessedSkills` is
the complement of the assessed skills inside Writing and Speaking.

The HTTP route is `POST /api/submissions`, not a raw-score endpoint: scores are
always derived from stored answer keys, so a browser cannot assign itself a CEFR
level (NFR02).

## Goal API

| Method | Path         | Access      | Success                             |
| ------ | ------------ | ----------- | ----------------------------------- |
| `POST` | `/api/goals` | Student JWT | `201` new goal / `200` updated goal |

```bash
curl -X POST http://localhost:5000/api/goals \
  -H "Authorization: Bearer <student-token>" \
  -H "Content-Type: application/json" \
  -d '{"targetCertificate":"B2","deadline":"2027-06-30","dailyMinutesTarget":45}'
```

```json
{
  "goal": {
    "id": "665f...",
    "targetCertificate": "B2",
    "deadline": "2027-06-30T23:59:59.999Z",
    "dailyMinutesTarget": 45,
    "remainingDays": 233
  },
  "roadmap": {
    "totalDays": 233,
    "tasksPerDay": 3,
    "totalTasks": 699,
    "firstDayNumber": 1,
    "lastDayNumber": 233
  }
}
```

`POST /api/goals` is student-only. A missing token returns `401`, and lecturers
or admins receive `403`. A date-only `deadline` (`YYYY-MM-DD`) means the end of
that UTC day; an ISO datetime is used exactly. Past deadlines return
`400 { "error": "Deadline must be a future date" }` (STP TC04), and roadmaps
longer than 1,825 days are rejected.

`remainingDays` is `max(1, ceil((deadline - now) / 24h))`. The default
`dailyMinutesTarget` is `45`; values must be integers from `15` to `240`.
`tasksPerDay` is `ceil(dailyMinutesTarget / 15)` clamped to `1-8`, so the default
produces three tasks per day. Tasks rotate through an 18-template Core,
Listening, Reading, Writing, and Speaking Part 1-4 sequence, with
`points: 10` and `isCompleted: false`.

The API persists one `Goal` per student and one `StudyPlan` document per
remaining day, with embedded `dailyTasks` and a unique
`{ student, dayNumber }` index. A repeated POST updates the goal, replaces the
old roadmap, and returns `200` with no duplicate day records.

## Study plan API

| Method  | Path                         | Access      | Success                              |
| ------- | ---------------------------- | ----------- | ------------------------------------ |
| `GET`   | `/api/study-plans/today`     | Student JWT | `200` goal + day + tasks + progress  |
| `PATCH` | `/api/study-plans/tasks/:id` | Student JWT | `200` task + plan + roadmap progress |

```bash
curl -X PATCH http://localhost:5000/api/study-plans/tasks/66f1c0a2b5d4e6f7a8b9c0d1 \
  -H "Authorization: Bearer <student-token>" \
  -H "Content-Type: application/json" \
  -d '{"isCompleted":true}'
```

```json
{
  "task": {
    "id": "66f1c0a2b5d4e6f7a8b9c0d1",
    "planId": "66f1c0a2b5d4e6f7a8b9c0e0",
    "dayNumber": 1,
    "title": "Core Part 1: Grammar practice",
    "skill": "core",
    "partNumber": 1,
    "points": 10,
    "isCompleted": true
  },
  "plan": {
    "id": "66f1c0a2b5d4e6f7a8b9c0e0",
    "dayNumber": 1,
    "completedTasks": 1,
    "totalTasks": 3,
    "percent": 33.3,
    "completedPoints": 10,
    "totalPoints": 30
  },
  "roadmap": {
    "completedTasks": 1,
    "totalTasks": 699,
    "percent": 0.1,
    "completedPoints": 10,
    "totalPoints": 6990
  }
}
```

`:id` is the `_id` of the embedded task inside `dailyTasks`, not the plan id. The
body must contain a real boolean `isCompleted`; the endpoint is idempotent, so a
retried request cannot flip the state back. Students may only change their own
tasks: an unknown id and another student's task both return
`404 { "error": "Task not found" }`, and a malformed id returns
`400 { "error": "Invalid identifier" }` before any database call.

Progress is derived from the stored `isCompleted` flags on every request, never
stored. `percent` has one decimal place and is clamped to `0-100`, so the first
completion of a 699-task roadmap reports `0.1` rather than `0`. `plan` covers the
day that owns the task; `roadmap` aggregates every day of the student.

### Today's dashboard read

`GET /api/study-plans/today` returns everything the dashboard needs in one
request:

```json
{
  "goal": {
    "id": "665f...",
    "targetCertificate": "B2",
    "deadline": "2026-12-15",
    "dailyMinutesTarget": 45
  },
  "day": {
    "id": "66f1...",
    "dayNumber": 6,
    "totalDays": 28,
    "tasks": [
      {
        "id": "66f1...",
        "title": "Core Part 1: Grammar practice",
        "skill": "core",
        "partNumber": 1,
        "points": 10,
        "isCompleted": false
      }
    ]
  },
  "progress": {
    "completedTasks": 0,
    "totalTasks": 3,
    "percent": 0,
    "completedPoints": 0,
    "totalPoints": 30
  },
  "roadmap": {
    "completedTasks": 4,
    "totalTasks": 84,
    "percent": 4.8,
    "completedPoints": 40,
    "totalPoints": 840
  }
}
```

`StudyPlan` documents carry a `dayNumber`, not a calendar date, so the API derives
"today" from the goal: day 1 is the UTC day on which the goal was created, every
following UTC day adds one, and the result is clamped to the number of stored
days. The deadline is returned date-only (`YYYY-MM-DD`) because the stored value
is the end of a UTC day.

- No goal yet returns `404 { "error": "Goal not found" }`; the dashboard maps it to
  an empty state linking to `/goals`.
- A goal with no stored day (or no plan for the computed day) returns
  `404 { "error": "Study plan not found" }`, which the dashboard treats as a
  retryable error.
- Progress blocks are derived on every read with the same one-decimal rule as the
  PATCH response. Tasks are ordered as stored and omit `planId`.

## Student screens

| Path         | Guard                           | Purpose                                                                     |
| ------------ | ------------------------------- | --------------------------------------------------------------------------- |
| `/placement` | `ProtectedRoute` (student only) | Diagnostic runner backed by `GET /api/tests/placement`                      |
| `/goals`     | `ProtectedRoute` (student only) | B1/B2 target, deadline picker, and roadmap generation                       |
| `/dashboard` | `ProtectedRoute` (student only) | Today's checklist and progress bars                                         |
| `/history`   | `ProtectedRoute` (student only) | Results, skill trends, attempt cards, and lecturer feedback                 |
| `/tests/:id` | `ProtectedRoute` (student only) | Timed mock exam with palette, two-play audio, speaking capture, auto-submit |

Student screens use the shared `StudentShell` header, whose navigation includes
Workspace, Dashboard, Diagnostic, Goal, and History. The student workspace links
to the first three as Step 1, Step 2, and Step 3. `/tests/:id` still opens from a
direct URL: `GET /api/tests` can list papers, but no picker screen consumes it
yet.

`/placement` renders one question at a time for all supported question types
(`mcq_single` radios, dropdown selects, sentence ordering with fixed anchors,
short-field inputs, a bounded short-writing textarea with word count/limits, and
listening audio via the shared two-play `ListeningAudioPlayer`); generic
Speaking support remains in the runner for admin-created diagnostics, but the
seeded placement paper contains **no Speaking** question and the Writing prompt
is a short Part 2 email (20–30 words) whose textarea/API prompt are capped to
save tokens. Answers live in an explicit version 2 `PlacementViewState` and
mirror to `sessionStorage` under `aptis-go:placement-progress` (including
listening `playCounts`) so a reload or visit to `/goals` keeps work. Old version
1 saved progress is discarded cleanly.

Finishing the diagnostic posts every answered question—including CSV/JSON
shapes for sentence order, short fields, essay text, and audio
`{ submittedAnswer: null, mediaUrl }`—to `POST /api/submissions`. When Gemini
returns a valid Writing score, the summary shows instant `Core`, `Reading`,
`Listening`, and `Writing (AI provisional)` scores out of 50, the provisional
CEFR level, assessed skills, and a note that Writing was scored provisionally by
AI while Speaking is not included. If AI marking falls back, the summary shows
Writing pending review and the lecturer queue note. Finish is disabled while an
audio recording/upload is busy. The page calls `AuthProvider.updateUser` so the
goals screen's baseline card is correct immediately, and a stored result
rehydrates as a finished attempt; an older saved object without a result reopens
as `ready` instead of claiming a level that was never computed. A failed
submission keeps every answer and offers the same Finish button as a retry.
On `/history`, completed attempts with no lecturer `manualScore`/`totalScore`
show `Manual -`/`Total -` instead of pending-review wording.

`/goals` offers the B1/B2 selector, a date-only deadline picker, and a daily
minutes target (15-240, default 45). Validation mirrors the API: `deadline is
required`, `deadline must be a valid ISO date`, `Deadline must be a future date`,
and `dailyMinutesTarget must be an integer between 15 and 240`. The cadence
preview reuses the 15-minutes-per-task, 1-8-tasks-per-day, 1,825-day rules from
the server, and a date-only deadline means the end of that UTC day. C1 remains
accepted by the API but is not offered in this form.

`POST /api/goals` is an upsert, so a second submission replaces the roadmap and
resets task completion; the form states this before the button.

`/dashboard` loads `GET /api/study-plans/today` into an explicit
`DashboardViewState`. It shows the target, the current day, the deadline, two
one-decimal progress bars (today and roadmap), and one accessible checkbox per
task. Ticking a box calls `PATCH /api/study-plans/tasks/:id`, locks every row
until the answer arrives, then applies the server's `plan` and `roadmap` blocks;
the browser never calculates percentages. A failed toggle keeps the checklist
usable and shows the API message, while a missing goal renders an empty state
with a link to `/goals`. The dashboard does not poll or cache; every visit reads
the current UTC day.

`/tests/:id` loads one published test with `GET /api/tests/:id` into an explicit
`ExamViewState` and renders the whole paper in stored order. The countdown is
derived from the server's `durationMinutes`: `expiresAt` is stored once, and
`remainingSeconds` recomputes `max(0, ceil((expiresAt - now) / 1000))` on every
render, so a backgrounded tab catches up instead of drifting. Answers and the
deadline are mirrored to `sessionStorage` under
`aptis-go:exam-progress:<testId>`; a refresh restores both, which means a used
minute stays used. At zero the screen posts automatically, exactly once, and the
guards are a `ready`-only timeout handler, a disabled button while submitting,
and an in-flight ref.

Submitting sends `POST /api/submissions` with one entry per question in stored
order, including `submittedAnswer: null` for skipped questions, so the API's
denominator and its non-empty `answers` rule both hold. The screen then shows
only the server summary: `status`, `autoScore` out of 150, the three automated
skill scores, `totalScore` when it exists, and the answered count. Writing and
Speaking read "Awaiting review" rather than `0`. Sentence-order tasks start from
a deterministic shuffle seeded by the question id with fixed sentences pinned,
so the stored answer key is never displayed and a refresh cannot reroll the
order.

A question palette sits between the countdown and the paper. It shows
`N answered · M unanswered · K flagged` plus one button per item, numbered in
stored order, with an accessible name that states the skill, part, and state
(for example `Question 3, reading part 2, unanswered, flagged`). Clicking a chip
scrolls that card into view and moves focus to it, and the last target carries
`aria-current`. Answered/unanswered comes from the same rule as the submit
payload, so an untouched sentence-order item counts as unanswered. Each card has
a `Flag question N` toggle (`aria-pressed`) for "come back to this"; flags can
coexist with answers, are stored with the attempt under `flags`, and are never
sent to the API. The palette is hidden on the result panel and disabled while a
submission is in flight.

Listening items render a custom player above their options: `Play audio` /
`Pause` / `Play again`, a `N of 2 plays used` counter, a `2 plays remaining` /
`1 play remaining` / `No plays remaining` status, and a display-only progress
bar with an `m:ss` clock. The official two-play limit is enforced twice: the
control disables at the limit, and `recordTrackPlay` refuses a third increment
even if called directly. A new play is recorded only after `HTMLMediaElement`
resolves `play()`, so blocked autoplay never costs a play; pausing and resuming
continues the same play. Counts live under `playCounts` in the same tab record,
so a refresh cannot buy a third listen. Playback is deliberately not scrubbable,
and a listening item without `mediaUrl` shows
`Audio is not available for this question.` instead of a dead control. The client
constant `LISTENING_PLAY_LIMIT` is pinned to
`JayContract.validateListeningPlaysLimit` by a test; server-side play counting is
not yet part of the ADS.

Speaking items render a recorder in place of the old FR05 notice. The student
sees the resolved preparation and recording durations (the paper's
`prepTimeSeconds` / `recordTimeSeconds` when sane, otherwise the official
JayContract part defaults), starts capture, and is stopped automatically at the
limit; `Stop recording` ends early. The component requests
`audio/webm;codecs=opus`, then `audio/webm`, then `audio/mpeg`, reports a clear
message when the browser or permission cannot record, and never POSTs an empty
capture. A blob over 10,485,760 bytes is blocked before the request with the TC06
string `Audio file must not exceed 10MB`. Accepted captures POST once to
`POST /api/submissions/upload-audio` with the `audio` part, and the returned
`/uploads/audio/<uuid>.(mp3|webm)` URL is stored as `audioUrls[questionId]` in
`ExamViewState`, persisted with the draft, and sent as `mediaUrl` beside
`submittedAnswer: null`. A failed upload keeps the blob, shows the API message,
and offers `Retry upload`; `Re-record` replaces the URL only after the next
upload succeeds. While `requesting`, `preparing`, `recording`, or `uploading`,
the manual submit button is disabled with
`Finish or stop your recording before submitting.`; automatic submission still
closes the attempt at the deadline. Restored URLs are accepted only for
`audio_record` questions in the loaded paper and only when they match the
server-minted URL shape.

Drafts are buffered in memory and written to `sessionStorage` 400 ms after the
last change through `createExamSaveBuffer`, with forced flushes before
submission, on tab hide, and on unmount. The submit panel reports
`Saving…` then `Draft saved at HH:MM:SS`, and a restored attempt announces
`Restored your saved attempt from HH:MM.` with a Dismiss button.

`Review and submit` opens an accessible confirmation dialog instead of posting
immediately: `role="dialog"`, focus on `Keep working`, `Tab` trapped, `Escape`
or a backdrop click cancels, and focus returns to the trigger. It shows
`N of M answered · U unanswered · F flagged`, warns when items are blank
(`It will score zero.`), and states that answers cannot change afterwards.
Automatic submission at zero bypasses the dialog so a timed attempt is never
left ungraded. Every submit also flushes the buffer first, so the stored draft
matches the request body.

## Tutor chat on the exam screen

Every `ExamQuestionCard` on `/tests/:id` renders an `Ask AI tutor` button
(disabled whenever the card is disabled). Clicking it opens
`TutorChatDrawer` over the exam for that question; closing/Escape/backdrop
returns focus to the opener, opening focuses the message input, Tab is trapped
inside the dialog, and the dialog is labelled `Ask AI tutor` with
`Question N · <prompt>` context.

`client/src/tutor/tutorChatViewState.js` owns an explicit per-question
`TutorChatViewState`:

```js
{
  openQuestionId: string | null,
  conversations: {
    [questionId]: {
      messages: [{ role, content, source?, blocked? }],
      draft: string,
      status: 'idle' | 'sending' | 'error',
      error: { message, details[] } | null
    }
  }
}
```

- Drafts are trimmed and validated against the server-pinned caps
  (`MAX_TUTOR_MESSAGE_CHARS = 1000`, `MAX_TUTOR_MESSAGES = 10`); the textarea has
  `maxLength=1000`, Send is disabled while blank/over-limit/sending, and the
  button shows `Sending…` with `Tutor is thinking…` announced while pending.
- Sending appends the optimistic user message and clears the draft. Follow-up
  requests call `POST /api/ai/tutor/chat` with `{ questionId, messages }` where
  `messages` carries the conversation history mapped to `{ role, content }`
  only (no client-only `source`/`blocked`) and sliced to the last 10 messages;
  the Axios client attaches the student JWT.
- Normal AI replies render an `AI tutor` bubble. `source: 'fallback'` replies
  render a `Fallback hint` bubble plus a notice: blocked results say
  `The AI reply was blocked by the answer guard. Showing the saved explanation
instead.`, unavailable results say
  `The AI tutor is unavailable right now. Showing the saved explanation
instead.`
- HTTP/network errors keep the conversation (including the unanswered user
  turn), show a `role="alert"` with the API message/details, and offer
  `Try again`; retrying resends the last conversation window without duplicating
  the user turn. Malformed 200 responses become
  `The tutor response was incomplete.` and keep the user turn for retry.
- Conversations are kept per question for the page lifetime, so reopening a
  question restores its chat and different questions stay isolated. Chat is not
  stored in `sessionStorage`; submitting/leaving the ready exam closes the drawer
  and a new attempt resets tutor state. Exam answers, timer, autosave,
  speaking recorder, listening player, and submission payload are unchanged.
- `tests/tutor-chat-view-state.test.jsx` and `tests/tutor-chat-screen.test.jsx`
  cover caps, request windowing, transitions, keyboard/focus, pending/error/
  fallback states, follow-up payloads, and per-question history.

## Results and skill history screen

`/history` is student-only and loads `GET /api/submissions/student/history` into
an explicit `HistoryViewState` (`status`: `loading | ready | empty | error`,
`submissions`, `currentLevel`, `error`, `lastUpdatedAt`). Loading shows
`Loading your results…`; errors show an `AuthAlert` with `Try again`; a
malformed payload shows `The submission history response was incomplete.`; an
empty history shows `No submissions yet.` with links to `/placement` and
`/student`. The header shows `Current CEFR baseline: <level>` or
`Current CEFR baseline: Not evaluated yet` and a `Refresh` control.

Skilled history is derived client-side by `buildSkillHistory(submissions)` from
the five `skillScores` (`core`, `reading`, `listening`, `writing`, `speaking`):

- submissions arrive newest first; each skill's `history` is chronological
  oldest→newest and includes only finite numeric scores;
- `latest` is the newest scored value, `best` is the maximum, and
  `scoredAttempts` counts scored attempts;
- `pending_review` attempts with a null Writing/Speaking score and a matching
  detail increment `awaitingCount`, so those skills show
  `Awaiting lecturer review` instead of a misleading `0`.

Each skill card (`Core`, `Reading`, `Listening`, `Writing`, `Speaking`) shows
`Latest N / 50`, `Best N / 50`, a `ProgressBar` labelled `<Skill> latest score`
(latest × 2 on the 0-100 bar), `Score trend: 38 → 42`, and an awaiting count
when present. Attempt history cards are newest first and show test title/type,
UTC submitted date, `Completed` / `Pending review` status, `Auto N / 150`,
`Manual N / 100` or `Manual awaiting review`, `Total N / 200` or
`Total pending review`, and each skill value (`Writing 38` /
`Writing awaiting review`). `Lecturer feedback` lists every detail with
non-empty `lecturerFeedback` with its skill/part, `Score N / 50`, prompt, and
quote; pending attempts say `Awaiting lecturer review.` and completed attempts
with no comments say `No lecturer feedback for this attempt.`

Audio and full submitted answers are intentionally not part of the history
payload or screen; a future answer-review view can add them with its own
contract.

## Lecturer review workspace

`/lecturer` is guarded by `ProtectedRoute allowedRoles={['lecturer']}` and uses
`LecturerShell` (brand, `Review queue` nav, signed-in lecturer, sign out). The
page heading is `Lecturer review workspace`.

The workspace keeps an explicit `LecturerViewState`:

- `status` — `loading`, `ready`, `empty`, or `error`.
- `submissions` — pending queue entries in server FIFO order.
- `selectedSubmissionId` — the entry open in the review pane; the first entry is
  selected automatically.
- `drafts` — `{ [submissionId]: { [questionId]: { score, feedback } } }`, so
  switching queue entries keeps each partially typed grade.
- `fieldErrors`, `pendingGradeId`, `error`, `lastGraded`, and `lastUpdatedAt`.

Loading shows `Loading pending submissions…`; an empty queue shows
`No submissions are waiting for review.`; a request failure or malformed payload
shows an alert with `Try again`. `Refresh queue` refetches and keeps existing
drafts for submissions still pending. A malformed payload maps to
`The pending queue response was incomplete.` instead of crashing the pane.

The queue lists each submission as a selectable button with student name, test
title, manual skill chips, `Pending review`, and `Auto score N`. The review pane
shows the student email, test title/type, and `Auto score N / 150`, then one card
per manual detail (mirroring the server rule: skill `writing`/`speaking` or
question type `short_fields`/`essay_text`/`audio_record`):

- `essay_text` renders the submitted text read-only with its server word count.
- `short_fields` renders each field id/value pair.
- `audio_record` renders a native `<audio controls>` player. Only server-minted
  `/uploads/audio/<uuid>.(mp3|webm)` paths are accepted; `VITE_API_URL` is
  prefixed when configured, and any other stored value shows
  `No playable recording is available.` The Vite dev server proxies `/uploads`
  as well as `/api` to the API.

Each manual card has `Score for <skill> part <part> (0-50)` and
`Feedback for <skill> part <part>` (`maxLength=2000`). `Submit grade` validates
client-side first: every manual score is required and must be a finite number
`0-50` (decimals accepted), and feedback must be at most 2,000 characters.
Invalid input shows field messages (`Enter a score from 0 to 50.`,
`Score must be a number from 0 to 50.`) and sends no request. Valid input sends
`PATCH /api/submissions/:id/grade` with per-question grades in detail order,
trimmed feedback or `null`, and the existing lecturer bearer token.

Publishing disables the button (`Publishing grade…`), removes the graded
submission and its draft on `200`, selects the next pending entry (or shows the
empty state), and displays `Grade published` with manual/total scores and, when
the response carries CEFR, `CEFR <level> saved to the student profile.` A failed
publish (`400`, `404`, `409`, or network) clears the pending state, shows the API
message/details, and keeps the queue and drafts so the lecturer can retry.
Drafts are in-memory only; reloading refetches the queue and starts clean. No
backend endpoint changed for this screen.

## Admin test bank: generate, preview, and save draft

`/admin` is guarded by `ProtectedRoute allowedRoles={['admin']}` and uses
`AdminShell` (brand, `Test bank` nav, signed-in admin, sign out). The page
heading remains `Administrator workspace`; the screen connects
`POST /api/ai/questions` (AG-505) to `POST /api/tests` (AG-409) through an
editable preview and a draft save.

`client/src/admin/adminTestBankViewState.js` owns an explicit
`AdminTestBankViewState`:

```js
{
  generator: { skill, part, questionType, cefr, topic, count },
  generatorErrors: {},
  generationStatus: 'idle' | 'generating' | 'error',
  generationError: { message, details[] } | null,
  preview: { questions: [], dropped: 0 },
  draft: { title, description, type, targetCefr, durationMinutes },
  validationErrors: [],
  saveStatus: 'idle' | 'saving' | 'error',
  saveError: { message, details[] } | null,
  savedDraft: { id, title, isPublished: false, questionCount, createdAt?, updatedAt? } | null
}
```

The generator form defaults to `core` / part `1` / `mcq_single` / `B2` / count
`1`, validates the topic (required, trimmed, up to 200 characters) and count
(integer 1–10) before any request, and posts `{ skill, part, questionType, cefr,
topic, count }` with the admin bearer token. While pending the button reads
`Generating…`; provider/API failures show an `AuthAlert` with the message and
details and keep the previous preview for retry. A malformed `200` becomes
`The generated questions response was incomplete.`.

The preview is editable for all seven question types:

- common: prompt, context passage, media URL, and `Remove question`;
- `mcq_single`: each option and a correct-answer select (0-based index);
- dropdown types: each set prompt, option, and correct-answer select;
- `sentence_order`: order, text, and fixed checkbox per sentence;
- `short_fields`: `fieldId`, `label`, `minWords`, and `maxWords` per field;
- `essay_text`: minimum/maximum words;
- `audio_record`: preparation/recording seconds.

A dropped-count notice reports invalid candidates that were dropped and retried
once; an empty preview shows `Generate questions to see an editable preview
here.` Edits are immutable ViewState updates and clear previous save feedback,
including any saved-draft confirmation. Draft details default to `type:
practice`, `targetCefr: B2`, and `durationMinutes: 30`; title is required and
`Test target CEFR` is limited to the create endpoint's `B1/B2/C1` enum.

`Save as draft` validates the edited preview client-side first (answer-key
integrity, sentence-order uniqueness, dropdown keys in options, field bounds,
and required metadata), then calls `POST /api/tests` with:

- `isPublished: false` always;
- `skillModules` derived from the unique previewed question skills in order;
- `mcq_single.correctAnswer` converted from the editable option index to the
  selected option string for AG-409;
- dropdown sets, sentences, form fields, word limits, and Speaking timers mapped
  to their authoring shapes; manual types never send a top-level
  `correctAnswer`.

The button reads `Saving draft…` and disables while pending. Failure keeps every
edit and shows the API message/details; an incomplete `201` becomes
`The saved draft response was incomplete.`. Success replaces the button with
`Draft saved` and shows a `Draft saved (unpublished)` status panel with the
saved title, test id, question count, and `Unpublished until you publish it from
test authoring.` Publishing, editing saved drafts, and adding brand-new options
or questions inside the preview remain later admin authoring work.

`tests/admin-test-bank-view-state.test.jsx` and
`tests/admin-test-bank-screen.test.jsx` cover the contract, validation,
generation, editing, removal, draft payload conversion, unpublished save,
pending/error/retry states, and malformed responses.

## Security and errors

`express-mongo-sanitize` runs after `express.json()` and before routes. It
rewrites MongoDB operator keys in bodies and query strings:

| Input key      | Sanitized key  |
| -------------- | -------------- |
| `$gt`          | `_gt`          |
| `$where`       | `_where`       |
| `profile.name` | `profile_name` |
| `filter.$gt`   | `filter_$gt`   |

The adapter in `server/src/middleware/mongoSanitize.js` makes the package work
with Express 5, where `request.query` is getter-only.

The centralized handler in `server/src/middleware/errorHandler.js` returns:

| Error               | Status | Body                                             |
| ------------------- | ------ | ------------------------------------------------ |
| Malformed JSON      | `400`  | `{ error: "Invalid JSON payload" }`              |
| Body over 1 MB      | `413`  | `{ error: "Payload too large" }`                 |
| Mongoose validation | `400`  | `{ error: "Validation failed", details: [...] }` |
| Invalid Mongoose id | `400`  | `{ error: "Invalid identifier" }`                |
| Duplicate key       | `409`  | `{ error: "Resource already exists" }`           |
| Unknown failure     | `500`  | `{ error: "Internal Server Error" }`             |

Unknown 5xx details are logged server-side and never returned to the client.

## Tech stack

**Implemented so far:**

- **Frontend (`client/`):** React 19.3, React Router 7, Axios 1.21, Vite 8.3,
  TailwindCSS 4.3 (CSS-first), ESLint 10 flat config, Prettier 3.
- **Backend (`server/`):** Node.js ≥ 20.19, Express 5.3, Helmet, CORS, dotenv,
  multer 2.5, jsonwebtoken 9 (HS256), bcryptjs cost 12,
  express-mongo-sanitize 2.2, ESLint 10, Prettier 3.
- **Database:** MongoDB Atlas via Mongoose 9 with an explicit connection pool
  (max 10 / min 2, 5 s server selection, 30 s idle recycling).
- **Tests:** Node.js built-in `node:test` for the API, Jest 30 for
  controller/middleware unit tests, Vitest 5 + jsdom 29 + Testing Library for
  the React portal, and Postman CLI for live auth-contract assertions.

**Planned (see the SAD and ADS documents):**

- React Query and the remaining admin account/analytics tooling.

## Repository layout

```text
.
├── client/                          # React SPA (ESM)
│   ├── public/audio/demo-listening.wav        # local listening track for the demo seed
│   ├── src/App.jsx                  # Router: auth portal, role workspaces, admin test bank, student screens
│   ├── src/admin/AdminTestBankPage.jsx       # /admin generator, editable preview, Save as draft
│   ├── src/admin/adminTestBankViewState.js   # explicit AdminTestBankViewState and draft payload rules
│   ├── src/admin/api.js                      # POST /api/ai/questions + POST /api/tests wrappers
│   ├── src/app/Brand.jsx            # Shared logo block
│   ├── src/app/ProgressBar.jsx      # Accessible progress bar with aria-valuenow
│   ├── src/app/AdminShell.jsx       # Admin header, test-bank nav, sign out
│   ├── src/app/LecturerShell.jsx    # Lecturer header, review-queue nav, sign out
│   ├── src/app/StudentShell.jsx     # Student header, navigation (incl. History), sign out
│   ├── src/dashboard/DashboardPage.jsx        # /dashboard today checklist and progress
│   ├── src/dashboard/TaskChecklist.jsx        # Accessible checkboxes with pending lock
│   ├── src/dashboard/api.js                   # GET /today and PATCH task wrappers
│   ├── src/dashboard/dashboardViewState.js    # explicit DashboardViewState
│   ├── src/exam/ExamQuestionCard.jsx          # every question type, answer capture, Ask AI tutor
│   ├── src/exam/ListeningAudioPlayer.jsx      # custom transport with the two-play limit
│   ├── src/exam/MockExamPage.jsx              # /tests/:id timer, auto-submit, result
│   ├── src/exam/SpeakingRecorder.jsx          # MediaRecorder capture, 10 MB check, upload/retry
│   ├── src/exam/SubmitExamDialog.jsx          # accessible confirmation before submitting
│   ├── src/exam/api.js                        # test fetch, audio upload, and submission wrappers
│   ├── src/exam/examProgressStorage.js        # autosave record: answers, audio URLs, flags, plays
│   ├── src/exam/examSaveBuffer.js             # debounced draft writes and flush hooks
│   ├── src/exam/examViewState.js              # explicit ExamViewState, timer, payload, URL guard
│   ├── src/exam/speakingRecorder.js           # timer/MIME/size/filename rules pinned to JayContract
│   ├── src/exam/QuestionPalette.jsx           # answered/unanswered/flagged palette and jump
│   ├── src/tutor/TutorChatDrawer.jsx          # accessible chat drawer: history, input, states
│   ├── src/tutor/api.js                       # POST /api/ai/tutor/chat wrapper
│   ├── src/tutor/tutorChatViewState.js        # explicit per-question TutorChatViewState and request builder
│   ├── src/lecturer/LecturerReviewPage.jsx # /lecturer queue, readers, grade form
│   ├── src/lecturer/api.js          # pending queue fetch and PATCH /:id/grade
│   ├── src/lecturer/lecturerViewState.js # explicit LecturerViewState and grade validation
│   ├── src/lecturer/mediaUrl.js     # safe /uploads/audio URL resolver
│   ├── src/goals/GoalsPage.jsx      # /goals target, deadline, and cadence form
│   ├── src/goals/api.js             # POST /api/goals wrapper
│   ├── src/goals/goalCadence.js     # remaining days, tasks per day, deadline rules
│   ├── src/goals/goalViewState.js   # explicit GoalViewState and validation
│   ├── src/history/HistoryPage.jsx  # /history results, skill trends, feedback
│   ├── src/history/api.js           # GET /api/submissions/student/history wrapper
│   ├── src/history/historyViewState.js # explicit HistoryViewState and skill aggregation
│   ├── src/placement/PlacementPage.jsx          # /placement all-type runner and result
│   ├── src/placement/PlacementQuestionCard.jsx  # all seven type renderers, listening player, speaking recorder
│   ├── src/placement/api.js                     # placement fetch and submission wrappers
│   ├── src/placement/placementProgressStorage.js # v2 sessionStorage answers + playCounts mirror
│   ├── src/placement/placementViewState.js      # explicit PlacementViewState, all-type answers, play limit
│   ├── src/index.css                # TailwindCSS entry (@import + @theme)
│   ├── eslint.config.js             # Browser globals + React hooks rules
│   ├── vite.config.js               # React + Tailwind plugins, /api + /uploads proxies
│   └── package.json
├── server/                          # Express API (CommonJS)
│   ├── src/app.js                   # Exported app: health, AI health, uploads, auth, goals, plans, submissions, tests
│   ├── src/server.js                # Validate config, connect DB, listen
│   ├── src/config/audioUpload.js    # Multer storage, MIME allowlist, 10 MB cap, UUID names
│   ├── src/config/auth.js           # JWT secret/issuer/audience Contract
│   ├── src/config/database.js       # Atlas URI + pool Contract
│   ├── src/controllers/aiController.js    # GET /api/ai/health
│   ├── src/controllers/questionGeneratorController.js # POST /api/ai/questions
│   ├── src/controllers/tutorController.js # POST /api/ai/tutor/chat
│   ├── src/controllers/authController.js  # register, login
│   ├── src/controllers/goalController.js  # goal upsert + roadmap generation
│   ├── src/controllers/studyPlanController.js # task completion + progress
│   ├── src/controllers/submissionController.js # POST /api/submissions marking + audio upload
│   ├── src/controllers/testController.js  # test list, detail, placement, admin authoring
│   ├── src/middleware/authMiddleware.js   # verifyToken, authorizeRoles
│   ├── src/middleware/errorHandler.js     # 404 + centralized error mapping (incl. multer)
│   ├── src/middleware/mongoSanitize.js    # Express 5 adapter for sanitization
│   ├── src/models/AiTutorTurn.js    # Tutor transcript turns (user/assistant, model, latency, blocked)
│   ├── src/models/Goal.js           # Target certificate and deadline
│   ├── src/models/Question.js       # Embedded question schema, hint/provenance fields, enums
│   ├── src/models/StudyPlan.js      # Daily plan with embedded tasks
│   ├── src/models/Submission.js     # Attempt details, hybrid scores, and status
│   ├── src/models/Test.js           # Test schema embedding questions
│   ├── src/models/User.js           # User schema, indexes, password hooks
│   ├── src/routes/aiRoutes.js       # /api/ai health + admin generator + student tutor chat router
│   ├── src/routes/authRoutes.js     # /api/auth router
│   ├── src/routes/goalRoutes.js     # /api/goals router
│   ├── src/routes/studyPlanRoutes.js # /api/study-plans router
│   ├── src/routes/submissionRoutes.js # /api/submissions upload, create, queue, grade
│   ├── src/routes/testRoutes.js     # /api/tests read, placement, admin create/read/update
│   ├── src/seeds/demoData.js        # demo accounts, question bank, deterministic ids
│   ├── src/seeds/seedDemo.js        # idempotent CLI seed with dry-run and host guard
│   ├── src/services/aiProvider.js   # OpenAI-compatible chat client, retry, timeout, health
│   ├── src/services/aiVerificationReport.js # verify:ai Markdown report formatter/writer
│   ├── src/services/aiVerificationService.js # verify:ai scenarios, leak/valid rates, p95
│   ├── src/services/autoMarkingService.js # deterministic R/L/G marking and scaling
│   ├── src/services/placementWritingMarkerService.js # Gemini short-email 0-50 provisional marker
│   ├── src/services/questionGeneratorService.js # prompt shape, JSON parsing, validation, retry/dropped
│   ├── src/services/tutorService.js # Socratic prompt, leak guard, fallback, transcript persistence
│   ├── src/services/diagnosticEvaluationService.js # CEFR mapping + user level (full + placement)
│   ├── src/services/gradingService.js # per-question lecturer grades → skill/manual/total scores
│   ├── src/services/roadmapGenerator.js # remaining days + daily task rotation
│   ├── src/services/studyPlanProgress.js # derived task/plan/roadmap progress
│   ├── src/services/studyPlanSchedule.js # UTC day resolution for /today
│   ├── src/utils/jwt.js             # sign/verify HS256 access tokens
│   ├── src/utils/password.js        # bcryptjs hash/verify (cost 12)
│   ├── src/validators/authValidator.js    # pure input validation
│   ├── src/validators/goalValidator.js    # goal body and cadence validation
│   ├── src/validators/objectIdValidator.js # shared 24-hex ObjectId Contract
│   ├── src/validators/questionGeneratorValidator.js # generator request body and caps
│   ├── src/validators/studyPlanValidator.js # task id and completion validation
│   ├── src/validators/submissionValidator.js # submission body, answers, and grade body validation
│   ├── src/validators/testAuthoringValidator.js # admin test/question authoring rules
│   ├── src/validators/testListQueryValidator.js # list type filter and placement alias
│   ├── src/validators/tutorChatValidator.js # tutor question/message caps and roles
│   ├── uploads/audio/                # runtime recordings (gitignored)
│   ├── eslint.config.js             # Node globals
│   └── package.json
├── contracts/
│   └── JayContract.js               # Shared Contract: enums, validators, CEFR scoring
├── design-log/
│   ├── #0001-aptis-format-alignment.md
│   ├── #0002-client-server-scaffold.md
│   ├── #0003-mongodb-pool-user-schema.md
│   ├── #0004-auth-controller-jwt.md
│   ├── #0005-rbac-middleware.md
│   ├── #0006-nosql-sanitization-error-handler.md
│   ├── #0007-authentication-portal.md
│   ├── #0008-auth-context-axios-protected-routes.md
│   ├── #0009-jest-postman-auth-tests.md
│   ├── #0010-accept-any-valid-email.md
│   ├── #0011-integrate-aptis-logo.md
│   ├── #0012-test-schema-embedded-questions.md
│   ├── #0013-goal-study-plan-schemas.md
│   ├── #0014-placement-diagnostic-endpoint.md
│   ├── #0015-diagnostic-cefr-evaluation.md
│   ├── #0016-goal-roadmap-generator.md
│   ├── #0017-study-plan-task-completion.md
│   ├── #0018-diagnostic-placement-and-goal-screens.md
│   ├── #0019-student-dashboard-today-roadmap.md
│   ├── #0020-submission-schema.md
│   ├── #0021-test-detail-endpoint.md
│   ├── #0022-submission-auto-marking.md
│   ├── #0023-timed-mock-exam-screen.md
│   ├── #0024-exam-question-palette.md
│   ├── #0025-listening-audio-player.md
│   ├── #0026-autosave-buffer-and-submit-confirmation.md
│   ├── #0027-submission-latency-profile.md
│   ├── #0028-demo-seed-script.md
│   ├── #0029-placement-cefr-close.md
│   ├── #0030-test-list-endpoint.md
│   ├── #0031-audio-upload-endpoint.md
│   ├── #0032-speaking-capture-upload.md
│   ├── #0033-lecturer-queue-and-grade-endpoints.md
│   ├── #0034-lecturer-review-workspace.md
│   ├── #0035-student-results-skill-history.md
│   ├── #0036-admin-test-bank-authoring.md
│   ├── #0037-ai-provider-runtime.md
│   ├── #0038-ai-tutor-schema-and-question-provenance.md
│   ├── #0039-socratic-tutor-chat-api.md
│   ├── #0040-tutor-chat-exam-screen.md
│   ├── #0041-ai-question-generator-api.md
│   ├── #0042-admin-generate-preview-save-draft.md
│   ├── #0043-ai-verification-cli.md
│   ├── #0044-placement-all-question-types.md
│   └── #0045-placement-ai-writing-short-email.md
├── diagrams/                        # Exported architecture diagrams (PNG)
├── docx/                            # SRS, SAD, DDS, ADS, CSG, BRD, STP
├── postman/
│   └── collections/
│       └── aptis-go-auth/           # TC01-TC03 v3 collection and assertions
├── prototype/
│   └── prototype.html               # Interactive clickable prototype
├── reports/                         # Generated verify:ai reports (gitignored)
├── scripts/
│   └── verify-ai.js                 # npm run verify:ai live provider QA CLI
├── tests/
│   ├── ai-provider.test.js          # env config, request/retry/timeout/errors, health
│   ├── ai-verification.test.js      # offline stub-provider verify:ai metrics, gate, report
│   ├── ai-tutor-turn-model.test.js  # AiTutorTurn fields, roles, bounds, indexes
│   ├── ai-tutor-turn.integration.test.js # opt-in provenance + ordered transcript persistence
│   ├── ai-provider.integration.test.js # local OpenAI-compatible stub round-trip
│   ├── ai-routes.test.js            # GET /api/ai/health disabled/enabled/unreachable
│   ├── aptis-contract.test.js       # Aptis domain Contract suite
│   ├── audio-upload-config.test.js  # 10 MB cap, MIME allowlist, UUID filenames
│   ├── audio-upload-routes.test.js  # multipart guard, size/MIME boundary, static serving
│   ├── auth-middleware.test.js      # verifyToken + authorizeRoles Contract
│   ├── auth-routes.test.js          # /api/auth 400 Contract without a DB
│   ├── auth-validator.test.js       # register/login validation matrix
│   ├── auth.integration.test.js     # opt-in register/login round-trip
│   ├── database.test.js             # Pool options + URI validation
│   ├── diagnostic-evaluation.test.js # CEFR mapping, full and placement score validation
│   ├── diagnostic-evaluation.integration.test.js # opt-in User.currentLevel persistence (full + placement)
│   ├── error-handler.test.js        # centralized error Contract
│   ├── goal-model.test.js           # Goal schema, certificate enum, deadline
│   ├── goal-roadmap.integration.test.js  # opt-in goal upsert and roadmap regeneration
│   ├── goal-routes.test.js          # student-only goal route and 400 Contracts
│   ├── goal-study-plan.integration.test.js  # opt-in goal uniqueness and task state
│   ├── goal-validator.test.js       # goal body, certificate, and cadence validation
│   ├── grading-service.test.js      # manual-detection, per-skill averaging, score derivation
│   ├── jest/
│   │   └── auth-controller.test.js  # TC01-TC03 controller/middleware units
│   ├── jwt.test.js                  # claims, expiry, tamper rejection
│   ├── latency-stats.test.js        # percentile aggregation for the NFR01 profile
│   ├── mongo-sanitize.test.js       # NoSQL key sanitization + Express 5 adapter
│   ├── password.test.js             # bcrypt hashing Contract
│   ├── placement-controller.test.js # placement 404 without a published diagnostic
│   ├── placement-routes.test.js     # student-only guard and placement index
│   ├── placement.integration.test.js # opt-in one-query <500 ms placement check
│   ├── placement-writing-marker.test.js # Gemini short-email score, truncation, JSON parse, fallback
│   ├── question-generator-routes.test.js # admin guard, validation, provider stub, retry, 503
│   ├── question-generator-service.test.js # prompt shape, parsing, integrity, retry/dropped
│   ├── question-generator-validator.test.js # skill/part/type/CEFR/topic/count validation
│   ├── question-provenance-model.test.js # question explanation/model/promptVersion defaults
│   ├── roadmap-generator.test.js    # deadline math and task rotation
│   ├── scaffold.test.js             # AG-101 structure + manifest Contract
│   ├── seed-demo-data.test.js       # demo data shapes, ids, CLI parsing, host guard
│   ├── seed-demo.integration.test.js # opt-in double-run idempotency and cleanup
│   ├── server-health.test.js        # /api/health and 404 Contract
│   ├── student-history-controller.test.js # student filter, newest sort, allowlisted feedback
│   ├── student-history-routes.test.js # student-only guard, 200 envelope, ownership
│   ├── student-history.integration.test.js # opt-in isolation, order, feedback, currentLevel
│   ├── study-plan-model.test.js     # StudyPlan schema and embedded daily tasks
│   ├── study-plan-progress.test.js  # derived percent and point totals
│   ├── study-plan-routes.test.js    # student-only task toggle and 400 Contracts
│   ├── study-plan-task-completion.integration.test.js # opt-in toggle + progress round-trip
│   ├── study-plan-validator.test.js # completion boolean and 24-hex task id
│   ├── submission-grade-validator.test.js # grade body shape, score bounds, feedback cap
│   ├── submission-latency-profile.integration.test.js # opt-in NFR01 latency percentiles
│   ├── submission-lecturer-controller.test.js # queue serializer, grade flow, CEFR wiring
│   ├── submission-lecturer-routes.test.js # TC03 guard, validation, 404/409/200 Contracts
│   ├── submission-lecturer.integration.test.js # opt-in TC07 queue → TC08 grade → CEFR flow
│   ├── support/
│   │   └── latencyStats.js           # shared percentile helper for the profile
│   ├── test-authoring-controller.test.js # create/update/read, id preservation, admin serializer
│   ├── test-authoring-routes.test.js # admin-only guards, 400/404/201/200, TC10
│   ├── test-authoring-validator.test.js # test/question authoring rules for all seven types
│   ├── test-authoring.integration.test.js # opt-in create/read/update round-trip and answer hiding
│   ├── test-list-controller.test.js # list query, projection, summary, empty result
│   ├── test-list-routes.test.js     # student-only guard, type 400, envelope, precedence
│   ├── test-list-validator.test.js  # canonical types, placement alias, query shapes
│   ├── test-list.integration.test.js # opt-in published/filter/order/one-query check
│   ├── test-model.test.js           # Test schema, embedded questions, answer hiding
│   ├── test-repository.integration.test.js  # opt-in embedded answer projection
│   ├── tutor-chat-routes.test.js    # student-only chat, caps, leak guard, fallback, persistence
│   ├── tutor-chat-validator.test.js # message caps/roles/questionId validation
│   ├── tutor-chat.integration.test.js # opt-in real stub provider + transcript round-trip
│   ├── tutor-service.test.js        # Socratic prompt, key resolution, leak detection, fallback
│   ├── user-model.test.js           # User schema, indexes, redaction
│   └── user-repository.integration.test.js  # opt-in real MongoDB check
├── eslint.config.js                 # Root (Node) flat config
├── jest.config.cjs                  # Jest node environment, tests/jest only
├── .prettierrc.json                 # Shared formatting
├── package.json                     # Root command delegation
└── README.md
```

Frontend test files:

- `tests/admin-test-bank-view-state.test.jsx` — `AdminTestBankViewState`, generator/draft validation, payload mapping, save/success transitions
- `tests/admin-test-bank-screen.test.jsx` — `/admin` generator, editable preview, remove, unpublished draft POST, errors/retry
- `tests/auth-validation.test.jsx` — validation Contract
- `tests/auth-portal.test.jsx` — route, role, API, session, and consent behaviour
- `tests/auth-context.test.jsx` — session restore, login/register, logout, and 401 state
- `tests/axios-client.test.jsx` — Bearer header and error normalization
- `tests/exam-screen.test.jsx` — palette, flags, autosave status, recovery banner, confirmation dialog
- `tests/exam-save-buffer.test.jsx` — debounce collapse, flush, dispose, subscriptions
- `tests/exam-audio-player.test.jsx` — two-play limit, resume, failures, restored counts, Contract parity
- `tests/exam-speaking-recorder.test.jsx` — capture, prep/record timers, TC06 block, upload/retry, busy guard, payload
- `tests/exam-view-state.test.jsx` — `ExamViewState`, timer, payload, shuffle, flags, play counts, audio URLs, storage
- `tests/tutor-chat-screen.test.jsx` — Ask AI tutor buttons, drawer focus/Escape, pending, follow-ups, fallback/error/retry, per-question history
- `tests/tutor-chat-view-state.test.jsx` — `TutorChatViewState`, server-pinned caps, request windowing, reply/fallback/error/retry transitions
- `tests/speaking-recorder-utils.test.jsx` — timer/MIME/size/filename/path rules pinned to the server Contract
- `tests/goal-cadence.test.jsx` — deadline parsing, remaining days, and task caps
- `tests/goal-screen.test.jsx` — B1/B2 form, validation, request body, roadmap summary
- `tests/goal-view-state.test.jsx` — `GoalViewState` transitions and validation
- `tests/history-screen.test.jsx` — loading/empty/error/refresh, skill cards/trends, attempts, feedback, student guard
- `tests/history-view-state.test.jsx` — `HistoryViewState`, payload validation, skill aggregation, feedback extraction, labels
- `tests/lecturer-screen.test.jsx` — queue states, readers, selection, client validation, exact PATCH body, success/error/refresh
- `tests/lecturer-view-state.test.jsx` — `LecturerViewState`, payload validation, grade validation, transitions, media URL guards
- `tests/placement-screen.test.jsx` — all-type runner (writing/speaking/listening/ordering/short fields), navigation, finish gate, full submission payload, summary, retry
- `tests/placement-view-state.test.jsx` — `PlacementViewState` v2, all-type answer shapes, sentence moves, play limit, versioned hydration, submission mapping
- `tests/protected-route.test.jsx` — unauthenticated, wrong-role, and allowed-role routes
- `tests/screen-fixtures.jsx` — shared student/lecturer/admin sessions, diagnostic, exam, and submission fixtures
- `tests/setup.js` — Testing Library cleanup and matchers
- `vitest.config.mjs` — jsdom, React/Axios dedupe, and `tests/**/*.test.jsx` discovery

QA test files:

- `tests/jest/auth-controller.test.js` — TC01–TC03 controller and middleware units
- `jest.config.cjs` — Jest node environment and `tests/jest/**/*.test.js` discovery
- `postman/collections/aptis-go-auth/` — TC01–TC03 live API requests and assertions

Auth portal modules:

- `client/src/auth/authValidation.js` — email, password, student ID, and consent rules
- `client/src/auth/apiClient.js` — Axios instance, Bearer request interceptor, 401 handling
- `client/src/auth/api.js` — `/api/auth` request wrappers and `ApiError` re-export
- `client/src/auth/AuthProvider.jsx` — session context, login/register/logout
- `client/src/auth/ProtectedRoute.jsx` — role-based navigation guard
- `client/src/auth/authStorage.js` — tab-scoped session persistence
- `client/src/auth/AuthLayout.jsx`, `RoleSelector.jsx`, `FormField.jsx`, `PasswordField.jsx`, `ConsentField.jsx`, `AuthAlert.jsx`
- `client/src/pages/LoginPage.jsx`, `RegisterPage.jsx`, `WorkspacePage.jsx`, `AccessDeniedPage.jsx`

Student screen modules:

- `client/src/app/StudentShell.jsx` — student header, navigation (Workspace, Dashboard, Diagnostic, Goal, History), and sign out
- `client/src/app/Brand.jsx` — shared logo block used by both layouts
- `client/src/app/LecturerShell.jsx` — lecturer header, review-queue navigation, and sign out
- `client/src/history/historyViewState.js` — pure `HistoryViewState`, payload validation, skill history, feedback helpers
- `client/src/history/HistoryPage.jsx`, `api.js`
- `client/src/lecturer/lecturerViewState.js`, `LecturerReviewPage.jsx`, `api.js`, `mediaUrl.js`
- `client/src/placement/placementViewState.js` — pure `PlacementViewState` helpers
- `client/src/placement/placementProgressStorage.js` — versioned sessionStorage mirror
- `client/src/placement/PlacementPage.jsx`, `PlacementQuestionCard.jsx`, `api.js`
- `client/src/goals/goalViewState.js` — pure `GoalViewState` helpers
- `client/src/goals/goalCadence.js` — deadline, remaining days, and task caps
- `client/src/goals/GoalsPage.jsx`, `api.js`

## Getting started

### Prerequisites

- Node.js **20.19 or newer** (verified on v24.10.0)
- npm **10 or newer**
- Git

### Install

```bash
git clone <repository-url>
cd Final-Year-Project-AptisGo
npm run install:all
```

`install:all` installs the root tooling plus the independent `client/` and
`server/` dependency trees. Each app keeps its own lockfile.

### Configure the server environment

```bash
cp server/.env.example server/.env
```

Set `MONGODB_URI` in `server/.env` to your Atlas connection string:

```text
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/aptis-go?retryWrites=true&w=majority
```

The API **fails fast** (exit code 1) when `MONGODB_URI` is missing or does not
start with `mongodb://` / `mongodb+srv://`. Never commit `server/.env`; it is
already ignored. In Atlas, add your current IP under **Network Access**.

Set a JWT signing secret of at least 32 characters:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

```text
JWT_SECRET=<paste-the-generated-value>
JWT_EXPIRES_IN=1h
```

The API also **fails fast** when `JWT_SECRET` is missing or shorter than 32
characters.

Uploaded recordings are written to `server/uploads/audio` by default. Override
the location with `AUDIO_UPLOAD_DIR` (absolute or relative to the process cwd):

```text
AUDIO_UPLOAD_DIR=E:\aptis-go-uploads\audio
```

The directory is created on the first upload, is gitignored, and is served at
`/uploads/audio/...`. The API does not need it to exist at boot.

The optional AI provider runtime is disabled by default. Set `AI_ENABLED=true`
plus `AI_BASE_URL`, `AI_MODEL`, and (for cloud providers) `AI_API_KEY` in
`server/.env`; see [AI provider runtime](#ai-provider-runtime) for provider
values and the `GET /api/ai/health` probe.

### Seed the demo database

The repository ships an idempotent seed for the accounts and papers used in the
demo. It upserts, never deletes, and refuses non-loopback hosts unless
`--allow-remote` is passed.

```bash
# Windows — local MongoDB instead of the Atlas URI in server/.env
$env:MONGODB_URI="mongodb://127.0.0.1:27017/aptis-go-demo"
npm run seed:demo

# see what would change without writing
npm run seed:demo -- --dry-run

# a shared cluster requires an explicit opt-in
npm run seed:demo -- --allow-remote
```

| Account                 | Role       | Student id     |
| ----------------------- | ---------- | -------------- |
| `student@aptisgo.demo`  | `student`  | `STU-2026-001` |
| `lecturer@aptisgo.demo` | `lecturer` | —              |
| `admin@aptisgo.demo`    | `admin`    | —              |

The default password is `Placement2026!`; set `DEMO_SEED_PASSWORD` to override
it (8–72 bytes). Every run re-hashes and re-sets the three demo passwords, so a
hand-edited account is repaired, while a placement result stored on the student
is preserved. The plaintext is never stored in MongoDB.

| Paper (all published)         | Type         | Target | Minutes | Items |
| ----------------------------- | ------------ | ------ | ------- | ----- |
| `Placement Diagnostic (demo)` | `diagnostic` | B2     | 25      | 5     |
| `Mock Exam B2 (demo)`         | `mock`       | B2     | 40      | 8     |
| `Practice Booster B1 (demo)`  | `practice`   | B1     | 20      | 4     |

The mock paper covers all seven question types (`mcq_single`,
`dropdown_match`, `dropdown_cloze`, `sentence_order`, `short_fields`,
`essay_text`, `audio_record`), so every renderer can be demonstrated. The
placement paper intentionally has no Speaking question; its Writing item is a
short 20–30-word email prompt. Listening items point at
`client/public/audio/demo-listening.wav`. The command prints the
`/tests/:id` deep link for each paper; `GET /api/tests` now also lists all three
published papers, filtered by `type`.
Goals, study plans, and submissions are intentionally not seeded.

### Run both applications

```bash
# Terminal 1 — Express API on http://localhost:5000
npm run dev:server

# Terminal 2 — React SPA on http://localhost:5173
npm run dev:client
```

The Vite dev server proxies `/api` and `/uploads` to `http://localhost:5000`
(override `VITE_API_PROXY`). Open `http://localhost:5173/login` or
`http://localhost:5173/register` to use the authentication portal; signed-in
users are redirected to `/student`, `/lecturer`, or `/admin`. The client reads
`VITE_API_URL` only when you need to bypass the proxy; stored audio URLs then
resolve against that origin. Any valid email address is accepted; the forms
suggest `name@fpt.edu.vn` but do not require that domain.

### Quality gates

```bash
npm test                        # API unit, Contract, and scaffold tests
npm run test:ui                 # React auth, Axios, and route-guard tests
npm run test:jest               # TC01-TC03 Jest controller/middleware units
npm run lint                    # root, client, and server ESLint
npm run format:check            # Prettier verification
npm --prefix client run build   # production SPA build to client/dist

# NFR01 latency profile (needs a local MongoDB or Atlas)
$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"
node --test tests/submission-latency-profile.integration.test.js

# demo seed round-trip (same test database)
node --test tests/seed-demo.integration.test.js
```

Expected test result (database integration tests are skipped without
`MONGODB_TEST_URI`):

```text
ℹ tests 279
ℹ pass 264
ℹ fail 0
ℹ skipped 15
```

The latency profile runs 40 sequential submissions plus 5 virtual users × 8
submissions, reports `min / p50 / p90 / p95 / p99 / max / mean`, checks one
`Test.findOne` per request, and fails if either p95 reaches 500 ms.
`PROFILE_REQUESTS`, `PROFILE_VUS`, and `PROFILE_ITERATIONS` scale the run.

Expected UI result:

```text
ℹ tests 197
ℹ pass 197
ℹ fail 0
```

Expected Jest result:

```text
Test Suites: 1 passed, 1 total
Tests:       7 passed, 7 total
```

With `MONGODB_TEST_URI` set (local MongoDB or Atlas), `npm test` reports
**181 passed, 0 failed, 0 skipped**. Run the real-database check against Atlas or
a local MongoDB:

```bash
# bash
MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test" node --test tests/user-repository.integration.test.js

# PowerShell
$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"; node --test tests/user-repository.integration.test.js
```

> Quote the glob. On some shells `tests/*.test.js` is expanded before Node sees
> it; passing the pattern to Node keeps the command portable.

### Run the Postman auth collection

Start the API against a test database, then run the Git-native collection:

```bash
# Terminal 1 (PowerShell example)
$env:MONGODB_URI="mongodb://127.0.0.1:27017/aptis-go-qa"
$env:JWT_SECRET="<at-least-32-characters>"
$env:PORT="5000"
npm run dev:server

# Terminal 2
postman collection lint postman/collections/aptis-go-auth
postman collection run postman/collections/aptis-go-auth \
  --env-var baseUrl=http://127.0.0.1:5000
```

The collection runs five requests and 11 assertions. It covers TC01
registration, TC02 duplicate email, TC03 login, and the two login negatives.
The STP's lecturer-workspace `403` is covered against the real
`/api/submissions/lecturer/pending` route by `tests/submission-lecturer-routes.test.js`
and the integration suite; the shared guard returns `{ "error": "Forbidden" }`.

### Open the prototype

```bash
# Windows
start prototype/prototype.html

# macOS
open prototype/prototype.html
```

There is no server build step: Express runs directly on Node. The client is
built with Vite for production.

## Testing

| Suite                         | Command                                                                                 | Scope                                                                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Contract                      | `node --test "tests/*.test.js"`                                                         | Core scaling, full and partial CEFR profiles, borderline elevation, question validation, word limits, timers, plays       |
| Scaffold                      | `node --test "tests/*.test.js"`                                                         | Client/server paths, manifest scripts and engines, flat ESLint configs, Prettier Contract                                 |
| Server health                 | `node --test "tests/*.test.js"`                                                         | `GET /api/health` response Contract, 404 Contract, hidden Express fingerprint                                             |
| AI provider runtime           | `node --test "tests/*.test.js"`                                                         | Env config, URL/headers/body, content parsing, retry matrix, 20 s timeout abort, readable errors, health output           |
| AI provider integration       | `node --test "tests/ai-provider.integration.test.js"`                                   | Real `fetch` against a local OpenAI-compatible stub: success, 500→200 retry, health, timeout abort, no-key Ollama         |
| AI health route               | `node --test "tests/*.test.js"`                                                         | `GET /api/ai/health` public disabled/enabled/reachable/unreachable, minimal real call, env-driven, no secret leak         |
| Question provenance schema    | `node --test "tests/*.test.js"`                                                         | Hint `explanation`, `aiGenerated`, `model`, `promptVersion` defaults/trimming/visibility, backward compatibility          |
| AiTutorTurn schema            | `node --test "tests/*.test.js"`                                                         | Required refs/role/content, defaults, latency bounds, blocked cast, createdAt-only, indexes, exported roles               |
| AiTutorTurn integration       | `node --test "tests/*.test.js"`                                                         | Opt-in Test provenance persistence, ordered transcript turns, answer hiding, index creation, cleanup                      |
| Tutor chat validator          | `node --test "tests/*.test.js"`                                                         | questionId, non-empty messages, 10-message/1,000-char caps, user/assistant roles, trimming, malformed entries             |
| Tutor service                 | `node --test "tests/*.test.js"`                                                         | Socratic/strict prompts, public context no key/explanation, option key resolution, leak guard, fallback helper            |
| Tutor chat routes             | `node --test "tests/*.test.js"`                                                         | Student guard, 400 caps, 404 missing, clean AI, strict retry, blocked/unblocked fallback, all-turn persistence            |
| Tutor chat integration        | `node --test "tests/*.test.js"`                                                         | Opt-in local provider + DB: public context, key-after-generation guard, retry/fallback, transcript docs                   |
| AI verification (offline)     | `node --test "tests/*.test.js"`                                                         | Stub-provider 5-tutor/6-generator run, leak/valid rates, p95, failure exits, dated report, secret redaction               |
| AI verification (live)        | `npm run verify:ai`                                                                     | Live provider gate: 5 tutor conversations (2 adversarial), 6 generated questions, metrics + report, non-zero on failure   |
| Placement writing marker      | `node --test "tests/*.test.js"`                                                         | Compact short-email prompt, 1,200-char truncation, 80-token/temp-0 request, strict JSON score, pending fallback           |
| Question generator validator  | `node --test "tests/*.test.js"`                                                         | Skill/part/type/CEFR enums, trimmed topic cap, integer count 1-10, malformed bodies, unknown fields                       |
| Question generator service    | `node --test "tests/*.test.js"`                                                         | Per-type prompt shape/constraints, JSON extraction, JayContract + key integrity, retry-once/dropped semantics             |
| Question generator routes     | `node --test "tests/*.test.js"`                                                         | Admin-only guard, 400 before provider, exact `{ questions, dropped }`, retry, malformed output, 503 provider failures     |
| Database                      | `node --test "tests/*.test.js"`                                                         | Pool defaults and bounds, URI scheme rejection, safe disconnect                                                           |
| User schema                   | `node --test "tests/*.test.js"`                                                         | Required fields, email normalization, enums, indexes, password hashing, JSON redaction                                    |
| Test schema                   | `node --test "tests/*.test.js"`                                                         | Embedded question arrays, enums, defaults, nested answer hiding, `type` + placement indexes                               |
| Placement routes              | `node --test "tests/*.test.js"`                                                         | Student-only JWT guard, lecturer/admin `403`, and placement index Contract                                                |
| Placement controller          | `node --test "tests/*.test.js"`                                                         | `404 Placement test not found` when no published diagnostic exists                                                        |
| ObjectId validator            | `node --test "tests/*.test.js"`                                                         | 24-hex accept, string-only rule, rejection of instance/buffer/non-hex values                                              |
| Test detail controller        | `node --test "tests/*.test.js"`                                                         | `400` without a DB read, published-only filter, answer exclusion, `404`, `200`, allowlist serializer                      |
| Test detail routes            | `node --test "tests/*.test.js"`                                                         | Student-only guard, lecturer/admin `403`, invalid id `400`, `/placement` precedence                                       |
| Test list validator           | `node --test "tests/*.test.js"`                                                         | Optional type, canonical values, placement alias, unknown/empty/repeated rejection                                        |
| Test list controller          | `node --test "tests/*.test.js"`                                                         | 400 before DB, published filter, alias mapping, projection, sort, summary, empty list                                     |
| Test list routes              | `node --test "tests/*.test.js"`                                                         | Student-only guard, lecturer/admin `403`, type `400`, envelope, `/placement` + `/:id` precedence                          |
| Test authoring validator      | `node --test "tests/*.test.js"`                                                         | Test/question defaults, TC10 prompt, all seven types, ids, options/answers, bounds, unknown-field allowlist               |
| Test authoring controller     | `node --test "tests/*.test.js"`                                                         | Create/update/read ordering, allowlist payload, question-id preservation, 404, admin serializer answers                   |
| Test authoring routes         | `node --test "tests/*.test.js"`                                                         | Admin-only guards on POST/PUT/admin GET, TC10 400, invalid id 400, 404, 201/200 responses                                 |
| Test authoring integration    | `node --test "tests/*.test.js"`                                                         | Opt-in create draft → admin read → publish/update preserving ids → student answer-free detail → cleanup                   |
| Diagnostic evaluation         | `node --test "tests/*.test.js"`                                                         | 0-50 validation, A1-C1 boundaries, Core modifier, lowest-skill resolution, partial placement mode                         |
| Goal validator                | `node --test "tests/*.test.js"`                                                         | Deadline presence, certificate enum, cadence bounds, defaults                                                             |
| Roadmap generator             | `node --test "tests/*.test.js"`                                                         | Date-only parsing, past/too-far rejection, remaining days, task rotation, caps                                            |
| Goal routes                   | `node --test "tests/*.test.js"`                                                         | Student-only guard, lecturer/admin `403`, body and deadline `400` Contracts                                               |
| Goal schema                   | `node --test "tests/*.test.js"`                                                         | Target certificate enum, deadline cast, defaults, unique student index                                                    |
| StudyPlan schema              | `node --test "tests/*.test.js"`                                                         | Embedded daily tasks, skill enum, points/completion defaults, unique student/day index                                    |
| Study plan progress           | `node --test "tests/*.test.js"`                                                         | One-decimal percent, clamping, zero totals, point totals, non-boolean completion flags                                    |
| Study plan validator          | `node --test "tests/*.test.js"`                                                         | Boolean-only `isCompleted`, JSON-object body, 24-hex task id rule                                                         |
| Study plan routes             | `node --test "tests/*.test.js"`                                                         | Student-only guard, lecturer/admin `403`, invalid id `400`, body `400` Contracts                                          |
| Study plan schedule           | `node --test "tests/*.test.js"`                                                         | UTC day derivation, midnight rollover, clamping to stored days, invalid input                                             |
| Study plan today              | `node --test "tests/*.test.js"`                                                         | `GET /api/study-plans/today` payload, `404` paths, cross-student isolation, stale-goal clamp                              |
| Submission schema             | `node --test "tests/*.test.js"`                                                         | Required refs, status enum, score defaults/bounds, detail enums, word count, feedback cap, indexes, Contracts             |
| Submission integration        | `node --test "tests/*.test.js"`                                                         | Opt-in detail persistence, null grading scores, lecturer score/feedback update                                            |
| Auto-marking service          | `node --test "tests/*.test.js"`                                                         | Per-type marks, dropdown partial credit, 0-50 scaling, rounding, status, total score, determinism                         |
| Submission validator          | `node --test "tests/*.test.js"`                                                         | Body ids, per-type answer shapes, duplicate/unknown questions, mediaUrl exclusivity, length caps; grade body rules        |
| Submission controller         | `node --test "tests/*.test.js"`                                                         | 400 before the DB, answer-key projection, published-only lookup, 404, persisted result, diagnostic CEFR, summary          |
| Submission routes             | `node --test "tests/*.test.js"`                                                         | Student-only guard, lecturer/admin `403`, body `400`, unknown test `404`                                                  |
| Student history controller    | `node --test "tests/*.test.js"`                                                         | Token-scoped filter, newest sort, prompt populate, allowlisted feedback, currentLevel, empty envelope                     |
| Student history routes        | `node --test "tests/*.test.js"`                                                         | Bearer `401`, lecturer/admin `403`, student `200`, ignored query filters, empty envelope                                  |
| Student history integration   | `node --test "tests/*.test.js"`                                                         | Opt-in cross-student isolation, newest-first order, graded feedback, null pending scores, currentLevel                    |
| Grade validator               | `node --test "tests/*.test.js"`                                                         | Grades array shape, 24-hex ids, 0-50 finite scores, optional/trimmed feedback, 2,000-char cap, ignored client totals      |
| Grading service               | `node --test "tests/*.test.js"`                                                         | Manual-detail mirror, per-skill rounded mean, manual/total scores, unknown/auto/duplicate/missing grade errors            |
| Lecturer controller           | `node --test "tests/*.test.js"`                                                         | Queue filter/sort/populate/serializer, 404/409/race, persistence, diagnostic CEFR update and partial-skill skip           |
| Lecturer routes               | `node --test "tests/*.test.js"`                                                         | Bearer/student `403` on both routes (TC03), admin allowed, invalid id/body `400`, unknown submission `404`, PATCH `200`   |
| Lecturer integration          | `node --test "tests/*.test.js"`                                                         | Opt-in TC07 pending queue with prompts, FIFO order, TC08 completion, conflict, diagnostic CEFR baseline swap              |
| Auth validator                | `node --test "tests/*.test.js"`                                                         | Register/login normalization, bounds, forced server fields                                                                |
| JWT                           | `node --test "tests/*.test.js"`                                                         | Claims, expiry, tamper/wrong-secret rejection, secret strength                                                            |
| Auth routes                   | `node --test "tests/*.test.js"`                                                         | 400 Contracts for register/login without a database                                                                       |
| RBAC middleware               | `node --test "tests/*.test.js"`                                                         | Bearer parsing, invalid/expired tokens, role allow/deny, 401/403 Contracts, config errors                                 |
| NoSQL sanitizer               | `node --test "tests/*.test.js"`                                                         | Operator/dotted-key rewriting, nested body data, Express 5 compatibility, ordinary requests                               |
| Error handler                 | `node --test "tests/*.test.js"`                                                         | JSON parse, payload limit, validation, cast, duplicate key, generic 500, headersSent, 404 Contract                        |
| Audio upload config           | `node --test "tests/*.test.js"`                                                         | 10 MB cap, MIME normalization/alias, UUID filenames, env-resolved directory                                               |
| Audio upload routes           | `node --test "tests/*.test.js"`                                                         | Student guard, 400/403/413 Contracts, 10 MB boundary, unsafe names, static type/CORP                                      |
| Speaking recorder rules       | `npm run test:ui`                                                                       | JayContract timers, MIME/base/extension, 10 MB cap, TC06 string, filename and URL guards                                  |
| Auth validation               | `npm run test:ui`                                                                       | Any-email acceptance, password/student-ID bounds, role and consent rules                                                  |
| Auth portal                   | `npm run test:ui`                                                                       | `/login`, `/register`, role mismatch, API calls, session save, redirects, sign out                                        |
| Axios client                  | `npm run test:ui`                                                                       | Bearer request header, 401 session clearing, server/network `ApiError` normalization                                      |
| Auth context                  | `npm run test:ui`                                                                       | Session restore, login/register, logout, role mismatch, 401 state reset                                                   |
| Protected routes              | `npm run test:ui`                                                                       | Unauthenticated redirect, wrong-role denial, allowed roles, role-home redirect, access-denied recovery                    |
| Placement ViewState           | `npm run test:ui`                                                                       | All seven answer types, sentence moves/fixed anchors, play limit, v2 hydration, finish gate, submission mapping           |
| Placement screen              | `npm run test:ui`                                                                       | Test load, navigation, answer retention, short writing, AI writing score summary, full submit, fallback, retry            |
| Goal cadence                  | `npm run test:ui`                                                                       | UTC end-of-day parsing, remaining days, tasks per day, preview caps, API validation messages                              |
| Goal ViewState                | `npm run test:ui`                                                                       | B1/B2 targets, deadline and minutes validation, submit/success/error transitions                                          |
| Goal screen                   | `npm run test:ui`                                                                       | B1/B2 selector, deadline picker, blocked submissions, request body, roadmap summary, server details, captured answers     |
| Dashboard ViewState           | `npm run test:ui`                                                                       | Payload validation, load/empty/error transitions, pending lock, confirmed task updates, day summary                       |
| Dashboard screen              | `npm run test:ui`                                                                       | Today checklist, progress bars, PATCH toggle, pending lock, failed toggle, empty state, retry, completion message         |
| History ViewState             | `npm run test:ui`                                                                       | Payload validation, loading/ready/empty/error transitions, skill aggregation/awaiting counts, feedback extraction, labels |
| History screen                | `npm run test:ui`                                                                       | Loading/empty/error/retry/refresh, skill cards/bars/trends, attempts/scores/feedback, pending wording, student guard      |
| Exam ViewState                | `npm run test:ui`                                                                       | Payload validation, deadline math, countdown, shuffle, flags, palette, plays, audio URLs, payload/storage                 |
| Exam screen                   | `npm run test:ui`                                                                       | Load + countdown, palette totals, flag toggles, jump/focus, exact POST body, auto-submit once, restore                    |
| Tutor ViewState               | `npm run test:ui`                                                                       | Server-pinned caps, per-question state, request windowing, send/reply/fallback/error/retry, send-disabled rules           |
| Tutor chat screen             | `npm run test:ui`                                                                       | Ask AI tutor per card, drawer focus/Escape/return focus, pending, history/follow-ups, fallback notices, error retry       |
| Speaking recorder screen      | `npm run test:ui`                                                                       | Prep/record timers, auto-stop, multipart upload, TC06 block, retry/re-record, permission, busy guard, restored URL        |
| Listening player              | `npm run test:ui`                                                                       | Two-play cap, pause/resume, post-end replay, disabled control, blocked autoplay, restored counts, JayContract parity      |
| Exam save buffer              | `npm run test:ui`                                                                       | Debounce collapse, newest-state write, flush without double write, dispose, snapshot subscriptions, factory guards        |
| Submit confirmation           | `npm run test:ui`                                                                       | Summary counts, unanswered warning, default focus, Tab trap, Escape/backdrop cancel, focus return, confirm posts once     |
| Lecturer ViewState            | `npm run test:ui`                                                                       | Server-pinned bounds, payload validation, drafts/selection, grade validation, success/error/empty transitions, URL guard  |
| Lecturer review screen        | `npm run test:ui`                                                                       | Queue loading/empty/error/retry/refresh, readers, selection drafts, client block, exact PATCH body/auth, confirm, failure |
| Admin test bank ViewState     | `npm run test:ui`                                                                       | Server-pinned generator caps, validation, preview edits, answer-key rules, MCQ index mapping, save states                 |
| Admin test bank screen        | `npm run test:ui`                                                                       | `/admin` generator POST, editable preview/remove, draft POST with `isPublished: false`, pending/error/retry, success      |
| Auth unit (TC01–TC03)         | `npm run test:jest`                                                                     | Register happy/validation/duplicate, login happy/negative, lecturer role guard                                            |
| Auth API (TC01–TC03)          | `postman collection run postman/collections/aptis-go-auth`                              | Live registration, duplicate email, login, wrong password, unknown email; 11 assertions                                   |
| Auth round-trip               | `MONGODB_TEST_URI=... node --test tests/auth.integration.test.js`                       | Register 201, role forcing, bcrypt, duplicate 409, login 200/401, token claims                                            |
| Mongo round-trip              | `MONGODB_TEST_URI=... node --test tests/user-repository.integration.test.js`            | Real MongoDB save, bcrypt hash, `UNTESTED` default, duplicate-email rejection                                             |
| Test round-trip               | `MONGODB_TEST_URI=... node --test tests/test-repository.integration.test.js`            | Default read omits embedded answers; explicit projection returns them for grading                                         |
| Goal/plan round-trip          | `MONGODB_TEST_URI=... node --test tests/goal-study-plan.integration.test.js`            | Unique goal per student; embedded task defaults and completion persistence                                                |
| Goal roadmap round-trip       | `MONGODB_TEST_URI=... node --test tests/goal-roadmap.integration.test.js`               | Goal upsert, remaining-day plans, task rotation, no duplicate days, past-deadline preservation                            |
| Placement round-trip          | `MONGODB_TEST_URI=... node --test tests/placement.integration.test.js`                  | 50-question diagnostic, hidden answers, one query, <500 ms response (NFR01)                                               |
| Test detail round-trip        | `MONGODB_TEST_URI=... node --test tests/test-detail.integration.test.js`                | Published test by id, unpublished/unknown `404`, hidden nested answers, one query, <500 ms                                |
| Test list round-trip          | `MONGODB_TEST_URI=... node --test tests/test-list.integration.test.js`                  | Published-only list, type filter + alias, newest-first order, hidden answers, one query, <500 ms                          |
| Submission marking round-trip | `MONGODB_TEST_URI=... node --test tests/submission-marking.integration.test.js`         | Mixed/objective attempts, stored details, deterministic retakes, one query, <500 ms (FR04/NFR01)                          |
| Latency stats                 | `node --test tests/latency-stats.test.js`                                               | Nearest-rank p50/p90/p95/p99, single sample, unsorted input, fractional ms, empty/invalid rejection                       |
| Submission latency profile    | `MONGODB_TEST_URI=... node --test tests/submission-latency-profile.integration.test.js` | 40 sequential + 5 VUs × 8 writes, full percentile report, one read per request, p95 < 500 ms gate (NFR01)                 |
| Demo seed data                | `node --test tests/seed-demo-data.test.js`                                              | Account roles, question shapes, seven-type coverage, stable ids, CLI flags, loopback-host guard                           |
| Demo seed round-trip          | `MONGODB_TEST_URI=... node --test tests/seed-demo.integration.test.js`                  | Double-run idempotency, bcrypt passwords, unchanged ids, no duplicate papers, dry-run writes nothing                      |
| Diagnostic round-trip         | `MONGODB_TEST_URI=... node --test tests/diagnostic-evaluation.integration.test.js`      | Full and placement `User.currentLevel` persistence, provisional profile, non-mutation, 404 user                           |
| Task completion round-trip    | `MONGODB_TEST_URI=... node --test tests/study-plan-task-completion.integration.test.js` | Embedded flag persistence, plan/roadmap percentages, idempotent retry, cross-student `404`                                |

TDD is mandatory: write the failing test first, confirm the failure, implement,
then re-run. Do not weaken a test to make a suite pass.

## Branching model

Git Flow with short-lived feature branches named after the ticket
(`feature/AP-<id>`), integrated into `develop`, and released to `main` with a
version tag.

```mermaid
gitGraph
    commit id: "docs: architecture"
    commit id: "docs: schema + API"
    commit id: "docs: standardize names"
    branch develop
    checkout develop
    branch feature/AP-14
    commit id: "AP-14"
    commit id: "AP-14"
    commit id: "AP-14"
    checkout develop
    merge feature/AP-14
    branch feature/AP-15
    commit id: "AP-15"
    commit id: "AP-15"
    commit id: "AP-15"
    checkout develop
    merge feature/AP-15
    branch feature/AP-16
    commit id: "AP-16"
    commit id: "AP-16"
    checkout develop
    merge feature/AP-16
    checkout main
    merge develop tag: "v0.1.0"
```

| Branch            | Purpose                                                           |
| ----------------- | ----------------------------------------------------------------- |
| `main`            | Released, tagged history only (`v0.1.0` for Sprint 1)             |
| `develop`         | Integration branch for the next release                           |
| `feature/AP-<id>` | One ticket, branched from `develop`, merged back via pull request |

## Documentation

| File                                                          | Contents                                                        |
| ------------------------------------------------------------- | --------------------------------------------------------------- |
| `docx/01_SRS_Project_Overview.md`                             | Scope, roles, KPIs                                              |
| `docx/02_SAD_System_Architecture.md`                          | C4 views, containers, components                                |
| `docx/03_DDS_Database_Schema.md`                              | Mongoose schemas                                                |
| `docx/04_ADS_API_Specification.md.md`                         | REST endpoints                                                  |
| `docx/05_CSG_Coding_Standards.md`                             | Security and coding directives                                  |
| `docx/06_BRD_MoSCoW_and_User_Stories.md.md`                   | Requirements and user stories                                   |
| `docx/07_STP_Test_Plan_and_RTM.md`                            | Test plan and traceability matrix                               |
| `design-log/#0001-aptis-format-alignment.md`                  | Aptis format and scoring decisions                              |
| `design-log/#0002-client-server-scaffold.md`                  | AG-101 scaffold, lint, and format decisions                     |
| `design-log/#0003-mongodb-pool-user-schema.md`                | AG-102 pool, User schema, and password decisions                |
| `design-log/#0004-auth-controller-jwt.md`                     | AG-103 register/login and JWT decisions                         |
| `design-log/#0005-rbac-middleware.md`                         | AG-104 verifyToken and role-guard decisions                     |
| `design-log/#0006-nosql-sanitization-error-handler.md`        | AG-105 sanitization and error Contract                          |
| `design-log/#0007-authentication-portal.md`                   | AG-106 auth portal, role, email, and consent                    |
| `design-log/#0008-auth-context-axios-protected-routes.md`     | AG-107 AuthContext, Axios JWT, and route guards                 |
| `design-log/#0009-jest-postman-auth-tests.md`                 | AG-108 Jest and Postman TC01–TC03 evidence                      |
| `design-log/#0010-accept-any-valid-email.md`                  | Any-email validation with optional `@fpt.edu.vn`                |
| `design-log/#0011-integrate-aptis-logo.md`                    | Aptis logo assets and transparent backgrounds                   |
| `design-log/#0012-test-schema-embedded-questions.md`          | AG-201 embedded Test/Question schema and NFR02                  |
| `design-log/#0013-goal-study-plan-schemas.md`                 | AG-202 Goal and StudyPlan schemas                               |
| `design-log/#0014-placement-diagnostic-endpoint.md`           | AG-203 placement endpoint, NFR01, and NFR02                     |
| `design-log/#0015-diagnostic-cefr-evaluation.md`              | AG-204 CEFR evaluation and `currentLevel` update                |
| `design-log/#0016-goal-roadmap-generator.md`                  | AG-205 goal upsert, remaining days, and daily tasks             |
| `design-log/#0017-study-plan-task-completion.md`              | AG-206 task completion and derived progress                     |
| `design-log/#0018-diagnostic-placement-and-goal-screens.md`   | AG-207 placement runner and goal setting screens                |
| `design-log/#0019-student-dashboard-today-roadmap.md`         | AG-208 today dashboard read and checklist                       |
| `design-log/#0020-submission-schema.md`                       | AG-301 submission details, scores, and status                   |
| `design-log/#0021-test-detail-endpoint.md`                    | AG-302 single-test delivery and hidden answers                  |
| `design-log/#0022-submission-auto-marking.md`                 | AG-303 deterministic R/L/G marking and scores                   |
| `design-log/#0023-timed-mock-exam-screen.md`                  | AG-304 timed mock exam, countdown, and auto-submit              |
| `design-log/#0024-exam-question-palette.md`                   | AG-305 palette states, flags, and question jumping              |
| `design-log/#0025-listening-audio-player.md`                  | AG-306 two-play listening player and play counts                |
| `design-log/#0026-autosave-buffer-and-submit-confirmation.md` | AG-307 autosave buffer and submit confirmation                  |
| `design-log/#0027-submission-latency-profile.md`              | AG-308 NFR01 submission latency profile                         |
| `design-log/#0028-demo-seed-script.md`                        | AG-401 demo accounts and question-bank seed                     |
| `design-log/#0029-placement-cefr-close.md`                    | AG-402 placement marking and provisional CEFR                   |
| `design-log/#0030-test-list-endpoint.md`                      | AG-403 test list contract and placement alias                   |
| `design-log/#0031-audio-upload-endpoint.md`                   | AG-404 Multer audio upload and 10 MB cap                        |
| `design-log/#0032-speaking-capture-upload.md`                 | AG-405 MediaRecorder capture, upload, and payload               |
| `design-log/#0033-lecturer-queue-and-grade-endpoints.md`      | AG-406 lecturer pending queue and grade endpoint                |
| `design-log/#0034-lecturer-review-workspace.md`               | AG-407 lecturer review workspace at `/lecturer`                 |
| `design-log/#0035-student-results-skill-history.md`           | AG-408 student results, history API, and skill trend screen     |
| `design-log/#0036-admin-test-bank-authoring.md`               | AG-409 admin test create/edit and admin authoring read          |
| `design-log/#0037-ai-provider-runtime.md`                     | AG-501 env-driven OpenAI-compatible provider and health         |
| `design-log/#0038-ai-tutor-schema-and-question-provenance.md` | AG-502 question hint/provenance and AiTutorTurn schema          |
| `design-log/#0039-socratic-tutor-chat-api.md`                 | AG-503 Socratic tutor chat API, leak guard, persistence         |
| `design-log/#0040-tutor-chat-exam-screen.md`                  | AG-504 tutor chat drawer wired into `/tests/:id`                |
| `design-log/#0041-ai-question-generator-api.md`               | AG-505 admin AI question generator API, validation, retry       |
| `design-log/#0042-admin-generate-preview-save-draft.md`       | AG-506 admin generator, editable preview, and draft save        |
| `design-log/#0043-ai-verification-cli.md`                     | AG-507 live AI verification command, metrics, and report        |
| `design-log/#0044-placement-all-question-types.md`            | Placement runner parity for all question types                  |
| `design-log/#0045-placement-ai-writing-short-email.md`        | Placement instant Gemini short-email Writing score, no Speaking |

## Engineering rules

1. **Design log first.** Every substantive change starts as
   `design-log/#<number>-<title>.md` with Background, Problem, Q&A, Design,
   Implementation Plan, Examples, and Trade-offs. Append **Implementation
   Results** afterwards, including deviations.
2. **TDD.** Test first, then implementation.
3. **Strict terminology.** `ViewState`, `Contract`, and `JayContract` are the
   only accepted names for those concepts.
4. **Exact specifications.** Cite the file path, type signature, and validation
   rules for every change.
5. **Examples** use ✅ for correct and ❌ for incorrect.

## Roadmap

- [x] Sprint 1 — Aptis format alignment, Contract, prototype, Contract tests (v0.1.0)
- [x] AG-101 — Decoupled client/server scaffold with ESLint and Prettier
- [x] AG-102 — MongoDB Atlas pool and `User` schema
- [x] AG-103 — Register/login with bcrypt and stateless JWT
- [x] AG-104 — JWT verification and role-based access guards
- [x] AG-105 — NoSQL sanitization and centralized error handling
- [x] AG-106 - Authentication portal (`/login`, `/register`)
- [x] AG-107 - AuthContext, Axios JWT interceptors, and protected role routes
- [x] AG-108 - Jest unit tests and Postman assertions for TC01–TC03
- [x] AG-201 - Test schema with embedded questions and hidden correct answers
- [x] AG-202 - Goal and StudyPlan schemas with embedded daily tasks
- [x] AG-203 - Placement diagnostic endpoint (single query, <500 ms, NFR01)
- [x] AG-204 - Diagnostic CEFR evaluation and `User.currentLevel` update
- [x] AG-205 - Goal roadmap generator with remaining days and daily tasks
- [x] AG-206 - Study plan task completion with recalculated progress
- [x] AG-207 - Diagnostic placement runner and B1/B2 goal setting screens
- [x] AG-208 - Today's study roadmap dashboard with derived progress
- [x] AG-301 - Submission schema with details, hybrid scores, and status
- [x] AG-302 - Single-test delivery with answer keys hidden
- [x] AG-303 - Deterministic auto-marking for Core, Reading, and Listening
- [x] AG-304 - Timed mock exam screen with countdown and auto-submit
- [x] AG-305 - Interactive question palette with answered, unanswered, and flagged states
- [x] AG-306 - Listening audio player with the official two-play limit
- [x] AG-307 - Autosave buffer and pre-submission confirmation dialog
- [x] AG-308 - NFR01 latency profile for `POST /api/submissions`
- [x] AG-401 - Idempotent demo seed for accounts and the question bank
- [x] AG-402 - Placement submission marking and provisional CEFR persistence
- [x] AG-403 - Test list endpoint with type filtering
- [x] AG-404 - Multer audio upload endpoint (MP3/WebM, 10 MB)
- [x] AG-405 - Speaking capture with MediaRecorder, client checks, and upload
- [x] AG-406 - Lecturer pending queue and grading endpoints with diagnostic CEFR
- [x] AG-407 - Lecturer review workspace at `/lecturer` with queue and grading
- [x] AG-408 - Student results and skill history screen with history API
- [x] AG-409 - Admin test bank create/edit endpoints with authoring validation
- [x] AG-501 - Real AI provider runtime with env config, retry, timeout, and health
- [x] AG-502 - Question hint/provenance schema and AiTutorTurn transcript collection
- [x] AG-503 - Socratic tutor chat API with answer-leak guard and transcript persistence
- [x] AG-504 - Tutor chat drawer wired into the student exam question screen
- [x] AG-505 - Admin-only AI question generator API with validation and one replacement retry
- [x] AG-506 - Admin test bank generate, editable preview, and unpublished draft save
- [x] AG-507 - Live `verify:ai` provider verification with leak/valid rates, p95, and dated report
- [x] Placement runner — all question renderers in `/placement`
- [x] Placement instant score — Gemini short-email Writing marker, no Speaking in placement, provisional 3-skill CEFR
- [ ] Sprint 2 - Express API and Mongoose models per ADS/DDS
- [ ] Sprint 3 — Student SPA: placement, goals, study plan
- [ ] Sprint 4 — Lecturer workspace and hybrid grading pipeline
- [ ] Sprint 5 — Admin question bank and analytics, UAT
