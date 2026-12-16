const AI_TIMEOUT_MS = 20000;
const AI_MAX_RETRIES = 1;
const ALLOWED_ROLES = Object.freeze(['system', 'user', 'assistant']);
const ERROR_DETAIL_LIMIT = 300;

class AiProviderError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, status?: number, retryable?: boolean, attempts?: number }} [details]
   */
  constructor(message, details = {}) {
    super(message);
    this.name = 'AiProviderError';
    this.code = details.code ?? 'AI_ERROR';
    this.status = details.status ?? null;
    this.retryable = details.retryable === true;
    this.attempts = details.attempts ?? 0;
  }
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ enabled: boolean, baseUrl: string, apiKey: string, model: string, timeoutMs: number }}
 */
function resolveAiConfig(env = process.env) {
  const source = env && typeof env === 'object' ? env : {};
  const enabledValue = source.AI_ENABLED;
  let enabled = false;

  if (enabledValue === true || enabledValue === 1) {
    enabled = true;
  } else if (typeof enabledValue === 'string') {
    const normalized = enabledValue.trim().toLowerCase();

    enabled = normalized === 'true' || normalized === '1';
  }

  return {
    enabled,
    baseUrl: typeof source.AI_BASE_URL === 'string' ? source.AI_BASE_URL.trim() : '',
    apiKey: typeof source.AI_API_KEY === 'string' ? source.AI_API_KEY.trim() : '',
    model: typeof source.AI_MODEL === 'string' ? source.AI_MODEL.trim() : '',
    timeoutMs: AI_TIMEOUT_MS,
  };
}

/**
 * @param {string} baseUrl
 * @returns {string}
 */
function buildChatCompletionsUrl(baseUrl) {
  const trimmed = String(baseUrl ?? '')
    .trim()
    .replace(/\/+$/, '');

  if (trimmed.endsWith('/chat/completions')) {
    return trimmed;
  }

  return `${trimmed}/chat/completions`;
}

/**
 * @param {ReturnType<typeof resolveAiConfig>} config
 * @returns {void}
 */
function assertAiConfig(config) {
  if (!config.enabled) {
    throw new AiProviderError('AI provider is disabled.', { code: 'AI_DISABLED' });
  }

  if (!config.baseUrl) {
    throw new AiProviderError('AI_BASE_URL is required when AI_ENABLED is true.', {
      code: 'AI_CONFIG',
    });
  }

  if (!config.model) {
    throw new AiProviderError('AI_MODEL is required when AI_ENABLED is true.', {
      code: 'AI_CONFIG',
    });
  }

  let parsed;

  try {
    parsed = new URL(config.baseUrl);
  } catch {
    throw new AiProviderError('AI_BASE_URL must be a valid http(s) URL.', {
      code: 'AI_CONFIG',
    });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AiProviderError('AI_BASE_URL must be a valid http(s) URL.', {
      code: 'AI_CONFIG',
    });
  }
}

/**
 * @param {unknown} messages
 * @returns {void}
 */
function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new AiProviderError('messages must be a non-empty array.', {
      code: 'AI_INVALID_REQUEST',
    });
  }

  messages.forEach((message, index) => {
    if (
      message === null ||
      typeof message !== 'object' ||
      Array.isArray(message) ||
      !ALLOWED_ROLES.includes(message.role)
    ) {
      throw new AiProviderError(
        `messages[${index}].role must be one of: ${ALLOWED_ROLES.join(', ')}.`,
        { code: 'AI_INVALID_REQUEST' }
      );
    }

    if (typeof message.content !== 'string' || message.content.trim() === '') {
      throw new AiProviderError(`messages[${index}].content must be a non-empty string.`, {
        code: 'AI_INVALID_REQUEST',
      });
    }
  });
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function collapseWhitespace(value) {
  return String(value).replace(/\s+/g, ' ').trim();
}

/**
 * @param {string} value
 * @returns {string}
 */
function truncate(value) {
  return value.length > ERROR_DETAIL_LIMIT ? value.slice(0, ERROR_DETAIL_LIMIT) : value;
}

/**
 * @param {Response | object} response
 * @returns {Promise<string>}
 */
async function readErrorDetail(response) {
  let text = '';

  try {
    if (typeof response?.text === 'function') {
      text = await response.text();
    } else if (typeof response?.json === 'function') {
      text = JSON.stringify(await response.json());
    }
  } catch {
    return '';
  }

  if (typeof text !== 'string' || text.trim() === '') {
    return '';
  }

  try {
    const parsed = JSON.parse(text);
    const candidate = parsed?.error?.message ?? parsed?.error ?? parsed?.message;

    if (typeof candidate === 'string' && candidate.trim() !== '') {
      return truncate(collapseWhitespace(candidate));
    }
  } catch {
    // Plain-text provider errors are still readable after whitespace collapse.
  }

  return truncate(collapseWhitespace(text));
}

/**
 * @param {number} status
 * @param {string} detail
 * @returns {AiProviderError}
 */
function createHttpError(status, detail) {
  if (status === 401 || status === 403) {
    return new AiProviderError(`AI provider rejected the credentials (HTTP ${status}).`, {
      status,
      code: 'AI_AUTH',
      retryable: false,
    });
  }

  const suffix = detail ? `: ${detail}` : '';

  if (status === 429) {
    return new AiProviderError(`AI provider rate limited the request (HTTP 429)${suffix}`, {
      status,
      code: 'AI_RATE_LIMITED',
      retryable: true,
    });
  }

  if (status >= 500) {
    return new AiProviderError(`AI provider is unavailable (HTTP ${status})${suffix}`, {
      status,
      code: 'AI_UNAVAILABLE',
      retryable: true,
    });
  }

  return new AiProviderError(`AI provider rejected the request (HTTP ${status})${suffix || '.'}`, {
    status,
    code: 'AI_REQUEST_REJECTED',
    retryable: false,
  });
}

