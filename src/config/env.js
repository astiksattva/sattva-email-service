/**
 * env.js — reads and VALIDATES all settings from the ".env" file.
 *
 * Why validate? If a setting is missing or wrong, we want the app to stop at
 * startup with a clear message, not fail later in a confusing way.
 * Every other file imports `config` from here. Nobody else reads process.env.
 */
require('dotenv').config({ quiet: true }); // loads .env into process.env (does not override real env vars)
const { z } = require('zod');

// An empty line like `GMAIL_USER=` becomes '' — treat it as "not set".
const cleaned = {};
for (const [key, value] of Object.entries(process.env)) {
  if (value !== '') cleaned[key] = value;
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),

  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().default(3306),
  DB_USER: z.string().default('root'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().regex(/^[A-Za-z0-9_]+$/, 'DB_NAME: letters, digits, _ only').default('email_service'),

  ADMIN_API_KEY: z.string().min(24, 'ADMIN_API_KEY must be at least 24 characters'),

  DEFAULT_EMAIL_PROVIDER: z.enum(['console', 'gmail_smtp', 'msg91']).default('console'),
  GMAIL_USER: z.string().email().optional(),
  GMAIL_APP_PASSWORD: z.string().optional(),
  GMAIL_DAILY_CAP: z.coerce.number().int().positive().default(400),

  TURNSTILE_SKIP_HOSTNAME_CHECK: z.enum(['true', 'false']).default('false'),

  TOKEN_TTL_SECONDS: z.coerce.number().int().min(30).max(600).default(180),
  RATE_IP_PER_MIN: z.coerce.number().int().positive().default(20),
  RATE_PROJECT_PER_MIN: z.coerce.number().int().positive().default(30),
  RATE_GLOBAL_PER_MIN: z.coerce.number().int().positive().default(300),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
});

const parsed = schema.safeParse(cleaned);
if (!parsed.success) {
  console.error('\n❌ Invalid configuration (.env):');
  for (const issue of parsed.error.issues) {
    console.error(`   - ${issue.path.join('.')}: ${issue.message}`);
  }
  console.error('\nTip: copy .env.example to .env and fill the values.\n');
  process.exit(1);
}

const env = parsed.data;

// Safety rules that must never be broken in production.
if (env.NODE_ENV === 'production') {
  if (env.TURNSTILE_SKIP_HOSTNAME_CHECK === 'true') {
    console.error('❌ TURNSTILE_SKIP_HOSTNAME_CHECK=true is not allowed in production.');
    process.exit(1);
  }
  if (env.DEFAULT_EMAIL_PROVIDER === 'console') {
    console.error('❌ DEFAULT_EMAIL_PROVIDER=console is dev-only and not allowed in production.');
    process.exit(1);
  }
}

module.exports = {
  config: {
    ...env,
    isProduction: env.NODE_ENV === 'production',
    skipHostnameCheck: env.TURNSTILE_SKIP_HOSTNAME_CHECK === 'true',
  },
};
