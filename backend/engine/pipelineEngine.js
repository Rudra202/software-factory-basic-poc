'use strict';

/**
 * Pipeline Engine - the heart of the factory.
 *
 * Runs the stages in a fixed order:
 *   intake -> install -> quality -> test -> build -> package -> report
 *
 * Rules enforced here (not inside the stages):
 *   - Only ONE pipeline can run at a time (a second start is rejected).
 *   - When a stage fails, every following stage is SKIPPED (fail fast).
 *   - The report stage ALWAYS runs, so failures are also documented.
 *   - Overall status is SUCCESS only if every stage PASSED.
 *
 * The engine emits 'event' objects ({ type, ... }) that the dashboard
 * receives in real time through Server-Sent Events.
 */
const EventEmitter = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { resolveProjectPath } = require('../utils/pathGuard');
const { FactoryError, StageError } = require('../utils/errors');
const { ReportService, BUILD_ID_RE } = require('../services/reportService');

const STAGES = [
  require('./stages/intake'),
  require('./stages/install'),
  require('./stages/quality'),
  require('./stages/test'),
  require('./stages/build'),
  require('./stages/package'),
];
const REPORT_STAGE = {
  id: 'report',
  name: 'Execution Report',
  description: 'Write the JSON execution report and full log (always runs, even after a failure)',
};

const MAX_LOG_ENTRIES = 10_000;
const FACTORY_VERSION = require('../../package.json').version;

function pad(n) {
  return String(n).padStart(2, '0');
}

function createBuildId(date = new Date()) {
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `build-${stamp}-${crypto.randomBytes(2).toString('hex')}`;
}

