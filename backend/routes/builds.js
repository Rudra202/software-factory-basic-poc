'use strict';

const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { isInside } = require('../utils/pathGuard');
const { FactoryError } = require('../utils/errors');

module.exports = function buildsRouter({ engine, config }) {
  const router = express.Router();
  const reports = engine.reports;

  // GET /api/builds -> execution history (newest first)
  router.get('/', (req, res) => {
    res.json({ builds: reports.list(50) });
  });

  // GET /api/builds/:buildId -> full JSON execution report
  router.get('/:buildId', (req, res) => {
    res.json(reports.get(req.params.buildId));
  });

  // GET /api/builds/:buildId/log -> full plain-text log
  router.get('/:buildId/log', (req, res) => {
    res.type('text/plain; charset=utf-8').send(reports.getLog(req.params.buildId));
  });

  // GET /api/builds/:buildId/artifact -> download the package produced by THIS build
  router.get('/:buildId/artifact', (req, res) => {
    const report = reports.get(req.params.buildId);
    if (report.status !== 'SUCCESS' || !report.artifact) {
      throw new FactoryError('NO_ARTIFACT', `Build ${report.buildId} did not produce an artifact (status: ${report.status}).`, 404);
    }
    const buildArtifactDir = path.join(config.artifactsDir, report.buildId);
    const file = path.join(buildArtifactDir, path.basename(report.artifact.fileName));
    if (!isInside(buildArtifactDir, file) || !fs.existsSync(file)) {
      throw new FactoryError('ARTIFACT_MISSING', 'The artifact file no longer exists on disk.', 404);
    }
    res.download(file, report.artifact.fileName);
  });

  return router;
};
