import { useEffect, useRef, useState } from 'react';

import { uploadExamAudio } from './api.js';
import {
  AUDIO_TOO_LARGE_MESSAGE,
  MAX_AUDIO_BYTES,
  baseAudioMimeType,
  selectRecordingMimeType,
  speakingTimersFor,
  supportsRecording,
} from './speakingRecorder.js';

const PHASES = Object.freeze({
  IDLE: 'idle',
  REQUESTING: 'requesting',
  PREPARING: 'preparing',
  RECORDING: 'recording',
  UPLOADING: 'uploading',
  ERROR: 'error',
});

const BUSY_PHASES = new Set([
  PHASES.REQUESTING,
  PHASES.PREPARING,
  PHASES.RECORDING,
  PHASES.UPLOADING,
]);

const DENIED_MESSAGE =
  'Microphone access was denied. Allow microphone access in your browser and try again.';
const START_FAILED_MESSAGE = 'We could not start your microphone. Check your device and try again.';
const UNSUPPORTED_MESSAGE =
  'This browser cannot record audio. Use a browser that supports microphone recording.';
const UNSUPPORTED_FORMAT_MESSAGE =
  'This browser cannot record audio in a format the server accepts. Use a browser that records WebM or MP3.';
const EMPTY_RECORDING_MESSAGE = 'The recording was empty. Try recording again.';
const GENERIC_UPLOAD_MESSAGE =
  'We could not upload your recording. Check your connection and try again.';

const ALERT_CLASS =
  'mt-4 rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm leading-6 text-rose-100';
const INFO_CLASS =
  'mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm leading-6 text-slate-300';
const PRIMARY_BUTTON =
  'rounded-xl bg-teal-400 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-teal-300 focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';
const SECONDARY_BUTTON =
  'rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:border-white/20 hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-teal-400/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';
const DANGER_BUTTON =
  'rounded-xl border border-rose-400/40 bg-rose-400/10 px-4 py-2 text-sm font-semibold text-rose-100 transition hover:bg-rose-400/20 focus-visible:ring-2 focus-visible:ring-rose-300/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';

/**
 * @param {unknown} value
 * @returns {string}
 */
