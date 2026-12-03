/**
 * admin.js — OWNER-ONLY endpoints. Every route needs header  X-Admin-Key.
 * (Whole router is protected by adminAuth in app.js.)
 *
 * `:id` below is the project's public UUID (projectId).
 */
const express = require('express');
const projects = require('../services/projectService');
const logs = require('../services/logService');
const { AppError } = require('../errors');

const router = express.Router();

router.post('/projects', async (req, res, next) => {
  try { res.status(201).json(await projects.create(req.body)); } catch (e) { next(e); }
});

router.get('/projects', async (req, res, next) => {
  try { res.json(await projects.list()); } catch (e) { next(e); }
});

router.get('/projects/:id', async (req, res, next) => {
  try {
    const p = await projects.getByProjectId(req.params.id);
    if (!p) throw new AppError(404, 'NOT_FOUND', 'Project not found');
    res.json(p);
  } catch (e) { next(e); }
});

// Use this to switch a project off instantly:  PATCH {"isActive": false}
router.patch('/projects/:id', async (req, res, next) => {
  try { res.json(await projects.update(req.params.id, req.body)); } catch (e) { next(e); }
});

router.post('/projects/:id/rotate-id', async (req, res, next) => {
  try { res.json(await projects.rotateId(req.params.id)); } catch (e) { next(e); }
});

router.get('/logs', async (req, res, next) => {
  try { res.json(await logs.recent(req.query.limit, req.query.projectId || null)); } catch (e) { next(e); }
});

router.get('/usage', async (req, res, next) => {
  try { res.json(await logs.usageSummary()); } catch (e) { next(e); }
});

module.exports = router;
