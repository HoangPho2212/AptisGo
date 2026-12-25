# Design Log #0039: Socratic Tutor Chat API (AG-503)

**Ticket:** AG-503 [BE] - Working Socratic tutor chat API: multi-turn, real model, leak guard
**Status:** Proposed
**Depends on:** #0012 (embedded Test/Question schema), #0037 (AI provider runtime), #0038 (question hint/provenance + AiTutorTurn schema)
**Related:** Socratic English tutoring, answer-leak prevention, fallback explanations, FR09 feedback/analytics

## 1. Background

The AI provider runtime (#0037) can call any OpenAI-compatible chat endpoint,
and #0038 added:

- question-level `explanation` (admin-authored fallback hint) and provenance
  fields,
- the immutable `AiTutorTurn` transcript collection.

The missing piece is the student-facing tutor endpoint. A student needs to ask
follow-up questions about a practice question and receive Socratic guidance
without the model revealing the answer. The ticket specifies:

> `POST /api/ai/tutor/chat`, student-only, body `{ questionId, messages:
> [{role, content}] }`, capped at 10 messages and 1,000 chars each. Server loads
> the question and sends the model the prompt, passage, options, and question
> type — never `correctAnswer`. System prompt: guide with questions, give the
> rule/formula, a worked example with different numbers; never state the correct
> option or the final answer. After generation, the server loads the key on its
> own, checks the reply against the correct option text, retries once with a
> stricter instruction, then falls back to explanation. Returns `{ reply,
> source: 'ai' | 'fallback', blocked }`. Every turn is persisted.

## 2. Problem

1. **No tutor route.** Students cannot ask the AI for help on a question.
2. **Answer leakage on the way in.** Sending the stored question blindly would
   include `correctAnswer`/`dropdownSets.correctAnswer` in the model prompt. The
   model context must be built from explicit public fields only.
3. **Answer leakage on the way out.** Even with instructions, a model can state
   the correct option or final answer. The server must independently inspect the
   reply against the answer key after generation, retry once more strictly, and
   fall back to the admin-authored explanation.
4. **Unbounded chat input.** Multi-turn history must be capped (10 messages,
   1,000 chars per message) with strict roles and readable validation.
5. **Transcript durability.** Every turn (the conversation messages plus the
   assistant reply, including fallback/blocked outcomes) must be persisted to
   `AiTutorTurn` with latency/model/blocked metadata.
6. **Unavailable AI must not break the screen.** When AI is disabled,
   misconfigured, times out, or fails, the tutor still replies with the question
   explanation (or a safe default) instead of a 500.
7. **Auth and ownership.** Only students may call the endpoint; the student id
   always comes from the verified JWT, and unpublished/draft tests are not
   revealed.

## 3. Questions and Answers

**Q1. What is the endpoint contract?**

A:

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

Success `200`:

```json
{
  "reply": "What is the subject of the sentence? Remember the rule for third-person singular verbs...",
  "source": "ai",
  "blocked": false
}
```

The response body contains exactly `reply`, `source`, and `blocked`.

**Q2. Who may call it?**

A: `verifyToken` followed by `authorizeRoles('student')`. Missing/invalid token
→ `401 { "error": "Authentication required" }`; lecturer/admin token →
`403 { "error": "Forbidden" }`.

**Q3. What are the input validation rules?**

A: `validateTutorChatBody(body)` (`server/src/validators/tutorChatValidator.js`):

| Field | Rule |
| --- | --- |
| `body` | JSON object |
| `questionId` | 24-character hexadecimal ObjectId |
| `messages` | non-empty array, at most 10 entries |
| `messages[i]` | JSON object |
| `messages[i].role` | `user` or `assistant` only (system/tool rejected) |
| `messages[i].content` | non-empty string, at most 1,000 characters |
| normalization | content is trimmed before provider/persistence |

`MAX_TUTOR_MESSAGES = 10`, `MAX_TUTOR_MESSAGE_CHARS = 1000`, and
`TUTOR_CHAT_ROLES = ['user', 'assistant']` are exported and pinned by tests.
Errors return `400 { "error": "Validation failed", "details": [...] }` before
any DB/model call. Unknown body fields are ignored.

**Q4. How is the question loaded without sending the answer key?**

A: First read (before model generation):

```js
Test.findOne({ 'questions._id': questionId, isPublished: true })
  .select('-questions.correctAnswer -questions.dropdownSets.correctAnswer')
  .lean();
```

The matching embedded question is extracted by `_id`. Unknown questions or
questions in unpublished tests → `404 { "error": "Question not found" }`.
The first read never contains answer fields; the prompt builder also explicitly
constructs the context from allowlisted fields only (`questionType`, `skill`,
`part`, `prompt`, `contextPassage`, `options`, and public dropdown
prompt/options without answers).

**Q5. What does the system prompt include?**

A: `buildTutorSystemPrompt(question, { strict })` produces instructions plus a
question-context block:

- Role: Socratic English tutor for an Aptis practice question.
- Guide the student with questions instead of giving the answer.
- Explain the rule or formula that applies.
- Give a worked example using different numbers or different words.
- **NEVER state the correct option or the final answer to this question.**
- Context: `Question type`, `Skill`/`Part`, `Prompt`, `Passage`, `Options`
  (plus dropdown choices when present). `correctAnswer` and
  `dropdownSets[].correctAnswer` are never included.
- `strict: true` adds an explicit compliance warning for the single retry:
  the previous reply revealed the answer and must not be repeated, quoted,
  paraphrased, or hinted at.

The provider receives the system message followed by the validated student
messages (up to 10).

**Q6. What is the leak guard and retry flow?**

A: After the first AI reply is generated, the server performs a **separate**
answer-key read:

```js
Test.findById(test._id)
  .select('+questions.correctAnswer +questions.dropdownSets.correctAnswer')
  .lean();
```

Then `correctOptionTextsFor(keyQuestion)` resolves:

- `mcq_single`: `correctAnswer` (option text or option index) → option text.
- `dropdown_match` / `dropdown_cloze`: every set's `correctAnswer` → its option
  text.
- Other types with no option key → no option texts (guard passes), unless a
  resolvable option answer exists.

`replyRevealsAnswer(reply, optionTexts)` normalizes case/whitespace and checks
whether the reply contains any correct option text at a word/phrase boundary
(so `"is"` does not match inside `"this"`, while `"Platform 4"` inside a reply
does match).

On leak detection:

1. Retry once with `strict: true` system prompt and the same student messages.
2. If the stricter reply is non-empty and does not leak → return it with
   `source: 'ai'`, `blocked: false`.
3. If the stricter reply still leaks, is empty, or the retry provider call
   fails → return the fallback explanation with `source: 'fallback'`,
   `blocked: true`.

**Q7. What is the fallback reply?**

A: `fallbackReplyFor(question)` returns the trimmed `question.explanation` when
non-empty, otherwise a safe default:

```text
I can't reveal the answer directly. Review the rule for this question and try the next step yourself.
```

When the initial provider call fails (AI disabled, missing config, timeout,
network, HTTP error, invalid response), the endpoint returns the fallback with
`source: 'fallback'` and `blocked: false` (no leak guard block occurred; fallback
is due to unavailability). No stricter retry is made for provider failures
because `chatCompletion` already handles its own one retry on 429/5xx.

**Q8. What does `blocked` mean?**

A: `blocked: true` only when the leak guard rejected AI output and the response
fell back to the explanation. Clean AI output, a successful strict retry, and
provider-failure fallback all return `blocked: false`. This distinguishes a
policy-blocked answer from an availability fallback; the same flag is stored on
the persisted assistant turn.

**Q9. What is persisted on every request?**

A: `AiTutorTurn.insertMany` writes:

- one document per validated request message (`role`, trimmed `content`,
  `student`, `question`) with `model: null`, `latencyMs: 0`, `blocked: false`;
- one assistant document with the final `reply` (AI reply or fallback
  explanation), `model` set to the configured model when AI is enabled (else
  `null`), measured `latencyMs` for the provider work in that request, and
  `blocked` matching the response flag.

`createdAt` is automatic from the model schema. Even fallback and blocked turns
are persisted. Persistence happens after reply selection; a persistence failure
surfaces through the central error handler. The response still contains only
`{ reply, source, blocked }`; persistence metadata is internal/audit.

**Q10. Does a multi-turn request repeat history in the transcript?**

A: The request `messages` array is treated as the conversation context for this
call, and every supplied message plus the new assistant reply is persisted.
Because there is no client message id/idempotency key in this ticket, the server
does not attempt cross-request deduplication; a future ticket can add turn ids or
server-side conversation ids if preventing repeated history becomes necessary.

**Q11. What failure responses can the endpoint return?**

A:

| Status | Body | When |
| --- | --- | --- |
| `400` | `{ error: 'Validation failed', details: [...] }` | malformed body, bad id/messages/roles/content caps |
| `401` | `{ error: 'Authentication required' }` | missing/invalid token |
| `403` | `{ error: 'Forbidden' }` | lecturer/admin |
| `404` | `{ error: 'Question not found' }` | unknown question or unpublished test |
| `200` | `{ reply, source, blocked }` | AI reply or fallback (including AI unavailable) |

Provider failures never return `5xx`; they map to fallback. Database errors do
propagate through the centralized error handler.

**Q12. Does existing AI health or provider code change?**

A: `aiProvider.js` is reused unchanged. `aiRoutes.js` gains the protected POST
route next to the public health GET. No existing payloads or admin/student test
routes change.

## 4. Design

### 4.1 Flow

```mermaid
sequenceDiagram
  participant S as Student
  participant API as Tutor controller
  participant DB as MongoDB
  participant AI as aiProvider
  participant P as OpenAI-compatible provider

  S->>API: POST /api/ai/tutor/chat { questionId, messages }
  API->>API: verifyToken + student role + validate caps
  API->>DB: Test.findOne({questions._id, isPublished}).select(-answers)
  alt not found
    API-->>S: 404 Question not found
  else found
    API->>AI: chatCompletion(system Socratic prompt + messages)
    alt provider fails/disabled
      API->>API: reply = explanation fallback, source=fallback, blocked=false
    else first reply
      API->>DB: Test.findById(test).select(+answers) (after generation)
      API->>API: check reply against correct option text
      alt clean
        API->>API: source=ai, blocked=false
      else leak detected
        API->>AI: retry once with strict system prompt
        alt strict clean
          API->>API: source=ai, blocked=false
        else still leak / retry fails
          API->>API: reply = explanation fallback, source=fallback, blocked=true
        end
      end
    end
    API->>DB: AiTutorTurn.insertMany(messages + assistant turn)
    API-->>S: 200 { reply, source, blocked }
  end
```

### 4.2 Files and contracts

| File | Change |
| --- | --- |
| `server/src/validators/tutorChatValidator.js` | New `validateTutorChatBody(body)` and caps/roles exports. |
| `server/src/services/tutorService.js` | New prompt builder, option-key resolver, leak guard, fallback, orchestration and turn persistence. |
| `server/src/controllers/tutorController.js` | New `postTutorChat` HTTP handler (auth already on route). |
| `server/src/routes/aiRoutes.js` | Add `POST /tutor/chat` with `verifyToken` + `authorizeRoles('student')`. |
| `tests/tutor-chat-validator.test.js` | Caps, roles, trimmed content, malformed inputs. |
| `tests/tutor-service.test.js` | Prompt context/no-answer, strict prompt, option key resolution, leak detection, fallback helper. |
| `tests/tutor-chat-routes.test.js` | Auth guards, validation, 404, clean AI, retry success, fallback blocked/unavailable, persistence payload. |
| `tests/tutor-chat.integration.test.js` | Opt-in local MongoDB + local OpenAI-compatible HTTP stub end-to-end clean/leak/fallback + transcript persistence. |

### 4.3 Signatures and constants

```js
// server/src/validators/tutorChatValidator.js
const MAX_TUTOR_MESSAGES = 10;
const MAX_TUTOR_MESSAGE_CHARS = 1000;
const TUTOR_CHAT_ROLES = Object.freeze(['user', 'assistant']);
function validateTutorChatBody(body);

// server/src/services/tutorService.js
const DEFAULT_TUTOR_FALLBACK = '...';
class TutorQuestionNotFoundError extends Error {}
function buildTutorQuestionContext(question);
function buildTutorSystemPrompt(question, { strict = false } = {});
function correctOptionTextsFor(question);
function replyRevealsAnswer(reply, optionTexts);
function fallbackReplyFor(question);
async function runTutorChat({
  studentId,
  questionId,
  messages,
  env = process.env,
  fetchImpl,
  timeoutMs,
});

// server/src/controllers/tutorController.js
async function postTutorChat(request, response, next);
```

`runTutorChat` performs the public question read, provider call(s), isolated
answer-key read, leak guard/retry/fallback, and `AiTutorTurn.insertMany`
persistence, returning `{ reply, source, blocked }`.

### 4.4 Provider request shape

First call body to `chatCompletion`:

```json
{
  "model": "<configured AI_MODEL>",
  "messages": [
    { "role": "system", "content": "You are a Socratic English tutor... Question context... Prompt: ... Passage: ... Options: ..." },
    { "role": "user", "content": "student message" }
  ]
}
```

No `correctAnswer` key/field is ever placed in system/user/assistant messages.
The strict retry uses the same shape with the stricter system prompt.

## 5. Implementation Plan

TDD order; each numbered test step must fail before its implementation:

1. `tests/tutor-chat-validator.test.js` — non-object body, bad questionId,
   missing/non-array/empty/over-10 messages, bad roles, empty/over-1000-char
   content, 10/1000 boundaries, trimming, unknown fields. Run red.
2. Create `server/src/validators/tutorChatValidator.js`; re-run green.
3. `tests/tutor-service.test.js` — system prompt contains Socratic rules,
   prompt/passage/options/type, never includes `correctAnswer` fields; strict
   prompt differs; correct option text resolution (string/index/dropdown);
   leak matching (case/whitespace/word-boundary, multi-word, clean replies);
   explanation fallback/default. Run red.
4. Create `server/src/services/tutorService.js` helper functions; re-run green.
5. `tests/tutor-chat-routes.test.js` — student-only guards, validation caps,
   404 not found/unpublished, clean AI response + request context + key read
   after generation, leak→strict retry success, leak→fallback blocked,
   provider-failure/disabled fallback not blocked, every supplied message +
   assistant persisted once with metadata, DB/model stubs and provider fetch stub.
   Run red.
6. Complete `runTutorChat` service orchestration, `tutorController.js`, and
   `aiRoutes.js` POST route; re-run green.
7. `tests/tutor-chat.integration.test.js` — opt-in local MongoDB + local HTTP
   OpenAI-compatible stub: clean/blocked/fallback flows, provider context has no
   answer key, persisted transcript documents/timestamps/latency/blocked, model
   config swap via env, cleanup. Run with `MONGODB_TEST_URI`.
8. Full gates: `node --test "tests/*.test.js"` with and without
   `MONGODB_TEST_URI`, `npm run test:ui`, `npm run test:jest`, `npm run lint`,
   `npm run format:check`, `npm --prefix client run build`.
9. Live verify with local demo + configured Gemini provider: submit/know a
   seeded question id, call tutor chat clean/leak-guard scenarios (stub or real
   depending on provider behavior), inspect persisted turns and clean up.
10. Update `README.md` (status, TOC, Tutor chat API section, layout, tests,
    roadmap, design-log table), append `## 8. Implementation Results` to this
    log, commit on `feature/AG-503`, merge into `develop`, push both.

## 6. Examples

### Clean Socratic reply

✅ Student asks a question; provider reply avoids the correct option text →
`200 { reply, source: 'ai', blocked: false }`; system prompt contained prompt,
passage, options, type and no `correctAnswer`; answer key read happened only
after generation, and the transcript has user + assistant turns.

Reason: model context has no answer key, key is used only server-side for
post-generation leak checking, and the transcript is auditable.

❌ Loading `Test.findById(...).select('+questions.correctAnswer ...')` before
calling the model and passing the question document into the prompt.

Reason: leaks answer keys into the provider request and violates the explicit
load-after-generation rule.

### Leak detection + strict retry

✅ First AI reply contains `"was reviewed"` (correct option text) → server
retries once with `strict: true` system prompt; second reply avoids the option
→ `source: 'ai'`, `blocked: false`, retry reply persisted.

❌ Returning the first leaking reply because the system prompt said "never
state the answer".

Reason: system prompts are not a security boundary; the server must verify the
reply against the key.

### Leak guard fallback

✅ Both AI replies leak (or strict retry fails) → `reply` is
`question.explanation` if present, else `DEFAULT_TUTOR_FALLBACK`;
`source: 'fallback'`, `blocked: true`; persisted assistant turn has
`blocked: true`.

❌ Returning the leaking reply or returning `500`.

Reason: leak guard must protect the answer and still give a useful fallback hint.

### Input caps

✅ `messages.length === 10`, content length `1000` → accepted.

❌ 11 messages or a 1,001-character message → `400 Validation failed` before any
DB/model call.

Reason: ticket caps limit payload size and provider cost.

### Fallback due to AI unavailable

✅ AI disabled/provider error → explanation fallback, `source: 'fallback'`,
`blocked: false`, transcript persisted.

❌ Returning `502`/`500` or leaving no persisted turn.

Reason: the tutor UI must remain useful when AI is unavailable, while every turn
is still recorded.

### Persistence metadata

✅ Assistant turn stores final `reply`, configured `model`, measured
`latencyMs >= 0`, `blocked`, automatic `createdAt`; input messages store `user`/
`assistant` roles with `model: null`, `latencyMs: 0`, `blocked: false`.

❌ Storing the leaking AI reply as the assistant turn content.

Reason: transcript should contain the safe response actually returned; blocked
flag records the guard outcome.

## 7. Trade-offs

- **Provider call context excludes explanations too.** The fallback explanation
  is held server-side for failure/leak fallback; sending it to the model could
  give the model answer-like hints. Prompt context is restricted to public
  question fields.
- **Word-boundary leak check.** Reduces false positives for short option text
  like `"is"` inside `"this"`, while still catching exact option phrases; an
  option that is a common single word may still be conservatively flagged.
- **Single strict retry.** Matches the ticket; avoids unbounded provider cost.
  Fallback is deterministic and uses the admin-authored explanation.
- **`blocked` means leak-guard block.** Distinguishes policy fallback
  (`blocked: true`) from provider-unavailable fallback (`blocked: false`), and
  is stored on the persisted assistant turn.
- **Persist every supplied request message plus reply.** Simple and literal
  "every turn is persisted"; without message ids, repeated history across
  requests is not deduplicated. Future conversation-turn ids can add dedupe.
- **Two question reads.** The public read before generation ensures answers
  never enter the model prompt; the key read after generation is an explicit
  isolated boundary for the leak check, at the cost of one indexed read.
- **No streaming.** The endpoint returns one JSON reply; future streaming would
  need a different contract.
- **No moderation/content-safety layer beyond answer-leak guard.** The system
  prompt and leak guard focus on Socratic answer protection; broader content
  moderation can be added when tutor usage expands.

## 8. Implementation Results

### Delivered

- `server/src/validators/tutorChatValidator.js`: `validateTutorChatBody(body)`
  with `MAX_TUTOR_MESSAGES = 10`, `MAX_TUTOR_MESSAGE_CHARS = 1000`,
  `TUTOR_CHAT_ROLES = ['user', 'assistant']`, required 24-hex `questionId`,
  non-empty message list, role checks, trimming, and pre-DB validation errors.
- `server/src/services/tutorService.js`:
  - public question context builder (`buildTutorQuestionContext`) for prompt,
    passage, options, dropdown choices, type/skill/part without `correctAnswer`
    or `explanation`;
  - Socratic system prompt and strict retry prompt (`buildTutorSystemPrompt`);
  - answer-key resolution (`correctOptionTextsFor`) for MCQ text/index answers
    and dropdown set answers;
  - boundary-aware leak detection (`replyRevealsAnswer`);
  - explanation/default fallback (`fallbackReplyFor`);
  - `runTutorChat` with public question read before generation, isolated
    answer-key read only after generation, one strict retry, deterministic
    fallback, latency measurement, and `AiTutorTurn.insertMany` persistence of
    every supplied message plus the final assistant turn.
- `server/src/controllers/tutorController.js` and `server/src/routes/aiRoutes.js`:
  student-only `POST /api/ai/tutor/chat` (`verifyToken` +
  `authorizeRoles('student')`) returning exactly `{ reply, source, blocked }`
  (400 validation, 404 `Question not found`, 200 AI/fallback).
- `tests/tutor-chat-validator.test.js` (7),
  `tests/tutor-service.test.js` (8),
  `tests/tutor-chat-routes.test.js` (9), and
  `tests/tutor-chat.integration.test.js` (1, opt-in MongoDB + local HTTP
  OpenAI-compatible provider).
- README status, TOC, Socratic tutor chat API section, layout, testing table,
  docs table, and roadmap updated.

### Deviations from the plan

- No functional deviations from the designed Contract.
- `blocked: true` is reserved for leak-guard rejection forcing fallback (whether
  the stricter retry still leaked or failed). Provider-unavailable fallback
  returns `source: 'fallback'`, `blocked: false`; clean AI and clean strict
  retries return `source: 'ai'`, `blocked: false`.
- Every validated message supplied in the request `messages` array is persisted
  along with the final assistant turn (no cross-request deduplication because no
  message/turn id exists in this ticket).
- Integration/live verification used a temporary user-space `mongod` on
  `127.0.0.1` because the pre-existing Windows MongoDB service remains
  unavailable in this environment; the temporary test data was removed.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Node tests, no DB | `node --test "tests/*.test.js"` | 452 passed, 22 skipped, 0 failed (474 total) |
| Node tests, local DB | `$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"; npm test` | 474/474 passed |
| UI tests | `npm run test:ui` | 288/288 passed (22 files) |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | 467.46 kB JS / 138.20 kB gzip |

Focused runs: `tutor-chat-validator` 7/7, `tutor-service` 8/8,
`tutor-chat-routes` 9/9, `tutor-chat.integration` 1/1.

### Live verification with real provider

Using the local demo database/account, the real configured Gemini
OpenAI-compatible provider, and a temporary in-process Express app:

```text
chat: status=200 source=ai blocked=false providerCalls=2
  model=gemini-3.5-flash-lite contextHasPrompt=true contextHasCorrectAnswerKey=false
  replyPreview="I would be happy to help you figure this out! Let's break it down together. ..."
persisted: newTurns=2 roles=user,assistant assistantModel=gemini-3.5-flash-lite
  assistantBlocked=false latencyMs=7679 createdAtDate=true
cleanup: deletedTurns=2
```

The captured provider request included question type/prompt/options context and
did not contain the `correctAnswer` key or fallback explanation. The request
completed with a safe AI reply, persisted user + assistant turns, and cleaned up
the temporary transcript rows. No API key or token was printed or committed.

### Remaining

- No tutor frontend UI yet; a later FE ticket will consume
  `POST /api/ai/tutor/chat`.
- Cross-request transcript deduplication/turn ids and content moderation beyond
  answer-leak protection remain future enhancements.
