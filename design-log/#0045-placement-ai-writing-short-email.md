# Design Log #0045: Placement Instant Writing Marker (Gemini) and Short Email Prompt

**Ticket:** Follow-up from manual placement testing (instant placement score option 3, shortened)
**Status:** Proposed
**Depends on:** #0029 (placement submission/partial CEFR), #0037 (AI provider runtime), #0044 (all-type placement runner), #0015 (diagnostic evaluation service)
**Related:** FR02 placement diagnostic, free Google AI Studio/Gemini provider, Writing rubric, Speaking excluded from placement

## 1. Background

Placement currently collects answers for all seven question types (#0044). The
seeded diagnostic still includes a Speaking `audio_record` question and a
Writing `essay_text` question. Marking currently treats Writing/Speaking as
manual, so the submission goes to `pending_review` and those skill scores stay
`null`.

The user chose instant placement scoring using the configured free Gemini API,
with these constraints:

- **Do not grade Speaking in placement.** Remove Speaking from the placement
  diagnostic; it remains supported in mock exams/lecturer review.
- **Keep Writing, graded by Gemini.** Give an instant provisional Writing score
  for placement.
- **Keep the writing task short to save API tokens.** Use a short email topic
  such as "Write a short email to your tutor..." (Aptis Writing Part 2 style,
  20-30 words), not a long essay, and cap the sent/scored text size.
- **Do not let them write a long essay at this stage of placement.**

## 2. Problem

1. **Placement still blocks on manual Writing/Speaking.** Even though #0044
   made the runner collect all answer types, `markSubmission` sets the
   diagnostic to `pending_review` and `skillScores.writing = null`, so the
   student only gets a two-skill provisional baseline.
2. **Speaking is not required for placement.** It adds recording friction and
   cannot be reliably marked with the current text-only provider path.
3. **The seeded placement writing prompt is too open/long.** It uses a 30-60
   word prompt and displays the `essay_text` type, risking long responses and
   larger token usage.
4. **Placement CEFR evaluation excludes Writing.** `evaluatePlacementScores`
   only accepts Reading/Listening as assessed skills.
5. **Provider failure must not block submission.** If Gemini is disabled,
   errors, or returns an unparseable/out-of-range score, placement must fall
   back to the existing lecturer-review path rather than failing the attempt.
6. **Token/cost control.** The free Gemini tier has rate limits; the marker
   prompt and answer size must be bounded (`max_tokens`, temperature 0,
   truncated response text).

## 3. Questions and Answers

**Q1. What changes to the seeded placement diagnostic?**

A: In `server/src/seeds/demoData.js`:

- Remove the `speaking` `audio_record` question from the placement paper.
- Remove `speaking` from the placement `skillModules` list.
- Keep the Writing `essay_text` record (the only free-text type in the schema)
  but change it to a short email topic and short limits:

```json
{
  "skill": "writing",
  "part": 2,
  "questionType": "essay_text",
  "prompt": "Write a short email to your tutor explaining why you missed the workshop.",
  "minWords": 20,
  "maxWords": 30
}
```

Writing Part 2 is the official Aptis short-email task (20-30 words), so this is
both shorter and better aligned than the previous 30-60 word prompt. The
placement paper now has 5 questions: two Core MCQs, one Reading dropdown, one
Listening MCQ, and one short Writing email.

The placement runner retains its generic `audio_record` renderer for
admin-created diagnostics, but the shipped placement test no longer includes
Speaking and Gemini will never be called for Speaking.

**Q2. How does Gemini mark placement Writing?**

A: New `server/src/services/placementWritingMarkerService.js`:

```js
const MAX_WRITING_ANSWER_CHARS = 1200;
const MAX_MARKER_TOKENS = 80;
const WRITING_MARKER_SYSTEM_PROMPT = '...';

function buildWritingMarkerPrompt(question, answer);
function parseWritingMarkerScore(content); // integer 0-50 or null
async function gradePlacementWriting({
  test,
  result,
  env = process.env,
  fetchImpl,
  timeoutMs
} = {});
```

Only diagnostic tests call it, and only for Writing `essay_text` details with
non-empty string answers. The system prompt is short and asks for the Aptis
0-50 Writing band plus concise rubric (0-19 A1, 20-34 A2, 35-37 B1, 38-47 B2,
48-50 C1; task completion, grammar, vocabulary, organization) and says the
response is deliberately short. The user prompt contains only the task prompt,
word expectation, and the student answer truncated to 1200 characters.

`chatCompletion` is called with `{ env, fetchImpl, timeoutMs, maxTokens: 80,
temperature: 0 }`. The response must parse to JSON
`{ "score": <integer 0-50> }` (direct JSON or fenced JSON accepted); floats,
strings, negative/out-of-range values, prose, or provider errors make the
marker fail safely.

**Q3. What happens to the Submission when Gemini succeeds?**

A: `gradePlacementWriting` returns `{ applied: true, score, result }` with:

- `skillScores.writing = Math.round(average score of graded writing details)`;
- `status = 'completed'` when no other manual question remains (the shipped
  placement paper has only the essay writing item now);
- `manualScore = null`, `autoScore` unchanged (Core+Reading+Listening auto
  score), `totalScore = reading + listening + writing` for the completed
  placement (partial productive skill only, speaking unassessed);
- details unchanged in shape (word count still computed; AI score is reflected
  in `skillScores.writing`).

If another manual question remains (e.g. an admin diagnostic containing
Speaking or `short_fields`), the Writing score is still recorded but status
stays `pending_review` and `totalScore` stays `null`.

**Q4. What happens when Gemini fails/is disabled?**

A: `gradePlacementWriting` catches provider/parse/validation errors and returns
`{ applied: false, error, result }` with the original result unchanged. The
controller then uses the existing path: `status: pending_review`,
`skillScores.writing: null`, provisional CEFR from Reading/Listening only.
The submission still returns `201`; no provider error is surfaced as a 5xx,
and no API key is exposed.

**Q5. How does placement CEFR evaluation include Writing?**

A: Extend `server/src/services/diagnosticEvaluationService.js` without breaking
existing defaults:

- Keep `PLACEMENT_AUTO_SKILLS = ['reading', 'listening']` and default
  `unassessedSkills = ['writing', 'speaking']`.
- Allow optional `writing` score validation (finite 0-50 when present; required
  if `assessedSkills` includes `'writing'`).
- Allow `'writing'` in `assessedSkills` (`reading`, `listening`, `writing`).
- When `assessedSkills` is `['reading','listening','writing']`,
  `unassessedSkills` is `['speaking']`; `calculatePartialCefrProfile` includes
  the Writing score and returns a provisional three-skill CEFR baseline.

In `submissionController.createSubmission` for `test.type === 'diagnostic'`,
call the marker after `markSubmission`; if `applied`, pass the writing score
and include `'writing'` in the assessed skills list when the diagnostic has
Writing questions. The user `currentLevel` is persisted from this provisional
baseline as before.

**Q6. What changes in the placement UI?**

A:

- No Speaking question appears in the seeded placement test; Speaking remains
  exclusively in mock exams and the lecturer queue.
- The Writing textarea remains for `essay_text` but is a short-answer box:
  header/label reads as short placement writing rather than a long essay, the
  prompt is a short email, and the textarea `maxLength` is bounded from
  `maxWords` (e.g. `max(200, maxWords * 12)` chars) to keep requests small.
- `PlacementSummary` shows instant skill scores for numeric values (Core,
  Reading, Listening, and `Writing (AI provisional)`), and updates wording:
  when Writing is scored, it explains that Writing is provisionally scored by
  AI and Speaking is not included in the placement test; if AI falls back, it
  states Writing is pending review.
- The pending-review queue note remains only when the response status is
  `pending_review`.
- History screen: completed attempts with `manualScore: null` / `totalScore:
  null` show `Manual -` / `Total -` instead of "awaiting review" wording (only
  pending status uses awaiting-review wording).

**Q7. Does token usage stay small?**

A: Yes:

- task prompt is a short email (20-30 words expected);
- client textarea character limit derived from `maxWords` (30 -> 360 chars);
- server marker truncates the answer to 1200 chars before building the user
  prompt;
- marker requests `max_tokens: 80`, `temperature: 0`, and expects only
  `{"score": N}`;
- only one short marker call per placement writing answer; no feedback essay
  generated.

**Q8. What about free-tier privacy/terms?**

A: This remains a provisional practice marker for FYP/demo use. The API key is
server-side, prompts contain only the task prompt and the student's short
answer (no email/name/id), and errors/results do not include secrets. The
free-tier data-use caveat remains documented in the README; a paid/enterprise
provider or lecturer review is still recommended for official/high-stakes
scoring.

**Q9. What tests cover this?**

A: `tests/placement-writing-marker.test.js` with a stub provider covers prompt
construction/truncation, token/temperature settings, score parsing (valid,
fenced, invalid/out-of-range/malformed), successful grading (`completed`,
writing score, total score, remaining-manual `pending_review`), and fallback
for disabled/error/invalid responses without throwing.

Plus updates to:
- `tests/diagnostic-evaluation.test.js` — writing assessed partial profile and
  validation;
- `tests/submission-controller.test.js` — AI success path and disabled fallback
  path;
- `tests/seed-demo-data.test.js` and `tests/seed-demo.integration.test.js` —
  placement has 5 questions, no Speaking, short email limits;
- `tests/placement-screen.test.jsx` — summary shows AI writing score and
  short-writing textarea; pending fallback wording;
- `tests/history-screen.test.jsx` — completed null manual/total shows `-`.

## 4. Design

### 4.1 Flow

```mermaid
sequenceDiagram
  participant S as Student
  participant API as POST /api/submissions
  participant M as markSubmission
  participant W as Gemini writing marker
  participant E as evaluatePlacementForUser
  participant DB as MongoDB

  S->>API: Submit 5 placement answers (incl. short email)
  API->>M: deterministic Core/Reading/Listening marking
  M-->>API: result (writing null, pending_review)
  API->>W: gradePlacementWriting(test, result)
  alt valid Gemini JSON score
    W-->>API: applied=true, writing score
    API->>API: status completed, skillScores.writing, totalScore
    API->>E: assessed [reading,listening,writing]
  else disabled/error/invalid JSON
    W-->>API: applied=false
    API->>E: assessed [reading,listening]
  end
  E-->>API: provisional CEFR + currentLevel
  API->>DB: persist Submission + User.currentLevel
  API-->>S: 201 submission summary (instant provisional result)
```

### 4.2 Files

| File | Change |
| --- | --- |
| `server/src/services/placementWritingMarkerService.js` | New Gemini short-email marker, prompt/truncation, JSON score parsing, fallback-safe `gradePlacementWriting`. |
| `server/src/controllers/submissionController.js` | Call marker for diagnostics, merge AI writing result, include writing in placement evaluation when scored. |
| `server/src/services/diagnosticEvaluationService.js` | Allow optional `writing` placement score and `'writing'` assessed skill; unassessed speaking only when writing assessed. |
| `server/src/seeds/demoData.js` | Placement diagnostic: remove Speaking, change Writing to short Part 2 email 20-30 words, remove speaking skill module. |
| `client/src/placement/PlacementQuestionCard.jsx` | Short-writing presentation and bounded textarea maxLength. |
| `client/src/placement/PlacementPage.jsx` | Show instant numeric scores including `Writing (AI provisional)`, AI/pending wording. |
| `client/src/history/HistoryPage.jsx` | Completed null manual/total labels show `Manual -` / `Total -`. |
| Tests | New marker tests + updates listed in Q9. |
| `README.md` + this design log | Document AI writing marker, short email, no placement Speaking, token caps, fallback. |

## 5. Implementation Plan

TDD order:

1. Create `tests/placement-writing-marker.test.js` and add diagnostic evaluation
   writing tests; run red.
2. Implement `placementWritingMarkerService.js` and extend
   `diagnosticEvaluationService.js`; re-run green.
3. Update `tests/submission-controller.test.js` for AI success + fallback;
   implement controller wiring; re-run green.
4. Update seed tests and placement/history UI tests; update `demoData.js`,
   placement card/page, and history labels; run focused tests green.
5. Run full gates: `npm test`, `npm run test:ui`, `npm run test:jest`,
   `npm run lint`, `npm run format:check`, `npm --prefix client run build`.
6. Live-verify against the running local API + Gemini provider: reseed demo
   placement paper (5 questions, no speaking, short email), submit a placement
   attempt with a short email, verify instant `completed` submission, numeric
   writing score, provisional CEFR assessed `[reading,listening,writing]` and
   unassessed `[speaking]`; clean up temporary user/submission and verify no
   secrets printed.
7. Update README/design log results, commit on `feature/placement-ai-writing`,
   merge into `develop` (`--no-ff`), push both.

## 6. Examples

### Short placement writing

✅ Placement writing prompt: `Write a short email to your tutor explaining why
you missed the workshop.` with `minWords: 20`, `maxWords: 30`; textarea is
bounded (~360 chars).

Reason: official Aptis Part 2 short-email style and small token usage.

❌ Keeping a 30-60 word open essay prompt and allowing 20,000 chars.

Reason: higher token/cost and contrary to "do not let them write essay at this
place yet."

### AI score success

✅ Gemini returns `{"score": 38}` -> `skillScores.writing = 38`, submission
`status: completed`, CEFR assessed `[reading,listening,writing]`, unassessed
`[speaking]`, summary shows `Writing (AI provisional): 38 / 50`.

Reason: instant provisional placement score without lecturer queue.

❌ Marking the submission `pending_review` with `writing: null` even though
Gemini returned a valid score.

Reason: no instant Writing score; student has to wait for lecturer review.

### AI fallback

✅ Gemini returns malformed JSON / 400 / is disabled -> marker `applied: false`
-> submission remains `pending_review`, writing null, Reading/Listening
provisional baseline, response `201`.

Reason: provider problems never block the student's placement attempt.

❌ Throwing a 500/503 when the free Gemini quota is exhausted.

Reason: loses the placement submission and breaks the demo.

### No Speaking in placement

✅ Placement seed has 5 questions: Core ×2, Reading, Listening, short Writing;
no `audio_record`.

Reason: user requested Speaking not be part of placement.

❌ Calling Gemini with audio/speaking answers in placement.

Reason: speaking is explicitly out of scope.

## 7. Trade-offs

- **AI score is provisional.** Gemini grading is a practice/placement estimate,
  not an official Aptis Writing score; no lecturer queue for successful
  placement AI grading, so it stays clearly labelled `AI provisional`.
- **Free Gemini latency.** Placement submission with Writing waits for one
  provider call (often seconds); this does not meet the deterministic <500 ms
  benchmark for objective attempts, which is preserved for mock/practice tests
  and diagnostics without Writing.
- **No detailed AI feedback stored.** Only the score is requested to minimise
  tokens; feedback remains a future ticket if wanted.
- **Token caps sacrifice long answers.** The short textarea + 1200-char server
  truncation intentionally rejects/reduces long essays for placement at this
  stage; mock exams remain full essay length.
- **Fallback to manual review.** On provider failure placement still works but
  takes the old lecturer-review path.
- **No schema change for AI provenance on submissions.** The score lives in the
  existing `skillScores.writing`; adding AI marker provenance to Submission is
  a later enhancement.

## 8. Implementation Results

### Delivered

- `server/src/services/placementWritingMarkerService.js` adds:
  - `MAX_WRITING_ANSWER_CHARS = 1200`, `MAX_MARKER_TOKENS = 80`, and a compact
    JSON-only Writing rubric prompt;
  - answer truncation and `max_tokens: 80` / `temperature: 0` provider calls;
  - strict score parsing for integer 0-50 JSON/fenced JSON;
  - `gradePlacementWriting` which completes placement on success (`status:
    completed`, `skillScores.writing`, `totalScore`) or returns the unchanged
    result for safe fallback.
- `server/src/controllers/submissionController.js` calls the marker only for
  diagnostic tests, passes the Writing score + assessed skill when available,
  and keeps the existing fallback path when disabled/error/invalid.
- `server/src/services/diagnosticEvaluationService.js` allows optional
  `writing` validation and `'writing'` in placement assessed skills; when
  included, only `speaking` remains unassessed.
- `server/src/seeds/demoData.js` removes Speaking from the placement paper and
  replaces the Writing prompt with a Part 2 short email (`minWords: 20`,
  `maxWords: 30`); placement now has 5 questions and no `speaking` module.
- `client/src/placement/PlacementQuestionCard.jsx` labels `essay_text` as
  `short_writing`, limits textarea length from `maxWords` (`max(200, maxWords *
  12)`), and uses a short-response placeholder.
- `client/src/placement/PlacementPage.jsx` displays instant numeric skill
  scores (`Core`, `Reading`, `Listening`, `Writing (AI provisional)`), explains
  AI vs pending Writing status, and notes Speaking is not in placement.
- `client/src/history/HistoryPage.jsx` shows `Manual -` / `Total -` for
  completed attempts without manual values while pending attempts retain
  awaiting-review wording.
- Tests updated/added:
  `tests/placement-writing-marker.test.js`,
  `tests/diagnostic-evaluation.test.js`, `tests/submission-controller.test.js`,
  `tests/seed-demo-data.test.js`, `tests/seed-demo.integration.test.js`,
  `tests/placement-screen.test.jsx`, `tests/history-screen.test.jsx`.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Marker/controller/eval/seed tests | `node --test tests/placement-writing-marker.test.js tests/diagnostic-evaluation.test.js tests/submission-controller.test.js tests/seed-demo-data.test.js` | 48/48 passed |
| Placement/history screen tests | `npx vitest run tests/placement-screen.test.jsx tests/history-screen.test.jsx` | 19/19 passed |
| Node tests, no DB | `npm test` | 500 passed, 22 skipped, 0 failed (522 total) |
| Node tests, local DB | `$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"; npm test` | 522/522 passed |
| UI tests | `npm run test:ui` | 336/336 passed (26 files) |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | succeeded (Vite >500 kB advisory only) |

### Live verification with configured Gemini

The demo database was reseeded with the 5-question placement paper and the
running local API was restarted against it. A temporary student registered,
loaded `/api/tests/placement`, submitted Core/Reading/Listening answers plus a
short email, and was cleaned up afterward:

```text
placementPaper: questions=5 types=mcq_single,mcq_single,dropdown_cloze,mcq_single,essay_text speaking=false writingLimits=20-30
placementSubmit: status=201 submissionStatus=completed skillScores={"core":50,"reading":50,"listening":50,"writing":45,"speaking":null} totalScore=145
cefr: finalCefr=B2 provisional=true assessed=reading,listening,writing unassessed=speaking currentLevel=B2
cleanup: submissionExists=false userExists=false
```

Gemini returned an instant Writing score, the submission completed without
lecturer review, CEFR included Writing with only Speaking unassessed, and the
temporary user/submission were removed. No API key or secret was printed.

### Deviations from the plan

- No material deviations. `autoScore` remains the deterministic
  Core+Reading+Listening total; the AI Writing score lives in
  `skillScores.writing` and `totalScore = reading + listening + writing` for a
  completed placement. No per-question AI feedback or schema provenance was
  added.
- Generic `audio_record` placement rendering remains in the runner for
  admin-created diagnostics, but the shipped placement paper contains no
  Speaking question and the AI marker never grades Speaking.
- Due to the free-tier LLM call, placement submissions containing Writing now
  wait for the provider (seconds) instead of the <500 ms deterministic
  objective benchmark; mock/practice latency remains unchanged.

### Remaining

- A paid provider or lecturer review is still recommended for official
  high-stakes scoring; the current score is labelled `AI provisional`.
- Optional AI Writing feedback beyond the score and storing marker provenance
  remain future enhancements.
