/**
 * forms.js — the two PUBLIC endpoints that websites call.
 *
 *   POST /api/v1/forms/token   (Step A) prove you are human -> get a one-time token
 *   POST /api/v1/forms/submit  (Step B) send the form using that token
 */
const express = require('express');
const { z } = require('zod');
const { AppError } = require('../errors');
const { config } = require('../config/env');
const projects = require('../services/projectService');
const origins = require('../services/originService');
const turnstile = require('../services/turnstileService');
const tokens = require('../services/tokenService');
const emailService = require('../services/emailService');
const { perIpLimiter, perProjectLimiter } = require('../middleware/rateLimits');

const router = express.Router();

// One generic message for "no such project / disabled / wrong origin".
// Telling attackers WHICH of these failed would help them probe.
const denied = () => new AppError(403, 'FORBIDDEN', 'Request not allowed');

const tokenBody = z.object({
  projectId: z.string().uuid(),
  captchaToken: z.string().min(1).max(2048),
});

const submitBody = z.object({
  projectId: z.string().uuid(),
  formData: z.unknown(), // checked in detail by formValidator
});

// ---------- Step A: issue a token ----------
// Rate limits run FIRST (before any call to Cloudflare).
router.post('/token', perIpLimiter, perProjectLimiter, async (req, res, next) => {
  try {
    const { projectId, captchaToken } = tokenBody.parse(req.body);
    const origin = req.get('Origin');

    const project = await projects.findActive(projectId);
    if (!project || !origins.isOriginAllowed(project, origin)) {
      console.warn(`[${req.correlationId}] token denied (unknown/disabled project or bad origin)`);
      throw denied();
    }

    // Ask Cloudflare. Secret comes from the env var NAMED by the project (never from the browser).
    const { hostname } = await turnstile.verify({
      secret: process.env[project.captchaConfigRef],
      token: captchaToken,
      remoteIp: req.ip,
    });

    // The hostname Cloudflare saw must be one of this project's hostnames.
    if (!config.skipHostnameCheck && !origins.hostnamesOf(project).includes(hostname)) {
      console.warn(`[${req.correlationId}] SECURITY: captcha hostname mismatch (${hostname})`);
      throw denied();
    }

    const { token, expiresInSeconds } = await tokens.issue(project.projectId, origin);
    res.json({ submissionToken: token, expiresInSeconds });
  } catch (err) {
    next(err);
  }
});

// ---------- Step B: submit the form ----------
router.post('/submit', perIpLimiter, perProjectLimiter, async (req, res, next) => {
  try {
    const { projectId, formData } = submitBody.parse(req.body);
    const rawToken = req.get('X-Submission-Token');
    const origin = req.get('Origin');

    const project = await projects.findActive(projectId);
    if (!project || !origins.isOriginAllowed(project, origin)) throw denied();

    // Atomically use up the token (valid, same project, same origin, unused, unexpired).
    const ok = await tokens.consume(rawToken, project.projectId, origin);
    if (!ok) throw new AppError(401, 'INVALID_TOKEN', 'Session expired. Please refresh and try again.');

    // From here the token is spent. Validate, render, send.
    await emailService.sendFormEmail({ project, formData, origin, correlationId: req.correlationId });
    res.json({ ok: true, message: 'Message sent' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
