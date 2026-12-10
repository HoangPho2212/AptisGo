/**
 * Shared capture rules for the Speaking runner. The server owns the final
 * authority; these values are pinned to it by `tests/speaking-recorder-utils.test.jsx`.
 */
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
export const AUDIO_TOO_LARGE_MESSAGE = 'Audio file must not exceed 10MB';
export const AUDIO_FIELD_NAME = 'audio';
export const MIN_RECORD_SECONDS = 10;
export const MAX_RECORD_SECONDS = 120;
export const MAX_PREP_SECONDS = 120;

/**
 * Browser order matters: Chrome and Firefox emit WebM/Opus, and the API accepts
 * WebM or MP3. `audio/mp4` (Safari) is deliberately absent because #0031 does
 * not accept it.
 */
export const RECORDING_MIME_CANDIDATES = Object.freeze([
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mpeg',
]);

/**
 * Official Aptis Speaking timings, pinned to
 * `contracts/JayContract.js#validateSpeakingTimerConfig`.
 */
export const SPEAKING_TIMER_DEFAULTS = Object.freeze({
  1: Object.freeze({ prepTimeSeconds: 0, recordTimeSeconds: 30 }),
  2: Object.freeze({ prepTimeSeconds: 0, recordTimeSeconds: 45 }),
  3: Object.freeze({ prepTimeSeconds: 0, recordTimeSeconds: 45 }),
  4: Object.freeze({ prepTimeSeconds: 60, recordTimeSeconds: 120 }),
});

const DEFAULT_RECORDING_MIME = 'audio/webm';
const FALLBACK_TIMERS = SPEAKING_TIMER_DEFAULTS[1];

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isFiniteInteger(value) {
  return typeof value === 'number' && Number.isInteger(value) && Number.isFinite(value);
}

/**
 * A paper may carry its own prep/record timings (the demo seed does). Use them
 * only when they are sane; otherwise fall back to the official part defaults.
 *
 * @param {object | null | undefined} question
 * @returns {{ prepTimeSeconds: number, recordTimeSeconds: number }}
 */
export function speakingTimersFor(question) {
  const part =
    isFiniteInteger(question?.part) && question.part >= 1 && question.part <= 4 ? question.part : 1;
  const official = SPEAKING_TIMER_DEFAULTS[part] ?? FALLBACK_TIMERS;
  const prep = isFiniteInteger(question?.prepTimeSeconds)
    ? question.prepTimeSeconds
    : official.prepTimeSeconds;
  const record = isFiniteInteger(question?.recordTimeSeconds)
    ? question.recordTimeSeconds
    : official.recordTimeSeconds;

  return {
    prepTimeSeconds: prep >= 0 && prep <= MAX_PREP_SECONDS ? prep : official.prepTimeSeconds,
    recordTimeSeconds:
      record >= MIN_RECORD_SECONDS && record <= MAX_RECORD_SECONDS
        ? record
        : official.recordTimeSeconds,
  };
}

/**
 * @param {unknown} mimeType
 * @returns {string}
 */
function normalizeMimeType(mimeType) {
  return typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : '';
}

/**
 * @param {unknown} mimeType
 * @returns {'audio/webm' | 'audio/mpeg' | null}
 */
export function baseAudioMimeType(mimeType) {
  const normalized = normalizeMimeType(mimeType);

  if (normalized === 'audio/webm') {
    return 'audio/webm';
  }

  if (normalized === 'audio/mpeg' || normalized === 'audio/mp3') {
    return 'audio/mpeg';
  }

  return null;
}

/**
 * @param {unknown} mimeType
 * @returns {'webm' | 'mp3' | null}
 */
export function extensionForAudioMime(mimeType) {
  const base = baseAudioMimeType(mimeType);

  if (base === 'audio/webm') {
    return 'webm';
  }

  if (base === 'audio/mpeg') {
    return 'mp3';
  }

  return null;
}

/**
 * @param {() => boolean} isTypeSupported
 * @returns {string | null}
 */
function firstSupportedMime(isTypeSupported) {
  for (const candidate of RECORDING_MIME_CANDIDATES) {
    if (isTypeSupported(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * @param {(type: string) => boolean} isTypeSupported
 * @returns {boolean}
 */
function defaultTypeCheck() {
  const Recorder = globalThis.MediaRecorder;

  if (typeof Recorder !== 'function') {
    return () => false;
  }

  if (typeof Recorder.isTypeSupported !== 'function') {
    return (type) => type === RECORDING_MIME_CANDIDATES[0];
  }

  return (type) => Recorder.isTypeSupported(type);
}

/**
 * @param {((type: string) => boolean) | null} [isTypeSupported]
 * @returns {string | null}
 */
export function selectRecordingMimeType(isTypeSupported) {
  if (isTypeSupported === null) {
    return null;
  }

  const supported = typeof isTypeSupported === 'function' ? isTypeSupported : defaultTypeCheck();

  return firstSupportedMime((type) => supported(type) === true);
}

/**
 * @param {{
 *   MediaRecorder?: unknown,
 *   navigator?: { mediaDevices?: { getUserMedia?: unknown } },
 * } | null} [scope]
 * @returns {boolean}
 */
export function supportsRecording(scope = globalThis) {
  return (
    typeof scope?.MediaRecorder === 'function' &&
    typeof scope?.navigator?.mediaDevices?.getUserMedia === 'function'
  );
}

/**
 * The server never uses the client filename, but a stable, safe name keeps the
 * multipart request inspectable. Unknown MIME types fall back to WebM for the
 * generated name only; the upload itself is never attempted for them.
 *
 * @param {unknown} questionId
 * @param {Blob | null | undefined} blob
 * @returns {string}
 */
export function buildRecordingFilename(questionId, blob) {
  const extension = extensionForAudioMime(blob?.type) ?? 'webm';
  const safeId = String(questionId ?? '')
    .replace(/[^A-Za-z0-9_-]+/g, '')
    .slice(0, 40);

  return `speaking-${safeId || 'answer'}.${extension}`;
}

export { DEFAULT_RECORDING_MIME };
