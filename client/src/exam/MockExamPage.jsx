import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';

import StudentShell from '../app/StudentShell.jsx';
import { useAuth } from '../auth/useAuth.js';
import ExamQuestionCard from './ExamQuestionCard.jsx';
import QuestionPalette from './QuestionPalette.jsx';
import SubmitExamDialog from './SubmitExamDialog.jsx';
import { fetchExamTest, submitAttempt } from './api.js';
import { askTutor } from '../tutor/api.js';
import TutorChatDrawer from '../tutor/TutorChatDrawer.jsx';
import {
  TUTOR_CHAT_STATUS,
  buildTutorRequestMessages,
  closeTutorChat,
  conversationFor,
  createTutorChatViewState,
  isTutorSendDisabled,
  openTutorChat,
  validateTutorMessage,
  withTutorDraft,
  withTutorError,
  withTutorReply,
  withTutorRetrySending,
  withTutorSending,
} from '../tutor/tutorChatViewState.js';
import { createExamSaveBuffer } from './examSaveBuffer.js';
import {
  EXAM_SAVABLE_STATUSES,
  clearExamProgress,
  readExamProgress,
  saveExamProgress,
} from './examProgressStorage.js';
import {
  EXAM_STATUS,
  EXAM_TICK_MS,
  audioUrlFor,
  buildSubmissionPayload,
  countAnsweredQuestions,
  countFlaggedQuestions,
  countdownTone,
  createExamViewState,
  formatCountdown,
  hydrateExamViewState,
  isQuestionFlagged,
  moveSentence,
  playsUsedFor,
  questionStatuses,
  recordTrackPlay,
  remainingSeconds,
  toggleQuestionFlag,
  withAudioUrl,
  withDropdownAnswer,
  withEssayText,
  withExamError,
  withExamSubmitted,
  withExamSubmitting,
  withExamTest,
  withOptionAnswer,
  withSubmissionError,
  withTextField,
} from './examViewState.js';

const PRIMARY_BUTTON =
  'rounded-xl bg-teal-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-teal-300 focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';
const SECONDARY_BUTTON =
  'rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-white/20 hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-teal-400/60 focus-visible:outline-none';

const TONE_CLASSES = Object.freeze({
  normal: 'text-white',
  warning: 'text-amber-300',
  critical: 'text-rose-300',
});

const TONE_HINTS = Object.freeze({
  normal: null,
  warning: 'Less than five minutes remaining.',
  critical: 'Less than a minute remaining.',
});

