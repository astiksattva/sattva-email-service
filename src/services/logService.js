/**
 * logService.js — saves one row per send attempt + reads usage numbers.
 * We never store the visitor's message, tokens, or any secret here.
 */
const { pool } = require('../db/pool');
const { config } = require('../config/env');

async function record({ correlationId, projectId, provider, status, errorCategory = null, messageId = null }) {
  try {
    await pool.query(
      `INSERT INTO email_logs (correlation_id, project_id, provider, status, error_category, provider_message_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [correlationId, projectId, provider, status, errorCategory, messageId]
    );
  } catch (err) {
    // Logging must never break the visitor's request.
    console.error(`[${correlationId}] Could not write email_log:`, err.message);
  }
  console.log(JSON.stringify({ at: new Date().toISOString(), correlationId, projectId, provider, status, errorCategory }));
}

/** Successful sends in the last 24h for one provider (Gmail's limit is per rolling day). */
async function sentLast24h(provider) {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS n FROM email_logs
      WHERE provider = ? AND status = 'sent' AND created_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR)`,
    [provider]
  );
  return Number(rows[0].n);
}

async function usageSummary() {
  const [perProvider] = await pool.query(
    `SELECT provider, status, COUNT(*) AS n FROM email_logs
      WHERE created_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR) GROUP BY provider, status`
  );
  const [perProject] = await pool.query(
    `SELECT project_id, COUNT(*) AS n FROM email_logs
      WHERE status = 'sent' AND created_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR)
      GROUP BY project_id ORDER BY n DESC`
  );
  const gmailSent = await sentLast24h('gmail_smtp');
  return {
    last24h: { perProvider, perProject },
    gmail: {
      sentLast24h: gmailSent,
      ourDailyCap: config.GMAIL_DAILY_CAP,
      googleLimit: 500,
      percentOfOurCap: Math.round((gmailSent / config.GMAIL_DAILY_CAP) * 100),
    },
  };
}

async function recent(limit = 100, projectId = null) {
  const lim = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const [rows] = projectId
    ? await pool.query('SELECT * FROM email_logs WHERE project_id = ? ORDER BY id DESC LIMIT ?', [projectId, lim])
    : await pool.query('SELECT * FROM email_logs ORDER BY id DESC LIMIT ?', [lim]);
  return rows;
}

module.exports = { record, sentLast24h, usageSummary, recent };
