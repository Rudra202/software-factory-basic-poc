'use strict';

/**
 * Mini Software Factory - HTTP server.
 *
 * Serves the dashboard (frontend/) and a small JSON API. The dashboard can
 * only ask the factory to run its FIXED pipeline on a project inside the
 * workspace - it can never send a command to execute.
 */
const path = require('node:path');
const express = require('express');

const defaultConfig = require('./config');
const { PipelineEngine } = require('./engine/pipelineEngine');
const { FactoryError } = require('./utils/errors');
const projectsRouter = require('./routes/projects');
const pipelineRouter = require('./routes/pipeline');
const buildsRouter = require('./routes/builds');

const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function securityMiddleware(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
  );

  // Only answer requests addressed to this machine (blocks DNS-rebinding tricks).
  if (!ALLOWED_HOSTS.has(req.hostname)) {
    return res.status(403).json({ error: { code: 'HOST_NOT_ALLOWED', message: 'The factory only accepts local requests.' } });
  }
  // State-changing requests must come from the dashboard itself (blocks cross-site requests).
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.get('origin');
    if (origin) {
      let hostname = null;
      try {
        hostname = new URL(origin).hostname;
      } catch {
        hostname = null;
      }
      if (!ALLOWED_HOSTS.has(hostname)) {
        return res.status(403).json({ error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Cross-site request rejected.' } });
      }
    }
    if (!req.is('application/json')) {
      return res.status(415).json({ error: { code: 'JSON_REQUIRED', message: 'Requests must use Content-Type: application/json.' } });
    }
  }
  return next();
}

function createApp({ config = defaultConfig, engine = new PipelineEngine(config) } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityMiddleware);
  app.use(express.json({ limit: '10kb' }));

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', running: engine.isRunning(), node: process.version });
  });
  app.use('/api/projects', projectsRouter({ config, engine }));
  app.use('/api/pipeline', pipelineRouter({ config, engine }));
  app.use('/api/builds', buildsRouter({ config, engine }));
  app.use('/api', (req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: `No API route ${req.method} ${req.path}` } });
  });

  app.use(express.static(path.join(config.rootDir, 'frontend'), { index: 'index.html' }));

  // Central error handler: known errors -> clean JSON; unknown -> generic 500.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof FactoryError) {
      return res.status(err.httpStatus).json({ error: { code: err.code, message: err.message } });
    }
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
      return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Invalid JSON request body.' } });
    }
    console.error('[factory] unexpected error:', err);
    return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error.' } });
  });

  return { app, engine };
}

function start() {
  const config = defaultConfig;
  const { app, engine } = createApp({ config });
  engine.reports.markInterruptedRuns();
  engine.restoreLastRun();

  const server = app.listen(config.port, config.host, () => {
    const url = `http://localhost:${config.port}`;
    console.log('');
    console.log('  ================================================');
    console.log('   Mini Software Factory is running');
    console.log(`   Dashboard:  ${url}`);
    console.log(`   Workspace:  ${config.workspaceDir}`);
    console.log('   Press Ctrl+C to stop');
    console.log('  ================================================');
    console.log('');
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n  Port ${config.port} is already in use.`);
      console.error('  Stop the other process, or choose another port in PowerShell:');
      console.error('    $env:PORT=3001; npm start\n');
    } else {
      console.error('Server error:', err);
    }
    process.exit(1);
  });

  // Log pipeline milestones in the terminal too.
  engine.on('event', (event) => {
    if (event.type === 'run-started') console.log(`[factory] ${event.run.buildId} started (workspace/${event.run.application.project})`);
    if (event.type === 'run-finished') console.log(`[factory] ${event.run.buildId} finished: ${event.run.status}`);
  });

  const shutdown = () => {
    console.log('\n[factory] shutting down...');
    server.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  start();
}

module.exports = { createApp };
