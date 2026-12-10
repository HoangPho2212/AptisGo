const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SECRET = 'audio-upload-route-secret-at-least-32-characters';
process.env.JWT_SECRET = SECRET;

const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aptisgo-audio-'));
process.env.AUDIO_UPLOAD_DIR = UPLOAD_DIR;

const app = require('../server/src/app');
const { MAX_AUDIO_BYTES, PUBLIC_AUDIO_PATH } = require('../server/src/config/audioUpload');
const { signAccessToken } = require('../server/src/utils/jwt');

const STUDENT_ID = '507f1f77bcf86cd7994390f1';
const LECTURER_ID = '507f1f77bcf86cd7994390f2';
const ADMIN_ID = '507f1f77bcf86cd7994390f3';

const UUID_FILE_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(mp3|webm)$/;

function tokenFor(role, id) {
  return signAccessToken({ _id: id, role }, { secret: SECRET });
}

const studentToken = tokenFor('student', STUDENT_ID);

async function withServer(run) {
  const server = app.listen(0, '127.0.0.1');

  try {
    await once(server, 'listening');
    const { port } = server.address();
    return await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

/**
 * @param {string} baseUrl
 * @param {string | null} token
 * @param {{
 *   bytes?: Buffer | null,
 *   mimeType?: string,
 *   filename?: string,
 *   field?: string,
 *   parts?: Array<{ bytes: Buffer, mimeType?: string, filename?: string, field?: string }>
 * }} [input]
 * @returns {Promise<Response>}
 */
function uploadRequest(baseUrl, token, input = {}) {
  const form = new FormData();
  const headers = {};

  if (Array.isArray(input.parts)) {
    for (const part of input.parts) {
      form.append(
        part.field ?? 'audio',
        new Blob([part.bytes], { type: part.mimeType ?? 'audio/mpeg' }),
        part.filename ?? 'answer.mp3'
      );
    }
  } else if (input.bytes) {
    form.append(
      input.field ?? 'audio',
      new Blob([input.bytes], { type: input.mimeType ?? 'audio/mpeg' }),
      input.filename ?? 'answer.mp3'
    );
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return fetch(`${baseUrl}/api/submissions/upload-audio`, {
    method: 'POST',
    headers,
    body: form,
  });
}

function storedFiles() {
  return fs.readdirSync(UPLOAD_DIR);
}

function clearUploads() {
  for (const name of storedFiles()) {
    fs.rmSync(path.join(UPLOAD_DIR, name), { recursive: true, force: true });
  }
}

test.beforeEach(clearUploads);

test.after(() => {
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
});

test('POST /api/submissions/upload-audio requires a bearer token', async () => {
  await withServer(async (baseUrl) => {
    const response = await uploadRequest(baseUrl, null, { bytes: Buffer.from('audio') });

    assert.equal(response.status, 401);
    assert.equal(response.headers.get('www-authenticate'), 'Bearer');
    assert.deepEqual(await response.json(), { error: 'Authentication required' });
    assert.deepEqual(storedFiles(), [], 'an unauthenticated request must not write a file');
  });
});

test('POST /api/submissions/upload-audio rejects lecturer and admin roles', async () => {
  await withServer(async (baseUrl) => {
    for (const [role, id] of [
      ['lecturer', LECTURER_ID],
      ['admin', ADMIN_ID],
    ]) {
      const response = await uploadRequest(baseUrl, tokenFor(role, id), {
        bytes: Buffer.from('audio'),
      });

      assert.equal(response.status, 403, `${role} must not upload a student recording`);
      assert.deepEqual(await response.json(), { error: 'Forbidden' });
    }

    assert.deepEqual(storedFiles(), []);
  });
});

test('POST /api/submissions/upload-audio requires the audio field', async () => {
  await withServer(async (baseUrl) => {
    const response = await uploadRequest(baseUrl, studentToken);

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: 'Validation failed',
      details: ['audio file is required'],
    });
    assert.deepEqual(storedFiles(), []);
  });
});

test('POST /api/submissions/upload-audio rejects unsupported MIME types', async () => {
  await withServer(async (baseUrl) => {
    for (const [mimeType, filename] of [
      ['text/html', 'answer.html'],
      ['application/pdf', 'answer.pdf'],
      ['video/webm', 'answer.webm'],
      ['audio/ogg', 'answer.ogg'],
    ]) {
      const response = await uploadRequest(baseUrl, studentToken, {
        bytes: Buffer.from('<html><script>alert(1)</script></html>'),
        mimeType,
        filename,
      });

      assert.equal(response.status, 400, `${mimeType} must be rejected`);
      assert.deepEqual(await response.json(), {
        error: 'Validation failed',
        details: ['audio must be an MP3 or WebM file'],
      });
    }

    assert.deepEqual(storedFiles(), [], 'a rejected MIME must not be persisted');
  });
});

test('POST /api/submissions/upload-audio rejects an unexpected file field', async () => {
  await withServer(async (baseUrl) => {
    const response = await uploadRequest(baseUrl, studentToken, {
      bytes: Buffer.from('audio'),
      field: 'file',
      filename: 'answer.mp3',
    });

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: 'Validation failed',
      details: ['unexpected file field "file"'],
    });
    assert.deepEqual(storedFiles(), []);
  });
});