class PipelineEngine extends EventEmitter {
  constructor(config) {
    super();
    this.setMaxListeners(100); // one listener per open dashboard tab
    this.config = config;
    for (const dir of [config.workspaceDir, config.artifactsDir, config.reportsDir, config.buildsDir]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.reports = new ReportService(config.reportsDir);
    this.current = null; // state of the running (or most recent) pipeline
    this.logs = [];
    this.activePromise = null;
  }

  /** After a restart, show the most recent report on the dashboard (logs come from its .log file). */
  restoreLastRun() {
    const [latest] = this.reports.list(1);
    if (!latest || this.current) return;
    try {
      this.current = this.reports.get(latest.buildId);
      this.logs = this.reports
        .getLog(latest.buildId)
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line, index) => {
          const match = line.match(/^\[([^\]]+)\] \[([^\]]+)\] \[([a-z]+)\] (.*)$/);
          return match
            ? { seq: index + 1, time: match[1], stage: match[2], level: match[3], message: match[4] }
            : { seq: index + 1, time: null, stage: 'factory', level: 'info', message: line };
        });
    } catch {
      this.current = null;
      this.logs = [];
    }
  }

  static stageDefinitions() {
    return [...STAGES, REPORT_STAGE].map(({ id, name, description }) => ({ id, name, description }));
  }

  isRunning() {
    return Boolean(this.current && this.current.status === 'RUNNING');
  }

  /** Resolves when no pipeline is running (used by tests and shutdown). */
  whenIdle() {
    return this.activePromise || Promise.resolve();
  }

  /** Current state for dashboards that connect (or reconnect) mid-run. */
  snapshot() {
    return {
      running: this.isRunning(),
      run: this.current ? structuredClone(this.current) : null,
      logs: this.logs.slice(-2000),
    };
  }

  /**
   * Start a pipeline for a project in the workspace.
   * Throws FactoryError synchronously for busy factory / rejected path.
   */
  start(projectInput) {
    if (this.isRunning()) {
      throw new FactoryError(
        'PIPELINE_BUSY',
        `Build ${this.current.buildId} is still running. Wait for it to finish before starting another.`,
        409
      );
    }
    // Security: rejects anything outside the workspace BEFORE a build is created.
    const projectDir = resolveProjectPath(this.config.workspaceDir, projectInput);

    const buildId = createBuildId();
    const startedAt = new Date().toISOString();
    const run = {
      reportVersion: 1,
      buildId,
      application: {
        name: null,
        version: null,
        project: path.relative(this.config.workspaceDir, projectDir).replace(/\\/g, '/'),
      },
      status: 'RUNNING',
      startedAt,
      completedAt: null,
      durationMs: null,
      stages: PipelineEngine.stageDefinitions().map((stage) => ({
        id: stage.id,
        name: stage.name,
        status: 'PENDING',
        startedAt: null,
        completedAt: null,
        durationMs: null,
        summary: '',
        details: null,
        error: null,
      })),
      tests: null,
      quality: null,
      build: null,
      artifact: null,
      failure: null,
      environment: {
        factoryVersion: FACTORY_VERSION,
        node: process.version,
        platform: `${os.type()} ${os.release()} (${process.arch})`,
        hostname: os.hostname(),
      },
      files: {
        report: `reports/${buildId}.json`,
        log: `reports/${buildId}.log`,
      },
    };

    // The lock is taken synchronously, so two quick clicks cannot start two builds.
    this.current = run;
    this.logs = [];
    this.emitEvent('run-started', { run: structuredClone(run) });

    this.activePromise = this.execute(run, projectDir)
      .catch((err) => {
        // Last-resort safety net: never leave a run stuck in RUNNING.
        console.error('[factory] unexpected engine error:', err);
        run.status = 'FAILED';
        run.failure = run.failure || { stage: null, stageName: null, message: `Internal factory error: ${err.message}` };
        run.completedAt = new Date().toISOString();
        this.emitEvent('run-finished', { run: structuredClone(run) });
      })
      .finally(() => {
        this.activePromise = null;
      });

    return structuredClone(run);
  }

  async execute(run, projectDir) {
    const t0 = Date.now();
    let currentStageId = 'intake';

    const ctx = {
      buildId: run.buildId,
      config: this.config,
      projectDir,
      workDir: path.join(this.config.buildsDir, run.buildId, 'source'),
      run,
      validation: null,
      results: {},
      log: (message, level = 'info') => this.log(currentStageId, message, level),
      logLine: (line, stream) => {
        if (line.trim() !== '') this.log(currentStageId, line, stream === 'stderr' ? 'stderr' : 'output');
      },
      setApplication: ({ name, version }) => {
        run.application.name = name;
        run.application.version = version;
      },
    };

    this.log('factory', `Pipeline ${run.buildId} started for workspace/${run.application.project}`, 'stage');
    await this.reports.save(run); // a RUNNING report exists from the first second

    let failed = false;
    for (const definition of STAGES) {
      const stage = run.stages.find((s) => s.id === definition.id);
      currentStageId = stage.id;

      if (failed) {
        stage.status = 'SKIPPED';
        stage.summary = 'Skipped: an earlier stage failed';
        this.emitEvent('stage-updated', { buildId: run.buildId, stage: structuredClone(stage) });
        continue;
      }

      stage.status = 'RUNNING';
      stage.startedAt = new Date().toISOString();
      this.emitEvent('stage-updated', { buildId: run.buildId, stage: structuredClone(stage) });
      this.log(stage.id, `━━━ ${definition.name} ━━━`, 'stage');
      const stageStart = Date.now();

      try {
        const outcome = await definition.run(ctx);
        stage.status = 'PASSED';
        stage.summary = outcome.summary;
        stage.details = outcome.details ?? null;
        this.log(stage.id, `✔ ${definition.name} passed - ${outcome.summary}`, 'success');
      } catch (err) {
        failed = true;
        const known = err instanceof StageError;
        if (!known) console.error(`[factory] stage ${stage.id} crashed:`, err);
        stage.status = 'FAILED';
        stage.summary = known ? err.message : `Internal error: ${err.message}`;
        stage.details = known ? err.details : null;
        stage.error = { message: stage.summary };
        run.failure = { stage: stage.id, stageName: definition.name, message: stage.summary, details: stage.details };
        this.log(stage.id, `✖ ${definition.name} FAILED - ${stage.summary}`, 'error');
      }

      stage.completedAt = new Date().toISOString();
      stage.durationMs = Date.now() - stageStart;
      this.syncResults(run, ctx);
      this.emitEvent('stage-updated', { buildId: run.buildId, stage: structuredClone(stage), run: structuredClone(run) });
      await this.reports.save(run).catch(() => {}); // progress snapshot; final save below
    }

    // ---- Final stage: Execution Report (always runs) ----
    currentStageId = 'report';
    const reportStage = run.stages.find((s) => s.id === 'report');
    reportStage.status = 'RUNNING';
    reportStage.startedAt = new Date().toISOString();
    this.emitEvent('stage-updated', { buildId: run.buildId, stage: structuredClone(reportStage) });
    this.log('report', `━━━ ${REPORT_STAGE.name} ━━━`, 'stage');

    // SUCCESS only if every build stage actually passed.
    const allPassed = run.stages.filter((s) => s.id !== 'report').every((s) => s.status === 'PASSED');
    run.status = allPassed ? 'SUCCESS' : 'FAILED';
    if (!allPassed) {
      run.artifact = null; // a failed build never has an artifact
      this.log('report', `Pipeline stopped at "${run.failure.stageName}". No artifact was produced for this build.`, 'error');
    }
    run.completedAt = new Date().toISOString();
    run.durationMs = Date.now() - t0;

    reportStage.status = 'PASSED';
    reportStage.summary = `Saved ${run.files.report} and ${run.files.log}`;
    reportStage.completedAt = new Date().toISOString();
    reportStage.durationMs = Date.now() - Date.parse(reportStage.startedAt);
    this.log('report', `Report: ${run.files.report}`);
    this.log(
      'report',
      `PIPELINE ${run.status} in ${(run.durationMs / 1000).toFixed(1)}s`,
      run.status === 'SUCCESS' ? 'success' : 'error'
    );

    try {
      await this.reports.save(run);
      await this.reports.saveLog(run.buildId, this.logs);
    } catch (err) {
      reportStage.status = 'FAILED';
      reportStage.summary = `Could not write report: ${err.message}`;
      run.status = 'FAILED';
      this.log('report', reportStage.summary, 'error');
    }

    this.emitEvent('stage-updated', { buildId: run.buildId, stage: structuredClone(reportStage) });
    this.emitEvent('run-finished', { run: structuredClone(run) });
    this.pruneBuildDirs(run.buildId);
  }

  /** Copy stage results gathered in ctx into the run/report object. */
  syncResults(run, ctx) {
    run.tests = ctx.results.tests ?? null;
    run.quality = ctx.results.quality ?? null;
    run.build = ctx.results.build ?? null;
    run.artifact = ctx.results.artifact ?? null;
  }

  log(stage, message, level = 'info') {
    const entry = { seq: this.logs.length + 1, time: new Date().toISOString(), stage, level, message: String(message) };
    if (this.logs.length < MAX_LOG_ENTRIES) this.logs.push(entry);
    this.emitEvent('log', { buildId: this.current && this.current.buildId, entry });
  }

  emitEvent(type, payload) {
    this.emit('event', { type, ...payload });
  }

  /** Keep only the newest N isolated build folders to save disk space. */
  pruneBuildDirs(currentBuildId) {
    try {
      const dirs = fs
        .readdirSync(this.config.buildsDir)
        .filter((name) => BUILD_ID_RE.test(name) && name !== currentBuildId)
        .sort()
        .reverse();
      for (const name of dirs.slice(Math.max(0, this.config.keepBuildDirs - 1))) {
        fs.rmSync(path.join(this.config.buildsDir, name), { recursive: true, force: true, maxRetries: 3 });
      }
    } catch (err) {
      console.warn('[factory] could not prune old build folders:', err.message);
    }
  }
}

module.exports = { PipelineEngine, createBuildId, STAGES };
