/**
 * formValidator.js — checks the visitor's `formData` and turns it into safe rows.
 *
 * Websites may send ANY field names (flexible), but within strict limits:
 *   - max 30 fields, key <= 60 chars, text value <= 2000 chars
 *   - values are text / number / true-false only (no nested objects, arrays, files)
 *   - names that could control delivery (to, from, html, template...) are forbidden
 */
const { z } = require('zod');

const MAX_FIELDS = 30;
const RESERVED_KEYS = new Set([
  'to', 'from', 'cc', 'bcc', 'replyto', 'recipient', 'recipientemail', 'sender',
  'html', 'template', 'subject', 'projectid', 'provider', 'token', 'submissiontoken',
]);

const keySchema = z
  .string()
  .min(1)
  .max(60)
  .regex(/^[A-Za-z0-9 _.\-]+$/, 'Field names may use letters, digits, space, _ . - only')
  .refine((k) => !RESERVED_KEYS.has(k.replace(/[\s_.\-]/g, '').toLowerCase()), 'This field name is reserved');

const valueSchema = z.union([z.string().max(2000), z.number().finite(), z.boolean()]);

const formDataSchema = z
  .record(keySchema, valueSchema)
  .refine((obj) => Object.keys(obj).length >= 1, 'formData must have at least one field')
  .refine((obj) => Object.keys(obj).length <= MAX_FIELDS, `At most ${MAX_FIELDS} fields`);

// A single, valid email address. zod's email() rejects commas, spaces, line breaks —
// so a visitor can't smuggle a 2nd address or extra headers into Reply-To.
const emailSchema = z.string().trim().email().max(254);

/** "first_name" -> "First name" (label shown in the email) */
function prettifyLabel(key) {
  const spaced = key.replace(/[_\-.]+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * @returns {{ rows: {label:string,value:string}[], replyTo: string|null }}
 * Values are still RAW text here. HTML escaping happens in the template (Handlebars {{ }}).
 */
function validateAndShape(formData) {
  const data = formDataSchema.parse(formData);

  // Reply-To: use the visitor's email only if a field called "email" holds a valid one.
  let replyTo = null;
  const emailKey = Object.keys(data).find((k) => k.toLowerCase() === 'email');
  if (emailKey && typeof data[emailKey] === 'string') {
    const parsed = emailSchema.safeParse(data[emailKey]);
    if (parsed.success) replyTo = parsed.data;
  }

  const rows = Object.entries(data).map(([key, value]) => ({
    label: prettifyLabel(key),
    value: typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value),
  }));
  return { rows, replyTo };
}

module.exports = { validateAndShape };
