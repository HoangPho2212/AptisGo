# Design Log #0036: Admin Test Bank - Create and Edit Tests (AG-409)

**Ticket:** AG-409 [BE] - Admin test bank: create/edit tests
**Status:** Proposed
**Depends on:** #0012 (embedded Test/Question schema), #0021 (student test detail), #0028 (demo seed validation), #0029 (test list)
**Related:** ADS section 3 (`POST /api/tests`, `PUT /api/tests/:id`), FR08, TC10, NFR02

## 1. Background

`Test` embeds its questions as `DocumentArray` of `QuestionSubDocSchema` (#0012),
with answer-bearing fields hidden by `select: false`:

- `questions.correctAnswer` (Mixed),
- `questions.dropdownSets.correctAnswer` (String).

The only test routes today are student-only reads:

- `GET /api/tests` (published summaries),
- `GET /api/tests/placement`,
- `GET /api/tests/:id` (published, answer-free detail).

The ADS defines admin authoring:

> `POST /api/tests` - [Admin Only] Create new exam with sub-document question
> array[cite: 1].
>
> `PUT /api/tests/:id` - [Admin Only] Update test or nested questions[cite: 1].
>
> `DELETE /api/tests/:id` - [Admin Only] Delete test[cite: 1].

`GET /api/tests/:id` was deliberately kept student-only in #0021:

> Staff preview is deferred to the FR08 authoring route, which must include
> answers.

So an admin currently cannot create a test, cannot load an unpublished test with
answer keys for editing, and cannot update nested questions. TC10 ("Admin adds
question without prompt") cannot be exercised against the API.

## 2. Problem

1. **No authoring write path.** `POST /api/tests` and `PUT /api/tests/:id` do not
   exist; student tokens get `404 Not Found`.
2. **No safe admin read.** Editing needs the stored test including `correctAnswer`
   paths and unpublished drafts, while students must keep receiving answer-free
   published reads. Reusing `GET /api/tests/:id` would leak answers or break the
   student contract.
3. **Schema-only validation is too permissive.** Mongoose checks required fields
   and enums, but not per-type authoring rules (options/correct answers, dropdown
   sets, sentence orders, form fields, timing bounds). Invalid authoring input
   should return the project's `400 Validation failed` with details before any
   write.
4. **Client-owned fields must never enter the document.** `__v`, timestamps,
   `_id` at the test level, and unknown fields must be ignored or rejected; only
   an allowlisted test/questions shape is written.
5. **Editing must preserve historical prompt context where possible.** Existing
   submissions join lecturer/history feedback prompts through
   `test.questions._id`. PUT should preserve a question's embedded `_id` when the
   admin sends back its `id`; new questions get fresh ids.
6. **Answer confidentiality remains layered.** Student routes still use default
   projections/serializers; only the admin-only authoring routes opt into
   `+questions.correctAnswer +questions.dropdownSets.correctAnswer` and serialize
   those fields.

## 3. Questions and Answers

**Q1. What is the exact scope of AG-409?**

A: Admin-only:
- `POST /api/tests` - create a test with an embedded question array.
- `PUT /api/tests/:id` - replace a test and its question array.
- `GET /api/tests/admin/:id` - admin/staff read for editing, including
  unpublished tests and answer keys.

`DELETE /api/tests/:id` is listed in the ADS/FR08 CRUD surface but is outside
this ticket's "create/edit" wording and remains for a later delete ticket. An
admin list/picker route is also not added here; the authoring FE ticket can
follow with the needed read/list contract if required.

**Q2. Who may call the authoring routes?**

A: `verifyToken` followed by `authorizeRoles('admin')`. Missing/invalid token →
`401 { "error": "Authentication required" }`; student or lecturer token →
`403 { "error": "Forbidden" }`. The student routes keep
`authorizeRoles('student')` and their answer-free serializers.

**Q3. What is the create/update body?**

A: The same full-document body for `POST` and `PUT` (PUT replaces the stored
document's mutable fields; omitted optional fields reset to schema defaults):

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
    },
    {
      "skill": "reading",
      "part": 2,
      "questionType": "dropdown_cloze",
      "prompt": "Complete the notice.",
      "dropdownSets": [
        {
          "prompt": "Gap [1]",
          "options": ["opens", "opened"],
          "correctAnswer": "opens"
        }
      ]
    }
  ]
}
```

Rules:

| Field | Rule |
| --- | --- |
| `title` | required non-empty trimmed string |
| `description` | optional string or `null`; trimmed; blank becomes `null` |
| `type` | required one of `diagnostic`, `mock`, `practice` |
| `targetCefr` | optional, default `B2`; one of `B1`, `B2`, `C1` |
| `skillModules` | optional array, default `[]`; each one of `core`, `listening`, `reading`, `writing`, `speaking`, no duplicates |
| `durationMinutes` | required positive integer |
| `isPublished` | optional boolean, default `true` |
| `questions` | optional array, default `[]`; when `isPublished` is `true` must contain at least one valid question |
| `questions[i].id` | optional 24-hex ObjectId, unique within the array; preserved as embedded `_id` on PUT |
| `questions[i].skill` | required one of the five skills |
| `questions[i].part` | required one of `1`, `2`, `3`, `4` |
| `questions[i].questionType` | required one of the seven types |
| `questions[i].prompt` | required non-empty trimmed string |
| `questions[i].contextPassage` | optional string or `null`, trimmed, blank → `null` |
| `questions[i].mediaUrl` | optional string or `null`, trimmed, blank → `null` |
| `questions[i].prepTimeSeconds` | optional integer `0-120`, default `0` |
| `questions[i].recordTimeSeconds` | optional integer `10-120`, default `45` |
| `questions[i].minWords` / `maxWords` | optional positive integer or `null`; if both present, `maxWords > minWords` |

Per-type rules (aligned with the demo-seed authoring rules):

- `mcq_single`: `options` has at least two non-empty unique strings;
  `correctAnswer` is required and must be one of the options (string).
- `dropdown_match`, `dropdown_cloze`: `dropdownSets` non-empty; each set has a
  non-empty `prompt`, at least two non-empty unique `options`, and a
  `correctAnswer` equal to one of its options.
- `sentence_order`: `sentences` has at least two entries; each `order` is a
  unique positive integer; each `text` is non-empty; `isFixed` defaults `false`
  and must be boolean when supplied.
- `short_fields`: `formFields` non-empty; each `fieldId` is a unique non-empty
  string; `label` non-empty; `minWords` positive integer default `1`; `maxWords`
  integer `>= minWords` default `5`.
- `essay_text`: no extra required keys beyond the common fields; word limits
  follow the common min/max rule.
- `audio_record`: common timing rules apply (10-120 record seconds, 0-120 prep
  seconds).
- Manual types (`short_fields`, `essay_text`, `audio_record`) never store a
  top-level `correctAnswer`; unknown fields are ignored.
- Unknown top-level/question fields are ignored (allowlist write), never
  spread.

**Q4. What is the success response?**

A: Admin authoring representation (includes answer keys and unpublished state),
with `201` on POST and `200` on PUT/GET:

```json
{
  "id": "665f0c2f5a1b2c3d4e5f6071",
  "title": "Mock Exam C1 (draft)",
  "description": "C1 mock covering all question types.",
  "type": "mock",
  "targetCefr": "C1",
  "skillModules": ["core", "reading", "listening", "writing", "speaking"],
  "durationMinutes": 90,
  "isPublished": false,
  "questionCount": 2,
  "questions": [
    {
      "id": "665f0c2f5a1b2c3d4e5f6072",
      "skill": "core",
      "part": 1,
      "questionType": "mcq_single",
      "prompt": "Choose the correct option.",
      "contextPassage": null,
      "mediaUrl": null,
      "prepTimeSeconds": 0,
      "recordTimeSeconds": 45,
      "minWords": null,
      "maxWords": null,
      "options": ["am", "is", "are"],
      "dropdownSets": [],
      "sentences": [],
      "formFields": [],
      "correctAnswer": "is"
    }
  ],
  "createdAt": "2026-12-16T09:00:00.000Z",
  "updatedAt": "2026-12-16T09:00:00.000Z"
}
```

Dropdown sets serialize as `{ id, prompt, options, correctAnswer }`; sentence
entries as `{ id, order, text, isFixed }`; form fields as
`{ id, fieldId, label, minWords, maxWords }`. `__v` and unknown fields are
omitted.

**Q5. What happens on validation failure?**

A: `400 { "error": "Validation failed", "details": [...] }` before any database
call for create, and before the update lookup/write when the body is malformed.
Missing prompt (TC10) yields a detail containing
`questions[0].prompt is required`; the STP wording "Prompt is required" is
preserved in meaning and covered by a route/validator test without changing the
project's lower-case message convention.

`PUT /api/tests/:id` and `GET /api/tests/admin/:id`:

- malformed id → `400 { "error": "Invalid identifier" }`;
- unknown id → `404 { "error": "Test not found" }`.

Mongoose validators still run on writes (`runValidators: true` on update,
`Test.create` validation on create); a schema-level `ValidationError` is mapped
by the central error handler to `400 Validation failed` with messages.

**Q6. How are question ids preserved on PUT?**

A: The admin read returns each question's `id`. A subsequent PUT may send that
`id` back per question; the controller maps `id` → embedded `_id` and `$set`s
the full normalized `questions` array. Questions without `id` receive fresh
Generated `_id`s from Mongoose. Duplicate or non-24-hex ids are rejected by the
validator. This keeps prompt joins for existing submissions/lecturer queues
working when an admin edits a test without replacing its questions; deleting a
question and adding a new one intentionally creates a new id.

**Q7. Does PUT replace or merge?**

A: Replace. PUT carries the complete test fields and question array; `$set`
overwrites the mutable fields, so omitted optional fields return to defaults
(`targetCefr: 'B2'`, `isPublished: true`, `skillModules: []`, `questions: []`,
unless `isPublished` is false). `createdAt` and `_id` are untouched;
`updatedAt` is refreshed by timestamps. This matches PUT semantics and avoids
implicit partial merges of nested arrays.

**Q8. Why add `GET /api/tests/admin/:id` instead of widening `GET /api/tests/:id`?**

A: The student detail route must stay answer-free and published-only for every
caller (#0021 Q2/Q3). A separate admin-only route can safely opt into
`+questions.correctAnswer +questions.dropdownSets.correctAnswer` and skip the
`isPublished` filter for drafts. Route ordering keeps `/placement` and
`/admin/:id` literal paths ahead of `/:id`.

**Q9. What about `DELETE /api/tests/:id` and admin list?**

A: Not included in this create/edit ticket. `DELETE` remains on the ADS/FR08
backlog; the admin UI/list route is a separate future contract. Student
`GET /api/tests` stays published-only.

**Q10. Does grading/marking need to change for newly authored tests?**

A: No. The validator writes the same `Question` fields the marking engine and
exam runner already consume (`skill`, `part`, `questionType`, `options`,
`dropdownSets.correctAnswer`, `sentences`, `formFields`, timing fields). Drops
of malformed authoring input happen before storage, so marking never sees
incomplete answer keys.

**Q11. Does the student API change?**

A: No. Student list/detail/placement/submission/history behavior and payloads
are unchanged. Only admin-only routes and the central serializer additions are
new. Existing answer-hiding tests continue to pin the student boundary.

## 4. Design

### 4.1 Flow

```mermaid
sequenceDiagram
  participant A as Admin
  participant API as Express API
  participant V as testAuthoringValidator
  participant DB as MongoDB

  A->>API: POST /api/tests { test fields, questions[] }
  API->>API: verifyToken + authorizeRoles('admin')
  API->>V: validateTestAuthoringBody(body)
  V-->>API: { value, errors }
  alt invalid
    API-->>A: 400 Validation failed { details }
  else valid
    API->>DB: Test.create(normalized document)
    DB-->>API: created test
    API-->>A: 201 admin representation (answers included)
  end

  A->>API: GET /api/tests/admin/:id
  API->>DB: Test.findById(id).select('+questions.correctAnswer +questions.dropdownSets.correctAnswer')
  API-->>A: 200 admin representation (unpublished allowed)

  A->>API: PUT /api/tests/:id (full replace)
  API->>V: validateTestAuthoringBody(body)
  API->>DB: findByIdAndUpdate({id}, {$set: normalized}, {after, runValidators})
  API-->>A: 200 admin representation or 404 Test not found
