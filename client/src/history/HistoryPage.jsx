import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';

import ProgressBar from '../app/ProgressBar.jsx';
import StudentShell from '../app/StudentShell.jsx';
import AuthAlert from '../auth/AuthAlert.jsx';
import { useAuth } from '../auth/useAuth.js';
import { fetchSubmissionHistory } from './api.js';
import {
  EMPTY_HISTORY_MESSAGE,
  HISTORY_STATUS,
  SKILLS,
  buildSkillHistory,
  createHistoryViewState,
  feedbackForSubmission,
  skillLabelFor,
  statusLabelFor,
  withHistoryError,
  withHistoryLoading,
  withHistoryPayload,
} from './historyViewState.js';

const SECONDARY_BUTTON =
  'rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-white/20 hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-teal-400/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';

function formatAttemptDate(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Unknown date';
  }

  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

function baselineLabel(currentLevel) {
  return typeof currentLevel === 'string' && currentLevel.length > 0 && currentLevel !== 'UNTESTED'
    ? currentLevel
    : 'Not evaluated yet';
}

function skillValueLabel(value, pending, label) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `${label} ${value}`;
  }

  return pending ? `${label} awaiting review` : `${label} —`;
}

function SkillCard({ skill, summary }) {
  const label = skillLabelFor(skill);
  const { latest, best, scoredAttempts, awaitingCount, history } = summary;

  return (
    <article
      aria-label={`${label} skill history`}
      className="rounded-2xl border border-white/10 bg-slate-900/70 p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-white">{label}</h3>
        <span className="text-[10px] font-semibold tracking-[0.12em] text-slate-500 uppercase">
          {scoredAttempts} scored {scoredAttempts === 1 ? 'attempt' : 'attempts'}
        </span>
      </div>

      {latest !== null ? (
        <>
          <p className="mt-2 text-sm font-semibold text-teal-100">Latest {latest} / 50</p>
          <p className="mt-0.5 text-xs text-slate-400">Best {best} / 50</p>
          <div className="mt-3">
            <ProgressBar
              label={`${label} latest score`}
              percent={latest * 2}
              valueText={`${latest} / 50`}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Score trend: {history.map((entry) => entry.score).join(' → ')}
          </p>
        </>
      ) : (
        <p className="mt-2 text-sm text-slate-400">
          {awaitingCount > 0 ? 'Awaiting lecturer review' : 'No scored attempt yet'}
        </p>
      )}

      {awaitingCount > 0 ? (
        <p className="mt-1 text-xs font-medium text-amber-200">{awaitingCount} awaiting review</p>
      ) : null}
    </article>
  );
}

