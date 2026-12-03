/**
 * create-project.js — add a client website from the terminal.
 *
 * Example:
 *   npm run project:create -- --name "Yana Ophthalmics" --email info@yana.com \
 *        --origin https://www.yana.com --origin https://yana.com
 *
 * Quick local test project (uses http://localhost:3000, sends to GMAIL_USER or --email):
 *   npm run project:create -- --demo
 */
const { parseArgs } = require('util');
const { config } = require('../src/config/env');
const projects = require('../src/services/projectService');
const { pool } = require('../src/db/pool');

(async () => {
  const { values } = parseArgs({
    options: {
      name: { type: 'string' }, email: { type: 'string' }, origin: { type: 'string', multiple: true },
      logo: { type: 'string' }, color: { type: 'string' }, subject: { type: 'string' },
      provider: { type: 'string' }, captcha: { type: 'string' }, demo: { type: 'boolean' },
    },
  });

  const input = values.demo
    ? {
        clientName: values.name || 'Demo Client',
        recipientEmail: values.email || config.GMAIL_USER || 'owner@example.com',
        allowedOrigins: [`http://localhost:${config.PORT}`],
      }
    : {
        clientName: values.name,
        recipientEmail: values.email,
        allowedOrigins: values.origin,
      };
  if (values.logo) input.logoUrl = values.logo;
  if (values.color) input.themeColor = values.color;
  if (values.subject) input.emailSubject = values.subject;
  if (values.provider) input.emailProvider = values.provider;
  if (values.captcha) input.captchaConfigRef = values.captcha;

  const project = await projects.create(input);
  console.log('✅ Project created. Put this projectId in the website:\n');
  console.log('   projectId:', project.projectId);
  console.log('   client:   ', project.clientName, '→', project.recipientEmail);
  console.log('   origins:  ', project.allowedOrigins.join(', '));
  await pool.end();
})().catch(async (err) => {
  console.error('❌', err.issues ? err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n   ') : err.message);
  await pool.end();
  process.exit(1);
});