test('POST /api/submissions/upload-audio accepts one file at a time', async () => {
  await withServer(async (baseUrl) => {
    const response = await uploadRequest(baseUrl, studentToken, {
      parts: [
        { bytes: Buffer.from('first'), filename: 'first.mp3' },
        { bytes: Buffer.from('second'), filename: 'second.mp3' },
      ],
    });

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: 'Validation failed',
      details: ['audio must be uploaded one file at a time'],
    });
    assert.deepEqual(storedFiles(), [], 'the first file must be removed when the second aborts');
  });
});

test('POST /api/submissions/upload-audio rejects a file over 10 MB', async () => {
  await withServer(async (baseUrl) => {
    const response = await uploadRequest(baseUrl, studentToken, {
      bytes: Buffer.alloc(MAX_AUDIO_BYTES + 1, 0x41),
      mimeType: 'audio/mpeg',
      filename: 'too-large.mp3',
    });

    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), {
      error: 'Audio file must not exceed 10MB',
    });
    assert.deepEqual(storedFiles(), [], 'an oversize upload must leave no partial file');
  });
});

test('POST /api/submissions/upload-audio accepts an MP3 at exactly 10 MB and serves it', async () => {
  const bytes = Buffer.alloc(MAX_AUDIO_BYTES, 0x41);

  await withServer(async (baseUrl) => {
    const response = await uploadRequest(baseUrl, studentToken, {
      bytes,
      mimeType: 'audio/mpeg',
      filename: 'answer.mp3',
    });
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.deepEqual(Object.keys(body), ['mediaUrl']);
    assert.match(body.mediaUrl, new RegExp(`^${PUBLIC_AUDIO_PATH}/[0-9a-f-]{36}\\.mp3$`));

    const storedName = body.mediaUrl.slice(PUBLIC_AUDIO_PATH.length + 1);
    assert.match(storedName, UUID_FILE_PATTERN);
    assert.deepEqual(storedFiles(), [storedName]);

    const storedBytes = fs.readFileSync(path.join(UPLOAD_DIR, storedName));
    assert.equal(storedBytes.length, MAX_AUDIO_BYTES);
    assert.equal(storedBytes.equals(bytes), true);

    const served = await fetch(`${baseUrl}${body.mediaUrl}`);

    assert.equal(served.status, 200);
    assert.match(served.headers.get('content-type') ?? '', /^audio\/mpeg/);
    assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(served.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.match(served.headers.get('cache-control') ?? '', /immutable/);
    assert.equal((await served.arrayBuffer()).byteLength, MAX_AUDIO_BYTES);
  });
});

test('POST /api/submissions/upload-audio accepts WebM with MIME parameters', async () => {
  const bytes = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02, 0x03, 0x04]);

  await withServer(async (baseUrl) => {
    const response = await uploadRequest(baseUrl, studentToken, {
      bytes,
      mimeType: 'audio/webm;codecs=opus',
      filename: 'recording.webm',
    });
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.match(body.mediaUrl, /\.webm$/);

    const storedName = body.mediaUrl.slice(PUBLIC_AUDIO_PATH.length + 1);
    assert.match(storedName, UUID_FILE_PATTERN);
    assert.equal(fs.readFileSync(path.join(UPLOAD_DIR, storedName)).equals(bytes), true);

    const served = await fetch(`${baseUrl}${body.mediaUrl}`);

    assert.equal(served.status, 200);
    assert.match(served.headers.get('content-type') ?? '', /^audio\/webm/);
  });
});

test('POST /api/submissions/upload-audio ignores unsafe client filenames', async () => {
  await withServer(async (baseUrl) => {
    for (const filename of ['../../etc/passwd.mp3', 'C:\\Windows\\evil.mp3', '..\\..\\evil.mp3']) {
      const response = await uploadRequest(baseUrl, studentToken, {
        bytes: Buffer.from('safe audio bytes'),
        mimeType: 'audio/mpeg',
        filename,
      });
      const body = await response.json();

      assert.equal(response.status, 201, `${filename} must be accepted as content`);
      assert.equal(body.mediaUrl.includes('passwd'), false);
      assert.equal(body.mediaUrl.includes('evil'), false);
      assert.equal(body.mediaUrl.includes('..'), false);

      const storedName = body.mediaUrl.slice(PUBLIC_AUDIO_PATH.length + 1);
      assert.match(storedName, UUID_FILE_PATTERN);
      assert.equal(storedFiles().includes(storedName), true);
    }
  });
});

test('GET /uploads/audio serves unknown and directory paths through the 404 handler', async () => {
  await withServer(async (baseUrl) => {
    const missing = await fetch(`${baseUrl}${PUBLIC_AUDIO_PATH}/missing.mp3`);

    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), {
      error: 'Not Found',
      path: `${PUBLIC_AUDIO_PATH}/missing.mp3`,
    });

    const directory = await fetch(`${baseUrl}${PUBLIC_AUDIO_PATH}/`);

    assert.equal(directory.status, 404, 'the mount must not expose a directory listing');
  });
});
