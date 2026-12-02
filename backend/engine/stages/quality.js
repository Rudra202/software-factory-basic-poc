'use strict';

/**
 * Stage 3 - Code Quality
 *
 * Runs a list of pluggable "checkers" over the project's JavaScript files.
 * Quality gate: any issue with severity "error" fails the stage.
 *
 * To add ESLint/SonarQube later: create a module with { id, name, run() }
 * returning { issues: [...] } and add it to CHECKERS below.
 */
const path = require('node:path');
const { listFiles } = require('../../utils/fsUtils');
const { StageError } = require('../../utils/errors');
const syntaxChecker = require('../quality/syntaxChecker');
const basicRulesChecker = require('../quality/basicRulesChecker');

const CHECKERS = [syntaxChecker, basicRulesChecker];
const JS_EXTENSIONS = ['.js', '.cjs', '.mjs'];

module.exports = {
  id: 'quality',
  name: 'Code Quality',
  description: 'Syntax check every JavaScript file and apply basic coding rules (quality gate)',
  CHECKERS,

  async run(ctx) {
    const include = ctx.validation.factoryConfig.quality.include;
    const files = include.flatMap((dir) => listFiles(path.join(ctx.workDir, dir), { extensions: JS_EXTENSIONS }));
    if (files.length === 0) {
      throw new StageError('No JavaScript files found to check', { include });
    }
    ctx.log(`Checking ${files.length} JavaScript files in: ${include.join(', ')}`);

    const issues = [];
    const checkers = [];
    for (const checker of CHECKERS) {
      ctx.log(`▶ ${checker.name}`);
      const result = await checker.run({ files, workDir: ctx.workDir, timeoutMs: ctx.config.timeouts.qualityPerFile });
      issues.push(...result.issues);
      checkers.push({ id: checker.id, name: checker.name, issues: result.issues.length });
      ctx.log(`  ${result.issues.length === 0 ? '✔ no issues' : `${result.issues.length} issue(s)`}`, result.issues.length ? 'warn' : 'info');
    }

    for (const issue of issues) {
      const level = issue.severity === 'error' ? 'error' : issue.severity === 'warning' ? 'warn' : 'info';
      ctx.log(`  [${issue.severity}] ${issue.file}${issue.line ? `:${issue.line}` : ''} ${issue.rule}: ${issue.message}`, level);
    }

    const count = (severity) => issues.filter((issue) => issue.severity === severity).length;
    const quality = {
      filesChecked: files.length,
      errors: count('error'),
      warnings: count('warning'),
      infos: count('info'),
      checkers,
      issues,
    };
    ctx.results.quality = quality;

    if (quality.errors > 0) {
      throw new StageError(`Quality gate failed: ${quality.errors} error(s) found`, quality);
    }
    return {
      summary: `${files.length} files checked: ${quality.errors} errors, ${quality.warnings} warnings`,
      details: { filesChecked: files.length, errors: quality.errors, warnings: quality.warnings, infos: quality.infos, checkers },
    };
  },
};
