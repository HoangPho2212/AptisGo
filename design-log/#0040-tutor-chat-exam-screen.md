# Design Log #0040: Tutor Chat Wired into the Student Exam Screen (AG-504)

**Ticket:** AG-504 [FE] - Chat wired into the student question screen - sends and renders real replies
**Status:** Proposed
**Depends on:** #0023 (timed exam screen), #0024 (question palette/cards), #0038 (AiTutorTurn schema), #0039 (Socratic tutor chat API)
**Related:** `/tests/:id`, FR05/FR09 tutoring, answer-leak guard client states

## 1. Background

AG-503 shipped the real student endpoint:

> `POST /api/ai/tutor/chat` with `{ questionId, messages }` returns
> `{ reply, source: 'ai' | 'fallback', blocked }`, persists every turn, keeps
> question context answer-free, and retries/falls back when a reply leaks the
> correct option.

The exam runner at `/tests/:id` (`MockExamPage`) renders every question through
`ExamQuestionCard`, but there is no tutor affordance yet. A student cannot open
a conversation, send a question, see earlier replies, or use the fallback
explanations while working through a mock paper.

## 2. Problem

1. **No entry point.** Question cards have no `Ask AI tutor` button.
2. **No chat surface.** There is no drawer/panel with input, send button,
   conversation history, or question context.
3. **Multi-turn state is missing.** Follow-ups must carry the existing
   conversation messages in the request; the UI needs per-question history so
   two questions do not mix and reopening a question keeps its chat.
4. **Pending/error/fallback state is invisible.** Sending must disable input and
   Send while pending; HTTP/network errors need an alert and retry without
   duplicating the user turn; `source: 'fallback'` replies need a visible
   fallback explanation notice (`blocked` vs unavailable).
5. **Input limits must match the server.** The server caps each message at
   1,000 characters and each request at 10 messages; the client must enforce the
   per-message cap and window longer conversations to the last 10 messages.
6. **Keyboard/accessibility gaps.** The drawer needs a dialog role/name, focus on
   open, Escape/backdrop close, Tab trapping, focus return to the opening
   button, labelled input, live status alerts, and a keyboard-submittable form.
7. **Exam interplay.** Opening the drawer must not reset answers, pause the
   exam countdown, or change submission behavior; submitting/closing the attempt
   must close the drawer, and a new attempt must clear tutor chat state.

## 3. Questions and Answers

**Q1. What is the scope?**

A: Frontend only, inside the timed exam screen:
- `Ask AI tutor` button on every `ExamQuestionCard` (disabled when the card is
  disabled, i.e. exam not ready).
- Chat drawer opened on `/tests/:id` for the selected question.
- Explicit `TutorChatViewState` with per-question conversations, input/send,
  history rendering, pending, error, and fallback states.
- `askTutor(questionId, messages)` API wrapper calling
  `POST /api/ai/tutor/chat`.
- Tests for ViewState helpers and screen flows, plus README/docs.

No backend change, no tutor UI on other screens, no streaming, no persistence
of chat in sessionStorage.

**Q2. Where is the "Ask AI tutor" button and what is its accessible name?**

A: Rendered by `ExamQuestionCard` on every question type as a secondary
`type="button"` labelled visibly `Ask AI tutor`, disabled when `disabled` is
true (same condition as answering controls). It calls `onOpenTutor(question.id)`.
The accessible name is exactly `Ask AI tutor` (no aria-label override), so one
button exists per question.

**Q3. What is the drawer and its accessibility contract?**

A: `TutorChatDrawer` is rendered only while a question is open:
- overlay backdrop (`onClick` closes) plus fixed right-side panel;
- panel `role="dialog"`, `aria-modal="true"`, labelled by title
  `Ask AI tutor` with subtitle `Question N · <prompt>`;
