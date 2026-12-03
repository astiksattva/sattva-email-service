/**
 * adminAuth.js — protects /api/v1/admin/* with a secret key.
 * The owner sends header:  X-Admin-Key: <ADMIN_API_KEY from .env>
 */
const crypto = require('crypto');
const { config } = require('../config/env');
const { AppError } = require('../errors');

module.exports = function adminAuth(req, res, next) {
  const supplied = String(req.get('X-Admin-Key') || '');
  // Compare HASHES with timingSafeEqual: equal length, and no timing leak
  // that would let an attacker guess the key one character at a time.
  const a = crypto.createHash('sha256').update(supplied).digest();
  const b = crypto.createHash('sha256').update(config.ADMIN_API_KEY).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Unauthorized'));
  }
  next();
};
