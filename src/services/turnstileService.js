/**
 * turnstileService.js — asks Cloudflare "is this CAPTCHA token real?"
 *
 * The browser gets a Turnstile token from the widget. A token proves nothing
 * until SERVER asks Cloudflare (Siteverify). Rule: if Cloudflare cannot be
 * reached, we FAIL CLOSED (no token issued, no email).
 */
const { AppError } = require('../errors');

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** @returns {Promise<{hostname: string}>} on success; throws AppError otherwise. */
async function verify({ secret, token, remoteIp }) {
  if (!secret) {
    // The project points to an env var that is not set. Server misconfiguration.
    console.error('Turnstile secret is missing (check captchaConfigRef env var).');
    throw new AppError(503, 'CAPTCHA_UNAVAILABLE', 'Service temporarily unavailable');
  }

  let data;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (remoteIp) body.set('remoteip', remoteIp);
    const res = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(5000), // never wait forever
    });
    if (!res.ok) throw new Error(`Siteverify HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    console.error('Turnstile verification unreachable:', err.message);
    throw new AppError(503, 'CAPTCHA_UNAVAILABLE', 'Service temporarily unavailable. Please try again.');
  }

  if (!data.success) {
    // Cloudflare error codes (e.g. "timeout-or-duplicate") are logged, not shown.
    console.warn('Turnstile rejected token:', (data['error-codes'] || []).join(','));
    throw new AppError(400, 'CAPTCHA_FAILED', 'CAPTCHA verification failed. Please retry.');
  }
  return { hostname: data.hostname };
}

module.exports = { verify };