```

### 4.2 Files and contracts

| File | Change |
| --- | --- |
| `server/src/validators/testAuthoringValidator.js` | New pure `validateTestAuthoringBody(body)` with test + per-type question rules. |
| `server/src/controllers/testController.js` | Add `createTest`, `updateTest`, `getAdminTest`, `serializeAdminQuestion`, `serializeAdminTest`. |
| `server/src/routes/testRoutes.js` | Mount admin-only `GET /admin/:id`, `POST /`, `PUT /:id`. |
| `tests/test-authoring-validator.test.js` | Validator matrix for test fields and all seven question types, TC10 prompt, ids, defaults, boundaries. |
| `tests/test-authoring-controller.test.js` | Unit tests with stubbed `Test.create`/`findByIdAndUpdate`/`findById`: ordering, allowlist, id preservation, 404, serializers. |
| `tests/test-authoring-routes.test.js` | 401/403 guards, 400 invalid id/body, 404 unknown, 201/200 over HTTP, admin read includes answers. |
| `tests/test-authoring.integration.test.js` | Opt-in local MongoDB create/read/update round-trip, hidden student answers, id preservation, draft/published. |

### 4.3 Signatures

```js
// server/src/validators/testAuthoringValidator.js
/**
 * @param {unknown} body
 * @returns {{
 *   value: {
 *     title: string,
 *     description: string | null,
 *     type: 'diagnostic' | 'mock' | 'practice',
 *     targetCefr: 'B1' | 'B2' | 'C1',
 *     skillModules: string[],
 *     durationMinutes: number,
 *     isPublished: boolean,
 *     questions: Array<object>
 *   } | null,
 *   errors: string[]
 * }}
 */
