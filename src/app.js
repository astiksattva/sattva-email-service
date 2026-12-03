/**
 * app.js — builds the Express app (without starting it; server.js does that,
 * which lets tests use the app directly).
 *
 * Request path:  security headers -> request id -> global limit -> CORS ->
 *                JSON parser (32KB max) -> routes -> error handler
 */
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { config } = require('./config/env');
const { pool } = require('./db/pool');
const requestId = require('./middleware/requestId');
const adminAuth = require('./middleware/adminAuth');
const { globalLimiter } = require('./middleware/rateLimits');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', config.TRUST_PROXY); // so req.ip is the visitor's IP when behind a proxy

app.use(helmet());      // safe default security headers
app.use(requestId);
app.use(globalLimiter);

// ---------- CORS (restrictive) ----------
// A browser asks "may JS on site X read your answer?". We say yes only if X is in
// SOME active project's allowlist. (The exact per-project check happens in the route.)
app.use(
  '/api/v1/forms',
  cors({
    origin: async (origin, callback) => {
      if (!origin) return callback(null, false); // not a browser cross-site call
      try {
        const [rows] = await pool.query(
          'SELECT 1 FROM projects WHERE is_active = 1 AND JSON_CONTAINS(allowed_origins, JSON_QUOTE(?)) LIMIT 1',
          [origin]
        );
        callback(null, rows.length > 0);
      } catch (err) {
        callback(err);
      }
    },
    methods: ['POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Submission-Token'],
    maxAge: 600,
  })
);

app.use(express.json({ limit: '32kb' })); // reject bigger bodies

app.get('/health', (req, res) => res.json({ ok: true }));

app.use('/api/v1/forms', require('./routes/forms'));
app.use('/api/v1/admin', adminAuth, require('./routes/admin'));

// Local demo page (never served in production).
if (!config.isProduction) {
  app.use('/demo', express.static(path.join(__dirname, '../examples'), {
    // helmet's strict CSP would block the Turnstile script; relax for the demo folder only
    setHeaders: (res) => res.removeHeader('Content-Security-Policy'),
  }));
}

app.use(notFound);
app.use(errorHandler);

module.exports = { app };
