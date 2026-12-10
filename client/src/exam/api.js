import { apiClient } from '../auth/apiClient.js';
import { isUploadedAudioUrl } from './examViewState.js';
import {
  AUDIO_FIELD_NAME,
  AUDIO_TOO_LARGE_MESSAGE,
  MAX_AUDIO_BYTES,
  buildRecordingFilename,
} from './speakingRecorder.js';

const EMPTY_RECORDING_MESSAGE = 'A non-empty audio recording is required.';
const INVALID_UPLOAD_RESPONSE = 'The recording upload returned an invalid URL.';

/**
 * @param {string} testId
 * @returns {Promise<object>} the published test without answer keys
 */
export async function fetchExamTest(testId) {
  const { data } = await apiClient.get(`/api/tests/${encodeURIComponent(testId)}`);

  return data;
}

/**
 * Upload one Speaking blob and return the stored `/uploads/audio/...` URL.
 * The client blocks oversize recordings before the request so TC06 never
 * depends on the server's `413`.
 *
 * @param {Blob} blob
 * @param {{ questionId?: string }} [options]
 * @returns {Promise<string>}
 */
export async function uploadExamAudio(blob, { questionId = 'answer' } = {}) {
  if (!(blob instanceof Blob) || blob.size === 0) {
    throw new Error(EMPTY_RECORDING_MESSAGE);
  }

  if (blob.size > MAX_AUDIO_BYTES) {
    throw new Error(AUDIO_TOO_LARGE_MESSAGE);
  }

  const form = new FormData();

  form.append(AUDIO_FIELD_NAME, blob, buildRecordingFilename(questionId, blob));

  // `apiClient` defaults to JSON; without an explicit multipart header axios
  // converts FormData to a JSON object and Multer sees no file.
  const { data } = await apiClient.post('/api/submissions/upload-audio', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  const mediaUrl = data?.mediaUrl;

  if (!isUploadedAudioUrl(mediaUrl)) {
    throw new Error(INVALID_UPLOAD_RESPONSE);
  }

  return mediaUrl;
}

/**
 * @param {{ testId: string, answers: Array<{ questionId: string, submittedAnswer: unknown }> }} payload
 * @returns {Promise<object>} the marked submission summary
 */
export async function submitAttempt(payload) {
  const { data } = await apiClient.post('/api/submissions', payload);

  return data;
}