function formatClockTime(value) {
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return 'an earlier time';
  }

  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function TestMeta({ test }) {
  const skills = Array.isArray(test.skillModules) ? test.skillModules : [];

  return (
    <section className="rounded-2xl border border-white/10 bg-slate-900/70 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">{test.title}</h2>
          {test.description ? (
            <p className="mt-1 text-sm leading-6 text-slate-400">{test.description}</p>
          ) : null}
        </div>
        <div className="flex gap-2 text-xs text-slate-400">
          <span className="rounded-full border border-white/10 px-3 py-1">
            {test.durationMinutes} minutes
          </span>
          <span className="rounded-full border border-white/10 px-3 py-1">
            {test.questions?.length ?? 0} questions
          </span>
        </div>
      </div>

      {skills.length > 0 ? (
        <ul className="mt-4 flex flex-wrap gap-2">
          {skills.map((skill) => (
            <li
              key={skill}
              className="rounded-full bg-white/[0.04] px-3 py-1 text-[11px] font-semibold tracking-[0.12em] text-slate-400 uppercase"
            >
              {skill}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function ExamTimer({ remaining, answered, totalQuestions }) {
  const tone = countdownTone(remaining);
  const hint = TONE_HINTS[tone];

  return (
    <section
      aria-label="Exam status"
      className="sticky top-4 z-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-slate-900/90 p-5 shadow-xl shadow-black/30 backdrop-blur"
    >
      <div>
        <p className="text-[11px] font-semibold tracking-[0.18em] text-slate-500 uppercase">
          Time remaining
        </p>
        <p
          role="timer"
          aria-label="Time remaining"
          className={`mt-1 font-mono text-3xl font-semibold tabular-nums ${TONE_CLASSES[tone]}`}
        >
          {formatCountdown(remaining)}
        </p>
        {hint ? <p className="mt-1 text-xs text-amber-200">{hint}</p> : null}
        {remaining === 0 ? (
          <p className="mt-1 text-xs text-rose-200">The exam window is closed.</p>
        ) : null}
      </div>

      <div className="text-right">
        <p className="text-[11px] font-semibold tracking-[0.18em] text-slate-500 uppercase">
          Progress
        </p>
        <p className="mt-1 text-sm font-semibold text-slate-200">
          {answered} of {totalQuestions} answered
        </p>
      </div>
    </section>
  );
}

function ResultPanel({ viewState, onNewAttempt }) {
  const result = viewState.result;

  if (!result) {
    return null;
  }

  const pending = result.status === 'pending_review';
  const skillScores = result.skillScores ?? {};
  const manualLabel = (score) => (typeof score === 'number' ? score : 'Awaiting review');

  return (
    <section className="space-y-5 rounded-[2rem] border border-emerald-400/30 bg-emerald-400/5 p-6">
      {viewState.autoSubmitted ? (
        <p
          role="status"
          className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100"
        >
          Time is up — your answers were submitted automatically.
        </p>
      ) : null}

      <div>
        <h2 className="text-2xl font-semibold text-white">Submission received</h2>
        <p className="mt-2 text-sm text-slate-300">
          {pending ? 'Awaiting lecturer review' : 'Auto-marked'}
        </p>
        <p className="mt-1 text-sm text-slate-400">
          {pending
            ? 'Core, Reading, and Listening are marked. Writing and Speaking go to the lecturer queue.'
            : 'Every skill in this test was marked instantly.'}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5">
          <p className="text-[11px] font-semibold tracking-[0.18em] text-slate-500 uppercase">
            Auto score
          </p>
          <p className="mt-1 text-3xl font-semibold text-white">{`${result.autoScore ?? 0} / 150`}</p>
          <p className="mt-1 text-xs text-slate-500">Core + Reading + Listening</p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5">
          <p className="text-[11px] font-semibold tracking-[0.18em] text-slate-500 uppercase">
            Total score
          </p>
          <p className="mt-1 text-sm font-semibold text-white">
            {typeof result.totalScore === 'number'
              ? `${result.totalScore} / 200`
              : 'Pending lecturer review'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {`${result.answeredCount ?? 0} of ${result.questionCount ?? 0} answered`}
          </p>
        </div>
      </div>

      <dl className="grid gap-3 sm:grid-cols-5">
        {[
          ['Core', skillScores.core],
          ['Reading', skillScores.reading],
          ['Listening', skillScores.listening],
          ['Writing', manualLabel(skillScores.writing)],
          ['Speaking', manualLabel(skillScores.speaking)],
        ].map(([label, score]) => (
          <div key={label} className="rounded-xl border border-white/10 bg-slate-950/40 p-3">
            <dt className="text-[10px] font-semibold tracking-[0.14em] text-slate-500 uppercase">
              {label}
            </dt>
            <dd className="mt-1 text-sm font-semibold text-slate-200">{score ?? 0}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap gap-3">
        <Link to="/dashboard" className={PRIMARY_BUTTON}>
          Back to dashboard
        </Link>
        <button type="button" onClick={onNewAttempt} className={SECONDARY_BUTTON}>
          Start a new attempt
        </button>
      </div>
    </section>
  );
}

export default function MockExamPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const saveBufferRef = useRef(null);

  if (saveBufferRef.current === null) {
    saveBufferRef.current = createExamSaveBuffer({
      save: (state, at) => saveExamProgress(state, at),
    });
  }

  const saveBuffer = saveBufferRef.current;
  const [viewState, setViewState] = useState(createExamViewState);
  const [saveSnapshot, setSaveSnapshot] = useState(() => saveBuffer.getSnapshot());
  const [recovered, setRecovered] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [activeQuestionId, setActiveQuestionId] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [audioBusyIds, setAudioBusyIds] = useState(() => new Set());
  const [tutorViewState, setTutorViewState] = useState(createTutorChatViewState);
  const inFlight = useRef(false);
  const autoSubmitFired = useRef(false);
  const skipNextSave = useRef(false);
  const audioBusyRef = useRef(false);

  const handleAudioBusyChange = useCallback((questionId, busy) => {
    setAudioBusyIds((current) => {
      if (current.has(questionId) === busy) {
        return current;
      }

      const next = new Set(current);

      if (busy) {
        next.add(questionId);
      } else {
        next.delete(questionId);
      }

      return next;
    });
  }, []);

  useEffect(() => {
    audioBusyRef.current = audioBusyIds.size > 0;
  }, [audioBusyIds]);

  useEffect(() => {
    if (!user) {
      return undefined;
    }

    let active = true;

    autoSubmitFired.current = false;
    setActiveQuestionId(null);
    setTutorViewState(createTutorChatViewState());
    setViewState(createExamViewState());

    fetchExamTest(id)
      .then((test) => {
        if (!active) {
          return;
        }

        const saved = readExamProgress(test?.id);

        setNow(new Date());
        setRecovered(saved ? { savedAt: saved.updatedAt } : null);
        skipNextSave.current = true;
        setViewState(hydrateExamViewState(saved, test));
      })
      .catch((error) => {
        if (!active) {
          return;
        }

        setViewState(
          withExamError(createExamViewState(), {
            message: error?.message,
            details: error?.details ?? [],
          })
        );
      });

    return () => {
      active = false;
    };
  }, [user, id, reloadKey]);

  useEffect(() => saveBuffer.subscribe(setSaveSnapshot), [saveBuffer]);

  useEffect(() => {
    if (!EXAM_SAVABLE_STATUSES.includes(viewState.status)) {
      return;
    }

    if (skipNextSave.current) {
      skipNextSave.current = false;
      return;
    }

    saveBuffer.schedule(viewState);
  }, [saveBuffer, viewState]);

  useEffect(() => {
    function flushPending() {
      saveBuffer.flush();
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        flushPending();
      }
    }

    window.addEventListener('pagehide', flushPending);
    window.addEventListener('beforeunload', flushPending);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('pagehide', flushPending);
      window.removeEventListener('beforeunload', flushPending);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      flushPending();
      saveBuffer.dispose();
    };
  }, [saveBuffer]);

  useEffect(() => {
    if (viewState.status !== EXAM_STATUS.READY) {
      setConfirmOpen(false);
      setTutorViewState((current) => closeTutorChat(current));
    }
  }, [viewState.status]);

  useEffect(() => {
    if (viewState.status !== EXAM_STATUS.READY) {
      return undefined;
    }

    const timer = setInterval(() => setNow(new Date()), EXAM_TICK_MS);

    return () => clearInterval(timer);
  }, [viewState.status]);

  const submit = useCallback(
    async (autoSubmitted) => {
      if (inFlight.current || viewState.status !== EXAM_STATUS.READY) {
        return;
      }

      if (!autoSubmitted && audioBusyRef.current) {
        return;
      }

      const payload = buildSubmissionPayload(viewState);

      if (!payload) {
        return;
      }

      saveBuffer.flush();
      inFlight.current = true;
      setViewState(withExamSubmitting);

      try {
        const result = await submitAttempt(payload);

        setViewState((current) => withExamSubmitted(current, result, { autoSubmitted }));
      } catch (error) {
        setViewState((current) =>
          withSubmissionError(current, {
            message: error?.message,
            details: error?.details ?? [],
          })
        );
      } finally {
        inFlight.current = false;
      }
    },
    [viewState, saveBuffer]
  );

  const remaining = remainingSeconds(viewState.expiresAt, now);
  const expired = viewState.status === EXAM_STATUS.READY && remaining === 0;

  useEffect(() => {
    if (!expired || autoSubmitFired.current) {
      return;
    }

    autoSubmitFired.current = true;

    void submit(true);
  }, [expired, submit]);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const test = viewState.test;
  const totalQuestions = test?.questions?.length ?? 0;
  const answered = countAnsweredQuestions(viewState);
  const flagged = countFlaggedQuestions(viewState);
  const isReady = viewState.status === EXAM_STATUS.READY;
  const audioBusy = audioBusyIds.size > 0;
  const openTutorQuestionIndex =
    tutorViewState.openQuestionId && test
      ? (test.questions ?? []).findIndex(
          (question) => question.id === tutorViewState.openQuestionId
        )
      : -1;
  const openTutorQuestion =
    openTutorQuestionIndex >= 0 ? (test.questions ?? [])[openTutorQuestionIndex] : null;
  const openTutorConversation = openTutorQuestion
    ? conversationFor(tutorViewState, openTutorQuestion.id)
    : null;
  const saveLabel =
    saveSnapshot.status === 'pending'
      ? 'Saving…'
      : saveSnapshot.status === 'saved' && saveSnapshot.savedAt
        ? `Draft saved at ${formatClockTime(saveSnapshot.savedAt)}`
        : 'Draft will be saved automatically.';

  function handleRetry() {
    setConfirmOpen(false);
    setRecovered(null);
    setAudioBusyIds(new Set());
    setTutorViewState(createTutorChatViewState());
    setViewState(createExamViewState());
    setReloadKey((count) => count + 1);
  }

  function handleNewAttempt() {
    clearExamProgress(test?.id);
    inFlight.current = false;
    autoSubmitFired.current = false;
    setConfirmOpen(false);
    setRecovered(null);
    setActiveQuestionId(null);
    setAudioBusyIds(new Set());
    setTutorViewState(createTutorChatViewState());
    setNow(new Date());
    setViewState(withExamTest(createExamViewState(), test));
  }

  function handleTutorOpen(questionId) {
    if (!isReady) {
      return;
    }

    setTutorViewState((current) => openTutorChat(current, questionId));
  }

  function handleTutorClose() {
    setTutorViewState((current) => closeTutorChat(current));
  }

  function handleTutorDraftChange(value) {
    setTutorViewState((current) =>
      current.openQuestionId ? withTutorDraft(current, current.openQuestionId, value) : current
    );
  }

  async function requestTutorReply(questionId, requestMessages) {
    try {
      const result = await askTutor(questionId, requestMessages);

      setTutorViewState((current) => withTutorReply(current, questionId, result));
    } catch (error) {
      setTutorViewState((current) =>
        withTutorError(current, questionId, {
          message: error?.message,
          details: error?.details ?? [],
        })
      );
    }
  }

  async function handleTutorSend(content) {
    const questionId = tutorViewState.openQuestionId;

    if (!questionId) {
      return;
    }

    const conversation = conversationFor(tutorViewState, questionId);

    if (!conversation || conversation.status === TUTOR_CHAT_STATUS.SENDING) {
      return;
    }

    const validation = validateTutorMessage(content);

    if (!validation.value) {
      return;
    }

    const requestMessages = buildTutorRequestMessages(conversation, validation.value);

    setTutorViewState((current) => withTutorSending(current, questionId, validation.value));
    await requestTutorReply(questionId, requestMessages);
  }

  async function handleTutorRetry() {
    const questionId = tutorViewState.openQuestionId;

    if (!questionId) {
      return;
    }

    const conversation = conversationFor(tutorViewState, questionId);
    const lastMessage = conversation?.messages?.[conversation.messages.length - 1];

    if (
      !conversation ||
      conversation.status !== TUTOR_CHAT_STATUS.ERROR ||
      lastMessage?.role !== 'user'
    ) {
      return;
    }

    const requestMessages = buildTutorRequestMessages(conversation, null);

    if (requestMessages.length === 0) {
      return;
    }

    setTutorViewState((current) => withTutorRetrySending(current, questionId));
    await requestTutorReply(questionId, requestMessages);
  }

  function handleConfirmSubmit() {
    setConfirmOpen(false);
    void submit(false);
  }

  function handlePaletteJump(questionId) {
    setActiveQuestionId(questionId);

    const section = document.getElementById(`exam-question-${questionId}`);

    if (!section) {
      return;
    }

    if (typeof section.scrollIntoView === 'function') {
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    section.focus({ preventScroll: true });
  }

  return (
    <StudentShell>
      <div className="space-y-6">
        <header>
          <p className="text-xs font-semibold tracking-[0.2em] text-teal-300 uppercase">
            Screen 4 · Timed mock exam
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">Mock exam</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
            Answer the paper inside the time limit. Your answers are saved in this tab, and the
            attempt is submitted automatically when the countdown reaches zero.
          </p>
        </header>

        {viewState.status === EXAM_STATUS.LOADING ? (
          <p
            role="status"
            className="rounded-2xl border border-white/10 bg-slate-900/70 p-6 text-sm text-slate-300"
          >
            Loading your mock exam…
          </p>
        ) : null}

        {viewState.status === EXAM_STATUS.ERROR ? (
          <div
            role="alert"
            className="rounded-2xl border border-rose-400/30 bg-rose-400/10 p-6 text-sm text-rose-100"
          >
            <p className="text-base font-semibold">{viewState.error?.message}</p>
            {viewState.error?.details?.length ? (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-rose-100/90">
                {viewState.error.details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-3">
              <button type="button" onClick={handleRetry} className={SECONDARY_BUTTON}>
                Try again
              </button>
              <Link
                to="/dashboard"
                className="rounded-xl px-2 py-2.5 text-sm font-semibold text-teal-300 underline-offset-4 hover:text-teal-200 hover:underline"
              >
                Back to dashboard
              </Link>
            </div>
          </div>
        ) : null}

        {test ? (
          <>
            {recovered ? (
              <div
                aria-live="polite"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-400/25 bg-teal-400/10 px-4 py-3 text-sm text-teal-100"
              >
                <p>
                  Restored your saved attempt from {formatClockTime(recovered.savedAt)}. Answers,
                  flags, and listening plays are kept.
                </p>
                <button
                  type="button"
                  onClick={() => setRecovered(null)}
                  className="rounded-lg border border-teal-300/40 px-3 py-1 text-xs font-semibold text-teal-100 transition hover:bg-teal-300/10 focus-visible:ring-2 focus-visible:ring-teal-300/60 focus-visible:outline-none"
                >
                  Dismiss
                </button>
              </div>
            ) : null}

            <TestMeta test={test} />
            <ExamTimer remaining={remaining} answered={answered} totalQuestions={totalQuestions} />

            {viewState.status === EXAM_STATUS.SUBMITTED ? (
              <ResultPanel viewState={viewState} onNewAttempt={handleNewAttempt} />
            ) : (
              <>
                <QuestionPalette
                  statuses={questionStatuses(viewState)}
                  activeQuestionId={activeQuestionId}
                  onJump={handlePaletteJump}
                  disabled={!isReady}
                />

                <div className="space-y-4">
                  {(test.questions ?? []).map((question, index) => (
                    <ExamQuestionCard
                      key={question.id}
                      question={question}
                      index={index}
                      anchorId={`exam-question-${question.id}`}
                      answer={viewState.answers[question.id]}
                      mediaUrl={audioUrlFor(viewState, question.id)}
                      flagged={isQuestionFlagged(viewState, question.id)}
                      playsUsed={playsUsedFor(viewState, question.id)}
                      disabled={!isReady}
                      onToggleFlag={() =>
                        setViewState((current) => toggleQuestionFlag(current, question.id))
                      }
                      onPlayStarted={() =>
                        setViewState((current) => recordTrackPlay(current, question.id))
                      }
                      onAudioUploaded={(url) =>
                        setViewState((current) => withAudioUrl(current, question.id, url))
                      }
                      onAudioBusyChange={(busy) => handleAudioBusyChange(question.id, busy)}
                      onOption={(optionIndex) =>
                        setViewState((current) =>
                          withOptionAnswer(current, question.id, optionIndex)
                        )
                      }
                      onDropdown={(setId, optionIndex) =>
                        setViewState((current) =>
                          withDropdownAnswer(current, question.id, setId, optionIndex)
                        )
                      }
                      onSentenceMove={(position, direction) =>
                        setViewState((current) =>
                          moveSentence(current, question.id, position, direction)
                        )
                      }
                      onFieldChange={(fieldId, value) =>
                        setViewState((current) =>
                          withTextField(current, question.id, fieldId, value)
                        )
                      }
                      onEssayChange={(value) =>
                        setViewState((current) => withEssayText(current, question.id, value))
                      }
                      onOpenTutor={handleTutorOpen}
                    />
                  ))}
                </div>

                <section className="rounded-[2rem] border border-white/10 bg-slate-900/80 p-6 shadow-2xl shadow-black/30">
                  {viewState.error ? (
                    <div
                      role="alert"
                      className="mb-4 rounded-xl border border-rose-400/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-100"
                    >
                      <p className="font-semibold">{viewState.error.message}</p>
                      {viewState.error.details?.length ? (
                        <ul className="mt-1 list-disc space-y-1 pl-5 text-xs">
                          {viewState.error.details.map((detail) => (
                            <li key={detail}>{detail}</li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}

                  <p className="text-sm text-slate-400">
                    {answered} of {totalQuestions} answers captured. Answers cannot be changed after
                    you submit.
                  </p>

                  <button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    disabled={!isReady || totalQuestions === 0 || audioBusy}
                    className={`mt-4 ${PRIMARY_BUTTON}`}
                  >
                    {viewState.status === EXAM_STATUS.SUBMITTING
                      ? 'Submitting…'
                      : 'Review and submit'}
                  </button>

                  {audioBusy ? (
                    <p className="mt-3 text-xs font-medium text-amber-200">
                      Finish or stop your recording before submitting.
                    </p>
                  ) : null}

                  <p role="status" className="mt-3 text-xs text-slate-500">
                    {saveLabel}
                  </p>
                </section>
              </>
            )}
          </>
        ) : null}

        <SubmitExamDialog
          open={confirmOpen && isReady}
          answered={answered}
          total={totalQuestions}
          flagged={flagged}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={handleConfirmSubmit}
        />

        {isReady && openTutorQuestion && openTutorConversation ? (
          <TutorChatDrawer
            question={openTutorQuestion}
            questionNumber={openTutorQuestionIndex + 1}
            conversation={openTutorConversation}
            sendDisabled={isTutorSendDisabled(tutorViewState, openTutorQuestion.id)}
            onDraftChange={handleTutorDraftChange}
            onSend={handleTutorSend}
            onRetry={handleTutorRetry}
            onClose={handleTutorClose}
          />
        ) : null}
      </div>
    </StudentShell>
  );
}