function AttemptCard({ submission }) {
  const title = submission.test?.title || 'Untitled test';
  const testType = submission.test?.type || 'test';
  const pending = submission.status === 'pending_review';
  const feedback = feedbackForSubmission(submission);
  const skillScores = submission.skillScores ?? {};

  return (
    <article
      aria-label={`${title} attempt`}
      className="rounded-2xl border border-white/10 bg-slate-900/70 p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-white">{title}</h3>
          <p className="mt-1 text-xs text-slate-500">
            Submitted {formatAttemptDate(submission.createdAt)} · {testType}
          </p>
        </div>
        <span
          className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${
            pending
              ? 'border-amber-300/40 bg-amber-300/10 text-amber-100'
              : 'border-emerald-400/40 bg-emerald-400/10 text-emerald-100'
          }`}
        >
          {statusLabelFor(submission.status)}
        </span>
      </div>

      <div className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
        <p className="rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2 text-slate-200">
          Auto {submission.autoScore} / 150
        </p>
        <p className="rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2 text-slate-200">
          {submission.manualScore === null
            ? pending
              ? 'Manual awaiting review'
              : 'Manual -'
            : `Manual ${submission.manualScore} / 100`}
        </p>
        <p className="rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2 text-slate-200">
          {submission.totalScore === null
            ? pending
              ? 'Total pending review'
              : 'Total -'
            : `Total ${submission.totalScore} / 200`}
        </p>
      </div>

      <ul className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-semibold">
        {SKILLS.map((skill) => (
          <li
            key={skill}
            className="rounded-full border border-white/10 bg-slate-950/40 px-2.5 py-1 text-slate-300"
          >
            {skillValueLabel(skillScores[skill], pending, skillLabelFor(skill))}
          </li>
        ))}
      </ul>

      <div className="mt-4 border-t border-white/10 pt-4">
        <h4 className="text-xs font-semibold tracking-[0.14em] text-slate-500 uppercase">
          Lecturer feedback
        </h4>

        {feedback.length > 0 ? (
          <ul className="mt-3 space-y-3">
            {feedback.map((entry) => (
              <li
                key={entry.questionId}
                className="rounded-xl border border-teal-400/20 bg-teal-400/[0.06] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-teal-100">
                    {skillLabelFor(entry.skill)} · Part {entry.part}
                  </p>
                  {entry.lecturerScore !== null ? (
                    <p className="text-xs font-semibold text-slate-300">
                      Score {entry.lecturerScore} / 50
                    </p>
                  ) : null}
                </div>
                {entry.prompt ? (
                  <p className="mt-2 text-xs leading-5 text-slate-400">{entry.prompt}</p>
                ) : null}
                <blockquote className="mt-2 text-sm leading-6 text-slate-100">
                  {entry.lecturerFeedback}
                </blockquote>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-slate-400">
            {pending ? 'Awaiting lecturer review.' : 'No lecturer feedback for this attempt.'}
          </p>
        )}
      </div>
    </article>
  );
}

export default function HistoryPage() {
  const { user } = useAuth();
  const [viewState, setViewState] = useState(createHistoryViewState);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const data = await fetchSubmissionHistory();

        if (!cancelled) {
          setViewState((current) => withHistoryPayload(current, data));
        }
      } catch (error) {
        if (cancelled) {
          return;
        }

        setViewState((current) =>
          withHistoryError(current, {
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

  const skillHistory = buildSkillHistory(viewState.submissions);
  const attemptCount = viewState.submissions.length;

  function handleRefresh() {
    setViewState(withHistoryLoading);
    setReloadKey((count) => count + 1);
  }

  return (
    <StudentShell active="history">
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] text-teal-300 uppercase">
              Results &amp; skill history
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">
              Results &amp; skill history
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
              Review your past attempts, track each skill over time, and read the feedback lecturers
              have published.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm font-semibold text-slate-300">
              Current CEFR baseline: {baselineLabel(viewState.currentLevel)}
            </p>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={viewState.status === HISTORY_STATUS.LOADING}
              className={SECONDARY_BUTTON}
            >
              Refresh
            </button>
          </div>
        </header>

        {viewState.status === HISTORY_STATUS.LOADING ? (
          <p
            role="status"
            className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 text-sm text-slate-400"
          >
            Loading your results…
          </p>
        ) : null}

        {viewState.status === HISTORY_STATUS.ERROR ? (
          <div className="space-y-4">
            <AuthAlert
              title={viewState.error?.message ?? 'Something went wrong.'}
              details={viewState.error?.details ?? []}
            />
            <button type="button" onClick={handleRefresh} className={SECONDARY_BUTTON}>
              Try again
            </button>
          </div>
        ) : null}

        {viewState.status === HISTORY_STATUS.EMPTY ? (
          <section className="rounded-[2rem] border border-dashed border-white/15 bg-slate-950/30 p-6">
            <h2 className="text-xl font-semibold text-white">{EMPTY_HISTORY_MESSAGE}</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-400">
              Complete a diagnostic or mock exam to see results, skill history, and lecturer
              feedback here.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                to="/placement"
                className="rounded-xl bg-teal-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-teal-300 focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 focus-visible:outline-none"
              >
                Take the diagnostic
              </Link>
              <Link
                to="/student"
                className="rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-white/20 hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-teal-400/60 focus-visible:outline-none"
              >
                Back to workspace
              </Link>
            </div>
          </section>
        ) : null}

        {viewState.status === HISTORY_STATUS.READY ? (
          <>
            <p className="text-sm font-semibold text-slate-300">
              {attemptCount} {attemptCount === 1 ? 'attempt' : 'attempts'}
            </p>

            <section
              aria-labelledby="history-skills-heading"
              className="rounded-[2rem] border border-white/10 bg-slate-900/80 p-6 shadow-2xl shadow-black/30"
            >
              <h2 id="history-skills-heading" className="text-lg font-semibold text-white">
                Skill history
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Latest and best 0-50 scores across your scored attempts.
              </p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                {SKILLS.map((skill) => (
                  <SkillCard key={skill} skill={skill} summary={skillHistory[skill]} />
                ))}
              </div>
            </section>

            <section
              aria-labelledby="history-attempts-heading"
              className="rounded-[2rem] border border-white/10 bg-slate-900/80 p-6 shadow-2xl shadow-black/30"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="history-attempts-heading" className="text-lg font-semibold text-white">
                  Attempt history
                </h2>
                <span className="rounded-full border border-white/10 px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
                  Newest first
                </span>
              </div>

              <div className="mt-4 space-y-4">
                {viewState.submissions.map((submission) => (
                  <AttemptCard key={submission.id} submission={submission} />
                ))}
              </div>
            </section>
          </>
        ) : null}
      </div>
    </StudentShell>
  );
}
