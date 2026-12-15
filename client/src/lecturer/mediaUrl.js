const STORED_AUDIO_URL_PATTERN =
  /^\/uploads\/audio\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp3|webm)$/i;

/**
 * Stored `mediaUrl` values are student-supplied strings. Only a server-minted
 * upload path may become an audio source.
 *
 * @param {unknown} mediaUrl
 * @returns {string | null}
 */
export function resolveAudioUrl(mediaUrl) {
  if (typeof mediaUrl !== 'string') {
    return null;
  }

  const trimmed = mediaUrl.trim();

  if (!STORED_AUDIO_URL_PATTERN.test(trimmed)) {
    return null;
  }

  const baseUrl = (import.meta.env?.VITE_API_URL ?? '').replace(/\/$/, '');

  return `${baseUrl}${trimmed}`;
}
