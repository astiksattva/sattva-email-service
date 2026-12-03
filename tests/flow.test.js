/**
 * flow.test.js — end-to-end tests of the full flow, using a SEPARATE test database.
 * Cloudflare and the email provider are replaced by fakes (no internet, no real email).
 * Run:  npm test
 */
// --- test settings MUST be set before the app code is loaded ---
process.env.NODE_ENV = 'test';
process.env.DB_NAME = 'email_service_test';
process.env.ADMIN_API_KEY = 'test-admin-key-test-admin-key-123456';
process.env.DEFAULT_EMAIL_PROVIDER = 'console';
process.env.TURNSTILE_SECRET_DEFAULT = 'dummy-secret';
process.env.TURNSTILE_SKIP_HOSTNAME_CHECK = 'false';
process.env.RATE_IP_PER_MIN = '1000';
process.env.RATE_PROJECT_PER_MIN = '1000';
process.env.RATE_GLOBAL_PER_MIN = '10000';
process.env.GMAIL_DAILY_CAP = '2';

const { test, before, after, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { execSync } = require('child_process');
const path = require('path');

const ORIGIN = 'https://www.client-a.com';
const ADMIN = { 'X-Admin-Key': process.env.ADMIN_API_KEY, 'Content-Type': 'application/json' };
let server, base, pool, turnstile, consoleProvider, sentMessages, project;

before(async () => {
  execSync('node scripts/migrate.js', { cwd: path.join(__dirname, '..'), env: process.env, stdio: 'pipe' });
  ({ pool } = require('../src/db/pool'));
  turnstile = require('../src/services/turnstileService');
  consoleProvider = require('../src/providers/consoleProvider');
  const { app } = require('../src/app');
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  await pool.end();
});

beforeEach(async () => {
  mock.restoreAll();
  await pool.query('DELETE FROM email_logs');
  await pool.query('DELETE FROM submission_tokens');
  await pool.query('DELETE FROM projects');
  sentMessages = [];
  // Fake Cloudflare: token "good" passes and reports the hostname.
  mock.method(turnstile, 'verify', async ({ token }) => {
    if (token !== 'good') { const { AppError } = require('../src/errors'); throw new AppError(400, 'CAPTCHA_FAILED', 'x'); }
    return { hostname: 'www.client-a.com' };
  });
  // Fake provider: remember the message instead of printing it.
  mock.method(consoleProvider, 'send', async (m) => { sentMessages.push(m); return { messageId: 'fake-1' }; });
  const res = await fetch(`${base}/api/v1/admin/projects`, {
    method: 'POST', headers: ADMIN,
    body: JSON.stringify({ clientName: 'Client A', recipientEmail: 'inbox@client-a.com', allowedOrigins: [ORIGIN], themeColor: '#112233' }),
  });
  project = await res.json();
});

const post = (url, body, headers = {}) =>
  fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers }, body: JSON.stringify(body) });

async function getToken(overrides = {}) {
  const res = await post('/api/v1/forms/token', { projectId: project.projectId, captchaToken: 'good', ...overrides });
  return { res, json: await res.json() };
}

test('happy path: token then submit sends one email to the configured recipient', async () => {
  const { res, json } = await getToken();
  assert.equal(res.status, 200);
  const sub = await post('/api/v1/forms/submit',
    { projectId: project.projectId, formData: { name: 'Rahul', email: 'rahul@example.com', message: 'Hi' } },
    { 'X-Submission-Token': json.submissionToken });
  assert.equal(sub.status, 200);
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].to, 'inbox@client-a.com');
  assert.equal(sentMessages[0].replyTo, 'rahul@example.com');
  assert.match(sentMessages[0].html, /#112233/);
});

test('token is stored hashed, not raw', async () => {
  const { json } = await getToken();
  const [rows] = await pool.query('SELECT token_hash FROM submission_tokens');
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].token_hash, json.submissionToken);
  assert.equal(rows[0].token_hash.length, 64);
});

test('reused token is rejected', async () => {
  const { json } = await getToken();
  const body = { projectId: project.projectId, formData: { name: 'A' } };
  const h = { 'X-Submission-Token': json.submissionToken };
  assert.equal((await post('/api/v1/forms/submit', body, h)).status, 200);
  assert.equal((await post('/api/v1/forms/submit', body, h)).status, 401);
  assert.equal(sentMessages.length, 1);
});

test('concurrent use of one token sends only once (atomic consume)', async () => {
  const { json } = await getToken();
  const body = { projectId: project.projectId, formData: { name: 'A' } };
  const h = { 'X-Submission-Token': json.submissionToken };
  const results = await Promise.all(Array.from({ length: 8 }, () => post('/api/v1/forms/submit', body, h)));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(sentMessages.length, 1);
});

test('expired token is rejected', async () => {
  const { json } = await getToken();
  await pool.query('UPDATE submission_tokens SET expires_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE)');
  const sub = await post('/api/v1/forms/submit', { projectId: project.projectId, formData: { name: 'A' } }, { 'X-Submission-Token': json.submissionToken });
  assert.equal(sub.status, 401);
});

