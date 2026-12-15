import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';

import LecturerShell from '../app/LecturerShell.jsx';
import AuthAlert from '../auth/AuthAlert.jsx';
import { useAuth } from '../auth/useAuth.js';
import { fetchPendingQueue, gradeSubmission } from './api.js';
import { resolveAudioUrl } from './mediaUrl.js';
import {
  EMPTY_QUEUE_MESSAGE,
  LECTURER_STATUS,
  MAX_LECTURER_FEEDBACK_LENGTH,
  createLecturerViewState,
  draftFor,
  isGradeDisabled,
  manualDetailsFor,
  manualSkillsFor,
  selectedSubmissionFor,
  selectSubmission,
  validateGradeDraft,
  withFeedbackInput,
  withGradeError,
  withGradeSubmitting,
  withGradeSuccess,
  withGradeValidationErrors,
  withPendingQueue,
  withQueueError,
  withQueueLoading,
  withScoreInput,
} from './lecturerViewState.js';

const PRIMARY_BUTTON =
  'rounded-xl bg-teal-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-teal-300 focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';
const SECONDARY_BUTTON =
  'rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-white/20 hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-teal-400/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';
const INPUT_CLASS =
  'w-full rounded-xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20';

function studentNameFor(submission) {
  return submission?.student?.name || 'Unknown student';
}

function studentEmailFor(submission) {
  return submission?.student?.email || 'Email not available';
}

function testTitleFor(submission) {
  return submission?.test?.title || 'Untitled test';
}

