/**
 * projectService.js — everything about "projects" (client websites):
 * validate input, save to MySQL, read back.
 */
const { randomUUID } = require('crypto');
const { z } = require('zod');
const { pool } = require('../db/pool');
const { config } = require('../config/env');
const { AppError } = require('../errors');

// ---------- Validation rules for project settings ----------

// An "origin" is scheme + host (+ port) and NOTHING else: https://www.client.com
// We require the exact normalised form so matching can be a simple exact comparison.
const originSchema = z.string().refine((value) => {
  try {
    const url = new URL(value);
    if (url.origin !== value) return false; // rejects paths, trailing slash, uppercase host...
    if (url.protocol === 'https:') return true;
    // http is allowed ONLY for localhost during development.
    return !config.isProduction && url.protocol === 'http:' && url.hostname === 'localhost';
  } catch {
    return false;
  }
}, 'Must be an exact origin like https://www.example.com (https only, no path, no trailing slash)');

const noLineBreaks = (s) => !/[\r\n]/.test(s);

const projectFields = {
  clientName: z.string().trim().min(1).max(100).refine(noLineBreaks, 'No line breaks'),
  recipientEmail: z.string().trim().email().max(254),
  allowedOrigins: z.array(originSchema).min(1).max(10),
  logoUrl: z.string().url().max(500).startsWith('https://', 'Logo must be https').nullable().optional(),
  themeColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #2563EB'),
  emailSubject: z.string().trim().min(1).max(150).refine(noLineBreaks, 'No line breaks'),
  emailProvider: z.enum(['console', 'gmail_smtp', 'msg91']).nullable().optional(),
  // NAME of an env var holding the Turnstile secret. Must start with TURNSTILE_SECRET_
  // so this setting can never point at some other secret (like ADMIN_API_KEY).
  captchaConfigRef: z.string().regex(/^TURNSTILE_SECRET_[A-Z0-9_]{1,40}$/),
  isActive: z.boolean(),
};

const createSchema = z
  .object({
    ...projectFields,
    logoUrl: projectFields.logoUrl,
    themeColor: projectFields.themeColor.default('#2563EB'),
    emailSubject: projectFields.emailSubject.default('New website enquiry'),
    captchaConfigRef: projectFields.captchaConfigRef.default('TURNSTILE_SECRET_DEFAULT'),
    isActive: projectFields.isActive.default(true),
  })
  .strict(); // unknown fields are rejected, so typos don't silently do nothing

// For updates every field is optional. Note: projectId can NOT be changed here.
const updateSchema = z.object(projectFields).partial().strict();

// ---------- Helpers ----------

// DB row (snake_case) -> JS object (camelCase)
function mapRow(row) {
  if (!row) return null;
  return {
    projectId: row.project_id,
    clientName: row.client_name,
    recipientEmail: row.recipient_email,
    // mysql2 already parses JSON columns, but be safe if it returns a string.
    allowedOrigins: typeof row.allowed_origins === 'string' ? JSON.parse(row.allowed_origins) : row.allowed_origins,
    logoUrl: row.logo_url,
    themeColor: row.theme_color,
    emailSubject: row.email_subject,
    emailProvider: row.email_provider,
    captchaConfigRef: row.captcha_config_ref,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ---------- Public functions ----------

async function create(input) {
  const data = createSchema.parse(input);
  const projectId = randomUUID(); // ID is created by the SERVER, never by a browser.
  await pool.query(
    `INSERT INTO projects
      (project_id, client_name, recipient_email, allowed_origins, logo_url, theme_color,
       email_subject, email_provider, captcha_config_ref, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      projectId, data.clientName, data.recipientEmail, JSON.stringify(data.allowedOrigins),
      data.logoUrl || null, data.themeColor, data.emailSubject, data.emailProvider || null,
      data.captchaConfigRef, data.isActive ? 1 : 0,
    ]
  );
  return getByProjectId(projectId);
}

async function getByProjectId(projectId) {
  const [rows] = await pool.query('SELECT * FROM projects WHERE project_id = ?', [projectId]);
  return mapRow(rows[0]);
}

async function list() {
  const [rows] = await pool.query('SELECT * FROM projects ORDER BY id');
  return rows.map(mapRow);
}

/** Returns the project only if it exists AND is switched on. Otherwise null. */
async function findActive(projectId) {
  const project = await getByProjectId(projectId);
  return project && project.isActive ? project : null;
}

async function update(projectId, patch) {
  const data = updateSchema.parse(patch);
  // Map each allowed field to its column. Column names come from THIS list only,
  // never from user input, so building the SQL text here is safe.
  const columns = {
    clientName: 'client_name', recipientEmail: 'recipient_email', allowedOrigins: 'allowed_origins',
    logoUrl: 'logo_url', themeColor: 'theme_color', emailSubject: 'email_subject',
    emailProvider: 'email_provider', captchaConfigRef: 'captcha_config_ref', isActive: 'is_active',
  };
  const sets = [];
  const values = [];
  for (const [key, column] of Object.entries(columns)) {
    if (data[key] === undefined) continue;
    sets.push(`${column} = ?`);
    if (key === 'allowedOrigins') values.push(JSON.stringify(data[key]));
    else if (key === 'isActive') values.push(data[key] ? 1 : 0);
    else values.push(data[key]);
  }
  if (sets.length === 0) throw new AppError(400, 'NOTHING_TO_UPDATE', 'No fields to update');
  const [result] = await pool.query(`UPDATE projects SET ${sets.join(', ')} WHERE project_id = ?`, [...values, projectId]);
  if (result.affectedRows === 0) throw new AppError(404, 'NOT_FOUND', 'Project not found');
  return getByProjectId(projectId);
}

/** Gives a project a NEW public UUID (use if the old one is being abused). Old one stops working. */
async function rotateId(projectId) {
  const newId = randomUUID();
  const [result] = await pool.query('UPDATE projects SET project_id = ? WHERE project_id = ?', [newId, projectId]);
  if (result.affectedRows === 0) throw new AppError(404, 'NOT_FOUND', 'Project not found');
  return getByProjectId(newId);
}

module.exports = { create, getByProjectId, list, findActive, update, rotateId };