test('token from project A cannot be used for project B', async () => {
  const other = await (await fetch(`${base}/api/v1/admin/projects`, {
    method: 'POST', headers: ADMIN,
    body: JSON.stringify({ clientName: 'B', recipientEmail: 'b@b.com', allowedOrigins: [ORIGIN] }),
  })).json();
  const { json } = await getToken();
  const sub = await post('/api/v1/forms/submit', { projectId: other.projectId, formData: { name: 'A' } }, { 'X-Submission-Token': json.submissionToken });
  assert.equal(sub.status, 401);
});

test('wrong origin is rejected at token and submit', async () => {
  const res = await post('/api/v1/forms/token', { projectId: project.projectId, captchaToken: 'good' }, { Origin: 'https://evil.com' });
  assert.equal(res.status, 403);
  const lookalike = await post('/api/v1/forms/token', { projectId: project.projectId, captchaToken: 'good' }, { Origin: ORIGIN + '.evil.com' });
  assert.equal(lookalike.status, 403);
  const { json } = await getToken();
  const sub = await post('/api/v1/forms/submit', { projectId: project.projectId, formData: { name: 'A' } },
    { 'X-Submission-Token': json.submissionToken, Origin: 'https://evil.com' });
  assert.equal(sub.status, 403);
});

test('captcha failure issues no token', async () => {
  const { res } = await getToken({ captchaToken: 'bad' });
  assert.equal(res.status, 400);
  const [rows] = await pool.query('SELECT COUNT(*) AS n FROM submission_tokens');
  assert.equal(Number(rows[0].n), 0);
});

test('captcha hostname mismatch is rejected', async () => {
  mock.method(turnstile, 'verify', async () => ({ hostname: 'other-site.com' }));
  const { res } = await getToken();
  assert.equal(res.status, 403);
});

test('disabled project is rejected immediately', async () => {
  await fetch(`${base}/api/v1/admin/projects/${project.projectId}`, { method: 'PATCH', headers: ADMIN, body: JSON.stringify({ isActive: false }) });
  const { res } = await getToken();
  assert.equal(res.status, 403);
});

test('form values are HTML-escaped; reserved keys and nested values are rejected', async () => {
  let { json } = await getToken();
  await post('/api/v1/forms/submit',
    { projectId: project.projectId, formData: { message: '<script>alert(1)</script>' } },
    { 'X-Submission-Token': json.submissionToken });
  assert.ok(!sentMessages[0].html.includes('<script>alert(1)</script>'));
  assert.ok(sentMessages[0].html.includes('&lt;script&gt;'));

  for (const bad of [{ to: 'x@y.com' }, { name: { a: 1 } }, { name: ['a'] }, {}]) {
    ({ json } = await getToken());
    const r = await post('/api/v1/forms/submit', { projectId: project.projectId, formData: bad }, { 'X-Submission-Token': json.submissionToken });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
});

test('invalid visitor email is not used as Reply-To', async () => {
  const { json } = await getToken();
  await post('/api/v1/forms/submit',
    { projectId: project.projectId, formData: { email: 'a@b.com, evil@x.com' } },
    { 'X-Submission-Token': json.submissionToken });
  assert.equal(sentMessages[0].replyTo, null);
});

test('provider failure returns error, logs failed, does not switch provider', async () => {
  const { ProviderError } = require('../src/providers/providerError');
  mock.method(consoleProvider, 'send', async () => { throw new ProviderError('timeout_uncertain', 'x'); });
  const { json } = await getToken();
  const r = await post('/api/v1/forms/submit', { projectId: project.projectId, formData: { name: 'A' } }, { 'X-Submission-Token': json.submissionToken });
  assert.equal(r.status, 502);
  const [rows] = await pool.query('SELECT * FROM email_logs');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'failed');
  assert.equal(rows[0].error_category, 'timeout_uncertain');
});

test('gmail daily cap blocks sending and logs quota_cap', async () => {
  const gmail = require('../src/providers/gmailSmtpProvider');
  mock.method(gmail, 'send', async () => ({ messageId: 'g' }));
  await fetch(`${base}/api/v1/admin/projects/${project.projectId}`, { method: 'PATCH', headers: ADMIN, body: JSON.stringify({ emailProvider: 'gmail_smtp' }) });
  const statuses = [];
  for (let i = 0; i < 3; i++) {
    const { json } = await getToken();
    const r = await post('/api/v1/forms/submit', { projectId: project.projectId, formData: { name: 'A' } }, { 'X-Submission-Token': json.submissionToken });
    statuses.push(r.status);
  }
  assert.deepEqual(statuses, [200, 200, 503]); // cap is 2 in tests
});

test('admin endpoints need the key; token response leaks no config', async () => {
  assert.equal((await fetch(`${base}/api/v1/admin/projects`)).status, 401);
  assert.equal((await fetch(`${base}/api/v1/admin/projects`, { headers: { 'X-Admin-Key': 'wrong' } })).status, 401);
  const { json } = await getToken();
  assert.deepEqual(Object.keys(json).sort(), ['expiresInSeconds', 'submissionToken']);
});

test('oversized body is rejected; rotate-id invalidates the old id', async () => {
  const big = await post('/api/v1/forms/submit', { projectId: project.projectId, formData: { a: 'x'.repeat(40000) } });
  assert.equal(big.status, 413);
  const rot = await (await fetch(`${base}/api/v1/admin/projects/${project.projectId}/rotate-id`, { method: 'POST', headers: ADMIN })).json();
  assert.notEqual(rot.projectId, project.projectId);
  const { res } = await getToken(); // old id
  assert.equal(res.status, 403);
});
