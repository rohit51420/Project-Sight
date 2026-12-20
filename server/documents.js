import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import { fork } from 'node:child_process';
import { TextDecoder } from 'node:util';
import multer from 'multer';
import { fail } from './validation.js';

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_EXTRACTED_TEXT = 100000;
const MAX_ACTIVE_PARSERS = 2;
const PARSER_TIMEOUT_MS = 60000;
const MAX_ACTIVE_UPLOADS = 2;

let activeParsers = 0;
let activeUploads = 0;

export function getDocumentMetrics() {
  return {
    activeUploads,
    maxUploads: MAX_ACTIVE_UPLOADS,
    activeParsers,
    maxParsers: MAX_ACTIVE_PARSERS
  };
}

export function limitUploads(req, res, next) {
  if (activeUploads >= MAX_ACTIVE_UPLOADS) {
    return res.status(503).json({
      success: false,
      message: 'Upload capacity reached. Try again later.',
      errors: []
    });
  }

  activeUploads++;

  let released = false;
  let processing = false;
  let streamClosed = false;

  function releaseIfIdle() {
    if (released || processing || !streamClosed) return;
    released = true;
    activeUploads = Math.max(0, activeUploads - 1);
    res.removeListener('finish', onStreamDone);
    res.removeListener('close', onStreamDone);
  }

  function onStreamDone() {
    streamClosed = true;
    releaseIfIdle();
  }

  req._uploadSlot = {
    beginWork() {
      processing = true;
    },
    endWork() {
      processing = false;
      streamClosed = true;
      releaseIfIdle();
    }
  };

  res.once('finish', onStreamDone);
  res.once('close', onStreamDone);

  next();
}

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_BYTES,
    files: 1,
    parts: 4
  }
});

export function runUpload(middleware) {
  return (req, res, next) => {
    req._uploadSlot?.beginWork();
    let ended = false;
    let clientDisconnected = false;
    const onAbort = () => {
      clientDisconnected = true;
    };
    const onResClose = () => {
      if (!res.writableFinished) clientDisconnected = true;
    };
    const finishWork = () => {
      if (ended) return;
      ended = true;
      req.removeListener('aborted', onAbort);
      res.removeListener('close', onResClose);
      req._uploadSlot?.endWork();
    };
    req._isUploadAborted = () => clientDisconnected || Boolean(req.socket?.destroyed) || res.destroyed;
    req.once('aborted', onAbort);
    res.once('close', onResClose);
    res.once('finish', finishWork);
    try {
      middleware(req, res, err => {
        if (err) {
          finishWork();
          return next(err);
        }
        if (req._isUploadAborted() || res.writableEnded) {
          finishWork();
          return;
        }
        req._finishUploadWork = finishWork;
        next();
      });
    } catch (error) {
      finishWork();
      next(error);
    }
  };
}

const allowed = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain'
};

function validUtf8(buffer) {
  try {
    if (buffer.includes(0)) return false;
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

export function document(file) {
  if (!file) fail(400, 'Select a document.');

  const safeName = file.originalname
    .replace(/[^\p{L}\p{N}._ -]/gu, '')
    .replace(/[\\/]/g, '')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 250) || 'document';

  const extension = extname(safeName).toLowerCase();
  const b = file.buffer;

  if (!Buffer.isBuffer(b) || !b.length) {
    fail(415, 'Upload a valid document.');
  }

  if (b.length > MAX_FILE_BYTES) {
    fail(413, 'File exceeds the upload size limit.');
  }

  const signature = {
    '.pdf': () => b.subarray(0, 5).toString() === '%PDF-',
    '.doc': () => b.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1',
    '.docx': () => b.subarray(0, 4).toString('hex') === '504b0304',
    '.txt': () => validUtf8(b)
  };

  if (!Object.hasOwn(allowed, extension) || !signature[extension]()) {
    fail(415, 'Upload a valid PDF, DOC, DOCX or UTF-8 text document.');
  }

  return {
    name: safeName,
    type: allowed[extension],
    extension,
    size: b.length,
    status: 'Uploaded',
    contentSha256: createHash('sha256').update(b).digest('hex'),
    content: b.toString('base64')
  };
}

function parserError(message, status) {
  return Object.assign(new Error(message), { status });
}

export async function extract(doc, options = {}) {
  if (activeParsers >= MAX_ACTIVE_PARSERS) {
    throw parserError('Document parser capacity reached. Try again later.', 503);
  }

  const timeoutMs = options.timeoutMs ?? PARSER_TIMEOUT_MS;
  const workerPath = options.workerUrl ?? new URL('./documentWorker.js', import.meta.url);
  const signal = options.signal;

  if (signal?.aborted) {
    throw parserError('Document parsing was cancelled.', 499);
  }

  activeParsers++;

  return new Promise((resolve, reject) => {
    let worker;
    let timeout;
    let killGuard;
    let outcome;
    let released = false;

    function release() {
      if (released) return;
      released = true;
      clearTimeout(timeout);
      clearTimeout(killGuard);
      signal?.removeEventListener('abort', onAbort);
      activeParsers = Math.max(0, activeParsers - 1);
    }

    function finish(error, text) {
      if (outcome) return;
      outcome = { error, text };
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);

      if (worker && !worker.killed) {
        try {
          worker.kill('SIGKILL');
        } catch {
          // Worker already exited
        }
        killGuard = setTimeout(() => {
          release();
          reject(outcome.error ?? parserError('Document parsing stopped unexpectedly.', 422));
        }, 1500);
      }
    }

    function onAbort() {
      finish(parserError('Document parsing was cancelled.', 499));
    }

    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      worker = fork(
        workerPath,
        [],
        {
          stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
          execArgv: ['--max-old-space-size=128'],
          env: { NODE_ENV: 'production' },
          windowsHide: true
        }
      );
    } catch {
      release();
      reject(parserError('Document parser could not start.', 503));
      return;
    }

    worker.once('message', message => {
      if (
        message?.ok === true &&
        typeof message.text === 'string' &&
        message.text.length <= MAX_EXTRACTED_TEXT
      ) {
        finish(null, message.text);
      } else {
     console.error('Worker message failed:', {
       ok: message?.ok,
       error: message?.error,
       textLength: message?.text?.length,
       max: MAX_EXTRACTED_TEXT
     });
     finish(parserError('Document parsing failed or exceeded safe limits.', 422));
   }
    });

    worker.on('error', () => {
      finish(parserError('Document parser encountered an internal failure.', 503));
    });

    worker.once('close', () => {
      release();
      if (outcome) {
        if (outcome.error) reject(outcome.error);
        else resolve(outcome.text);
      } else {
        reject(parserError('Document parsing stopped unexpectedly.', 422));
      }
    });

    timeout = setTimeout(() => {
      finish(parserError('Document parsing timed out.', 504));
    }, timeoutMs);

    try {
      worker.send(
        {
          action: 'extract',
          doc: {
            extension: doc.extension,
            content: doc.content
          }
        },
        error => {
          if (error) {
            finish(parserError('Document parser communication failed.', 503));
          }
        }
      );
    } catch {
      finish(parserError('Document parser communication failed.', 503));
    }
  });
}

export function metadata({ content, ...doc }) {
  return doc;
}
