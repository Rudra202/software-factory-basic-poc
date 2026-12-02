'use strict';

/**
 * Stage 1 - Project Intake & Validation
 *
 * 1. Validates the project against the factory standards (no project code runs yet).
 * 2. Copies the source into an isolated build folder: builds/<buildId>/source.
 *    node_modules, .git and old build output are NOT copied, so every build
 *    starts clean and cannot reuse stale output from an earlier build.
 */
const fs = require('node:fs');
const path = require('node:path');
const { validateProject } = require('../../services/projectValidator');
const { StageError } = require('../../utils/errors');

const ICONS = { pass: '✔', warn: '⚠', fail: '✖' };

module.exports = {
  id: 'intake',
  name: 'Project Intake',
  description: 'Validate project structure and snapshot the source into an isolated build workspace',

  async run(ctx) {
    ctx.log(`Project folder: workspace/${path.relative(ctx.config.workspaceDir, ctx.projectDir).replace(/\\/g, '/')}`);
    const result = validateProject(ctx.projectDir);

    if (result.packageJson) {
      ctx.setApplication({
        name: typeof result.packageJson.name === 'string' ? result.packageJson.name : null,
        version: typeof result.packageJson.version === 'string' ? result.packageJson.version : null,
      });
    }

    for (const check of result.checks) {
      const level = check.status === 'fail' ? 'error' : check.status === 'warn' ? 'warn' : 'info';
      ctx.log(`${ICONS[check.status]} ${check.label}: ${check.message}`, level);
    }

    const failed = result.checks.filter((check) => check.status === 'fail');
    if (!result.valid) {
      throw new StageError(`Project validation failed: ${failed.length} check(s) did not pass`, { checks: result.checks });
    }
    ctx.validation = result;

    // Snapshot the source into the isolated build workspace.
    const outputDirName = path.normalize(result.factoryConfig.build.outputDir).split(path.sep)[0];
    const excludedTopLevel = new Set([outputDirName]);
    ctx.log(`Creating isolated build workspace: builds/${ctx.buildId}/source (excluding node_modules, .git, ${outputDirName}/)`);
    await fs.promises.cp(ctx.projectDir, ctx.workDir, {
      recursive: true,
      filter: (src) => {
        const relative = path.relative(ctx.projectDir, src);
        if (relative === '') return true;
        const parts = relative.split(path.sep);
        if (parts.includes('node_modules') || parts.includes('.git')) return false;
        if (parts.length === 1 && (excludedTopLevel.has(parts[0]) || parts[0].endsWith('.tgz'))) return false;
        return true;
      },
    });

    const passed = result.checks.filter((check) => check.status === 'pass').length;
    const warnings = result.checks.filter((check) => check.status === 'warn').length;
    return {
      summary: `${passed}/${result.checks.length} checks passed${warnings ? `, ${warnings} warning(s)` : ''}; source snapshot created`,
      details: { checks: result.checks, buildWorkspace: `builds/${ctx.buildId}/source` },
    };
  },
};
