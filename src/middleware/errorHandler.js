/**
 * errorHandler.js — the single place where errors become HTTP responses.
 * Public message = generic. Details (stack traces) go ONLY to the server console.
 */
const { ZodError } = require('zod');
const { AppError } = require('../errors');

function notFound(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
}

// Express recognises an error handler by its 4 arguments. Keep all 4!
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // 1) Our own expected errors.
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message } });
  }
  // 2) Input did not match the schema. Field names/messages are safe to show.
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: 'INVALID_INPUT',
        message: 'Invalid input',
        issues: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      },
    });
  }
  // 3) express.json() problems.
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request too large' } });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Body is not valid JSON' } });
  }
  // 4) Anything else = our bug. Log details privately, answer generically.
  console.error(`[${req.correlationId}] Unexpected error:`, err);
  return res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
}

module.exports = { notFound, errorHandler };
