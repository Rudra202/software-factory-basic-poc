'use strict';

/**
 * Stage 5 - Build
 *
 * Runs "npm run build" and then VERIFIES the result instead of trusting the
 * exit code: the output folder and every expected file (from factory.json)
 * must exist and must have been written during this stage.
 */
const fs = require('node:fs');
const path = require('node:path');
const { runNpm } = require('../../utils/runCommand');
const { listFiles, formatBytes } = require('../../utils/fsUtils');
const { StageError } = require('../../utils/errors');
const { describeExit } = require('./helpers');

module.exports = {
  id: 'build',
  name: 'Build',
  description: 'Run the build script and verify the expected build output exists',

  async run(ctx) {
    const { outputDir, expectedFiles } = ctx.validation.factoryConfig.build;
    const stageStartedAt = Date.now();

    ctx.log('$ npm run build', 'cmd');
    const result = await runNpm(['run', 'build'], { cwd: ctx.workDir, timeoutMs: ctx.config.timeouts.build, onLine: ctx.logLine });
    if (result.exitCode !== 0) {
      throw new StageError(`Build script failed (${describeExit(result)})`, { exitCode: result.exitCode });
    }

    ctx.log(`Verifying build output in ${outputDir}/ ...`);
    const outDir = path.join(ctx.workDir, outputDir);
    if (!fs.existsSync(outDir) || !fs.statSync(outDir).isDirectory()) {
      throw new StageError(`Expected build output folder "${outputDir}/" was not created`, { outputDir });
    }

    const missing = [];
    const stale = [];
    for (const file of expectedFiles) {
      const full = path.join(outDir, file);
      if (!fs.existsSync(full)) {
        missing.push(file);
      } else if (fs.statSync(full).mtimeMs < stageStartedAt - 2000) {
        stale.push(file);
      } else {
        ctx.log(`  ✔ ${outputDir}/${file}`);
      }
    }
    if (missing.length || stale.length) {
      for (const file of missing) ctx.log(`  ✖ missing: ${outputDir}/${file}`, 'error');
      for (const file of stale) ctx.log(`  ✖ not rebuilt: ${outputDir}/${file}`, 'error');
      throw new StageError(`Build output verification failed: ${missing.length} missing, ${stale.length} stale file(s)`, { missing, stale });
    }

    const outputs = listFiles(outDir);
    const totalBytes = outputs.reduce((sum, file) => sum + fs.statSync(file).size, 0);
    ctx.results.build = {
      outputDir,
      files: outputs.map((file) => path.relative(outDir, file).replace(/\\/g, '/')),
      totalBytes,
      durationMs: result.durationMs,
    };
    return {
      summary: `Build output verified: ${outputDir}/ (${outputs.length} files, ${formatBytes(totalBytes)})`,
      details: ctx.results.build,
    };
  },
};
