'use strict';

const express = require('express');
const { resolveProjectPath } = require('../utils/pathGuard');
const { validateProject } = require('../services/projectValidator');
const { listProjects } = require('../services/projectService');

module.exports = function projectsRouter({ config }) {
  const router = express.Router();

  // GET /api/projects -> projects available in the workspace
  router.get('/', (req, res) => {
    res.json({ workspaceDir: config.workspaceDir, projects: listProjects(config.workspaceDir) });
  });

  // POST /api/projects/validate { project } -> run intake validation only (no code executed)
  router.post('/validate', (req, res) => {
    const project = req.body && req.body.project;
    const projectDir = resolveProjectPath(config.workspaceDir, project);
    const result = validateProject(projectDir);
    res.json({
      project,
      valid: result.valid,
      checks: result.checks,
      application: result.packageJson ? { name: result.packageJson.name ?? null, version: result.packageJson.version ?? null } : null,
      packageManager: result.packageManager,
    });
  });

  return router;
};
