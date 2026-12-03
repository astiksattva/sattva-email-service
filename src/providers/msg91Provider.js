/**
 * msg91Provider.js — PLACEHOLDER for the future MSG91 Email API adapter.
 *
 * You have no MSG91 account yet, so this is intentionally NOT implemented.
 * It already follows the same contract as the other providers, so when you are
 * ready you only fill in `send()` here — no other file changes.
 *
 * TODO (later): read MSG91 key from env (MSG91_AUTH_KEY), call MSG91 Email API
 * with message.to / subject / html / text / replyTo, return { messageId }.
 * Check MSG91's current docs for the exact request format.
 */
const { ProviderError } = require('./providerError');

module.exports = {
  name: 'msg91',
  async send() {
    throw new ProviderError('not_configured', 'MSG91 provider is not implemented yet');
  },
};
