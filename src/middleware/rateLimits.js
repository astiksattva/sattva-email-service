/**
 * rateLimits.js — limits how many requests one source may make per minute.
 *
 * Three layers (from the plan):
 *   global  = whole service (protects your Gmail/MSG91 quota)
 *   perIp   = one visitor address
 *   perProject = one website (a single abused site can't eat everything)
 *
 * NOTE: counters live in memory. Fine for one local/VPS process. If you ever run
 * several copies of the app, move counters to Redis.
 */
const rateLimit = require('express-rate-limit');
const { config } = require('../config/env');

const tooMany = (req, res) =>
  res.status(429).json({
    error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again shortly.' },
  });

const base = { windowMs: 60 * 1000, standardHeaders: 'draft-7', legacyHeaders: false, handler: tooMany };

const globalLimiter = rateLimit({ ...base, limit: config.RATE_GLOBAL_PER_MIN, keyGenerator: () => 'global' });

// Default key is the client IP (handles IPv6 correctly).
const perIpLimiter = rateLimit({ ...base, limit: config.RATE_IP_PER_MIN });

const perProjectLimiter = rateLimit({
  ...base,
  limit: config.RATE_PROJECT_PER_MIN,
  // Needs the JSON body parsed first. Cut to 36 chars so junk can't bloat memory.
  keyGenerator: (req) => `project:${String((req.body && req.body.projectId) || 'none').slice(0, 36)}`,
});

module.exports = { globalLimiter, perIpLimiter, perProjectLimiter };