function ManualAnswer({ detail, studentName }) {
  if (detail.questionType === 'audio_record') {
    const src = resolveAudioUrl(detail.mediaUrl);

    if (!src) {
      return (
        <p className="mt-3 rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-sm text-amber-100">
          No playable recording is available.
        </p>
      );
    }

    return (
      <div className="mt-3 rounded-xl border border-white/10 bg-slate-950/40 p-3">
        <p className="text-xs font-semibold tracking-[0.12em] text-slate-500 uppercase">
          Student recording
        </p>
        <audio
          aria-label={`Student recording for ${studentName}`}
          controls
          src={src}
          className="mt-2 w-full"
        />
      </div>
    );
  }

  if (detail.questionType === 'essay_text') {
    const text = typeof detail.submittedAnswer === 'string' ? detail.submittedAnswer : '';
    const wordCount = Number.isFinite(detail.wordCount) ? detail.wordCount : 0;

    return (
      <div className="mt-3 rounded-xl border border-white/10 bg-slate-950/40 p-4">
        {text.trim().length > 0 ? (
          <>
            <p className="text-sm leading-7 whitespace-pre-wrap text-slate-200">{text}</p>
            <p className="mt-2 text-xs text-slate-500">
              {wordCount} {wordCount === 1 ? 'word' : 'words'}
            </p>
          </>
        ) : (
          <p className="text-sm text-slate-400">No answer submitted.</p>
        )}
      </div>
    );
  }

  if (detail.questionType === 'short_fields') {
    const answer =
      detail.submittedAnswer &&
      typeof detail.submittedAnswer === 'object' &&
      !Array.isArray(detail.submittedAnswer)
        ? Object.entries(detail.submittedAnswer)
        : [];

    return (
      <div className="mt-3 rounded-xl border border-white/10 bg-slate-950/40 p-4">
        {answer.length > 0 ? (
          <dl className="grid gap-2 sm:grid-cols-2">
            {answer.map(([fieldId, value]) => (
              <div key={fieldId} className="rounded-lg border border-white/5 bg-white/[0.03] p-2">
                <dt className="text-[10px] font-semibold tracking-[0.12em] text-slate-500 uppercase">
                  {fieldId}
                </dt>
                <dd className="mt-0.5 text-sm break-words text-slate-200">{String(value)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-slate-400">No answer submitted.</p>
        )}
      </div>
    );
  }

  return <p className="mt-3 text-sm text-slate-400">No answer submitted.</p>;
}

function GradeConfirmation({ lastGraded }) {
  if (!lastGraded) {
    return null;
  }

  return (
    <section
      role="status"
      aria-labelledby="lecturer-grade-result-heading"
      className="rounded-2xl border border-emerald-400/30 bg-emerald-400/10 p-5"
    >
      <p className="text-xs font-semibold tracking-[0.18em] text-emerald-300 uppercase">
        Grade published
      </p>
      <h2 id="lecturer-grade-result-heading" className="mt-1 text-lg font-semibold text-white">
        {lastGraded.studentName}
      </h2>
      <p className="mt-1 text-sm text-slate-300">
        {lastGraded.testTitle} ·{' '}
        {lastGraded.status === 'completed' ? 'Completed' : lastGraded.status}
      </p>
      <p className="mt-2 text-sm font-medium text-emerald-100">
        Manual score {lastGraded.manualScore ?? '—'} / 100 · Total score{' '}
        {lastGraded.totalScore ?? '—'} / 200
      </p>
      {lastGraded.cefr ? (
        <p className="mt-1 text-sm text-emerald-100">
          CEFR {lastGraded.cefr} saved to the student profile.
        </p>
      ) : null}
    </section>
  );
}

export default function LecturerReviewPage() {
  const { user } = useAuth();
  const [viewState, setViewState] = useState(createLecturerViewState);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const data = await fetchPendingQueue();

        if (!cancelled) {
          setViewState((current) => withPendingQueue(current, data));
        }
      } catch (error) {
        if (cancelled) {
          return;
        }

        setViewState((current) =>
          withQueueError(current, {
            message: error?.message,
            details: error?.details ?? [],
          })
        );
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const selected = selectedSubmissionFor(viewState);
  const manualDetails = selected ? manualDetailsFor(selected) : [];
  const selectedName = selected ? studentNameFor(selected) : '';
  const refreshDisabled =
    viewState.status === LECTURER_STATUS.LOADING || viewState.pendingGradeId !== null;

  function handleReload() {
    setViewState(withQueueLoading);
    setReloadKey((count) => count + 1);
  }

  function handleSelect(submissionId) {
    setViewState((current) => selectSubmission(current, submissionId));
  }

  async function handleGradeSubmit(event) {
    event.preventDefault();

    if (!selected || viewState.pendingGradeId !== null) {
      return;
    }

    const submissionDraft = viewState.drafts?.[selected.id] ?? {};
    const validation = validateGradeDraft(selected, submissionDraft);

    if (!validation.grades) {
      setViewState((current) => withGradeValidationErrors(current, validation.errors));
      return;
    }

    setViewState((current) => withGradeSubmitting(current, selected.id));

    try {
      const result = await gradeSubmission(selected.id, validation.grades);

      setViewState((current) => withGradeSuccess(current, { submissionId: selected.id, result }));
    } catch (error) {
      setViewState((current) =>
        withGradeError(current, {
          message: error?.message,
          details: error?.details ?? [],
        })
      );
    }
  }

  return (
    <LecturerShell active="queue">
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] text-teal-300 uppercase">
              Lecturer workspace · FR06
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">
              Lecturer review workspace
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
              Review pending Writing and Speaking submissions, listen to recordings, and publish
              rubric scores with feedback.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {viewState.status === LECTURER_STATUS.READY ||
            viewState.status === LECTURER_STATUS.EMPTY ? (
              <p className="text-sm font-semibold text-slate-300">
                {viewState.submissions.length} pending review
              </p>
            ) : null}
            <button
              type="button"
              onClick={handleReload}
              disabled={refreshDisabled}
              className={SECONDARY_BUTTON}
            >
              Refresh queue
            </button>
          </div>
        </header>

        {viewState.status === LECTURER_STATUS.LOADING ? (
          <p
            role="status"
            className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 text-sm text-slate-400"
          >
            Loading pending submissions…
          </p>
        ) : null}

        {viewState.status === LECTURER_STATUS.ERROR ? (
          <div className="space-y-4">
            <AuthAlert
              title={viewState.error?.message ?? 'Something went wrong.'}
              details={viewState.error?.details ?? []}
            />
            <button type="button" onClick={handleReload} className={SECONDARY_BUTTON}>
              Try again
            </button>
          </div>
        ) : null}

        {viewState.status === LECTURER_STATUS.EMPTY ? (
          <section className="rounded-[2rem] border border-dashed border-white/15 bg-slate-950/30 p-6">
            <h2 className="text-xl font-semibold text-white">All caught up</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-400">{EMPTY_QUEUE_MESSAGE}</p>
          </section>
        ) : null}

        <GradeConfirmation lastGraded={viewState.lastGraded} />

        {viewState.status === LECTURER_STATUS.READY && selected ? (
          <div className="grid gap-6 lg:grid-cols-3">
            <section
              aria-labelledby="lecturer-queue-heading"
              className="rounded-[2rem] border border-white/10 bg-slate-900/80 p-5 shadow-2xl shadow-black/30 lg:col-span-1"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 id="lecturer-queue-heading" className="text-lg font-semibold text-white">
                  Pending queue
                </h2>
                <span className="rounded-full border border-amber-300/40 bg-amber-300/10 px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.12em] text-amber-100 uppercase">
                  Oldest first
                </span>
              </div>

              <ul className="mt-4 space-y-2">
                {viewState.submissions.map((submission) => {
                  const isSelected = submission.id === viewState.selectedSubmissionId;
                  const skills = manualSkillsFor(submission);

                  return (
                    <li key={submission.id}>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelect(submission.id)}
                        className={`w-full rounded-2xl border px-4 py-3 text-left transition focus-visible:ring-2 focus-visible:ring-teal-400/60 focus-visible:outline-none ${
                          isSelected
                            ? 'border-teal-400/60 bg-teal-400/10'
                            : 'border-white/10 bg-slate-950/40 hover:border-white/20 hover:bg-white/[0.04]'
                        }`}
                      >
                        <span className="block text-sm font-semibold text-white">
                          {studentNameFor(submission)}
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-400">
                          {testTitleFor(submission)}
                        </span>
                        <span className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-semibold tracking-[0.1em] uppercase">
                          {skills.map((skill) => (
                            <span
                              key={skill}
                              className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-slate-300"
                            >
                              {skill}
                            </span>
                          ))}
                          <span className="rounded-full border border-amber-300/40 bg-amber-300/10 px-2 py-0.5 text-amber-100">
                            Pending review
                          </span>
                          <span className="rounded-full border border-white/10 px-2 py-0.5 text-slate-400">
                            Auto score {submission.autoScore}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section
              aria-labelledby="lecturer-review-heading"
              className="rounded-[2rem] border border-white/10 bg-slate-900/80 p-5 shadow-2xl shadow-black/30 lg:col-span-2"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <h2 id="lecturer-review-heading" className="text-lg font-semibold text-white">
                    Review: {selectedName}
                  </h2>
                  <p className="mt-1 text-sm text-slate-400">{studentEmailFor(selected)}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-slate-200">
                    {testTitleFor(selected)} · {selected.test?.type ?? 'test'}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-teal-200">
                    Auto score {selected.autoScore} / 150
                  </p>
                </div>
              </div>

              {viewState.error ? (
                <div className="mt-4">
                  <AuthAlert title={viewState.error.message} details={viewState.error.details} />
                </div>
              ) : null}

              <form
                onSubmit={handleGradeSubmit}
                noValidate
                aria-label={`Grade submission for ${selectedName}`}
                className="mt-5 space-y-5"
              >
                {manualDetails.length === 0 ? (
                  <p className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-400">
                    This submission has no manual questions left to grade.
                  </p>
                ) : null}

                {manualDetails.map((detail) => {
                  const draft = draftFor(viewState, selected.id, detail.questionId);
                  const errors = viewState.fieldErrors?.[detail.questionId] ?? {};
                  const scoreId = `grade-${selected.id}-${detail.questionId}-score`;
                  const feedbackId = `grade-${selected.id}-${detail.questionId}-feedback`;
                  const scoreErrorId = `${scoreId}-error`;
                  const feedbackErrorId = `${feedbackId}-error`;

                  return (
                    <div
                      key={detail.questionId}
                      className="rounded-2xl border border-white/10 bg-slate-950/40 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-white">
                          {detail.skill} · part {detail.part} · {detail.questionType}
                        </h3>
                        <span className="text-xs font-medium text-slate-500">
                          {detail.skill} / {detail.part}
                        </span>
                      </div>
                      <p className="mt-2 text-sm leading-6 font-medium text-slate-200">
                        {detail.prompt ?? 'Prompt not available.'}
                      </p>

                      <ManualAnswer detail={detail} studentName={selectedName} />

                      <div className="mt-4 grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
                        <div>
                          <label
                            htmlFor={scoreId}
                            className="mb-1.5 block text-sm font-medium text-slate-200"
                          >
                            Score for {detail.skill} part {detail.part} (0-50)
                          </label>
                          <input
                            id={scoreId}
                            type="number"
                            min={0}
                            max={50}
                            step="any"
                            inputMode="decimal"
                            value={draft.score}
                            aria-invalid={Boolean(errors.score)}
                            aria-describedby={errors.score ? scoreErrorId : undefined}
                            onChange={(event) =>
                              setViewState((current) =>
                                withScoreInput(
                                  current,
                                  selected.id,
                                  detail.questionId,
                                  event.target.value
                                )
                              )
                            }
                            className={INPUT_CLASS}
                          />
                          {errors.score ? (
                            <p id={scoreErrorId} className="mt-1.5 text-xs text-rose-300">
                              {errors.score}
                            </p>
                          ) : null}
                        </div>

                        <div>
                          <label
                            htmlFor={feedbackId}
                            className="mb-1.5 block text-sm font-medium text-slate-200"
                          >
                            Feedback for {detail.skill} part {detail.part}
                          </label>
                          <textarea
                            id={feedbackId}
                            rows={3}
                            maxLength={MAX_LECTURER_FEEDBACK_LENGTH}
                            value={draft.feedback}
                            aria-invalid={Boolean(errors.feedback)}
                            aria-describedby={errors.feedback ? feedbackErrorId : undefined}
                            onChange={(event) =>
                              setViewState((current) =>
                                withFeedbackInput(
                                  current,
                                  selected.id,
                                  detail.questionId,
                                  event.target.value
                                )
                              )
                            }
                            className={INPUT_CLASS}
                          />
                          {errors.feedback ? (
                            <p id={feedbackErrorId} className="mt-1.5 text-xs text-rose-300">
                              {errors.feedback}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">
                    Every manual question needs a score from 0 to 50 before publishing.
                  </p>
                  <button
                    type="submit"
                    disabled={isGradeDisabled(viewState, selected.id)}
                    aria-busy={viewState.pendingGradeId === selected.id}
                    className={PRIMARY_BUTTON}
                  >
                    {viewState.pendingGradeId === selected.id
                      ? 'Publishing grade…'
                      : 'Submit grade'}
                  </button>
                </div>
              </form>
            </section>
          </div>
        ) : null}
      </div>
    </LecturerShell>
  );
}