- close button labelled `Close AI tutor`;
- on open, focus moves into the message input; Escape closes; Tab cycles inside
  the panel's focusable elements; backdrop/close/Escape call `onClose`; cleanup
  restores focus to the previously focused element (the opener button);
- message form: `<label>Message the AI tutor</label>` + textarea
  (`maxLength=1000`, disabled while sending), `Send` button (`Sending…` while
  pending, disabled while pending/blank/over-long), conversation history in an
  `aria-live="polite"` region/`role="log"` with `You` and `AI tutor`/`Fallback`
  message roles.

**Q4. What is `TutorChatViewState`?**

A: Explicit state in `client/src/tutor/tutorChatViewState.js`:

```js
export const TUTOR_CHAT_STATUS = Object.freeze({
  IDLE: 'idle',
  SENDING: 'sending',
  ERROR: 'error',
});
export const MAX_TUTOR_MESSAGES = 10;
export const MAX_TUTOR_MESSAGE_CHARS = 1000;

/**
 * @typedef {object} TutorChatViewState
 * @property {string|null} openQuestionId
 * @property {Record<string, {
 *   messages: Array<{ role: 'user'|'assistant', content: string, source?: 'ai'|'fallback', blocked?: boolean }>,
 *   draft: string,
 *   status: 'idle'|'sending'|'error',
 *   error: { message: string, details: string[] } | null
 * }>} conversations
 */
```

Per-question conversations keep histories isolated and allow reopening a
question with its history intact for the lifetime of the page. No sessionStorage
mirror is added; a full reload starts fresh (the exam autosave contract is
unchanged).

**Q5. How does a normal send/follow-up work?**

A: Component calls helpers in order:

1. `validateTutorMessage(draft)` trims; rejects empty (`Enter a question for the tutor.`)
   and over 1,000 chars (`Message must be at most 1000 characters.`).
2. `buildTutorRequestMessages(conversation, trimmed)` maps prior conversation
   messages to `{ role, content }` only (client-only `source`/`blocked` are
   never sent), appends `{ role: 'user', content }`, and slices to the last 10
   messages so the server cap is never exceeded. For conversations under 10
   messages the complete history is carried, making follow-ups contextual.
3. `withTutorSending(state, questionId, content)` appends the optimistic user
   message, clears `draft`, sets `status: 'sending'`, clears `error`.
4. `POST /api/ai/tutor/chat` via the Axios `apiClient` (JWT attached by the
   existing interceptor).
5. On valid `{ reply, source, blocked }`, `withTutorReply` appends an assistant
   message carrying `source`/`blocked`, resets status to `idle`, clears error.
   Invalid response shapes set the error state with
   `The tutor response was incomplete.` and keep the user turn for retry.

While `status === 'sending'`, input, Send, and Retry are disabled and
`Tutor is thinking…` is announced (`role="status"`).

**Q6. What happens on error and retry?**

A: `withTutorError(state, questionId, error)` keeps the conversation (including
the unanswered user turn), sets `status: 'error'` and normalized
`{ message, details[] }` (fallback message `Something went wrong. Please try
again.`). The drawer shows `role="alert"` with the message/details and a
`Try again` button when the last turn is a user message.

`withTutorRetrySending(state, questionId)` flips status back to `sending` and
clears the error without appending a duplicate user message. The retry sends
`buildTutorRequestMessages(conversation, null)` (last 10 existing messages).
Typing a new message while in error state also clears the error on send and
appends normally. If a response arrives after the drawer closes, the
per-question conversation still updates; reopening shows the result.

**Q7. How are fallback and blocked replies shown?**

A: Every assistant message stores `source` and `blocked`. Normal AI replies
show a small `AI tutor` label. Fallback replies (`source: 'fallback'`) show a
`Fallback hint` badge and a notice:

- `blocked: true` → `The AI reply was blocked by the answer guard. Showing the
  saved explanation instead.`
- `blocked: false` → `The AI tutor is unavailable right now. Showing the saved
  explanation instead.`

