'use strict';

/**
 * End-to-end: runs the REAL pipeline (real npm ci / npm test / npm run build / npm pack)
 * against a temporary copy of the sample project:
 *   success -> introduce bug -> failure -> fix -> success
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PipelineEngine } = require('../backend/engine/pipelineEngine');
const { createTempFactory, setBug } = require('./helpers');

const { config, cleanup } = createTempFactory();
const engine = new PipelineEngine(config);
test.after(cleanup);

async function runPipeline(project = 'sample-project') {
  const started = engine.start(project);
  await engine.whenIdle();
  return { buildId: started.buildId, report: JSON.parse(fs.readFileSync(path.join(config.reportsDir, `${started.buildId}.json`), 'utf8')) };
}
const statuses = (report) => Object.fromEntries(report.stages.map((s) => [s.id, s.status]));

test('1. successful pipeline produces a verified artifact and a SUCCESS report', { timeout: 120_000 }, async () => {
  const { buildId, report } = await runPipeline();
  assert.equal(report.status, 'SUCCESS');
  assert.deepEqual(statuses(report), {
    intake: 'PASSED', install: 'PASSED', quality: 'PASSED', test: 'PASSED', build: 'PASSED', package: 'PASSED', report: 'PASSED',
  });
  assert.equal(report.application.name, 'invoice-calculator');
  assert.equal(report.tests.total, 13);
  assert.equal(report.tests.failed, 0);
  assert.equal(report.failure, null);
  assert.ok(report.durationMs > 0);

  // Artifact exists in the build's own folder and the checksum is correct.
  const artifactFile = path.join(config.artifactsDir, buildId, report.artifact.fileName);
  assert.ok(fs.existsSync(artifactFile));
  const sha = crypto.createHash('sha256').update(fs.readFileSync(artifactFile)).digest('hex');
  assert.equal(sha, report.artifact.sha256);
  const manifest = JSON.parse(fs.readFileSync(path.join(config.artifactsDir, buildId, 'artifact-manifest.json'), 'utf8'));
  assert.equal(manifest.buildId, buildId);
  assert.ok(report.artifact.files.includes('dist/index.js'));
  assert.ok(fs.existsSync(path.join(config.reportsDir, `${buildId}.log`)));

  // The source project in the workspace was not modified by the build.
  assert.equal(fs.existsSync(path.join(config.workspaceDir, 'sample-project', 'dist')), false);
  assert.equal(fs.existsSync(path.join(config.workspaceDir, 'sample-project', 'node_modules')), false);
});

test('2. a failing test stops the pipeline before build and package', { timeout: 120_000 }, async () => {
  setBug(config, true);
  const { buildId, report } = await runPipeline();
  assert.equal(report.status, 'FAILED');
  assert.deepEqual(statuses(report), {
    intake: 'PASSED', install: 'PASSED', quality: 'PASSED', test: 'FAILED', build: 'SKIPPED', package: 'SKIPPED', report: 'PASSED',
  });
  assert.equal(report.failure.stage, 'test');
  assert.equal(report.tests.total, 13);
  assert.ok(report.tests.failed >= 1);
  assert.ok(report.tests.failedTests.includes('applyDiscount applies a percentage discount'));
  assert.equal(report.artifact, null);
  assert.equal(fs.existsSync(path.join(config.artifactsDir, buildId)), false, 'a failed build must not create an artifact folder');
});

test('3. after fixing the bug the pipeline succeeds again with a NEW artifact', { timeout: 120_000 }, async () => {
  setBug(config, false);
  const { buildId, report } = await runPipeline();
  assert.equal(report.status, 'SUCCESS');
  assert.ok(fs.existsSync(path.join(config.artifactsDir, buildId, report.artifact.fileName)));
  // 3 reports: success, failure, success
  assert.equal(engine.reports.list().length, 3);
});

test('4. an invalid project fails at intake and runs no project code', { timeout: 60_000 }, async () => {
  const { report } = await runPipeline('invalid-project');
  assert.equal(report.status, 'FAILED');
  assert.equal(report.failure.stage, 'intake');
  assert.ok(report.stages.filter((s) => !['intake', 'report'].includes(s.id)).every((s) => s.status === 'SKIPPED'));
});

test('5. only one pipeline can run at a time', { timeout: 120_000 }, async () => {
  engine.start('sample-project');
  assert.throws(() => engine.start('sample-project'), (err) => err.code === 'PIPELINE_BUSY' && err.httpStatus === 409);
  await engine.whenIdle();
});

test('6. paths outside the workspace never create a build', () => {
  const before = engine.reports.list().length;
  assert.throws(() => engine.start('..'), (err) => err.code === 'PATH_OUTSIDE_WORKSPACE');
  assert.equal(engine.reports.list().length, before);
});
