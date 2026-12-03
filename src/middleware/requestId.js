/**
 * requestId.js — gives every request a unique "correlation id".
 * It is returned in the X-Request-Id header and saved in email_logs,
 * so one problem report can be traced through logs.
 */
const { randomUUID } = require('crypto');

module.exports = function requestId(req, res, next) {
  req.correlationId = randomUUID();
  res.setHeader('X-Request-Id', req.correlationId);
  next();
};
