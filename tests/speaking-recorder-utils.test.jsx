import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

import {
  AUDIO_FIELD_NAME,
  AUDIO_TOO_LARGE_MESSAGE,
  MAX_AUDIO_BYTES,
  RECORDING_MIME_CANDIDATES,
  SPEAKING_TIMER_DEFAULTS,
  baseAudioMimeType,
  buildRecordingFilename,
  extensionForAudioMime,
  selectRecordingMimeType,
  speakingTimersFor,
  supportsRecording,
} from '../client/src/exam/speakingRecorder.js';
import { isUploadedAudioUrl } from '../client/src/exam/examViewState.js';

const require = createRequire(import.meta.url);
const {
  AUDIO_FIELD_NAME: SERVER_AUDIO_FIELD_NAME,
  MAX_AUDIO_BYTES: SERVER_MAX_AUDIO_BYTES,
} = require('../server/src/config/audioUpload.js');
const { validateSpeakingTimerConfig } = require('../contracts/JayContract.js');

const VALID_URL = '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm';

describe('Speaking recorder helpers', () => {
  it('pins the official Speaking timers to JayContract', () => {
    for (const part of [1, 2, 3, 4]) {
      const official = validateSpeakingTimerConfig(part);

      expect(SPEAKING_TIMER_DEFAULTS[part]).toEqual({
        prepTimeSeconds: official.prepTime,
        recordTimeSeconds: official.recordTime,
      });
    }
  });

  it('uses paper timers when they are valid and official otherwise', () => {
    expect(speakingTimersFor({ part: 1, prepTimeSeconds: 10, recordTimeSeconds: 45 })).toEqual({
      prepTimeSeconds: 10,
      recordTimeSeconds: 45,
    });
    expect(speakingTimersFor({ part: 2 })).toEqual({ prepTimeSeconds: 0, recordTimeSeconds: 45 });
    expect(speakingTimersFor({ part: 4 })).toEqual({ prepTimeSeconds: 60, recordTimeSeconds: 120 });
    expect(speakingTimersFor(null)).toEqual({ prepTimeSeconds: 0, recordTimeSeconds: 30 });

    for (const question of [
      { part: 1, prepTimeSeconds: -1, recordTimeSeconds: 5 },
      { part: 1, prepTimeSeconds: '10', recordTimeSeconds: '45' },
      { part: 1, prepTimeSeconds: 999, recordTimeSeconds: 121 },
    ]) {
      expect(speakingTimersFor(question)).toEqual({
        prepTimeSeconds: 0,
        recordTimeSeconds: 30,
      });
    }

    expect(speakingTimersFor({ part: 9 })).toEqual({ prepTimeSeconds: 0, recordTimeSeconds: 30 });
    expect(speakingTimersFor({ part: 9, prepTimeSeconds: 10, recordTimeSeconds: 45 })).toEqual({
      prepTimeSeconds: 10,
      recordTimeSeconds: 45,
    });
  });

  it('pins the 10 MB cap and multipart field to the server Contract', () => {
    expect(MAX_AUDIO_BYTES).toBe(10485760);
    expect(SERVER_MAX_AUDIO_BYTES).toBe(MAX_AUDIO_BYTES);
    expect(AUDIO_FIELD_NAME).toBe('audio');
    expect(SERVER_AUDIO_FIELD_NAME).toBe(AUDIO_FIELD_NAME);
    expect(AUDIO_TOO_LARGE_MESSAGE).toBe('Audio file must not exceed 10MB');
  });

  it('prefers WebM, strips MIME parameters, and maps extensions', () => {
    expect(RECORDING_MIME_CANDIDATES).toEqual([
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mpeg',
    ]);
    expect(baseAudioMimeType('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(baseAudioMimeType('AUDIO/WEBM; codecs=Opus')).toBe('audio/webm');
    expect(baseAudioMimeType('audio/mpeg')).toBe('audio/mpeg');
    expect(baseAudioMimeType('audio/mp3')).toBe('audio/mpeg');
    expect(baseAudioMimeType('video/webm')).toBeNull();
    expect(baseAudioMimeType(undefined)).toBeNull();

    expect(extensionForAudioMime('audio/webm;codecs=opus')).toBe('webm');
    expect(extensionForAudioMime('audio/webm')).toBe('webm');
    expect(extensionForAudioMime('audio/mpeg')).toBe('mp3');
    expect(extensionForAudioMime('audio/mp3')).toBe('mp3');
    expect(extensionForAudioMime('audio/mp4')).toBeNull();
  });

  it('selects the first MIME the browser can actually record', () => {
    expect(selectRecordingMimeType(() => true)).toBe('audio/webm;codecs=opus');
    expect(selectRecordingMimeType((type) => type === 'audio/webm')).toBe('audio/webm');
    expect(selectRecordingMimeType((type) => type === 'audio/mpeg')).toBe('audio/mpeg');
    expect(selectRecordingMimeType(() => false)).toBeNull();
    expect(selectRecordingMimeType(null)).toBeNull();
  });

  it('reports whether this browser has capture primitives', () => {
    const recorder = function MediaRecorder() {};
    const mediaDevices = { getUserMedia() {} };

    expect(supportsRecording({ MediaRecorder: recorder, navigator: { mediaDevices } })).toBe(true);
    expect(supportsRecording({ navigator: { mediaDevices } })).toBe(false);
    expect(supportsRecording({ MediaRecorder: recorder })).toBe(false);
    expect(supportsRecording({ MediaRecorder: recorder, navigator: {} })).toBe(false);
    expect(supportsRecording(null)).toBe(false);
  });

  it('builds a safe filename from the question id and base MIME', () => {
    const webm = new Blob([], { type: 'audio/webm;codecs=opus' });
    const mp3 = new Blob([], { type: 'audio/mpeg' });
    const unknown = new Blob([], { type: 'audio/mp4' });

    expect(buildRecordingFilename('e6', webm)).toBe('speaking-e6.webm');
    expect(buildRecordingFilename('e6', mp3)).toBe('speaking-e6.mp3');
    expect(buildRecordingFilename('../../etc/passwd', webm)).toBe('speaking-etcpasswd.webm');
    expect(buildRecordingFilename('', webm)).toBe('speaking-answer.webm');
    expect(buildRecordingFilename('e6', unknown)).toBe('speaking-e6.webm');
  });

  it('accepts only stored upload capability URLs', () => {
    expect(isUploadedAudioUrl(VALID_URL)).toBe(true);
    expect(isUploadedAudioUrl('/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.mp3')).toBe(
      true
    );
    expect(isUploadedAudioUrl(VALID_URL.toUpperCase())).toBe(true);

    for (const value of [
      'https://example.com/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm',
      '/uploads/audio/../../etc/passwd.webm',
      '/uploads/audio/answer.webm',
      '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.mp4',
      '/uploads/audio/3f0c3a2e-1b6c-4f1f-9c2a-0d5e7a8b9c10.webm?x=1',
      'javascript:alert(1)',
      null,
      42,
    ]) {
      expect(isUploadedAudioUrl(value)).toBe(false);
    }
  });
});