function validateTestAuthoringBody(body);

// server/src/controllers/testController.js
const ADMIN_TEST_SELECT =
  '+questions.correctAnswer +questions.dropdownSets.correctAnswer';

function serializeAdminQuestion(question);
function serializeAdminTest(test);
async function getAdminTest(request, response);
async function createTest(request, response);
async function updateTest(request, response);
```

### 4.4 Error and status contract

| Route | Status | Body | When |
| --- | --- | --- | --- |
| `POST /api/tests` | `201` | admin test | created |
| `POST /api/tests` | `400` | `{ error: 'Validation failed', details: [...] }` | malformed test/question |
| `POST /api/tests` | `401` | `{ error: 'Authentication required' }` | missing token |
| `POST /api/tests` | `403` | `{ error: 'Forbidden' }` | student/lecturer |
| `PUT /api/tests/:id` | `200` | admin test | replaced |
| `PUT /api/tests/:id` | `400` | `{ error: 'Validation failed', details: [...] }` | malformed body |
| `PUT /api/tests/:id` | `400` | `{ error: 'Invalid identifier' }` | bad id |
| `PUT /api/tests/:id` | `404` | `{ error: 'Test not found' }` | unknown id |
| `GET /api/tests/admin/:id` | `200` | admin test | found (published or draft) |
| `GET /api/tests/admin/:id` | `400` / `404` | as above | bad id / unknown |

## 5. Implementation Plan

TDD order; each numbered test step must fail before its implementation:

1. `tests/test-authoring-validator.test.js` — valid create (all seven types),
   defaults, optional fields, TC10 missing prompt, top-level fields, published
   empty questions vs draft, question id/duplicate rules, per-type mcq/dropdown/
   sentence/short_fields/essay/audio rules, unknown-field ignoring. Run red.
2. Create `server/src/validators/testAuthoringValidator.js`; re-run green.
3. `tests/test-authoring-controller.test.js` — create invalid-before-DB, create
   document mapping, admin serializer (answers + question ids + `__v` absent),
   update id/body ordering, 404, update `$set` + options, id preservation, admin
   read select and unpublished allowed, serializer fallback. Run red.
4. Add controller functions/serializers in
   `server/src/controllers/testController.js`; re-run green.
5. `tests/test-authoring-routes.test.js` — 401/403 guards for POST/PUT/admin GET,
   admin invalid id/body/404, create 201, update 200, admin read 200 with answer
   keys. Run red.
6. Mount routes in `server/src/routes/testRoutes.js`; re-run green.
7. `tests/test-authoring.integration.test.js` — opt-in local DB create → admin
   read → admin update preserving question id → student detail still hides
   answers/unpublished → cleanup. Run with `MONGODB_TEST_URI`.
8. Full gates: `node --test "tests/*.test.js"` with and without
   `MONGODB_TEST_URI`, `npm run test:ui`, `npm run test:jest`, `npm run lint`,
   `npm run format:check`, `npm --prefix client run build`.
9. Live verify against local `aptis-go-demo` with admin/student demo accounts:
   create a temporary draft test, admin read/update, student cannot open draft
   or see answers, then delete the temporary test and restore counts.
10. Update `README.md` (status, TOC, Test authoring API, route table/tests/
    layout/roadmap/design-log table), append `## 8. Implementation Results` to
    this log, commit on `feature/AG-409`, merge into `develop`, push both.

