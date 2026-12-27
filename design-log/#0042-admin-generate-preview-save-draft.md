# Design Log #0042: Admin Generate, Preview, and Save Draft (AG-506)

**Ticket:** AG-506 [FE] - Admin generate -> preview -> save draft, end to end
**Status:** Implemented
**Depends on:** #0036 (admin test authoring API), #0037 (AI provider runtime), #0041 (AI question generator API)
**Related:** FR08 admin test bank, AG-505 `POST /api/ai/questions`, AG-409 `POST /api/tests`

## 1. Background

The admin workspace at `/admin` is still the generic `WorkspacePage` placeholder:
it says administrative controls will be added later. The two backend pieces
needed for the authoring flow now exist:

- `POST /api/ai/questions` (#0041) generates schema-validated questions for a
  requested `{ skill, part, questionType, cefr, topic, count }` without saving;
- `POST /api/tests` (#0036/AG-409) creates a test with an embedded question
  array, supports `isPublished: false`, and returns the admin representation
  including question ids and answers.

AG-506 connects them in the admin test-bank UI:

> Admin generate -> preview -> save draft, end to end. In the test bank, a form
> calling AG-505, an editable preview, and "Save as draft" through the existing
> admin create endpoint. A saved item is unpublished until the admin publishes
> it.

## 2. Problem

1. **No admin authoring UI.** `/admin` renders the placeholder `WorkspacePage`;
   admins cannot reach the generator or create drafts from the browser.
2. **Generation response needs a usable preview.** Raw generator JSON is not
   editable; admins must be able to review and fix prompts, options, answer
   keys, passages, timings, and other type-specific fields before saving.
3. **Generator and authoring contracts differ on MCQ answers.** AG-505 returns
   `mcq_single.correctAnswer` as a 0-based option index so it can check range
   integrity; AG-409 expects `correctAnswer` to be the correct option string.
   The FE must convert the index to the selected option text at save time.
4. **Saving must stay unpublished.** `POST /api/tests` defaults `isPublished` to
   `true`; the draft flow must always send `isPublished: false` and clearly tell
   the admin the saved test is not visible to students yet.
5. **Test metadata is required by the create endpoint.** A test needs `title`,
   `type`, and `durationMinutes`, plus optional description, target CEFR, and
   skill modules. The UI must collect the required values and derive
   `skillModules` from the previewed question skills.
6. **Mistakes should fail early and readably.** Client validation should mirror
   the generator/authoring contracts (caps, enums, answer-key integrity) and
   surface API error `message` + `details` without discarding edits.
7. **Per-question state must be explicit.** Following the project convention,
   all editable UI state lives in an explicit serializable
   `AdminTestBankViewState`, not ad-hoc local flags.

## 3. Questions and Answers

**Q1. What is the scope of AG-506?**

A: One admin test-bank screen at `/admin` (replacing the placeholder for
admins), containing:

1. a generator form calling `POST /api/ai/questions`;
2. an editable preview of the returned questions (and a dropped-count notice);
3. a draft-details form and **Save as draft** button calling `POST /api/tests`
   with `isPublished: false`.

Publishing is not added here; "a saved item is unpublished until the admin
publishes it" means the create call is always a draft and the UI states that it
is unpublished. Existing admin authoring (`POST`/`PUT`) remains the server
authority; no backend changes are needed.

**Q2. What replaces `/admin` and what shell is used?**

A: `client/src/App.jsx` renders `AdminTestBankPage` for the existing
`/admin` `ProtectedRoute allowedRoles={['admin']}`. A new
`client/src/app/AdminShell.jsx` mirrors `LecturerShell`: brand link, nav item
`Test bank` (`/admin`, `aria-current="page"`), signed-in admin name/role, and
Sign out. The page heading stays `Administrator workspace` so the existing
protected-route contract remains valid; the eyebrow/subtitle identify the
test-bank flow.

**Q3. What is the exact generator form contract?**

A: Fields (`client/src/admin/adminTestBankViewState.js`):

| Field | Control | Rule |
| --- | --- | --- |
| `skill` | select | `core`, `listening`, `reading`, `writing`, `speaking`; default `core` |
| `part` | select | `1`-`4`; default `1` |
| `questionType` | select | seven `JayContract` types; default `mcq_single` |
| `cefr` | select | `A1`, `A2`, `B1`, `B2`, `C1`; default `B2` |
| `topic` | text input | required, trimmed, at most **200** characters |
| `count` | number input | integer **1-10**; default `1` |

Constants mirror `questionGeneratorValidator.js` and are pinned by tests:
`MAX_GENERATOR_TOPIC_LENGTH = 200`, `MAX_GENERATED_QUESTIONS = 10`,
`GENERATOR_CEFR_LEVELS = ['A1','A2','B1','B2','C1']`, plus the skill/part/type
lists. Submit calls `generateQuestions(value)` ->
`POST /api/ai/questions` with that exact body (Axios attaches the admin JWT).
Client-invalid input shows `generatorErrors` and makes no API call. While
pending the button reads `Generating…` and is disabled.

Provider/API failures render an `AuthAlert` (`role="alert"`) with the error
message and `details`, keep the previous preview, and allow retry. A malformed
`200` payload becomes
`The generated questions response was incomplete.`.

**Q4. What does an editable preview store?**

A: On a valid `{ questions, dropped }` response, each question is normalized
into an editable copy (deep-cloned; no shared references):

```js
{
  skill, part, questionType,
  prompt,
  contextPassage,          // '' when null
  mediaUrl,                // '' when null
  prepTimeSeconds, recordTimeSeconds,
  minWords, maxWords,      // number | ''
  options: [string],       // mcq_single
  correctAnswer,           // index number for mcq_single
  dropdownSets: [{ prompt, options: [string], correctAnswer }],
  sentences: [{ order, text, isFixed }],
  formFields: [{ fieldId, label, minWords, maxWords }]
}
```

`withGeneratedQuestions` replaces `preview.questions`, stores `preview.dropped`,
clears previous save state, and never mutates the response. A dropped count
greater than zero renders a notice (`N generated item(s) were dropped and
retried once.`). Zero returned questions shows an empty preview message.

The preview editor provides controls for:

- all types: prompt, optional context passage, optional media URL;
- `mcq_single`: each option text and a correct-answer select (0-based index);
- `dropdown_match` / `dropdown_cloze`: each set's prompt, each option text, and
  a correct-answer select over that set's options;
- `sentence_order`: each sentence's order, text, and fixed-sentence checkbox;
- `short_fields`: each form field's `fieldId`, `label`, `minWords`, `maxWords`;
- `essay_text`: `minWords` and `maxWords`;
- `audio_record`: `prepTimeSeconds` and `recordTimeSeconds`;
- a `Remove question` action for each preview card.

Every edit is immutable through ViewState helpers, clears any previous
validation/save error, and clears `savedDraft` (because the edited preview no
longer matches the saved draft). Generator form controls stay independent of
preview edits. Adding brand-new questions/options/gaps is out of scope;
admins can regenerate or remove generated cards.

**Q5. What draft metadata is collected and how is it saved?**

A: Draft details (independent of generator form) default to:

```js
{
  title: '',                 // required non-empty trimmed string
  description: '',           // optional; trimmed blank -> null
  type: 'practice',          // diagnostic | mock | practice
  targetCefr: 'B2',          // B1 | B2 | C1 (create-endpoint enum)
  durationMinutes: 30        // positive integer
}
```

The server create endpoint accepts only `B1`, `B2`, `C1` for test
`targetCefr`; the generator may request `A1`/`A2`, so the two controls remain
separate and draft target defaults to `B2`.

`validateDraftForSave(draft, questions)` checks before any API call:

- `title` non-empty; `type` in `diagnostic|mock|practice`; `targetCefr` in
  `B1|B2|C1`; `durationMinutes` positive integer;
- at least one preview question;
- common question fields: valid skill/part/type, non-empty prompt; optional
  `prepTimeSeconds` integer `0-120` and `recordTimeSeconds` integer `10-120`;
  positive `minWords`/`maxWords` with `maxWords > minWords` when both set;
- `mcq_single`: at least two non-empty unique options and an integer
  `correctAnswer` index in range;
- dropdown types: non-empty sets, each with non-empty prompt, at least two
  non-empty unique options, and `correctAnswer` equal to one of its options;
- `sentence_order`: at least two sentences, unique positive integer orders,
  non-empty texts;
- `short_fields`: non-empty fields with unique non-empty `fieldId`, non-empty
  `label`, positive integer `minWords`, integer `maxWords >= minWords`.

If invalid, `validationErrors` renders an `AuthAlert` with readable details and
no API call. Otherwise `buildDraftPayload` returns exactly:

```json
{
  "title": "Second conditional practice (draft)",
  "description": null,
  "type": "practice",
  "targetCefr": "B2",
  "skillModules": ["core"],
  "durationMinutes": 30,
  "isPublished": false,
  "questions": [
    {
      "skill": "core",
      "part": 1,
      "questionType": "mcq_single",
      "prompt": "Choose the correct option.",
      "contextPassage": null,
      "mediaUrl": null,
      "options": ["had", "have", "will have"],
      "correctAnswer": "had"
    }
  ]
}
```

Conversion rules:

- `skillModules` is the unique question `skill` list in preview order;
- `isPublished` is always `false` regardless of previous state;
- `mcq_single.correctAnswer` is converted from the editable index to
  `options[index]` (trimmed option text) for AG-409;
- `dropdown_sets` map to `{ prompt, options, correctAnswer }`;
- sentences map to `{ order, text, isFixed }`;
- form fields map to `{ fieldId, label, minWords, maxWords }`;
- essay sends `minWords`/`maxWords`; audio sends
  `prepTimeSeconds`/`recordTimeSeconds`;
- manual types never include top-level `correctAnswer`; `id` fields are never
  sent on create.

The button is disabled while generating, saving, when the preview is empty, or
after a successful save (until an edit/new generation). While saving it reads
`Saving draft…`. Failure keeps all edits and shows the API message/details.

**Q6. What does success show?**

A: `createDraftTest(payload)` -> `POST /api/tests` with the admin JWT. A valid
admin authoring response must include `id`, `title`, `isPublished: false`, and
`questionCount` (createdAt/updatedAt optional but normally present). Invalid
`200` payload becomes `The saved draft response was incomplete.`. Success
renders a `role="status"` panel titled `Draft saved (unpublished)` with the
saved title, id, question count, and the text
`Unpublished until you publish it from test authoring.`.

**Q7. What API wrappers are added?**

A: `client/src/admin/api.js`:

```js
export async function generateQuestions(body); // POST /api/ai/questions
export async function createDraftTest(body);   // POST /api/tests
```

Both use the shared `apiClient` (Bearer interceptor, `ApiError` normalization).
No server files or existing client modules are changed beyond routing/fixtures.

**Q8. How is ViewState structured?**

A: `createAdminTestBankViewState()` returns:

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

Pure helpers update it immutably:
`withGeneratorField`, `withGeneratorValidationErrors`,
`validateGeneratorForm`, `isGenerationPayload`, `withGenerationStarted`,
`withGenerationError`, `withGeneratedQuestions`, `withQuestionField`,
`withQuestionOption`, `withQuestionCorrectIndex`, `withDropdownSetField`,
`withDropdownSetOption`, `withSentenceField`, `withFormFieldField`,
`removePreviewQuestion`, `withDraftField`, `withDraftValidationErrors`,
`validateDraftForSave`, `withSaveStarted`, `withSaveError`, `withDraftSaved`,
`isGenerationSubmitDisabled`, `isDraftSaveDisabled`.

## 4. Design

### 4.1 Flow

```mermaid
sequenceDiagram
  participant A as Admin
  participant UI as AdminTestBankPage
  participant VS as AdminTestBankViewState
  participant G as POST /api/ai/questions
  participant C as POST /api/tests

  A->>UI: Fill skill/part/type/CEFR/topic/count
  UI->>VS: validateGeneratorForm
  alt invalid
    UI-->>A: Field errors, no request
  else valid
    UI->>G: generateQuestions(body) + admin JWT
    G-->>UI: { questions, dropped } or 503
    UI->>VS: withGeneratedQuestions / withGenerationError
    A->>UI: Edit prompt/options/answer/metadata; remove cards
    UI->>VS: edit helpers (clear savedDraft/errors)
    A->>UI: Save as draft
    UI->>VS: validateDraftForSave -> buildDraftPayload (isPublished:false)
    alt invalid
      UI-->>A: Validation details, no request
    else valid
      UI->>C: createDraftTest(payload) + admin JWT
      C-->>UI: 201 admin test (isPublished:false)
      UI->>VS: withDraftSaved -> success panel "Draft saved (unpublished)"
    end
  end
```

### 4.2 Files

| File | Change |
| --- | --- |
| `client/src/admin/adminTestBankViewState.js` | New explicit `AdminTestBankViewState`, validators, payload builder, edit/save helpers. |
| `client/src/admin/api.js` | New `generateQuestions` and `createDraftTest` wrappers. |
| `client/src/admin/AdminTestBankPage.jsx` | New admin test-bank page: generator form, editable preview, draft form, success/error panels. |
| `client/src/app/AdminShell.jsx` | New admin header/nav/sign-out shell. |
| `client/src/App.jsx` | Route `/admin` to `AdminTestBankPage`. |
| `tests/screen-fixtures.jsx` | Add `ADMIN_SESSION` fixture. |
| `tests/admin-test-bank-view-state.test.jsx` | New pure ViewState/contract tests. |
| `tests/admin-test-bank-screen.test.jsx` | New end-to-end UI flow tests against Axios adapter. |

### 4.3 Accessibility and UX

- Page heading `Administrator workspace`, section headings `Generate questions
  with AI`, `Draft test details`, `Editable preview`.
- Every input has an explicit label; preview inputs are labeled with their
  question number and field name (e.g. `Option 1 for question 1`, `Correct
  answer for question 1`).
- Alerts use `AuthAlert` (`role="alert"`); save success uses `role="status"`.
- Buttons are `type="button"` inside the draft form except `Save as draft`
  (`type="submit"`).
- Empty preview explains that generated questions will appear there and Save
  as draft remains disabled.

## 5. Implementation Plan

TDD order; each test file must fail before its implementation:

1. Create `tests/admin-test-bank-view-state.test.jsx` covering initial state,
   server-pinned constants, generator validation, generated response
   validation, editable normalization/immutability, draft validation across all
   seven question types, MCQ-index-to-option conversion, `isPublished: false`,
   save state transitions, and malformed payload handling. Run red.
2. Create `client/src/admin/adminTestBankViewState.js`; re-run green.
3. Add `ADMIN_SESSION` to `tests/screen-fixtures.jsx` and create
   `tests/admin-test-bank-screen.test.jsx` covering admin shell/route, form
   validation before network, exact AG-505 request + pending state, preview
   rendering and dropped notice, editing prompt/option/answer/metadata, exact
   AG-409 draft POST (including mapped answer string and `isPublished: false`),
   success unpublished panel, generation/save errors and retry, and removal.
   Run red.
4. Create `client/src/admin/api.js`, `client/src/admin/AdminTestBankPage.jsx`,
   `client/src/app/AdminShell.jsx`; wire `/admin` in `client/src/App.jsx`;
   re-run focused UI tests green.
5. Run full gates: `npm test` (no DB), `npm run test:ui`, `npm run test:jest`,
   `npm run lint`, `npm run format:check`, `npm --prefix client run build`.
   Re-run Node DB tests with temporary local MongoDB if any Node files changed
   (none expected).
6. Live-verify against the configured Gemini provider and a temporary local
   MongoDB: call the generator through the app flow endpoint, save the mapped
   draft through `POST /api/tests`, confirm `isPublished: false` and admin read
   returns it, confirm student `GET /api/tests/:id` returns `404`, then delete
   the temporary test and stop MongoDB. Do not print secrets.
7. Update `README.md` (status, TOC, admin screen section, layout, frontend test
   list, testing table, docs table, roadmap), append
   `## 8. Implementation Results` to this log, commit on `feature/AG-506`,
   merge into `develop` (`--no-ff`), and push both branches.

## 6. Examples

### Generator form

✅ Select `core` / part `1` / `mcq_single` / `B2`, enter topic
`second conditional`, count `1` -> `POST /api/ai/questions` receives exactly
`{ skill: 'core', part: 1, questionType: 'mcq_single', cefr: 'B2', topic:
'second conditional', count: 1 }`.

Reason: matches AG-505 validation and avoids hidden default drift.

❌ Submitting topic `'   '` and letting the server reject it.

Reason: avoidable provider/network call; client validation should show
`Topic is required.` first.

### Editable preview

✅ Change the generated prompt, edit option 1 from `had` to `had had`, choose
index `0`, then save -> `questions[0].prompt` is the edited prompt and
`questions[0].correctAnswer` is `'had had'`.

Reason: preview edits are reflected and MCQ index is converted to the AG-409
option-string contract.

❌ Sending `correctAnswer: 0` for `mcq_single` to `POST /api/tests`.

Reason: AG-409 requires `correctAnswer` to equal one of the option strings; an
index fails server validation.

### Draft visibility

✅ `POST /api/tests` receives `isPublished: false`; UI shows
`Draft saved (unpublished)`.

Reason: generated drafts must not appear in student published-test reads until
an admin publishes them.

❌ Letting `POST /api/tests` use its default `isPublished: true`.

Reason: the default would publish unreviewed AI content immediately.

### Answer-key integrity before save

✅ Dropdown set has options `['had', 'have']` and selected correct answer
`'had'` -> valid.

Reason: key belongs to the set's options.

❌ Edit options to `['had', 'have']` while the key remains `'will have'` ->
client validation error, no `POST /api/tests`.

Reason: catches the mismatch before the server rejects the whole batch.

### Removing a question

✅ Preview has two cards; clicking `Remove question` on the first leaves only
the second in preview and in the save payload.

Reason: admin can drop unwanted generated items from the batch.

❌ Sending an empty `questions` array when preview is empty.

Reason: Save as draft is disabled and client validation requires at least one
question.

## 7. Trade-offs

- **Create-only save.** Saving calls `POST /api/tests`, so saving after editing
  an already-saved draft creates another draft rather than updating the first;
  editing existing tests via `PUT`/`GET /api/tests/admin/:id` is a later admin
  list/edit UI.
- **No publish control.** The ticket's save action is specifically "Save as
  draft"; publishing remains a later explicit authoring action so AI output is
  unreviewed until then.
- **Structured edits, not arbitrary JSON.** The preview exposes fields for all
  seven types but not adding new options/sets/sentences/fields from scratch;
  admins can edit generated entries, remove cards, or regenerate.
- **Client validation duplicates server rules.** This improves UX and avoids
  failed requests, but the server remains authoritative and its `400 details`
  are rendered if rules ever differ.
- **Draft target CEFR separate from generator CEFR.** AG-409 accepts only
  `B1/B2/C1` for `targetCefr` while AG-505 accepts `A1-A2` too; keeping them
  separate prevents invalid creates.
- **No provenance fields in the create payload.** AG-409's allowlist ignores
  `aiGenerated`/`model`/`promptVersion`; wiring provenance belongs to a later
  backend authoring extension.
- **In-memory preview.** Refreshing discards unsaved edits; no local/session
  storage is added.

## 8. Implementation Results

### Delivered

- `client/src/admin/adminTestBankViewState.js` implements the explicit
  `AdminTestBankViewState`, server-pinned generator constants, generator and
  draft validation, editable preview normalization/update helpers, answer-key
  checks for all seven question types, MCQ-index-to-option-string mapping,
  `skillModules` derivation, `isPublished: false`, and save/error/success
  transitions.
- `client/src/admin/api.js` wraps `POST /api/ai/questions` and
  `POST /api/tests` through the shared Axios client.
- `client/src/admin/AdminTestBankPage.jsx` renders the generator form, pending
  and error states, dropped notice, editable preview cards (prompt/context/media,
  MCQ options + answer, dropdown sets, sentences, short fields, essay limits,
  Speaking timers), question removal, draft metadata, `Save as draft`, and the
  `Draft saved (unpublished)` status panel.
- `client/src/app/AdminShell.jsx` adds the admin brand/nav/sign-out shell and
  `client/src/App.jsx` mounts the page at the existing admin-only `/admin`
  route. The page heading remains `Administrator workspace`.
- `tests/admin-test-bank-view-state.test.jsx` (13 tests) and
  `tests/admin-test-bank-screen.test.jsx` (9 tests) cover the contracts,
  validation, preview editing/removal, exact request bodies, unpublished draft
  save, pending/error/retry flows, and malformed responses.
- `tests/screen-fixtures.jsx` adds `ADMIN_SESSION`.
- No backend files changed.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Admin ViewState tests | `npx vitest run tests/admin-test-bank-view-state.test.jsx` | 13/13 passed |
| Admin screen tests | `npx vitest run tests/admin-test-bank-screen.test.jsx` | 9/9 passed |
| Protected routes | `npx vitest run tests/protected-route.test.jsx` | 7/7 passed |
| UI tests | `npm run test:ui` | 332/332 passed (26 files) |
| Node tests, no DB | `npm test` | 480 passed, 22 skipped, 0 failed (502 total) |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | succeeded; 512.12 kB JS / 148.16 kB gzip (Vite >500 kB advisory only) |

### Live verification

Using the configured Gemini provider from the local Gitignored `server/.env`,
an in-process Express app, a temporary local MongoDB database, and real
admin/student JWTs:

```text
generate: status=200 returned=1 dropped=0 providerCalls=1 model=gemini-3.5-flash-lite
draft: status=201 isPublished=false questionCount=1 mcqAnswerMappedToString=true
adminRead: status=200 isPublished=false questionCount=1 answerMatches=true
studentPublicRead: status=404 cleanupDeleted=1
```

The generated MCQ was saved through `POST /api/tests` with the mapped option
string and `isPublished: false`; the admin read returned the unpublished draft
with the expected answer, the student public read returned `404`, and the
temporary test was deleted. No API key, JWT secret, or database credential was
printed or committed; the temporary MongoDB process was stopped.

### Deviations from the plan

- No material deviations. The admin page adds the `Administrator workspace`
  heading to preserve the existing protected-route contract while presenting
  the test-bank flow.
- The Vite production build reports its standard >500 kB chunk advisory after
  the new admin page was added to the main bundle; the build succeeds. Lazy
  route splitting can be considered later.
- There was no live browser automation in this environment; the screen flow was
  verified through the real `App` router and Axios adapter in jsdom, and the
  backend generation-to-draft chain was live-verified as above.

### Remaining

- Publishing a saved draft, listing/editing existing admin tests, and attaching
  AI provenance fields on save remain later admin authoring tickets.
- Adding brand-new options/sets/sentences/fields directly inside the preview
  (beyond editing generated entries, removing cards, and regenerating) is
  intentionally deferred.
