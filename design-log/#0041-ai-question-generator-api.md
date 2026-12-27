# Design Log #0041: AI Question Generator API (AG-505)

**Ticket:** AG-505 [BE] - Working question generator API - real output, schema-validated
**Status:** Implemented
**Depends on:** #0012 (Test/Question schema), #0037 (AI provider runtime), #0038 (question hint/provenance schema), #0039 (tutor API patterns)
**Related:** FR08 admin test bank, `JayContract.validateQuestionSubDoc`, Aptis question types/timers

## 1. Background

The project now has:

- an env-driven OpenAI-compatible provider runtime (`server/src/services/aiProvider.js`, #0037),
- question schema/provenance fields (`explanation`, `aiGenerated`, `model`, `promptVersion`) on embedded questions (#0038),
- admin test authoring endpoints that store tests/questions only after validation (#0039/AG-409), and
- `JayContract.validateQuestionSubDoc` in `contracts/JayContract.js` for baseline Aptis question checks.

AG-505 adds the missing admin generation endpoint:

> `POST /api/ai/questions`, admin-only, body `{ skill, part, questionType, cefr, topic, count }` - topic lets you ask for "second conditional", for example. The prompt carries the exact JSON shape and Aptis constraints for that type. Each returned item is parsed and run through `JayContract.validateQuestionSubDoc` plus answer-key integrity checks (MCQ index in range, dropdown key in options, unique sentence orders); invalid items are dropped and retried once. Returns `{ questions, dropped }`, nothing saved yet.

## 2. Problem

1. **No generation route.** Admins cannot ask the configured AI provider for new Aptis questions in a validated, structured form.
2. **Unstructured model output.** Chat responses can include markdown fences, prose, invalid JSON, wrong question types, or missing fields; the API must parse robustly and validate each item against the shared Contract.
3. **Answer-key integrity.** `JayContract.validateQuestionSubDoc` checks skill/type/part/prompt/speaking timing but not per-type key rules. Generated MCQs need an in-range option index, dropdown sets need keys present in their options, and sentence-order items need unique positive orders.
4. **Invalid items must not fail the batch.** Bad candidates should be dropped, one retry should ask for replacements, and callers should receive valid questions plus a `dropped` count instead of broken data.
5. **Prompt drift.** The model needs the exact requested skill/part/type, CEFR, topic, and the precise JSON shape/Aptis constraints for that type (especially Speaking timers and Writing word limits).
6. **Safety of persistence.** Generation is preview-only: nothing is written to MongoDB; admins explicitly create tests later through the authoring endpoint.
7. **Admin-only boundary.** Students and lecturers must not consume provider quota or generate question-bank content.

## 3. Questions and Answers

**Q1. What is the exact endpoint contract?**

A: `POST /api/ai/questions`, admin-only (`verifyToken` + `authorizeRoles('admin')`).

Request body:

```json
{
  "skill": "core",
  "part": 1,
  "questionType": "mcq_single",
  "cefr": "B2",
  "topic": "second conditional",
  "count": 2
}
```

Validation rules (`questionGeneratorValidator.js`, returns
`400 { error: 'Validation failed', details: [...] }` before any provider call):

| Field | Rule |
| --- | --- |
| `skill` | one of `core`, `listening`, `reading`, `writing`, `speaking` |
| `part` | number `1`, `2`, `3`, or `4` |
| `questionType` | one of `mcq_single`, `dropdown_match`, `dropdown_cloze`, `sentence_order`, `short_fields`, `essay_text`, `audio_record` |
| `cefr` | one of `A1`, `A2`, `B1`, `B2`, `C1` |
| `topic` | required non-empty trimmed string, max 200 characters (e.g. `"second conditional"`) |
| `count` | integer `1-10` inclusive (`MAX_GENERATED_QUESTIONS = 10`) |

Unknown fields are ignored. Auth failures: missing/invalid token `401`, student or
lecturer `403 { "error": "Forbidden" }`.

Success `200`:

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

The response contains exactly `questions` and `dropped`. Nothing is saved to
MongoDB; no Test document is created.

**Q2. How is the prompt built?**

A: `buildQuestionGenerationPrompt(request, { previousErrors, count })` returns a
prompt carrying:

- the exact requested `skill`, `part`, `questionType`, `cefr` (`target CEFR`),
  and `topic` (e.g. `second conditional`);
- the exact JSON object shape for that question type with required keys and
  placeholder values (same keys the parser/validator expects);
- Aptis constraints for the type:
  - `mcq_single`: 2-4 plausible string options, one clearly correct,
    `correctAnswer` is the 0-based integer index of the correct option; no
    `dropdownSets`/`sentences`/`formFields`;
  - `dropdown_match`/`dropdown_cloze`: `contextPassage` where appropriate,
    non-empty `dropdownSets` each with `prompt`, 2-4 `options`, and
    `correctAnswer` exactly matching one option string; no top-level
    `correctAnswer`;
  - `sentence_order`: `sentences` with unique positive integer `order` values
    `1..n`, non-empty `text`, `isFixed` on an anchor sentence; no
    `correctAnswer`;
  - `short_fields`: non-empty `formFields` with unique `fieldId`, `label`,
    `minWords`, `maxWords`; no `correctAnswer`;
  - `essay_text`: Aptis word limits for part (Part 2: 20-30, Part 3: 30-40,
    Part 4: 120-150) in `minWords`/`maxWords`; no `correctAnswer`;
  - `audio_record`: official Speaking timers from
    `JayContract.validateSpeakingTimerConfig(part)` in `prepTimeSeconds` and
    `recordTimeSeconds` (part 1: 0/30, parts 2-3: 0/45, part 4: 60/120); no
    `correctAnswer`.
- instruction to return **only** a JSON array of exactly the requested count of
  question objects, for the requested `skill`/`part`/`questionType`.

Retry calls reuse the same builder with the remaining shortfall count and an
added note listing why earlier candidates were rejected (truncated/sanitized).

**Q3. How is model output parsed?**

A: `parseGeneratedQuestions(content)` accepts:

- a direct JSON array of question objects;
- a direct JSON object with a `questions` array;
- JSON wrapped in ```json / ``` fences;
- JSON embedded in surrounding prose (balanced bracket/object extraction).

It returns an array or `null` when no valid JSON array/object with questions can
be extracted. Non-object entries inside an array remain candidates and are
rejected by validation (counted as dropped).

**Q4. What validations run per candidate?**

A: `validateGeneratedQuestion(item, request)` requires:

1. **Contract validation:** `JayContract.validateQuestionSubDoc(item)` returns
   `{ isValid: true }` (skill/type/part/prompt enums/bounds plus Speaking Part 4
   `prepTimeSeconds === 60`).
2. **Request match:** `item.skill === request.skill`,
   `item.part === request.part`, `item.questionType === request.questionType`.
3. **Prompt text:** non-empty trimmed string.
4. **Answer-key integrity checks:**
   - `mcq_single`: `options` is an array; `correctAnswer` is an integer with
     `0 <= correctAnswer < options.length` (0-based index in range).
   - `dropdown_match` / `dropdown_cloze`: `dropdownSets` is a non-empty array;
     each set has an `options` array and a string `correctAnswer` that is
     included in that set's `options` ("dropdown key in options").
   - `sentence_order`: `sentences` is a non-empty array; each sentence has a
     positive integer `order`; all orders are unique.

Invalid candidates are dropped. Items are returned as parsed (no extra fields
are injected, no MongoDB model is instantiated or saved).

**Q5. What does "invalid items are dropped and retried once" mean exactly?**

A: `generateQuestions(request, options)` loops at most twice:

1. **Attempt 1:** request `count` items; parse and validate every candidate.
   Valid candidates are kept (up to `count`); invalid candidates increment
   `dropped`. If parse fails, no candidates are usable and `dropped` increases by
   the number requested in that attempt.
2. **Attempt 2 (only if fewer than `count` valid items were collected):** request
   the remaining shortfall (`count - valid.length`) with the retry prompt. Valid
   candidates fill the remaining slots; invalid candidates increment `dropped`.
   No third attempt is made.

`dropped` is the number of generated candidate items/slots rejected by parsing
or validation across both attempts. It is not a boolean and does not include
valid items over the requested count (extras beyond `count` are ignored once
the requested count is filled). If both attempts fail to produce all items, the
endpoint still returns `200` with the valid subset and the dropped count. All
valid items are returned without saving; a malformed top-level response that
cannot be parsed triggers the single retry and can yield `{ questions: [], dropped: ... }`.

**Q6. What if the AI provider is disabled/unavailable/errors?**

A: `generateQuestions` uses `chatCompletion` from #0037, so provider retries on
429/5xx and 20 s timeout apply. If the provider call fails (disabled, incomplete
config, timeout, network, auth, 4xx, invalid provider response), the controller
returns a readable `503`:

```json
{
  "error": "AI provider is unavailable",
  "details": ["<AiProviderError message>"]
}
```

No partial Mongo state exists. Validation errors remain `400`; auth errors remain
`401`/`403`. Invalid model content is not a provider outage: it is dropped and
retried once as in Q5.

**Q7. Does this save generated questions or provenance?**

A: No. Nothing is saved yet. The endpoint returns parsed/validated question
objects only; admins can review/edit them and later call the existing admin test
authoring API (`POST /api/tests`) to store them. Request/response does not inject
`aiGenerated`, `model`, or `promptVersion`; a later admin UI/authoring ticket can
attach provenance when saving.

**Q8. Does `JayContract.validateQuestionSubDoc` need changes?**

A: No. It is reused as-is by the service and pinned by tests. Answer-key
integrity checks are implemented in `questionGeneratorService.js` because the
shared Contract validator is intentionally baseline/narrow. The generator does
not weaken or replace it; both must pass.

**Q9. Which existing code is reused?**

A: `chatCompletion`/`AiProviderError` from `services/aiProvider.js`,
`JayContract.validateQuestionSubDoc`/`validateSpeakingTimerConfig` from
`contracts/JayContract.js`, `QUESTION_*` enums from `models/Test.js`, and the
existing Express auth middleware (`verifyToken`, `authorizeRoles`). The new route
is mounted on the existing `/api/ai` router as `POST /questions` (admin only);
`GET /api/ai/health` and student tutor chat remain unchanged.

## 4. Design

### 4.1 Flow

```mermaid
sequenceDiagram
  participant A as Admin
  participant API as Express API
  participant V as Validator
  participant P as aiProvider
  participant M as OpenAI-compatible model
  participant C as JayContract + integrity checks

  A->>API: POST /api/ai/questions { skill, part, questionType, cefr, topic, count }
  API->>API: verifyToken + admin role
  API->>V: validateQuestionGeneratorBody(body)
  alt invalid
    API-->>A: 400 Validation failed { details }
  else valid
    API->>P: chatCompletion(system + exact-shape/constraints prompt)
    P->>M: POST /chat/completions
    M-->>P: text (JSON array/object or malformed)
    P-->>API: content
    API->>API: parseGeneratedQuestions(content)
    API->>C: validate each item (JayContract + key integrity + request match)
    API->>API: keep valid; count dropped
    alt count still short
      API->>P: retry once for remaining count with rejection notes
      P-->>API: content
      API->>C: parse/validate replacements
    end
    API-->>A: 200 { questions, dropped } (nothing saved)
  end
```

### 4.2 Files and contracts

| File | Change |
| --- | --- |
| `server/src/validators/questionGeneratorValidator.js` | New `validateQuestionGeneratorBody(body)` and field/range constants. |
| `server/src/services/questionGeneratorService.js` | New prompt builder, JSON parser, validator (JayContract + key integrity), retry orchestration `generateQuestions`. |
| `server/src/controllers/questionGeneratorController.js` | New `postGenerateQuestions` handler mapping validation/provider errors. |
| `server/src/routes/aiRoutes.js` | Mount admin-only `POST /questions`. |
| `tests/question-generator-validator.test.js` | Request body validation matrix. |
| `tests/question-generator-service.test.js` | Prompt shapes/constraints, parser formats, integrity checks, retry/dropped semantics. |
| `tests/question-generator-routes.test.js` | Admin guards, 400, real provider stub success/retry/drop, 503 provider failure, exact response keys, no persistence. |

### 4.3 Signatures and constants

```js
// server/src/validators/questionGeneratorValidator.js
const MAX_GENERATED_QUESTIONS = 10;
const MAX_GENERATOR_TOPIC_LENGTH = 200;
const GENERATOR_CEFR_LEVELS = Object.freeze(['A1', 'A2', 'B1', 'B2', 'C1']);
function validateQuestionGeneratorBody(body);

// server/src/services/questionGeneratorService.js
const GENERATOR_SYSTEM_PROMPT = '...';
function buildQuestionGenerationPrompt(request, { count, previousErrors = [] } = {});
function parseGeneratedQuestions(content);
function validateGeneratedQuestion(item, request);
async function generateQuestions(request, { env, fetchImpl, timeoutMs } = {});

// server/src/controllers/questionGeneratorController.js
async function postGenerateQuestions(request, response, next);
```

### 4.4 Error and response contract

| Status | Body | When |
| --- | --- | --- |
| `200` | `{ questions, dropped }` | provider returned content; valid subset returned (nothing saved) |
| `400` | `{ error: 'Validation failed', details: [...] }` | malformed request body/enum/range |
| `401` | `{ error: 'Authentication required' }` | missing/invalid token |
| `403` | `{ error: 'Forbidden' }` | student or lecturer |
| `503` | `{ error: 'AI provider is unavailable', details: [message] }` | provider disabled/config/timeout/network/HTTP error |

## 5. Implementation Plan

TDD order; each numbered test step must fail before its implementation:

1. `tests/question-generator-validator.test.js` — valid body, trimmed topic,
   unknown fields ignored, malformed body/enums/cefr/topic/count bounds. Run red.
2. Create `server/src/validators/questionGeneratorValidator.js`; re-run green.
3. `tests/question-generator-service.test.js` — prompt contains exact JSON shape
   and Aptis constraints for each question type, topic/cefr/count/speaking
   timers; parser handles array/object/fenced/prose/malformed; JayContract and
   answer-key integrity checks (MCQ index range, dropdown key in options,
   unique sentence orders, request mismatch); `generateQuestions` valid path one
   call/dropped 0, invalid+retry success, invalid twice dropped, parse failure
   retry, no third call, provider error propagation. Run red.
4. Create `server/src/services/questionGeneratorService.js`; re-run green.
5. `tests/question-generator-routes.test.js` — admin-only 401/403, 400 before
   provider, success with stub provider fetch and exact `{ questions, dropped }`,
   invalid candidate retry, provider failure 503 readable, no DB writes. Run red.
6. Create `server/src/controllers/questionGeneratorController.js`; mount
   `POST /questions` in `server/src/routes/aiRoutes.js`; re-run green.
7. Full gates: `node --test "tests/*.test.js"` with and without
   `MONGODB_TEST_URI`, `npm run test:ui`, `npm run test:jest`, `npm run lint`,
   `npm run format:check`, `npm --prefix client run build`.
8. Live verify against the configured Gemini provider with admin token and e.g.
   core/B2 topic "second conditional", count 1; verify `{ questions, dropped }`,
   nothing saved, and clean transient state. If provider output is rejected,
   verify retry/dropped behavior and document.
9. Update `README.md` (status, TOC, Question generator API section, layout,
   tests, roadmap, docs table), append `## 8. Implementation Results` to this
   log, commit on `feature/AG-505`, merge into `develop`, push both.

## 6. Examples

### Request and prompt

✅ `{ skill:'core', part:1, questionType:'mcq_single', cefr:'B2', topic:'second conditional', count:2 }`
→ prompt includes the topic, B2 target, exact `mcq_single` JSON shape, 2-option/answer-index constraints, and count 2.

Reason: model gets unambiguous shape/constraints; admins control topic/level.

❌ Sending only `{ topic: 'second conditional' }` and letting the model choose skill/type/shape.

Reason: output would not match a requested Aptis slot and cannot be validated reliably.

### MCQ integrity

✅ `options: ['had', 'have', 'will have'], correctAnswer: 0` → valid index 0.

❌ `options: ['had', 'have'], correctAnswer: 2` → dropped.

Reason: index out of range; JayContract alone would not catch it.

### Dropdown integrity

✅ `dropdownSets: [{ prompt:'Gap 1', options:['had','have'], correctAnswer:'had' }]` → key present.

❌ `dropdownSets: [{ prompt:'Gap 1', options:['had','have'], correctAnswer:'will have' }]`
→ dropped.

Reason: dropdown answer key is not one of the options.

### Sentence order integrity

✅ `sentences: [{order:1,...},{order:2,...},{order:3,...}]` → unique orders.

❌ `sentences: [{order:2,...},{order:2,...}]` → dropped.

Reason: duplicate order makes the ordering key ambiguous.

### Retry and dropped

✅ count 2; first reply has one valid MCQ + one out-of-range MCQ → dropped 1; retry asks for 1 replacement; replacement valid → `{ questions: [valid1, replacement], dropped: 1 }`.

Reason: invalid item dropped and one retry used; response count satisfied.

❌ Calling the model three+ times until count is met.

Reason: ticket permits one retry; bounded provider cost.

### Nothing saved

✅ Response questions are returned to the admin; `Test` collection untouched.

Reason: generation is preview; admins explicitly save via authoring later.

❌ Creating hidden Test documents automatically during generation.

Reason: unreviewed generated questions would enter the bank; violates "nothing saved yet".

### Provider failure

✅ AI disabled/provider 503 twice → `503 { error:'AI provider is unavailable', details:['...'] }`.

Reason: readable operation failure; provider's own one retry applies and no partial write exists.

## 7. Trade-offs

- **Preview-only endpoint.** No persistence/provenance writes; keeps generated
  content under admin review and avoids unreviewed question-bank pollution.
  Admins later save via authoring, where provenance can be attached.
- **Strict MCQ integer index.** Matches the ticket's "MCQ index in range" and
  prompt shape; option-text answers from a model are rejected and can be
  regenerated on retry.
- **One retry only.** Bounds latency/cost; if the model is poor, callers get a
  partial valid subset plus `dropped` rather than indefinite loops.
- **Tolerant parser, strict validator.** Accepts fenced/prose-wrapped JSON to be
  practical with real models, but every item must pass Contract + integrity
  checks before inclusion.
- **Request-field matching.** Items with wrong skill/part/type are dropped; keeps
  each generated batch aligned to the admin's requested slot.
- **503 for provider failures.** Unlike tutor chat (which has an explanation
  fallback), generation has no deterministic substitute; readable `503` with the
  provider message is clearer than `500` or empty questions.
- **No batch streaming/progress.** One JSON response for 1-10 items; streaming
  previews can be added later for interactive admin authoring.
- **No schema changes.** Reuses existing Question fields/Contract; attaching
  `aiGenerated`/`model`/`promptVersion` belongs to the save/authoring flow.

## 8. Implementation Results

### Delivered

- `server/src/validators/questionGeneratorValidator.js` validates the request
  body before any provider call, trims `topic`, caps it at 200 characters, and
  enforces integer `count` 1-10 plus the skill/part/questionType/CEFR enums.
- `server/src/services/questionGeneratorService.js` builds the exact type shape
  and Aptis constraints (including Speaking timers and Writing word limits),
  tolerantly extracts JSON from arrays, `{ questions }`, fences, or prose, runs
  `JayContract.validateQuestionSubDoc` plus request-match/prompt/answer-key
  integrity checks, and drops invalid candidates with at most one replacement
  retry.
- `server/src/controllers/questionGeneratorController.js` maps validation to
  `400 { error: 'Validation failed', details }`, returns
  `200 { questions, dropped }`, maps `AiProviderError` to readable
  `503 { error: 'AI provider is unavailable', details: [message] }`, and leaves
  other errors to centralized handling.
- `server/src/routes/aiRoutes.js` mounts admin-only `POST /api/ai/questions`
  beside the unchanged public health and student tutor chat routes.
- No Mongoose model is imported or written by the generator; nothing is
  persisted.
- `tests/question-generator-validator.test.js` (7 tests),
  `tests/question-generator-service.test.js` (14 tests), and
  `tests/question-generator-routes.test.js` (7 tests) cover validation, prompt
  constraints, parsing formats, integrity checks, retry/dropped semantics,
  admin guards, provider failures, and the exact response envelope.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Node tests, no DB | `npm test` (`node --test "tests/*.test.js"`) | 480 passed, 22 skipped, 0 failed (502 total) |
| Node tests, local DB | `$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"; npm test` | 502/502 passed |
| UI tests | `npm run test:ui` | 310/310 passed |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | 477.49 kB JS / 140.69 kB gzip |

Focused runs: `question-generator-validator` 7/7,
`question-generator-service` 14/14, `question-generator-routes` 7/7.

### Live verification with real provider

Using the local `server/.env` configuration (Gitignored) and an in-process
Express app with a real admin JWT, the configured Gemini
OpenAI-compatible provider (`gemini-3.5-flash-lite`) was called with
`skill: 'core', part: 1, questionType: 'mcq_single', cefr: 'B2',
topic: 'second conditional', count: 1`:

```text
generate: status=200 returned=1 dropped=0 providerCalls=1 model=gemini-3.5-flash-lite promptHasTopic=true promptHasShape=true
first: skill=core part=1 type=mcq_single options=4 correctAnswerIndex=1 promptPreview="If I ________ more time, I would learn to play the guitar."
```

The provider prompt contained the topic and exact JSON shape/constraints, the
returned MCQ passed Contract + index integrity checks, and no database write
path was invoked. No API key, JWT secret, or database credential was printed or
committed.

### Deviations from the plan

- No material implementation deviations. The prompt wording was tightened to
  `Create exactly N Aptis question(s)` and the retry test asserts that exact
  instruction wording; behavior still matches the design.
- README status, TOC, generator API section, repository layout, test table,
  documentation table, and roadmap were updated as planned.

### Remaining

- No admin generator UI yet; a later frontend ticket can consume
  `POST /api/ai/questions` and save reviewed results through the existing admin
  authoring API with provenance fields.
- Generated questions remain preview-only and are not persisted or tagged with
  `aiGenerated`/`model`/`promptVersion` until that save flow is implemented.
