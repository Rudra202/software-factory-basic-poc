'use strict';

/**
 * Stage 2 - Dependency Installation
 *
 * Uses "npm ci" when a valid package-lock.json exists (exact, reproducible
 * install), otherwise "npm install". Lifecycle scripts of dependencies are
 * disabled (--ignore-scripts) so installing cannot run third-party code.
 */
const fs = require('node:fs');
const path = require('node:path');
const { runNpm } = require('../../utils/runCommand');
const { StageError } = require('../../utils/errors');
const { describeExit } = require('./helpers');

function countInstalledPackages(workDir) {
  const hiddenLock = path.join(workDir, 'node_modules', '.package-lock.json');
  try {
    const lock = JSON.parse(fs.readFileSync(hiddenLock, 'utf8'));
    return Object.keys(lock.packages || {}).filter((key) => key.startsWith('node_modules/')).length;
  } catch {
    return 0;
  }
}

module.exports = {
  id: 'install',
  name: 'Install Dependencies',
  description: 'Detect the package manager and install dependencies (npm ci with a lockfile)',

  async run(ctx) {
    const pm = ctx.validation.packageManager;
    const args = pm.lockfile ? ['ci', '--ignore-scripts', '--no-audit', '--no-fund'] : ['install', '--ignore-scripts', '--no-audit', '--no-fund'];
    const command = `npm ${args.join(' ')}`;
    ctx.log(`Package manager detected: npm (${pm.lockfile ? 'lockfile found' : 'no lockfile'})`);
    ctx.log(`$ ${command}`, 'cmd');

    const result = await runNpm(args, { cwd: ctx.workDir, timeoutMs: ctx.config.timeouts.install, onLine: ctx.logLine });
    if (result.exitCode !== 0) {
      throw new StageError(`Dependency installation failed (${describeExit(result)})`, { command, exitCode: result.exitCode });
    }

    const dependencyCount =
      Object.keys(ctx.validation.packageJson.dependencies || {}).length +
      Object.keys(ctx.validation.packageJson.devDependencies || {}).length;
    const installed = countInstalledPackages(ctx.workDir);
    return {
      summary: `${pm.installCommand} succeeded: ${dependencyCount} declared dependencies, ${installed} packages installed`,
      details: { command, exitCode: result.exitCode, durationMs: result.durationMs, declaredDependencies: dependencyCount, packagesInstalled: installed },
    };
  },
};