/**
 * @param {object} data
 * @returns {string | undefined}
 */
function extractContent(data) {
  const content = data?.choices?.[0]?.message?.content;

  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') {
          return part;
        }

        return part && typeof part.text === 'string' ? part.text : '';
      })
      .join('');
  }

  return undefined;
}

/**
 * One HTTP attempt with its own timeout/AbortController.
 *
 * @param {{
 *   url: string,
 *   headers: Record<string, string>,
 *   body: string,
 *   fetchImpl: typeof fetch,
 *   timeoutMs: number,
 *   attempt: number
 * }} request
 * @returns {Promise<string>}
 */
async function requestOnce({ url, headers, body, fetchImpl, timeoutMs, attempt }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;

  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted || error?.name === 'AbortError') {
      throw new AiProviderError(`AI provider request timed out after ${timeoutMs} ms.`, {
        code: 'AI_TIMEOUT',
        retryable: false,
        attempts: attempt,
      });
    }

    const reason =
      typeof error?.message === 'string' && error.message.trim() !== ''
        ? truncate(collapseWhitespace(error.message))
        : 'unknown error';

    throw new AiProviderError(`AI provider request failed: ${reason}`, {
      code: 'AI_NETWORK',
      retryable: false,
      attempts: attempt,
    });
  } finally {
    clearTimeout(timer);
  }

  const status = Number(response?.status);
  const ok =
    response?.ok === true ||
    (response?.ok === undefined && Number.isInteger(status) && status >= 200 && status < 300);

  if (!ok) {
    const detail = await readErrorDetail(response);
    const error = createHttpError(Number.isFinite(status) ? status : 0, detail);

    error.attempts = attempt;
    throw error;
  }

  let data;

  try {
    if (typeof response.json !== 'function') {
      throw new Error('missing json parser');
    }

    data = await response.json();
  } catch {
    throw new AiProviderError('AI provider returned an invalid response.', {
      code: 'AI_INVALID_RESPONSE',
      retryable: false,
      attempts: attempt,
    });
  }

  const content = extractContent(data);

  if (content === undefined) {
    throw new AiProviderError('AI provider returned an invalid response.', {
      code: 'AI_INVALID_RESPONSE',
      retryable: false,
      attempts: attempt,
    });
  }

  return content;
}

/**
 * Call an OpenAI-compatible chat completions endpoint. One immediate retry is
 * performed only for HTTP 429/5xx; every attempt has a 20 s default timeout.
 *
 * @param {Array<{ role: 'system' | 'user' | 'assistant', content: string }>} messages
 * @param {{
 *   env?: NodeJS.ProcessEnv,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 *   maxTokens?: number,
 *   temperature?: number
 * }} [options]
 * @returns {Promise<string>} assistant message content
 */
async function chatCompletion(messages, options = {}) {
  const config = resolveAiConfig(options.env);

  assertAiConfig(config);
  validateMessages(messages);

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  if (typeof fetchImpl !== 'function') {
    throw new AiProviderError('AI provider runtime requires fetch.', { code: 'AI_RUNTIME' });
  }

  const timeoutMs =
    Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : config.timeoutMs;
  const url = buildChatCompletionsUrl(config.baseUrl);
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  const payload = {
    model: config.model,
    messages,
  };

  if (Number.isFinite(options.maxTokens)) {
    payload.max_tokens = options.maxTokens;
  }

  if (Number.isFinite(options.temperature)) {
    payload.temperature = options.temperature;
  }

  const body = JSON.stringify(payload);
  let attempt = 0;

  while (attempt <= AI_MAX_RETRIES) {
    attempt += 1;

    try {
      return await requestOnce({ url, headers, body, fetchImpl, timeoutMs, attempt });
    } catch (error) {
      if (error instanceof AiProviderError) {
        error.attempts = error.attempts || attempt;

        if (error.retryable === true && attempt <= AI_MAX_RETRIES) {
          continue;
        }
      }

      throw error;
    }
  }

  throw new AiProviderError('AI provider request failed.', { code: 'AI_NETWORK' });
}

/**
 * Health probe: disabled returns immediately; enabled performs one minimal real
 * chat call and reports reachability without leaking provider errors.
 *
 * @param {{ env?: NodeJS.ProcessEnv, fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{ enabled: boolean, model: string | null, reachable: boolean }>}
 */
async function checkAiHealth(options = {}) {
  const config = resolveAiConfig(options.env);
  const model = config.model || null;

  if (!config.enabled) {
    return { enabled: false, model, reachable: false };
  }

  try {
    await chatCompletion([{ role: 'user', content: 'Reply with OK.' }], {
      ...options,
    });

    return { enabled: true, model, reachable: true };
  } catch {
    return { enabled: true, model, reachable: false };
  }
}

module.exports = {
  AI_MAX_RETRIES,
  AI_TIMEOUT_MS,
  AiProviderError,
  buildChatCompletionsUrl,
  chatCompletion,
  checkAiHealth,
  resolveAiConfig,
};
