// Shared HTTP helpers for platform modules: typed errors, async wrapper, validation, pagination.
const { validationResult } = require('express-validator');

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
    this.expose = status < 500;
  }
}

const badRequest = (msg, code) => new HttpError(400, msg, code);
const unauthorized = (msg = 'Please sign in to continue') => new HttpError(401, msg, 'auth_required');
const forbidden = (msg = 'You do not have permission to do that', code = 'forbidden') => new HttpError(403, msg, code);
// Used for private resources the viewer may not know exist — never reveal existence.
const notFound = (msg = 'Not found') => new HttpError(404, msg, 'not_found');
const conflict = (msg, code) => new HttpError(409, msg, code);
const tooMany = (msg = 'Slow down a little and try again') => new HttpError(429, msg, 'rate_limited');

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Run after express-validator chains.
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const first = errors.array()[0];
    return res.status(400).json({ error: first.msg, field: first.path, code: 'validation' });
  }
  next();
};

// Error handler for /api platform routes: consistent JSON, no internals.
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err instanceof HttpError || (err.status && err.status < 500)) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request is too large' });
  }
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'File is too large' });
  }
  console.error('[platform]', req.method, req.originalUrl, err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
};

const clampInt = (value, { min, max, fallback }) => {
  const n = parseInt(value, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

const pageParams = (query, { defaultLimit = 20, maxLimit = 50 } = {}) => {
  const limit = clampInt(query.limit, { min: 1, max: maxLimit, fallback: defaultLimit });
  const offset = clampInt(query.offset, { min: 0, max: 10000, fallback: 0 });
  return { limit, offset };
};

const parseJson = (value, fallback) => {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

module.exports = {
  HttpError, badRequest, unauthorized, forbidden, notFound, conflict, tooMany,
  asyncHandler, validate, errorHandler, clampInt, pageParams, parseJson,
};
