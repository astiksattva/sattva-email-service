/**
 * templateRenderer.js — fills the shared email template with data.
 *
 * Only OUR template files are ever rendered; the browser can never send HTML.
 * Handlebars {{ }} escapes HTML automatically. We also set `noEscape: false`
 * explicitly (it is the default) to make the intent obvious.
 *
 * The plain-text version is for email apps that don't show HTML, and it also
 * helps spam filters trust the message.
 */
const fs = require('fs');
const path = require('path');
const Handlebars = require('handlebars');

const read = (name) => fs.readFileSync(path.join(__dirname, '../templates', name), 'utf8');

// Compile once at startup (fast). The text template must NOT HTML-escape (it is not HTML)...
const htmlTemplate = Handlebars.compile(read('email.html.hbs'), { noEscape: false });
// ...so for text we use noEscape: true. Safe: plain text cannot run scripts.
const textTemplate = Handlebars.compile(read('email.txt.hbs'), { noEscape: true });

function render({ project, subject, rows, origin }) {
  const context = {
    clientName: project.clientName,
    logoUrl: project.logoUrl,
    themeColor: project.themeColor,
    subject,
    rows,
    origin,
    receivedAt: new Date().toUTCString(),
  };
  return { html: htmlTemplate(context), text: textTemplate(context) };
}

module.exports = { render };