The reply text still renders in the conversation history and remains part of
the next follow-up request.

**Q8. How are API errors normalized?**

A: Existing Axios `ApiError` messages/details are captured; missing messages
use `Something went wrong. Please try again.`. `withTutorError` filters details
to strings. No raw provider error or secret is displayed; fallback replies are
200 responses and rendered as normal assistant messages with fallback metadata,
not alerts.

**Q9. What happens on exam submission/new attempt/unmount?**

A: When `viewState.status` is no longer `ready` (submitting/submitted/error),
the page closes the tutor drawer via `closeTutorChat`; conversations remain in
memory until the page unmounts. `handleNewAttempt` resets
`TutorChatViewState` to `createTutorChatViewState()` (fresh conversations) and
`handleRetry` also resets tutor state. Opening/closing the drawer never touches
exam answers, flags, plays, audio, or submission state.

**Q10. Can the student close while a request is pending?**

A: Yes. Closing is purely UI; the in-flight promise still resolves into the
per-question conversation (`withTutorReply`/`withTutorError`) so reopening shows
the outcome. No request cancellation is added in this ticket.

**Q11. Does the client enforce server caps?**

A: Yes. `MAX_TUTOR_MESSAGE_CHARS = 1000` and `MAX_TUTOR_MESSAGES = 10` are pinned
to `server/src/validators/tutorChatValidator.js` in tests. The textarea uses
`maxLength=1000`, `validateTutorMessage` rejects empty/over-long input before any
request, and `buildTutorRequestMessages` slices to the last 10 messages for long
conversations.

**Q12. Does this change the backend or existing exam behavior?**

A: No backend changes. The exam countdown, answers, palette, listening player,
speaking recorder, autosave buffer, submit dialog, and result panel are
unchanged; the only addition to each card is the `Ask AI tutor` button and the
page-level drawer state/render.

## 4. Design

### 4.1 State flow

```mermaid
stateDiagram-v2
  [*] --> Closed
  Closed --> Idle: openTutorChat(questionId)
  Idle --> Sending: valid Send
  Sending --> Idle: 200 ai / fallback reply
  Sending --> Error: HTTP/network/invalid response
  Error --> Sending: Try again (no duplicate user turn)
  Error --> Sending: new Send
  Idle --> Closed: Close / Escape / backdrop
  Sending --> Closed: Close (promise still updates conversation)
  Error --> Closed: Close
  Idle --> Closed: exam not ready / new attempt reset
```

### 4.2 Files and contracts

| File | Change |
| --- | --- |
| `client/src/tutor/tutorChatViewState.js` | New explicit `TutorChatViewState`, constants, validation, request builder, send/reply/error/retry transitions. |
| `client/src/tutor/api.js` | New `askTutor(questionId, messages)` POST wrapper. |
| `client/src/tutor/TutorChatDrawer.jsx` | New accessible drawer with question context, history, input, send, pending/error/fallback states. |
| `client/src/exam/ExamQuestionCard.jsx` | Add `Ask AI tutor` button and `onOpenTutor` prop. |
| `client/src/exam/MockExamPage.jsx` | Own tutor ViewState, open/close/send/retry handlers, render drawer, close on non-ready, reset on new attempt/retry. |
| `tests/tutor-chat-view-state.test.jsx` | Constants pinned to server validator, per-question state, validation, request windowing, transitions, response/error handling. |
| `tests/tutor-chat-screen.test.jsx` | Button per question, drawer open/focus/Escape/return focus, send/pending/disabled, follow-up payload carries conversation, fallback/blocked notices, error/retry, per-question history. |

### 4.3 Signatures

