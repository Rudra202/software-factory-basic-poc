'use strict';

/**
 * Report Service - stores and reads execution reports.
 *
 *   reports/<buildId>.json  structured report (one per pipeline execution)
 *   reports/<buildId>.log   full execution log
 */
const fs = require('node:fs');
const path = require('node:path');
const { writeJsonAtomic, readJsonSafe } = require('../utils/fsUtils');
const { FactoryError } = require('../utils/errors');

const BUILD_ID_RE = /^build-\d{8}-\d{6}-[a-f0-9]{4}$/;

class ReportService {
  constructor(reportsDir) {
    this.reportsDir = reportsDir;
    fs.mkdirSync(reportsDir, { recursive: true });
  }

  static assertBuildId(buildId) {
    if (typeof buildId !== 'string' || !BUILD_ID_RE.test(buildId)) {
      throw new FactoryError('INVALID_BUILD_ID', 'Invalid build ID.', 400);
    }
  }

  reportPath(buildId) {
    ReportService.assertBuildId(buildId);
    return path.join(this.reportsDir, `${buildId}.json`);
  }

  logPath(buildId) {
    ReportService.assertBuildId(buildId);
    return path.join(this.reportsDir, `${buildId}.log`);
  }

  async save(report) {
    await writeJsonAtomic(this.reportPath(report.buildId), report);
  }

  async saveLog(buildId, logEntries) {
    const text = logEntries
      .map((entry) => `[${entry.time}] [${entry.stage || 'factory'}] [${entry.level}] ${entry.message}`)
      .join('\n');
    await fs.promises.writeFile(this.logPath(buildId), text + '\n', 'utf8');
  }

  get(buildId) {
    const file = this.reportPath(buildId);
    if (!fs.existsSync(file)) throw new FactoryError('REPORT_NOT_FOUND', `No report for ${buildId}.`, 404);
    const parsed = readJsonSafe(file);
    if (!parsed.ok) throw new FactoryError('REPORT_UNREADABLE', `Report ${buildId} is corrupted.`, 500);
    return parsed.value;
  }

  getLog(buildId) {
    const file = this.logPath(buildId);
    if (!fs.existsSync(file)) throw new FactoryError('LOG_NOT_FOUND', `No log for ${buildId}.`, 404);
    return fs.readFileSync(file, 'utf8');
  }

  /** Summaries of all reports, newest first. */
  list(limit = 50) {
    const files = fs.readdirSync(this.reportsDir).filter((name) => name.endsWith('.json') && BUILD_ID_RE.test(name.slice(0, -5)));
    const summaries = [];
    for (const file of files) {
      const parsed = readJsonSafe(path.join(this.reportsDir, file));
      if (!parsed.ok) continue;
      const r = parsed.value;
      summaries.push({
        buildId: r.buildId,
        application: r.application,
        status: r.status,
        startedAt: r.startedAt,
        completedAt: r.completedAt,
        durationMs: r.durationMs,
        tests: r.tests ? { total: r.tests.total, passed: r.tests.passed, failed: r.tests.failed } : null,
        artifact: r.artifact ? { fileName: r.artifact.fileName } : null,
        failedStage: r.failure ? r.failure.stageName : null,
      });
    }
    summaries.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
    return summaries.slice(0, limit);
  }

  /** On startup: any report still RUNNING belongs to a factory process that died. */
  markInterruptedRuns() {
    for (const file of fs.readdirSync(this.reportsDir).filter((name) => name.endsWith('.json'))) {
      const full = path.join(this.reportsDir, file);
      const parsed = readJsonSafe(full);
      if (parsed.ok && parsed.value.status === 'RUNNING') {
        const report = parsed.value;
        report.status = 'INTERRUPTED';
        report.completedAt = new Date().toISOString();
        report.failure = report.failure || {
          stage: null,
          stageName: null,
          message: 'The factory process stopped while this pipeline was running.',
        };
        for (const stage of report.stages || []) {
          if (stage.status === 'RUNNING' || stage.status === 'PENDING') stage.status = 'SKIPPED';
        }
        fs.writeFileSync(full, JSON.stringify(report, null, 2));
      }
    }
  }
}

module.exports = { ReportService, BUILD_ID_RE };
