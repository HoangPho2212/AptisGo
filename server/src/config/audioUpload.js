const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const multer = require('multer');

/** 10 MB is 10,485,760 bytes and is inclusive at the boundary. */
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const AUDIO_FIELD_NAME = 'audio';
const PUBLIC_AUDIO_PATH = '/uploads/audio';

/**
 * `audio/mp3` is an explicit alias of `audio/mpeg`: MediaRecorder and some
 * operating systems label MP3 files that way, and the file is still an MP3.
 */
const AUDIO_MIME_EXTENSIONS = Object.freeze({
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/webm': '.webm',
});

const DEFAULT_AUDIO_UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads', 'audio');

/**
 * A rejected upload that is the caller's fault. The central error handler maps
 * it to `400 Validation failed`.
 */
class AudioUploadError extends Error {
  /**
   * @param {string} message
   * @param {number} [statusCode]
   */
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'AudioUploadError';
    this.statusCode = statusCode;
  }
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string} absolute directory that stores uploaded recordings
 */
function resolveUploadDir(env = process.env) {
  const configured = env.AUDIO_UPLOAD_DIR;

  if (typeof configured === 'string' && configured.trim() !== '') {
    return path.resolve(configured.trim());
  }

  return DEFAULT_AUDIO_UPLOAD_DIR;
}

/**
 * Strip MIME parameters and casing so `audio/webm;codecs=opus` is treated as
 * the WebM container it is.
 *
 * @param {unknown} mimeType
 * @returns {string}
 */
function normalizeMimeType(mimeType) {
  if (typeof mimeType !== 'string') {
    return '';
  }

  return mimeType.split(';')[0].trim().toLowerCase();
}

/**
 * @param {unknown} mimeType
 * @returns {'.mp3' | '.webm' | null}
 */
function extensionForMimeType(mimeType) {
  return AUDIO_MIME_EXTENSIONS[normalizeMimeType(mimeType)] ?? null;
}

/**
 * The client name is never used. A UUID removes traversal, collisions, and
 * accidental PII in one rule.
 *
 * @param {unknown} mimeType
 * @returns {string | null}
 */
function buildAudioFilename(mimeType) {
  const extension = extensionForMimeType(mimeType);

  if (!extension) {
    return null;
  }

  return `${crypto.randomUUID()}${extension}`;
}

/**
 * @param {{ uploadDir?: string }} [options]
 * @returns {import('multer').Multer}
 */
function createAudioUpload({ uploadDir = resolveUploadDir() } = {}) {
  const storage = multer.diskStorage({
    destination(_request, _file, callback) {
      fs.mkdir(uploadDir, { recursive: true }, (error) => {
        if (error) {
          callback(error);
          return;
        }

        callback(null, uploadDir);
      });
    },
    filename(_request, file, callback) {
      const filename = buildAudioFilename(file.mimetype);

      if (!filename) {
        callback(new AudioUploadError('audio must be an MP3 or WebM file'));
        return;
      }

      callback(null, filename);
    },
  });

  return multer({
    storage,
    limits: { fileSize: MAX_AUDIO_BYTES, files: 1 },
    fileFilter(_request, file, callback) {
      if (extensionForMimeType(file.mimetype) === null) {
        callback(new AudioUploadError('audio must be an MP3 or WebM file'));
        return;
      }

      callback(null, true);
    },
  });
}

const AUDIO_UPLOAD_DIR = resolveUploadDir();
const audioUploadSingle = createAudioUpload({ uploadDir: AUDIO_UPLOAD_DIR }).single(
  AUDIO_FIELD_NAME
);

module.exports = {
  AUDIO_FIELD_NAME,
  AUDIO_MIME_EXTENSIONS,
  AUDIO_UPLOAD_DIR,
  AudioUploadError,
  MAX_AUDIO_BYTES,
  PUBLIC_AUDIO_PATH,
  audioUploadSingle,
  buildAudioFilename,
  createAudioUpload,
  extensionForMimeType,
  normalizeMimeType,
  resolveUploadDir,
};
