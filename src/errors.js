/**
 * errors.js — one error type for "expected" failures.
 *
 * Throw `new AppError(status, code, message)` anywhere. The error handler
 * (middleware/errorHandler.js) turns it into a clean JSON response.
 * `message` is PUBLIC (the visitor may see it) — keep it generic, no secrets.
 */
class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status; // HTTP status, e.g. 400, 403, 429
    this.code = code;     // short machine-readable code, e.g. "CAPTCHA_FAILED"
  }
}
module.exports = { AppError };