```js
// client/src/tutor/tutorChatViewState.js
export const TUTOR_CHAT_STATUS = Object.freeze({ IDLE: 'idle', SENDING: 'sending', ERROR: 'error' });
export const MAX_TUTOR_MESSAGES = 10;
export const MAX_TUTOR_MESSAGE_CHARS = 1000;
export const EMPTY_TUTOR_MESSAGE = 'Enter a question for the tutor.';
export const TUTOR_MESSAGE_TOO_LONG = 'Message must be at most 1000 characters.';
export const DEFAULT_TUTOR_ERROR = 'Something went wrong. Please try again.';
export const INVALID_TUTOR_REPLY = 'The tutor response was incomplete.';

export function createTutorChatViewState();
export function openTutorChat(viewState, questionId);
export function closeTutorChat(viewState);
export function conversationFor(viewState, questionId);
export function withTutorDraft(viewState, questionId, value);
export function validateTutorMessage(value);
export function buildTutorRequestMessages(conversation, content = null);
export function withTutorSending(viewState, questionId, content);
export function isTutorReplyPayload(value);
export function withTutorReply(viewState, questionId, result);
export function withTutorError(viewState, questionId, error);
export function withTutorRetrySending(viewState, questionId);
export function isTutorSendDisabled(viewState, questionId);

// client/src/tutor/api.js
export async function askTutor(questionId, messages);

// client/src/exam/ExamQuestionCard.jsx new prop
<ExamQuestionCard ... onOpenTutor={(questionId) => ...} />
```

### 4.4 Visible contract

| State | Visible output |
| --- | --- |
| Card button | `Ask AI tutor` on every question card, disabled when card disabled |
| Drawer header | `Ask AI tutor`, `Question {N} · {prompt}`, close button `Close AI tutor` |
| Empty history | `Ask a question about this question. The tutor guides you without giving the answer.` |
| User turn | bubble labelled `You` |
| Assistant turn | bubble labelled `AI tutor`; fallback badge `Fallback hint` + notice |
| Pending | history shows user turn + `Tutor is thinking…`; input/Send/Retry disabled; Send text `Sending…` |
| Error | `role="alert"` message/details + `Try again`; input remains editable |
| Input | label `Message the AI tutor`, `maxLength=1000`, character counter maybe `n/1000` |

## 5. Implementation Plan

TDD order; each numbered test step must fail before its implementation:

1. `tests/tutor-chat-view-state.test.jsx` — pin constants to server
   `tutorChatValidator`; initial state; open/close per-question conversations;
   draft and validation boundaries; request builder history + 10-message cap and
   no source/blocked metadata; sending/reply/error/retry/disabled transitions;
   malformed reply payload; per-question isolation. Run red.
2. Create `client/src/tutor/tutorChatViewState.js` and `api.js`; re-run green.
3. `tests/tutor-chat-screen.test.jsx` — open via each card's `Ask AI tutor`,
   dialog role/focus/Escape/backdrop/close/focus-return; send/pending disabled
   state; exact POST URL/body/auth and rendered reply; follow-up carries
   conversation; fallback blocked/unavailable notices; API error + retry no
   duplicate user turn; per-question history on reopen; exam submit/new attempt
   interactions where practical. Run red.
4. Create `client/src/tutor/TutorChatDrawer.jsx`; add `Ask AI tutor` button and
   `onOpenTutor` to `ExamQuestionCard.jsx`; wire ViewState/handlers/drawer in
   `MockExamPage.jsx`; re-run green.
5. Run existing exam-screen/speaking tests to ensure answer/submit/timer
   behavior is unchanged; adjust only if a selector truly collides.
6. Full gates: `node --test "tests/*.test.js"` with and without
   `MONGODB_TEST_URI`, `npm run test:ui`, `npm run test:jest`, `npm run lint`,
   `npm run format:check`, `npm --prefix client run build`.
7. Live/browser verification if available: open `/tests/:id`, click `Ask AI
   tutor`, send a real question, confirm reply/fallback and persistence; if no
   browser automation is available, document the limitation and verify the
   endpoint live with the configured Gemini provider through the API/client
   helper path.