## 6. Examples

### Role boundary

✅ Admin token → `POST /api/tests` with valid body → `201`.

✅ Student token → `POST /api/tests` → `403 { "error": "Forbidden" }`.

❌ Widening `GET /api/tests/:id` so admins receive `correctAnswer`.

Reason: student route must stay answer-free for every role; use the admin-only
`GET /api/tests/admin/:id`.

### Missing question prompt (TC10)

✅ `{ "...": "...", "questions": [{ "skill": "core", "part": 1, "questionType": "mcq_single", "options": ["a","b"], "correctAnswer": "a" }] }`
→ `400 Validation failed`, detail `questions[0].prompt is required`.

Reason: authoring validation catches it before Mongoose/HTTP 500 and names the
offending question.

❌ Saving through the schema and letting the driver throw an unhandled
validation error.

Reason: clients need structured `{ error, details[] }`, not a crashed request.

### MCQ answer key

✅ `options: ["am","is","are"], correctAnswer: "is"`.

Reason: the option is present; marking resolves it to index 1.

❌ `options: ["am","is","are"], correctAnswer: "was"`.

Reason: answer key is outside the options; marking could never award it.

### PUT replacement and ids

✅ PUT sends `{ ...test, questions: [{ id: existingQuestionId, ...edited }] }`
→ same embedded `_id`, `updatedAt` changes, `createdAt` stays.

