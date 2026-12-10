const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
  MAX_AUDIO_BYTES,
  AUDIO_FIELD_NAME,
  PUBLIC_AUDIO_PATH,
  AUDIO_MIME_EXTENSIONS,
  AudioUploadError,
  resolveUploadDir,
  normalizeMimeType,
  extensionForMimeType,
  buildAudioFilename,
  audioUploadSingle,
} = require('../server/src/config/audioUpload');

test('audio upload config: pins the 10 MB cap and public contract values', () => {
  assert.equal(MAX_AUDIO_BYTES, 10 * 1024 * 1024);
  assert.equal(MAX_AUDIO_BYTES, 10485760);
  assert.equal(AUDIO_FIELD_NAME, 'audio');
  assert.equal(PUBLIC_AUDIO_PATH, '/uploads/audio');
  assert.deepEqual(AUDIO_MIME_EXTENSIONS, {
    'audio/mpeg': '.mp3',
    'audio/mp3': '.mp3',
    'audio/webm': '.webm',
  });
});

test('audio upload config: resolves the default directory under server/uploads/audio', () => {
  const resolved = resolveUploadDir({});

  assert.equal(path.basename(resolved), 'audio');
  assert.equal(path.basename(path.dirname(resolved)), 'uploads');
  assert.equal(path.isAbsolute(resolved), true);
});

test('audio upload config: AUDIO_UPLOAD_DIR overrides the default', () => {
  assert.equal(
    resolveUploadDir({ AUDIO_UPLOAD_DIR: 'tmp/audio-recording' }),
    path.resolve('tmp/audio-recording')
  );
  assert.equal(
    resolveUploadDir({ AUDIO_UPLOAD_DIR: 'C:\\uploads\\audio' }),
    path.resolve('C:\\uploads\\audio')
  );
  assert.equal(
    resolveUploadDir({ AUDIO_UPLOAD_DIR: '   ' }).endsWith(path.join('uploads', 'audio')),
    true
  );
});

test('audio upload config: normalizes case and strips MIME parameters', () => {
  assert.equal(normalizeMimeType('audio/mpeg'), 'audio/mpeg');
  assert.equal(normalizeMimeType('AUDIO/MPEG'), 'audio/mpeg');
  assert.equal(normalizeMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeMimeType(' audio/webm ; codecs=opus '), 'audio/webm');
  assert.equal(normalizeMimeType(undefined), '');
  assert.equal(normalizeMimeType(null), '');
  assert.equal(normalizeMimeType(42), '');
});

test('audio upload config: maps only allowlisted MIME types to an extension', () => {
  assert.equal(extensionForMimeType('audio/mpeg'), '.mp3');
  assert.equal(extensionForMimeType('audio/mp3'), '.mp3');
  assert.equal(extensionForMimeType('audio/webm'), '.webm');
  assert.equal(extensionForMimeType('audio/webm;codecs=opus'), '.webm');

  for (const mimeType of [
    'text/html',
    'application/pdf',
    'video/webm',
    'audio/ogg',
    '',
    'audio/mpegx',
    undefined,
    42,
  ]) {
    assert.equal(extensionForMimeType(mimeType), null, `${String(mimeType)} must be rejected`);
  }
});

test('audio upload config: builds a UUID filename and never reuses the client name', () => {
  const mp3 = buildAudioFilename('audio/mpeg');
  const webm = buildAudioFilename('audio/webm;codecs=opus');
  const second = buildAudioFilename('audio/mpeg');

  assert.match(mp3, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.mp3$/);
  assert.match(webm, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webm$/);
  assert.notEqual(mp3, second, 'each upload must get a fresh name');
  assert.equal(buildAudioFilename('text/html'), null);
});

test('audio upload config: AudioUploadError is a 400 validation failure', () => {
  const error = new AudioUploadError('audio must be an MP3 or WebM file');

  assert.equal(error.name, 'AudioUploadError');
  assert.equal(error.message, 'audio must be an MP3 or WebM file');
  assert.equal(error.statusCode, 400);
  assert.ok(error instanceof Error);
});

test('audio upload config: exposes the single-file middleware', () => {
  assert.equal(typeof audioUploadSingle, 'function');
  assert.equal(audioUploadSingle.length, 3);
});
