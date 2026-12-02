'use strict';

/**
 * Stage 6 - Packaging
 *
 * Runs "npm pack" to create a distributable .tgz and stores it in
 * artifacts/<buildId>/ together with an artifact-manifest.json (SHA-256
 * checksum, build ID, test results). Because every build gets its own folder
 * and only this stage creates it, an artifact can never be confused with
 * one from another (or a failed) build.
 */
const fs = require('node:fs');
const path = require('node:path');
const { runNpm } = require('../../utils/runCommand');
const { sha256File, writeJsonAtomic, formatBytes } = require('../../utils/fsUtils');
const { isInside } = require('../../utils/pathGuard');
const { StageError } = require('../../utils/errors');
const { describeExit } = require('./helpers');

module.exports = {
  id: 'package',
  name: 'Package',
  description: 'Create a distributable npm package (.tgz) with a SHA-256 manifest',

  async run(ctx) {
    if (!ctx.validation.factoryConfig.package.enabled) {
      ctx.log('Packaging is disabled in factory.json - no artifact will be produced', 'warn');
      return { summary: 'Packaging disabled by factory.json', details: null };
    }

    const artifactDir = path.join(ctx.config.artifactsDir, ctx.buildId);
    await fs.promises.mkdir(artifactDir, { recursive: true });

    const args = ['pack', '--json', '--ignore-scripts', '--pack-destination', artifactDir];
    ctx.log(`$ npm pack --json --ignore-scripts --pack-destination artifacts/${ctx.buildId}`, 'cmd');
    // stdout is machine-readable JSON, so only stderr is streamed to the log.
    const result = await runNpm(args, {
      cwd: ctx.workDir,
      timeoutMs: ctx.config.timeouts.package,
      onLine: (line, stream) => stream === 'stderr' && ctx.logLine(line, stream),
    });

    try {
      if (result.exitCode !== 0) {
        throw new StageError(`npm pack failed (${describeExit(result)})`, { exitCode: result.exitCode });
      }
      let packInfo;
      try {
        const jsonStart = result.stdout.indexOf('[');
        packInfo = JSON.parse(result.stdout.slice(jsonStart))[0];
      } catch {
        throw new StageError('Could not read npm pack output');
      }

      const artifactPath = path.join(artifactDir, packInfo.filename);
      if (!isInside(artifactDir, artifactPath) || !fs.existsSync(artifactPath)) {
        throw new StageError(`Package file was not created: ${packInfo.filename}`);
      }

      const sizeBytes = fs.statSync(artifactPath).size;
      const sha256 = await sha256File(artifactPath);
      const files = (packInfo.files || []).map((file) => file.path);
      for (const file of files) ctx.log(`  packed ${file}`);

      const manifest = {
        buildId: ctx.buildId,
        application: ctx.run.application,
        fileName: packInfo.filename,
        sizeBytes,
        sha256,
        npmIntegrity: packInfo.integrity,
        entryCount: packInfo.entryCount,
        files,
        createdAt: new Date().toISOString(),
        qualityGates: {
          tests: ctx.results.tests ? `${ctx.results.tests.passed}/${ctx.results.tests.total} passed` : null,
          qualityErrors: ctx.results.quality ? ctx.results.quality.errors : null,
        },
      };
      await writeJsonAtomic(path.join(artifactDir, 'artifact-manifest.json'), manifest);

      ctx.results.artifact = {
        fileName: packInfo.filename,
        path: `artifacts/${ctx.buildId}/${packInfo.filename}`,
        manifestPath: `artifacts/${ctx.buildId}/artifact-manifest.json`,
        sizeBytes,
        sha256,
        entryCount: packInfo.entryCount,
        files,
        createdAt: manifest.createdAt,
      };
      ctx.log(`Artifact: artifacts/${ctx.buildId}/${packInfo.filename} (${formatBytes(sizeBytes)})`, 'success');
      ctx.log(`SHA-256: ${sha256}`);
      return {
        summary: `${packInfo.filename} (${formatBytes(sizeBytes)}, ${packInfo.entryCount} files)`,
        details: ctx.results.artifact,
      };
    } catch (err) {
      // Never leave a partial artifact behind.
      await fs.promises.rm(artifactDir, { recursive: true, force: true });
      throw err;
    }
  },
};