Reason: existing submissions keep prompt joins while edit is persisted.

❌ PUT rebuilds every question without `id` for unchanged questions.

Reason: prompt joins for historical submissions/lecturer queue lose their
matching question id.

### Draft vs published empty test

✅ `{ title, type, durationMinutes, isPublished: false, questions: [] }` →
`201` draft.

✅ Empty questions with `isPublished: true` → `400 Validation failed`.

Reason: drafts may be empty; students must never see an empty published exam.

## 7. Trade-offs

- **Companion admin read added.** Editing requires answer keys and drafts; a
  dedicated `/admin/:id` route keeps the student route's security contract
  untouched.
- **PUT full replace, not PATCH merge.** Simpler nested-array semantics; client
  must send the full test on edit. Question `id` preservation mitigates history
  joins.
- **Strict per-type authoring validation.** Slightly more rules to maintain than
  pure Mongoose, but catches invalid answer structures before storage and gives
  actionable `details[]`; aligned with the demo seed validator.
- **DELETE and admin list deferred.** Keeps this ticket to create/edit; ADS CRUD
  delete remains an explicit follow-up.
- **No staff read of student `GET /api/tests/:id`.** Preserves #0021's
  answer-free contract; staff use `/api/tests/admin/:id`.
- **No title uniqueness.** Tests have no unique index; duplicate titles are
  allowed by the schema, and authoring does not add a hidden uniqueness rule.
