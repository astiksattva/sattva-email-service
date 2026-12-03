/**
 * gmailSmtpProvider.js — sends through your personal Gmail using SMTP.
 *
 * Setup: Google Account -> turn ON 2-Step Verification -> create an "App Password"
 * -> put it in .env as GMAIL_APP_PASSWORD (NOT your normal password).
 *
 * Gmail limit: ~500 emails/day for the WHOLE account (shared by all projects).
 * Our own cap (GMAIL_DAILY_CAP) is checked in emailService before we get here.
 *
 * Every adapter exposes: { name, send(message) } and throws ProviderError on failure.
 */
const nodemailer = require('nodemailer');
const { config } = require('../config/env');
const { ProviderError } = require('./providerError');

let transporter = null; // created on first use, then reused

function getTransporter() {
  if (!config.GMAIL_USER || !config.GMAIL_APP_PASSWORD) {
    throw new ProviderError('not_configured', 'GMAIL_USER / GMAIL_APP_PASSWORD missing in .env');
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true, // implicit TLS on port 465
      auth: { user: config.GMAIL_USER, pass: config.GMAIL_APP_PASSWORD },
      connectionTimeout: 10000,
      socketTimeout: 20000,
    });
  }
  return transporter;
}

module.exports = {
  name: 'gmail_smtp',
  async send(message) {
    const t = getTransporter();
    try {
      const info = await t.sendMail({
        // Sender is ALWAYS our Gmail account. Gmail rewrites other senders anyway.
        from: { name: message.fromName, address: config.GMAIL_USER },
        to: message.to,
        replyTo: message.replyTo || undefined,
        subject: message.subject,
        html: message.html,
        text: message.text,
      });
      return { messageId: info.messageId };
    } catch (err) {
      // Turn nodemailer errors into short categories. Raw error text is logged privately only.
      console.error('Gmail SMTP error:', err.code || '', err.responseCode || '', err.message);
      if (err.code === 'EAUTH') throw new ProviderError('auth_failed', 'Gmail login rejected');
      if (err.responseCode === 550 || err.responseCode === 552 || /limit|quota/i.test(err.message)) {
        throw new ProviderError('provider_quota', 'Gmail rejected: limit/quota');
      }
      if (['ETIMEDOUT', 'ESOCKET', 'ECONNECTION', 'ECONNRESET'].includes(err.code)) {
        // UNCERTAIN: Gmail may or may not have accepted it. We do NOT retry (could duplicate).
        throw new ProviderError('timeout_uncertain', 'Connection problem; delivery unknown');
      }
      throw new ProviderError('provider_error', 'Gmail send failed');
    }
  },
};