8. Update `README.md` (status, TOC, exam screen/tutor chat section, layout,
   tests, roadmap, design-log table), append `## 8. Implementation Results` to
   this log, commit on `feature/AG-504`, merge into `develop`, push both.

## 6. Examples

### Follow-up carries conversation

✅ First send request:
`{ questionId: 'e1', messages: [{ role: 'user', content: 'Why?' }] }`.

Second send request:
`{ questionId: 'e1', messages: [{ role:'user', content:'Why?' }, { role:'assistant', content:'Look at the subject...' }, { role:'user', content:'What is the rule?' }] }`.

Reason: the backend is stateless and needs prior turns for multi-turn context.

❌ Sending only the latest message on follow-up.

Reason: the model loses conversation context and follow-ups cannot refer to prior
guidance.

### Fallback vs error

✅ HTTP 200 `{ reply: 'Saved explanation', source: 'fallback', blocked: true }`
renders the explanation as an assistant bubble with a `Fallback hint` badge and
`The AI reply was blocked by the answer guard...` notice.

Reason: fallback is a successful server response with explanation, not a network
error; the student should know the source and why.

❌ Rendering a fallback as a red error alert or rendering it as normal AI with
no notice.

Reason: hides whether the answer was blocked/unavailable and creates confusion.

### Error retry

✅ Network error shows the alert and `Try again`; clicking it sends
`[user turn]` once more (last 10 conversation messages), then success appends
the assistant reply; conversation has one user bubble and one assistant bubble.

❌ Appending the user message again on retry or clearing the conversation.

Reason: duplicates history and loses context.

### Pending state

✅ While POST is in flight, textarea and Send are disabled and
`Tutor is thinking…` is announced; the optimistic user message is visible.

Reason: prevents double sends and communicates progress.

❌ Leaving Send enabled during the request.

Reason: can submit duplicate requests and out-of-order replies.

### Input caps

✅ 1,000 characters accepted; 1,001 rejected client-side; a 12-message
conversation sends only the last 10 messages (including the new one).

Reason: matches the backend caps without server errors.

❌ Sending unlimited history/content and relying on `400`.

Reason: wastes a request and breaks long conversations.

### Per-question isolation

✅ Chat opened on Question 1 shows only its history; opening Question 4 shows an
empty conversation; reopening Question 1 restores its messages during the same
exam attempt.

Reason: students ask about distinct questions and expect context to stay
separate.

❌ One shared message list across all questions.

Reason: sends Question 1 history to Question 4 and mixes follow-ups.

### Drawer focus/keyboard

✅ Opening focuses the message input; Escape closes and returns focus to the
`Ask AI tutor` button; Tab stays inside the dialog.

Reason: keyboard and screen-reader students can operate the chat.

❌ A focusless `div` overlay without Escape/close control or focus restore.

Reason: traps or loses keyboard navigation.

## 7. Trade-offs

- **In-memory per-question conversations.** Reopening keeps history for the tab
  attempt without altering exam autosave/storage; a page reload starts fresh.
  This avoids storing AI chats in the exam draft record.
- **Sliding 10-message request window.** Keeps unlimited UI history while
  respecting the server cap; very old context is dropped from the request.
- **Optimistic user turn + retry without duplication.** Keeps chat responsive
  and shows the sent message while pending/error; retry reuses the existing
  conversation tail.
- **No request cancellation on close.** Closing the drawer does not abort an
  in-flight Axios request; the response updates the per-question conversation
  for reopening. Cancellation can be added later with AbortController.
- **No streaming.** Responses appear whole; matches AG-503 JSON contract.
- **No sessionStorage chat persistence.** Keeps exam autosave payload unchanged;
  future account-level tutor history can read AiTutorTurn server-side.
- **Button on every question type.** Uniform entry point even for objective
  questions; disabled with the card when the exam is not ready.
- **Fallback metadata on messages.** `source`/`blocked` are kept client-side for
  badges/notices but excluded from follow-up request messages, matching the
  server's `{ role, content }` input Contract.

