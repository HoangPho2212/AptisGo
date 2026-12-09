# Design Log #0030: Test List Endpoint (AG-403)

**Ticket:** AG-403 [BE] - `GET /api/tests?type=` list endpoint
**Status:** Implemented
**Depends on:** #0012 (Test schema), #0014 (placement read), #0021 (single-test detail), #0028 (demo seed)
**Related:** ADS section 3, FR02/FR04, NFR01, NFR02

## 1. Background

The ADS defines `GET /api/tests` as the student-facing list of available exams,
filtered by `type` (`docx/04_ADS_API_Specification.md.md:18`). #0021 delivered the
id-addressed read only and explicitly deferred the list:

> `GET /api/tests` keeps returning the generic `404 Not Found` from
> `notFoundHandler` until its own ticket. - #0021 Q9

Since then the demo seed (#0028) publishes three papers: the diagnostic
(`6af2ba7e4d51845a81047e51`), a B2 mock, and a B1 practice paper. Students can
open a paper by id, but nothing in the API can enumerate them, so the SPA cannot
offer a paper picker and the seed still prints direct `/tests/:id` links.

## 2. Problem

1. **No discovery path.** `GET /api/tests` currently falls through to the
   centralized `404 Not Found`. A student or agent must already know a 24-hex id.
2. **The ADS is unimplemented for this route.** The documented contract exists,
   but there is no handler, validator, test, or README section for it.
3. **A naive list would leak or bloat.** Returning stored documents would ship
   every embedded question (and risk answer keys) while the picker only needs
   header metadata.
4. **Filtering needs an explicit vocabulary.** The ADS calls the first type
   "placement", the schema enum calls it `diagnostic`, and mock/practice are
   literal. A silent mismatch would make `?type=placement` return nothing.
5. **Typos must not look like an empty catalogue.** Without validation, an
   unknown `type` is indistinguishable from "no papers published".

## 3. Questions and Answers

**Q1. Is this a new endpoint or part of the detail route?**

A: A new `GET /api/tests` handler. The detail route is `/:id`; the list route is
`/` on the same router, so both reuse the existing student-only guard and
answer-free serialization style.

**Q2. Who may call it?**

A: Students only, matching `GET /api/tests/placement` and `GET /api/tests/:id`.
Lecturers and admins receive `403`, unauthenticated callers `401`. The future
admin question bank owns its own list and is not widened here.

**Q3. Which tests are listed?**

A: Published tests only: `{ isPublished: true }`. Unpublished papers are
indistinguishable from nonexistent papers, consistent with #0021 Q5.

**Q4. Is `type` required?**

A: No. `GET /api/tests` lists every published paper. `?type=...` narrows the
result. The filter is intentionally single-valued.

**Q5. Which `type` values are accepted, and what about "placement"?**

A: The canonical values are the schema enum `diagnostic`, `mock`, and `practice`.
`placement` is accepted as an explicit alias of `diagnostic`, because the ADS uses
that word for the first paper. The alias is mapped before the query and is never
echoed: responses always contain the canonical `type: "diagnostic"`.

**Q6. What happens for an empty match or an empty catalogue?**

A: `200 { "tests": [], "count": 0 }`. An empty result is a valid answer, not a
`404`. Only an invalid `type` is a client error.

**Q7. What is the success payload?**

A: An envelope with a summary array:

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

The envelope (rather than a bare array) leaves room for pagination metadata
without breaking callers. `count` always equals `tests.length`.

**Q8. Why no `questions` array?**

A: A picker needs headers, not question payloads. The list projection loads only
`questions._id` so `questionCount` is exact, and `serializeTestSummary` never
copies the array. This keeps the response small and makes answer-key exposure
impossible by construction, rather than by remembering a projection.

**Q9. What is the ordering?**

A: `{ createdAt: -1, _id: -1 }`, newest published paper first. `_id` breaks ties
when two papers share a millisecond, so repeated reads are deterministic.

**Q10. How many database queries does it use?**

A: One `Test.find(filter).select(...).sort(...).lean()`. No `populate`, no
per-test count query, no second read. With three demo papers this is far inside
NFR01; the integration test asserts one `find` call and <500 ms.

**Q11. How is a bad query reported?**

A: Query validation runs before any database call and answers:

```json
{
  "error": "Validation failed",
  "details": ["type must be one of: diagnostic, mock, practice (placement is an alias for diagnostic)"]
}
```

with `400`. A repeated parameter (`?type=mock&type=practice`) or a non-string
shape (`?type[x]=mock`) answers `400` with
`details: ["type must be a single value"]`. An empty `?type=` is also rejected
rather than silently treated as absent.

**Q12. Does this ticket add pagination, search, or client UI?**

A: No. Pagination, title search, skill filters, and the picker screen are separate
work. This ticket is the backend list contract only; the existing SPA still opens
papers by direct URL until a list screen consumes the endpoint.

## 4. Design

### 4.1 Flow

```mermaid
sequenceDiagram
    participant C as Client
    participant R as testRoutes
    participant V as testListQueryValidator
    participant K as testController
    participant M as MongoDB
    C->>R: GET /api/tests?type=mock
    R->>R: verifyToken + authorizeRoles('student')
    R->>K: listTests(request)
    K->>V: validateTestListQuery(request.query)
    alt invalid type
        V-->>K: errors
        K-->>C: 400 Validation failed
    else valid or absent
        V-->>K: { type: 'mock' | null }
        K->>M: Test.find({ type, isPublished }).select(summary).sort().lean()
        M-->>K: summary documents
        K-->>C: 200 { tests, count }
    end
```

### 4.2 Route

`server/src/routes/testRoutes.js`:

```js
const { listTests, getPlacementTest, getTestById } = require('../controllers/testController');

// Literal paths stay ahead of "/:id" so they are never parsed as ids.
router.get('/', verifyToken, authorizeRoles('student'), listTests);
router.get('/placement', verifyToken, authorizeRoles('student'), getPlacementTest);
router.get('/:id', verifyToken, authorizeRoles('student'), getTestById);
```

`GET /api/tests/` (trailing slash) resolves to the same handler because Express
uses non-strict routing.

### 4.3 Contract - `GET /api/tests?type=`

- Auth: `Authorization: Bearer <student JWT>`.
- Query parameter:
  - `type` - optional, exactly one string.
  - Canonical values: `diagnostic | mock | practice`.
  - Alias: `placement -> diagnostic`.
  - Absent: all published tests.
  - Lowercase and untrimmed: `Mock`, ` mock`, and `` are invalid.

Success `200`:

| Field | Type | Rule |
| --- | --- | --- |
| `tests` | `array` | zero or more summaries, newest first |
| `tests[].id` | `string` | 24-hex Test id |
| `tests[].title` | `string` | stored title |
| `tests[].description` | `string \| null` | missing description becomes `null` |
| `tests[].type` | `'diagnostic' \| 'mock' \| 'practice'` | canonical, never `placement` |
| `tests[].targetCefr` | `'B1' \| 'B2' \| 'C1'` | stored target |
| `tests[].skillModules` | `string[]` | stored enum values |
| `tests[].durationMinutes` | `number` | stored duration |
| `tests[].questionCount` | `integer >= 0` | `questions.length`, computed server-side |
| `count` | `integer >= 0` | `tests.length` |

Failures:

| Status | Body | When |
| --- | --- | --- |
| `400` | `{ "error": "Validation failed", "details": ["type must be one of: ..."] }` | unknown/empty `type` |
| `400` | `{ "error": "Validation failed", "details": ["type must be a single value"] }` | repeated or non-string `type` |
| `401` | `{ "error": "Authentication required" }` + `WWW-Authenticate: Bearer` | missing token |
| `401` | `{ "error": "Invalid or expired token" }` + `WWW-Authenticate: Bearer` | bad/expired token |
| `403` | `{ "error": "Forbidden" }` | authenticated lecturer or admin |
| `500` | `{ "error": "Internal Server Error" }` | unexpected database failure via the central handler |

Response validation rules:

- No `questions`, `correctAnswer`, `dropdownSets`, `isPublished`, `__v`,
  `createdAt`, or `updatedAt` key anywhere in the payload.
- `tests[].id` is a string, never `_id`.
- `count === tests.length`.
- `questionCount` is computed from the stored array, not accepted from input.

### 4.4 Validator - `server/src/validators/testListQueryValidator.js`

```js
const TEST_LIST_TYPES = Object.freeze(['diagnostic', 'mock', 'practice']);
const TEST_TYPE_ALIASES = Object.freeze({ placement: 'diagnostic' });

/**
 * @param {unknown} query
 * @returns {{
 *   value: { type: 'diagnostic' | 'mock' | 'practice' | null },
 *   errors: string[]
 * }}
 */
function validateTestListQuery(query) {}
```

Rules:

- `query` is expected to be Express's parsed query object; a non-object is
  treated as `{}`.
- `query.type === undefined` -> `{ type: null, errors: [] }`.
- `typeof query.type !== 'string'` (array, object) -> one error:
  `type must be a single value`.
- `query.type` is looked up in `TEST_TYPE_ALIASES` first, then checked against
  `TEST_LIST_TYPES`.
- Unknown or empty -> one error:
  `type must be one of: diagnostic, mock, practice (placement is an alias for diagnostic)`.
- On any error the returned `value.type` is `null`; callers must check `errors`
  before using it.
- Never mutates the query object.

### 4.5 Controller - `server/src/controllers/testController.js`

```js
const TEST_LIST_PROJECTION =
  'title description type targetCefr skillModules durationMinutes questions._id';
const TEST_LIST_SORT = Object.freeze({ createdAt: -1, _id: -1 });

/**
 * @param {object} test
 * @returns {object} one picker summary, without questions or internals
 */
function serializeTestSummary(test) {}

/**
 * GET /api/tests?type=
 *
 * @param {import('express').Request} request
 * @param {import('express').Response} response
 * @returns {Promise<void>}
 */
async function listTests(request, response) {}
```

Behavior:

```js
const { value, errors } = validateTestListQuery(request.query);

if (errors.length > 0) {
  return response.status(400).json({ error: 'Validation failed', details: errors });
}

const filter = { isPublished: true };

if (value.type !== null) {
  filter.type = value.type;
}

const tests = await Test.find(filter).select(TEST_LIST_PROJECTION).sort(TEST_LIST_SORT).lean();
const payload = tests.map(serializeTestSummary);

return response.status(200).json({ tests: payload, count: payload.length });
```

`serializeTestSummary`:

```js
function serializeTestSummary(test) {
  const questions = test.questions ?? [];

  return {
    id: String(test._id),
    title: test.title,
    description: test.description ?? null,
    type: test.type,
    targetCefr: test.targetCefr,
    skillModules: test.skillModules ?? [],
    durationMinutes: test.durationMinutes,
    questionCount: questions.length,
  };
}
```

### 4.6 Index

No schema change. The existing compound index
`{ type: 1, isPublished: 1, createdAt: -1 }` serves every filtered list. The
unfiltered path (`{ isPublished: true }` plus the same sort) scans the small
test catalogue; a second index is not worth a migration at this size. This is
recorded as a trade-off, not an oversight.

## 5. Implementation Plan

TDD order; each numbered step must fail before its implementation:

1. `tests/test-list-validator.test.js` - absent type, three canonical values,
   `placement` alias, unknown/empty/repeated/non-string rejection, no mutation.
   Run and observe red.
2. Create `server/src/validators/testListQueryValidator.js`.
3. `tests/test-list-controller.test.js` - 400 before the database, default and
   typed filters, alias mapping, projection (no question fields), sort, one
   `find`, empty result, summary defaults, deep answer/internals scan. Run red.
4. Add `serializeTestSummary`, `TEST_LIST_PROJECTION`, `TEST_LIST_SORT`, and
   `listTests` to `server/src/controllers/testController.js`.
5. `tests/test-list-routes.test.js` - `401`, lecturer/admin `403`, bad type
   `400`, `200` envelope, and `/placement` + `/:id` still resolve correctly.
   Run red; register the route in `server/src/routes/testRoutes.js`.
6. `tests/test-list.integration.test.js` (opt-in `MONGODB_TEST_URI`) - seeded
   published/unpublished papers, untyped list, `type=mock`, `type=placement`,
   newest-first order, hidden answers/questions, one `find`, <500 ms. Run red
   only where behavior is missing, then green.
7. Full gates: `node --test "tests/*.test.js"` with and without
   `MONGODB_TEST_URI`, `npm run test:ui`, `npm run test:jest`, `npm run lint`,
   `npm run format:check`, `npm --prefix client run build`.
8. Verify against the local `aptis-go-demo` database with the three seeded
   papers.
9. Update the README (API section, layout, tests, roadmap, design-log table),
   append `## 8. Implementation Results`, commit on `feature/AG-403`, merge into
   `develop`, and push.

## 6. Examples

### Type filter

✅ `GET /api/tests?type=mock`

```json
{ "tests": [{ "id": "6b18...", "type": "mock", "title": "Mock Exam B2 (demo)" }], "count": 1 }
```

Reason: the canonical value passes validation and filters the query.

✅ `GET /api/tests?type=placement`

```json
{ "tests": [{ "id": "6af2...", "type": "diagnostic", "title": "Placement Diagnostic (demo)" }], "count": 1 }
```

Reason: `placement` is an explicit alias mapped to the stored enum, and the
response reports the canonical value.

❌ `GET /api/tests?type=placement` returning `"type": "placement"`

Reason: `placement` is not a Test enum value; echoing it would disagree with
`GET /api/tests/:id` for the same paper.

❌ `GET /api/tests?type=Mock`

Reason: casing is not normalized; the contract accepts exact lowercase values.

### Invalid filter

✅ `GET /api/tests?type=essay` -> `400 Validation failed` with the accepted
values in `details`.

Reason: a typo is reported instead of masquerading as an empty catalogue.

❌ `GET /api/tests?type=essay` -> `200 { "tests": [], "count": 0 }`

Reason: the caller cannot tell a wrong filter from a genuinely empty result.

### Payload shape

✅

```json
{
  "tests": [
    {
      "id": "6b18c0034ec3d013d176d5dc",
      "title": "Mock Exam B2 (demo)",
      "description": "Eight items covering every question renderer.",
      "type": "mock",
      "targetCefr": "B2",
      "skillModules": ["core", "reading"],
      "durationMinutes": 40,
      "questionCount": 8
    }
  ],
  "count": 1
}
```

Reason: summary only; the client can render a picker without downloading every
question.

❌ Returning the stored document with `questions` and `isPublished`

Reason: bloats the list, exposes internal fields, and makes answer-key safety a
projection accident instead of a serializer guarantee.

### Empty result

✅ `GET /api/tests?type=practice` with no published practice paper ->
`200 { "tests": [], "count": 0 }`.

Reason: the filter is valid; the catalogue is empty.

### Roles

✅ Student token -> `200`; lecturer/admin -> `403`; no token -> `401`.

Reason: matches the sibling read routes and keeps role-dependent projections out
of this endpoint.

## 7. Trade-offs

- **Envelope instead of a bare array.** `{ tests, count }` costs one extra key but
  lets pagination metadata arrive later without breaking existing callers.
- **Summary instead of questions.** The picker cannot pre-render question counts
  beyond `questionCount`, but the list stays small and cannot leak answers.
  A client that needs a paper still calls `GET /api/tests/:id`.
- **`placement` alias.** It reconciles the ADS vocabulary with the stored enum
  without renaming the schema or silently accepting both forms in responses.
- **400 for unknown types.** It is stricter than "empty result", but it makes
  filtering debuggable for humans and agents.
- **No pagination.** With a small catalogue, one read is simpler; the envelope
  leaves room to add `limit`/`offset` later.
- **No new index for the unfiltered path.** It avoids a migration on a tiny
  collection; if the catalogue grows, add `{ isPublished: 1, createdAt: -1 }`.
- **No client list screen in this ticket.** The backend unblocks it, but the SPA
  continues to open papers by direct URL until a UI ticket consumes the list.

## 8. Implementation Results

Implemented on `feature/AG-403` as designed. No schema, migration, or client change was required.

### Delivered

- `server/src/validators/testListQueryValidator.js` - `TEST_LIST_TYPES`,
  `TEST_TYPE_ALIASES`, `validateTestListQuery`, and the two shared error messages.
- `server/src/controllers/testController.js` - `TEST_LIST_PROJECTION`,
  `TEST_LIST_SORT`, `serializeTestSummary`, and `listTests`.
- `server/src/routes/testRoutes.js` - `GET /` registered ahead of
  `/placement` and `/:id`.
- `tests/test-list-validator.test.js` - 7 cases.
- `tests/test-list-controller.test.js` - 9 cases.
- `tests/test-list-routes.test.js` - 5 cases.
- `tests/test-list.integration.test.js` - opt-in database round-trip.

### Deviations from the plan

1. **The two error messages are exported.** `INVALID_TYPE_MESSAGE` and
   `MULTIPLE_TYPE_MESSAGE` live in the validator and are exported so tests and
   future callers do not duplicate their wording. This is additive and does not
   change the HTTP contract.
2. **The route test stubs a filtered result set.** The `?type=mock` HTTP test
   returns one mock summary from the stub so the assertion matches what the real
   filter would produce; controller tests own the filter/projection assertions.
3. **The integration test filters its own titles.** Node runs test files
   concurrently, so the shared database may briefly contain papers from other
   integration files. The untyped-list assertions select this test's unique
   titles instead of assuming the collection is otherwise empty, while still
   asserting the envelope, ordering, role, and one-query guarantees globally.

### Verification

| Gate | Result |
| --- | --- |
| `node --test "tests/*.test.js"` (no DB) | 297 passed, 17 skipped, 314 total |
| `node --test "tests/*.test.js"` with `MONGODB_TEST_URI` | 314/314 passed |
| `npm run test:ui` | 205/205 passed (16 files) |
| `npm run test:jest` | 7/7 passed |
| `npm run lint` | clean (root, client, server) |
| `npm run format:check` | clean after `npm run format` |
| `npm --prefix client run build` | built, 422.90 kB JS / 128.49 kB gzip |

TDD sequence observed:

1. Validator test failed with a missing module, then passed 7/7.
2. Controller test failed on missing exports, then passed 9/9.
3. Route test returned `404` because the route was absent, then passed 5/5.
4. Integration test passed after the route existed: one `Test.find`, 10.5 ms
   response with the demo-style fixtures.

Live verification against `aptis-go-demo` (temporary server on `:5056`):

- `GET /api/tests` -> `200`, `count: 3`, newest first:
  `Practice Booster B1`, `Mock Exam B2`, `Placement Diagnostic`.
- Item keys: `description, durationMinutes, id, questionCount, skillModules,
  targetCefr, title, type`; no `questions` or `correctAnswer`.
- `?type=diagnostic`, `?type=mock`, `?type=practice` -> one correct paper each.
- `?type=placement` -> the diagnostic paper, reported as `type: "diagnostic"`.
- `?type=essay` -> `400` with the accepted-values detail.
- `?type=mock&type=practice` -> `400 type must be a single value`.
- Anonymous -> `401`; lecturer token -> `403`.
- `GET /api/tests/:id` still returned the full answer-free detail for the same paper.

The temporary server was stopped after verification; the demo database was not
modified by any read-only list request.

### Remaining

- No pagination, search, or skill filter yet. The `{ tests, count }` envelope
  leaves room to add them additively.
- The SPA still opens papers by direct link; a picker screen is a separate UI
  ticket.
- If the test catalogue grows, add `{ isPublished: 1, createdAt: -1 }` for the
  unfiltered list path.
