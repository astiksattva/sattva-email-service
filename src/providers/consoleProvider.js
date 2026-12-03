/**
 * consoleProvider.js — DEV ONLY. Prints the email to the terminal instead of sending.
 * Lets you test the whole flow before setting up Gmail. Blocked in production (see providers/index.js).
 */
module.exports = {
  name: 'console',
  async send(message) {
    console.log('\n──────── [console provider] email NOT really sent ────────');
    console.log('To:      ', message.to);
    console.log('From:    ', message.fromName);
    console.log('Reply-To:', message.replyTo || '(none)');
    console.log('Subject: ', message.subject);
    console.log('--- text version ---\n' + message.text);
    console.log('──────────────────────────────────────────────────────────\n');
    return { messageId: 'console-' + message.idempotencyKey };
  },
};