## 8. Implementation Results

### Delivered

- `client/src/tutor/tutorChatViewState.js`: explicit per-question
  `TutorChatViewState`, `openTutorChat` / `closeTutorChat`,
  `conversationFor`, `withTutorDraft`, server-pinned `MAX_TUTOR_MESSAGES = 10`
  and `MAX_TUTOR_MESSAGE_CHARS = 1000`, `validateTutorMessage`,
  `buildTutorRequestMessages` (role/content only, last-10 window),
  `withTutorSending`, `isTutorReplyPayload`, `withTutorReply`,
  `withTutorError`, `withTutorRetrySending`, `isTutorSendDisabled`.
- `client/src/tutor/api.js`: `askTutor(questionId, messages)` posting to
  `/api/ai/tutor/chat`.
- `client/src/tutor/TutorChatDrawer.jsx`: accessible dialog drawer with focus on
  input, Escape/backdrop/close, Tab trap, focus restore, question context,
  conversation history, `You` / `AI tutor` / `Fallback hint` labels, fallback
  blocked/unavailable notices, pending `Tutor is thinking�` state, disabled
  input/Send while pending, error alert with `Try again`, and `Message the AI
  tutor` textarea (`maxLength=1000`) + `Send`/`Sending�` button.
- `client/src/exam/ExamQuestionCard.jsx`: `Ask AI tutor` button on every question
  card (disabled with the card) calling `onOpenTutor(question.id)`.
- `client/src/exam/MockExamPage.jsx`: tutor ViewState holder, open/close/draft/
  send/retry handlers, drawer render while exam is ready, close on non-ready
  status, and reset on retry/new attempt.
- Tests: `tests/tutor-chat-view-state.test.jsx` (15) and
  `tests/tutor-chat-screen.test.jsx` (7).
- README status, TOC, exam tutor chat section, layout, frontend test list,
  testing table, docs table, and roadmap updated.

### Deviations from the plan

- `vitest.config.mjs` now sets `testTimeout: 15000`. The existing
  `exam-screen` long userEvent test exceeded Vitest's 5 s default under parallel
  full-suite load after the extra per-question buttons were added; the focused
  test passed at ~9.8 s for the file and full UI suite passed 310/310 after the
  timeout adjustment. No assertion was weakened or removed.
- No live browser automation was available in this environment. The drawer was
  verified end-to-end in jsdom through the real router/App and Axios adapter with
  real component state and focus/keyboard events; the `POST /api/ai/tutor/chat`
  endpoint was live-verified with the configured Gemini provider in AG-503 and
  no backend code changed here. A manual browser walkthrough still remains.
- Per-question conversations are in-memory for the page lifetime only (as
  designed); reload starts fresh and exam autosave is unchanged.
- Closing during an in-flight request keeps the request alive and updates the
  per-question conversation for reopening; no AbortController cancellation was
  added.

### Verification

| Gate | Command | Result |
| --- | --- | --- |
| Node tests, no DB | `node --test "tests/*.test.js"` | 452 passed, 22 skipped, 0 failed (474 total) |
| Node tests, local DB | `$env:MONGODB_TEST_URI="mongodb://127.0.0.1:27017/aptis-go-test"; npm test` | 474/474 passed |
| UI tests | `npm run test:ui` | 310/310 passed (24 files) |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint | `npm run lint` | clean |
| Format | `npm run format:check` | clean |
| Build | `npm --prefix client run build` | 477.49 kB JS / 140.69 kB gzip |

Focused runs: `tutor-chat-view-state` 15/15, `tutor-chat-screen` 7/7,
existing `exam-screen` 18/18.

### Remaining

- Manual browser walkthrough of the drawer against the running client/API and
  live Gemini provider remains a follow-up.
- Cross-request chat persistence/turn IDs, request cancellation on close, and
  streaming replies can be added in later tickets.
