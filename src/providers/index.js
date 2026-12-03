/**
 * providers/index.js — picks the right sending adapter for a project.
 *
 * Rule from the plan: choice is EXPLICIT. If a send fails we do NOT silently try
 * the other provider (the first one may have actually delivered -> duplicate email).
 */
const { config } = require('../config/env');
const { AppError } = require('../errors');

const registry = {
  console: require('./consoleProvider'),
  gmail_smtp: require('./gmailSmtpProvider'),
  msg91: require('./msg91Provider'),
};

/** project.emailProvider wins; if null, use the global default from .env */
function resolveProvider(project) {
  const name = project.emailProvider || config.DEFAULT_EMAIL_PROVIDER;
  if (name === 'console' && config.isProduction) {
    throw new AppError(500, 'INTERNAL', 'Something went wrong');
  }
  return registry[name];
}

module.exports = { resolveProvider };
