'use strict';

const express = require('express');
const { PipelineEngine } = require('../engine/pipelineEngine');

module.exports = function pipelineRouter({ engine }) {
  const router = express.Router();

  // GET /api/pipeline/stages -> the fixed list of stages (for drawing the pipeline)
  router.get('/stages', (req, res) => {
    res.json({ stages: PipelineEngine.stageDefinitions() });
  });

  // POST /api/pipeline/run { project } -> start a pipeline (202), 409 if one is running
  router.post('/run', (req, res) => {
    const project = req.body && req.body.project;
    const run = engine.start(project);
    res.status(202).json({ buildId: run.buildId, run });
  });

  // GET /api/pipeline/current -> state of the running / last pipeline (with logs)
  router.get('/current', (req, res) => {
    res.json(engine.snapshot());
  });

  // GET /api/pipeline/events -> Server-Sent Events stream of live updates
  router.get('/events', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    const send = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);

    // Send the full current state first, so a refreshed page catches up instantly.
    send({ type: 'snapshot', ...engine.snapshot() });

    engine.on('event', send);
    const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 15_000);
    req.on('close', () => {
      clearInterval(heartbeat);
      engine.off('event', send);
    });
  });

  return router;
};