- **Question ids can be supplied.** Allows id preservation on edit; invalid or
  duplicate ids are rejected so edits cannot silently rewrite identities.

## 8. Implementation Results

### Delivered

- `server/src/validators/testAuthoringValidator.js` with
  `validateTestAuthoringBody(body)`: top-level test fields/defaults, optional
  unique 24-hex question ids, common question fields/timing/word bounds, and
  per-type rules for all seven question types, collecting all problems into
  `details[]`.
- `server/src/controllers/testController.js`: `createTest`, `updateTest`,
  `getAdminTest`, `serializeAdminQuestion`, `serializeAdminTest`,
  `ADMIN_TEST_SELECT`, and `id` ? embedded `_id` mapping for question id
  preservation. Admin responses include generated ids and answer keys and omit
  `__v`/unknown fields.
- `server/src/routes/testRoutes.js`: admin-only `POST /api/tests`,
  `PUT /api/tests/:id`, and `GET /api/tests/admin/:id`, registered without
  disturbing the student `/`, `/placement`, and `/:id` routes.
- Tests: `tests/test-authoring-validator.test.js` (14),
  `tests/test-authoring-controller.test.js` (9),
  `tests/test-authoring-routes.test.js` (7), and
  `tests/test-authoring.integration.test.js` (1, opt-in local MongoDB).
- README status, TOC, Test authoring API section, layout, test inventory,
  testing table, roadmap, and design-log table updated.

### Deviations from the plan

- No functional deviations from the designed Contract. `GET
  /api/tests/admin/:id` was included as the companion admin read for editing;
  `DELETE /api/tests/:id` and an admin test list remain out of scope.
- The pre-existing local Windows MongoDB service was stopped/unwritable in this
  session. Integration tests and live verification ran against a fresh temporary
  user-space `mongod` on `127.0.0.1:27017` with a temporary database path; the
  demo database was seeded from source for the live check and the temporary
  authored test was deleted afterwards. No repository files depend on that
  process.
- One controller test assertion was extended with sentence/form-field serializer
  coverage so every nested admin id mapping is pinned.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Node tests, no DB | `node --test "tests/*.test.js"` | 395 passed, 20 skipped, 0 failed (415 total) |
| Node tests, local DB | `$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"; npm test` | 415/415 passed |
| UI tests | `npm run test:ui` | 288/288 passed (22 files) |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | 467.46 kB JS / 138.20 kB gzip |

Focused runs: `test-authoring-validator` 14/14,
`test-authoring-controller` 9/9, `test-authoring-routes` 7/7,
`test-authoring.integration` 1/1.

### Live verification against local `aptis-go-demo`

A temporary in-process API (local temporary MongoDB, temporary `JWT_SECRET`)
logged in as the seeded admin, lecturer, and student:

```text
before: tests=3
tc10: status=400 error=Validation failed promptRequired=true
create: status=201 questionCount=2 isPublished=false answersIncluded=true
studentBoundary: draft=404 admin=403
update: status=200 questionCount=3 isPublished=true questionIdsPreserved=true answersIncluded=true
studentAfterPublish: detail=200 answerFree=true listPresent=true
cleanup: tests=3 restored=true
```

The temporary authored test was deleted and the test count returned to the
seeded three. No token or secret was printed or committed.

### Remaining

- `DELETE /api/tests/:id` and an admin test list/picker route/list remain future
  backend work per FR08/ADS.
- Admin test authoring UI is a separate frontend ticket.
