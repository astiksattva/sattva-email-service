/**
 * tokenService.js — the application's one-time "submission token".
 *
 * Flow: CAPTCHA passes -> we issue(token) -> website sends token with the form
 * -> we consume(token) exactly once.
 *
 * We store only the SHA-256 hash. Even if the database leaks, the stored values
 * cannot be used as tokens.
 */
const crypto = require('crypto');
const { pool } = require('../db/pool');
const { config } = require('../config/env');

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

/** Create a token for (project, origin). Returns the RAW token — only time it exists in the clear. */
async function issue(projectId, origin) {
  const raw = crypto.randomBytes(32).toString('base64url'); // 256 bits of randomness
  await pool.query(
    `INSERT INTO submission_tokens (token_hash, project_id, origin, expires_at)
     VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND))`,
    [sha256(raw), projectId, origin, config.TOKEN_TTL_SECONDS]
  );
  return { token: raw, expiresInSeconds: config.TOKEN_TTL_SECONDS };
}

/**
 * Use the token up. Returns true only for the FIRST valid use.
 *
 * ONE atomic UPDATE does every check at once:
 *   token exists + matches project + matches origin + not used + not expired.
 * If two requests race with the same token, MySQL lets only one UPDATE change the
 * row (affectedRows = 1); the other gets 0. That blocks replay attacks.
 */
async function consume(rawToken, projectId, origin) {
  if (typeof rawToken !== 'string' || rawToken.length < 20 || rawToken.length > 200) return false;
  const [result] = await pool.query(
    `UPDATE submission_tokens
        SET used = 1
      WHERE token_hash = ? AND project_id = ? AND origin = ?
        AND used = 0 AND expires_at > UTC_TIMESTAMP()`,
    [sha256(rawToken), projectId, origin]
  );
  return result.affectedRows === 1;
}

/** Housekeeping: MySQL has no auto-expiry, so we delete old rows ourselves. */
async function deleteOld() {
  await pool.query('DELETE FROM submission_tokens WHERE expires_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 HOUR)');
}

function startCleanupTimer() {
  const timer = setInterval(() => deleteOld().catch((e) => console.error('Token cleanup failed:', e.message)), 10 * 60 * 1000);
  timer.unref(); // don't keep the process alive just for this timer
  return timer;
}

module.exports = { issue, consume, deleteOld, startCleanupTimer };
