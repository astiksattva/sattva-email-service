/**
 * originService.js — "is this website address allowed?"
 *
 * The browser sends an `Origin` header (e.g. https://www.client.com) on cross-site
 * requests. We compare it EXACTLY to the project's allowlist.
 * Never use "contains"/"endsWith": https://client.com.evil.com would pass those.
 *
 * Reminder: Origin is a browser rule, not proof of identity. Scripts can fake it.
 * That is why we ALSO use CAPTCHA, one-time tokens, and rate limits.
 */
function isOriginAllowed(project, origin) {
  if (!origin || typeof origin !== 'string') return false;
  return project.allowedOrigins.includes(origin);
}

/** Hostname part only: "https://www.client.com" -> "www.client.com" */
function hostnamesOf(project) {
  return project.allowedOrigins.map((o) => new URL(o).hostname);
}

module.exports = { isOriginAllowed, hostnamesOf };
