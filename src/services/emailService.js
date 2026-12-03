/**
 * emailService.js — the "sending engine". Provider-independent.
 *
 * Steps: validate form -> render template -> build ONE normalized message ->
 * quota check -> call the chosen provider -> log the result.
 *
 * Recipient + sender come ONLY from the project in the database.
 */
const { validateAndShape } = require('./formValidator');
const { render } = require('./templateRenderer');
const { resolveProvider } = require('../providers');
const logs = require('./logService');
const { config } = require('../config/env');
const { AppError } = require('../errors');
const { ProviderError } = require('../providers/providerError');

async function sendFormEmail({ project, formData, origin, correlationId }) {
  // 1) Validate + shape. Throws ZodError (-> HTTP 400) if the form is bad.
  const { rows, replyTo } = validateAndShape(formData);

  // 2) Subject comes from project config; strip line breaks (header-injection safety).
  const subject = project.emailSubject.replace(/[\r\n]+/g, ' ');

  // 3) Render the shared template.
  const { html, text } = render({ project, subject, rows, origin });

  // 4) Normalized message — same shape for every provider.
  const message = {
    to: project.recipientEmail,                                   // from DB, never from the browser
    fromName: project.clientName.replace(/[\r\n"<>]/g, '').slice(0, 80),
    replyTo,
    subject,
    html,
    text,
    idempotencyKey: correlationId, // lets a provider/reconciler recognise this exact send
  };

  const provider = resolveProvider(project);

  // 5) Our own daily safety cap for Gmail (Google's hard limit is 500/day).
  if (provider.name === 'gmail_smtp') {
    const sent = await logs.sentLast24h('gmail_smtp');
    const pct = (sent / config.GMAIL_DAILY_CAP) * 100;
    if (sent >= config.GMAIL_DAILY_CAP) {
      await logs.record({ correlationId, projectId: project.projectId, provider: provider.name, status: 'failed', errorCategory: 'quota_cap' });
      throw new AppError(503, 'TEMPORARILY_UNAVAILABLE', 'Message could not be sent right now. Please try later.');
    }
    if (pct >= 90) console.warn(`⚠️  Gmail usage at ${Math.round(pct)}% of our daily cap`);
    else if (pct >= 70) console.warn(`⚠️  Gmail usage at ${Math.round(pct)}% of our daily cap (warning level)`);
  }

  // 6) Send ONCE. No automatic retry, no automatic switch to another provider.
  try {
    const result = await provider.send(message);
    await logs.record({ correlationId, projectId: project.projectId, provider: provider.name, status: 'sent', messageId: result.messageId });
    return { provider: provider.name };
  } catch (err) {
    const category = err instanceof ProviderError ? err.category : 'unknown';
    await logs.record({ correlationId, projectId: project.projectId, provider: provider.name, status: 'failed', errorCategory: category });
    // The visitor gets a generic message. We never claim "sent" when it wasn't accepted.
    throw new AppError(502, 'SEND_FAILED', 'Message could not be sent. Please try again later.');
  }
}

module.exports = { sendFormEmail };