function formatSeconds(value) {
  const total = Math.max(0, Math.trunc(Number(value) || 0));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;

  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Records one Speaking answer and uploads it immediately. The durable URL is
 * owned by `ExamViewState`; this component only manages the transient Blob and
 * the capture lifecycle.
 */
export default function SpeakingRecorder({
  question,
  mediaUrl = null,
  disabled = false,
  onUploaded,
  onBusyChange,
}) {
  const timers = speakingTimersFor(question);
  const [support] = useState(() => {
    if (!supportsRecording(globalThis)) {
      return 'unsupported';
    }

    return selectRecordingMimeType() ? 'ready' : 'format';
  });
  const [phase, setPhase] = useState(PHASES.IDLE);
  const [error, setError] = useState(null);
  const [prepRemaining, setPrepRemaining] = useState(0);
  const [recordRemaining, setRecordRemaining] = useState(0);
  const [localUrl, setLocalUrl] = useState(null);

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const blobRef = useRef(null);
  const tickerRef = useRef(null);
  const mimeRef = useRef(null);
  const runIdRef = useRef(0);
  const discardedRef = useRef(null);
  const busyCallbackRef = useRef(onBusyChange);
  const uploadedCallbackRef = useRef(onUploaded);
  const phaseRef = useRef(phase);

  busyCallbackRef.current = onBusyChange;
  uploadedCallbackRef.current = onUploaded;
  phaseRef.current = phase;

  const busy = BUSY_PHASES.has(phase);
  const previewUrl = mediaUrl ?? localUrl;

  useEffect(() => {
    busyCallbackRef.current?.(busy);
  }, [busy]);

  useEffect(
    () => () => {
      busyCallbackRef.current?.(false);
    },
    []
  );

  useEffect(() => {
    if (mediaUrl) {
      setLocalUrl(mediaUrl);
    } else {
      setLocalUrl(null);
    }
  }, [mediaUrl]);

  function clearTicker() {
    if (tickerRef.current !== null) {
      clearInterval(tickerRef.current);
      tickerRef.current = null;
    }
  }

  function releaseStream() {
    const stream = streamRef.current;

    streamRef.current = null;

    if (stream && typeof stream.getTracks === 'function') {
      for (const track of stream.getTracks()) {
        track.stop();
      }
    }
  }

  function stopRecorder(recorder, discard) {
    if (!recorder) {
      return;
    }

    if (discard && recorder.state !== 'inactive') {
      discardedRef.current = recorder;
    }

    if (recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // A recorder that has already failed cannot be stopped again.
      }
    }
  }

  function cancelCapture() {
    runIdRef.current += 1;
    clearTicker();

    const recorder = recorderRef.current;

    recorderRef.current = null;
    stopRecorder(recorder, true);
    releaseStream();
    chunksRef.current = [];
    blobRef.current = null;
    setPhase(PHASES.IDLE);
    setError(null);
    setPrepRemaining(0);
    setRecordRemaining(0);
  }

  useEffect(() => {
    if (disabled && BUSY_PHASES.has(phaseRef.current)) {
      cancelCapture();
    }
    // `cancelCapture` only touches refs and stable setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled]);

  async function uploadBlob(blob) {
    const runId = runIdRef.current;

    setPhase(PHASES.UPLOADING);
    setError(null);

    try {
      const url = await uploadExamAudio(blob, { questionId: question?.id });

      if (runId !== runIdRef.current) {
        return;
      }

      blobRef.current = null;
      setLocalUrl(url);
      setPhase(PHASES.IDLE);
      uploadedCallbackRef.current?.(url);
    } catch (uploadError) {
      if (runId !== runIdRef.current) {
        return;
      }

      blobRef.current = blob;
      setPhase(PHASES.ERROR);
      setError({
        message: uploadError?.message || GENERIC_UPLOAD_MESSAGE,
        canRetryUpload: true,
      });
    }
  }

  async function finalizeRecording() {
    const mimeType = mimeRef.current ?? 'audio/webm';
    const chunks = chunksRef.current;

    recorderRef.current = null;
    chunksRef.current = [];
    releaseStream();

    const blob = new Blob(chunks, {
      type: baseAudioMimeType(mimeType) ?? 'audio/webm',
    });

    if (blob.size === 0) {
      blobRef.current = null;
      setPhase(PHASES.ERROR);
      setError({ message: EMPTY_RECORDING_MESSAGE, canRetryUpload: false });
      return;
    }

    if (blob.size > MAX_AUDIO_BYTES) {
      blobRef.current = null;
      setPhase(PHASES.ERROR);
      setError({ message: AUDIO_TOO_LARGE_MESSAGE, canRetryUpload: false });
      return;
    }

    blobRef.current = blob;
    await uploadBlob(blob);
  }

  function beginRecording() {
    clearTicker();

    const recorder = recorderRef.current;

    if (!recorder) {
      return;
    }

    try {
      if (recorder.state === 'inactive') {
        recorder.start();
      }
    } catch {
      releaseStream();
      recorderRef.current = null;
      setPhase(PHASES.ERROR);
      setError({ message: START_FAILED_MESSAGE, canRetryUpload: false });
      return;
    }

    const total = speakingTimersFor(question).recordTimeSeconds;
    let remaining = total;

    setPhase(PHASES.RECORDING);
    setRecordRemaining(remaining);

    tickerRef.current = setInterval(() => {
      remaining -= 1;

      if (remaining <= 0) {
        clearTicker();
        setRecordRemaining(0);
        stopRecording();
        return;
      }

      setRecordRemaining(remaining);
    }, 1000);
  }

  function beginPreparation(seconds) {
    clearTicker();
    setPhase(PHASES.PREPARING);
    setPrepRemaining(seconds);

    let remaining = seconds;

    tickerRef.current = setInterval(() => {
      remaining -= 1;

      if (remaining <= 0) {
        clearTicker();
        setPrepRemaining(0);
        beginRecording();
        return;
      }

      setPrepRemaining(remaining);
    }, 1000);
  }

  function stopRecording() {
    clearTicker();
    stopRecorder(recorderRef.current, false);
  }

  async function startCapture() {
    if (disabled || support !== 'ready') {
      return;
    }

    cancelCapture();

    const runId = runIdRef.current + 1;

    runIdRef.current = runId;
    setError(null);
    setPhase(PHASES.REQUESTING);

    let stream;

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (mediaError) {
      if (runId !== runIdRef.current) {
        return;
      }

      const denied =
        mediaError?.name === 'NotAllowedError' ||
        mediaError?.name === 'SecurityError' ||
        mediaError?.name === 'PermissionDeniedError';

      setPhase(PHASES.ERROR);
      setError({
        message: denied ? DENIED_MESSAGE : START_FAILED_MESSAGE,
        canRetryUpload: false,
      });
      return;
    }

    if (runId !== runIdRef.current) {
      stream?.getTracks?.()?.forEach((track) => track.stop());
      return;
    }

    const mimeType = selectRecordingMimeType();

    if (!mimeType) {
      stream?.getTracks?.()?.forEach((track) => track.stop());
      setPhase(PHASES.ERROR);
      setError({ message: UNSUPPORTED_FORMAT_MESSAGE, canRetryUpload: false });
      return;
    }

    mimeRef.current = mimeType;
    streamRef.current = stream;
    chunksRef.current = [];

    let recorder;

    try {
      recorder = new globalThis.MediaRecorder(stream, { mimeType });
    } catch {
      releaseStream();
      setPhase(PHASES.ERROR);
      setError({ message: UNSUPPORTED_FORMAT_MESSAGE, canRetryUpload: false });
      return;
    }

    recorderRef.current = recorder;
    recorder.addEventListener('dataavailable', (event) => {
      if (event?.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    });
    recorder.addEventListener('stop', () => {
      if (discardedRef.current === recorder) {
        discardedRef.current = null;
        return;
      }

      void finalizeRecording();
    });

    const { prepTimeSeconds, recordTimeSeconds } = speakingTimersFor(question);

    setRecordRemaining(recordTimeSeconds);

    if (prepTimeSeconds > 0) {
      beginPreparation(prepTimeSeconds);
    } else {
      beginRecording();
    }
  }

  function retryUpload() {
    const blob = blobRef.current;

    if (!blob) {
      setPhase(PHASES.IDLE);
      setError(null);
      return;
    }

    void uploadBlob(blob);
  }

  function tryAgain() {
    void startCapture();
  }

  if (support !== 'ready') {
    return (
      <div className={ALERT_CLASS}>
        <p>{support === 'format' ? UNSUPPORTED_FORMAT_MESSAGE : UNSUPPORTED_MESSAGE}</p>
      </div>
    );
  }

  const helper =
    timers.prepTimeSeconds > 0
      ? `You will have ${formatSeconds(timers.prepTimeSeconds)} to prepare, then ${formatSeconds(timers.recordTimeSeconds)} to record.`
      : `You will have ${formatSeconds(timers.recordTimeSeconds)} to record.`;

  return (
    <div className="mt-4 rounded-xl border border-white/10 bg-slate-950/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-semibold tracking-[0.14em] text-slate-500 uppercase">
          Speaking recording
        </p>
        <p className="text-xs text-slate-500">{helper}</p>
      </div>

      {previewUrl ? (
        <div className="mt-3 w-full">
          {phase === PHASES.IDLE ? (
            <p className="text-sm font-medium text-teal-200">Recording uploaded.</p>
          ) : (
            <p className="text-xs text-slate-400">Your previous recording is still saved.</p>
          )}
          <audio aria-label="Your recording" controls src={previewUrl} className="mt-2 w-full" />
        </div>
      ) : null}

      {phase === PHASES.IDLE ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {previewUrl ? (
            <button
              type="button"
              onClick={() => void startCapture()}
              disabled={disabled}
              className={SECONDARY_BUTTON}
            >
              Re-record
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startCapture()}
              disabled={disabled}
              className={PRIMARY_BUTTON}
            >
              {timers.prepTimeSeconds > 0 ? 'Start preparation' : 'Start recording'}
            </button>
          )}
        </div>
      ) : null}

      {phase === PHASES.REQUESTING ? (
        <p role="status" className={`${INFO_CLASS} text-teal-100`}>
          Requesting microphone access…
        </p>
      ) : null}

      {phase === PHASES.PREPARING ? (
        <div className="mt-3 space-y-3">
          <p role="status" className="text-sm font-medium text-amber-200">
            Preparation time: {formatSeconds(prepRemaining)}
          </p>
          <button type="button" onClick={() => beginRecording()} className={PRIMARY_BUTTON}>
            Start recording now
          </button>
        </div>
      ) : null}

      {phase === PHASES.RECORDING ? (
        <div className="mt-3 space-y-3">
          <p role="status" className="text-sm font-medium text-rose-200">
            Recording… {formatSeconds(recordRemaining)} of {formatSeconds(timers.recordTimeSeconds)}
          </p>
          <div
            role="progressbar"
            aria-label="Recording progress"
            aria-valuemin={0}
            aria-valuemax={timers.recordTimeSeconds}
            aria-valuenow={Math.max(0, timers.recordTimeSeconds - recordRemaining)}
            className="h-1.5 w-full overflow-hidden rounded-full bg-white/10"
          >
            <div
              className="h-full rounded-full bg-rose-400 transition-all"
              style={{
                width: `${Math.min(
                  100,
                  Math.max(
                    0,
                    ((timers.recordTimeSeconds - recordRemaining) / timers.recordTimeSeconds) * 100
                  )
                )}%`,
              }}
            />
          </div>
          <button type="button" onClick={() => stopRecording()} className={DANGER_BUTTON}>
            Stop recording
          </button>
        </div>
      ) : null}

      {phase === PHASES.UPLOADING ? (
        <p role="status" className={`${INFO_CLASS} text-teal-100`}>
          Uploading your recording…
        </p>
      ) : null}

      {phase === PHASES.ERROR && error ? (
        <div className={ALERT_CLASS} role="alert">
          <p>{error.message}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {error.canRetryUpload ? (
              <button type="button" onClick={retryUpload} className={PRIMARY_BUTTON}>
                Retry upload
              </button>
            ) : null}
            {error.canRetryUpload ? (
              <button
                type="button"
                onClick={() => void startCapture()}
                disabled={disabled}
                className={SECONDARY_BUTTON}
              >
                Re-record
              </button>
            ) : (
              <button
                type="button"
                onClick={tryAgain}
                disabled={disabled}
                className={SECONDARY_BUTTON}
              >
                Try again
              </button>
            )}
          </div>
        </div>
      ) : null}

      {phase === PHASES.IDLE && !previewUrl ? (
        <p className="mt-3 text-xs leading-5 text-slate-500">
          Record once the preparation timer is done. Your answer is uploaded immediately and kept
          with this attempt.
        </p>
      ) : null}
    </div>
  );
}
