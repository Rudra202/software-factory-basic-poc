'use strict';

/**
 * Project Validator - checks that a project follows the factory's standards
 * BEFORE any of its code is executed.
 *
 * Each check returns { id, label, status: 'pass'|'warn'|'fail', message }.
 * A project is valid only if no check has status 'fail'.
 */
const fs = require('node:fs');
const path = require('node:path');
const { readJsonSafe } = require('../utils/fsUtils');

const NPM_NAME_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** A relative path that stays inside the project (no "..", no drive letters). */
function isSafeRelativePath(value) {
  if (typeof value !== 'string' || value.trim() === '' || value.includes('\0')) return false;
  if (path.isAbsolute(value) || /^[a-zA-Z]:/.test(value)) return false;
  const normalized = path.normalize(value);
  return normalized.split(path.sep)[0] !== '..';
}

function validateProject(projectDir) {
  const checks = [];
  const add = (id, label, status, message) => checks.push({ id, label, status, message });

  let packageJson = null;
  let factoryConfig = null;
  let packageManager = null;

  // 1. package.json
  const pkgPath = path.join(projectDir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    add('package-json', 'package.json present', 'fail', 'package.json is missing.');
  } else {
    const parsed = readJsonSafe(pkgPath);
    if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null) {
      add('package-json', 'package.json present', 'fail', `package.json is not valid JSON: ${parsed.error || 'not an object'}`);
    } else {
      packageJson = parsed.value;
      add('package-json', 'package.json present', 'pass', 'package.json found and parsed.');
    }
  }

  if (packageJson) {
    // 2. name + version
    const name = packageJson.name;
    if (typeof name === 'string' && name.length <= 214 && NPM_NAME_RE.test(name)) {
      add('package-name', 'Valid package name', 'pass', `name: ${name}`);
    } else {
      add('package-name', 'Valid package name', 'fail', `"${name ?? '(missing)'}" is not a valid npm package name.`);
    }
    if (typeof packageJson.version === 'string' && SEMVER_RE.test(packageJson.version)) {
      add('package-version', 'Semantic version', 'pass', `version: ${packageJson.version}`);
    } else {
      add('package-version', 'Semantic version', 'fail', `version "${packageJson.version ?? '(missing)'}" is not semantic (x.y.z).`);
    }

    // 3. required scripts
    const scripts = packageJson.scripts || {};
    for (const script of ['test', 'build']) {
      if (typeof scripts[script] === 'string' && scripts[script].trim()) {
        add(`script-${script}`, `"${script}" script defined`, 'pass', `${script}: ${scripts[script]}`);
      } else {
        add(`script-${script}`, `"${script}" script defined`, 'fail', `package.json has no "${script}" script.`);
      }
    }
  }

  // 4. factory.json (the factory contract)
  const factoryPath = path.join(projectDir, 'factory.json');
  if (!fs.existsSync(factoryPath)) {
    add('factory-json', 'factory.json contract', 'fail', 'factory.json is missing (it defines build output and quality scope).');
  } else {
    const parsed = readJsonSafe(factoryPath);
    if (!parsed.ok) {
      add('factory-json', 'factory.json contract', 'fail', `factory.json is not valid JSON: ${parsed.error}`);
    } else {
      const cfg = parsed.value || {};
      const problems = [];
      const outputDir = cfg.build && cfg.build.outputDir;
      const expected = (cfg.build && cfg.build.expectedFiles) || [];
      const include = (cfg.quality && cfg.quality.include) || ['src'];
      if (!isSafeRelativePath(outputDir)) problems.push('build.outputDir must be a relative folder inside the project');
      if (!Array.isArray(expected) || !expected.every(isSafeRelativePath)) problems.push('build.expectedFiles must be relative paths');
      if (!Array.isArray(include) || !include.every(isSafeRelativePath)) problems.push('quality.include must be relative paths');
      if (problems.length) {
        add('factory-json', 'factory.json contract', 'fail', problems.join('; '));
      } else {
        factoryConfig = {
          projectType: cfg.projectType || 'node',
          quality: { include },
          build: { outputDir, expectedFiles: expected },
          package: { enabled: !(cfg.package && cfg.package.enabled === false) },
        };
        add('factory-json', 'factory.json contract', 'pass', `build output: ${outputDir}/ (${expected.length} expected files)`);
      }
    }
  }

  // 5. package manager + lockfile
  if (fs.existsSync(path.join(projectDir, 'yarn.lock')) || fs.existsSync(path.join(projectDir, 'pnpm-lock.yaml'))) {
    add('lockfile', 'Supported package manager', 'fail', 'yarn/pnpm projects are not supported by this POC (npm only).');
  } else if (fs.existsSync(path.join(projectDir, 'package-lock.json'))) {
    const lock = readJsonSafe(path.join(projectDir, 'package-lock.json'));
    if (!lock.ok) {
      add('lockfile', 'Valid npm lockfile', 'fail', `package-lock.json is not valid JSON: ${lock.error}`);
    } else if (!(lock.value.lockfileVersion >= 2)) {
      add('lockfile', 'Valid npm lockfile', 'fail', 'package-lock.json must be lockfileVersion 2 or newer.');
    } else if (packageJson && lock.value.name && lock.value.name !== packageJson.name) {
      add('lockfile', 'Valid npm lockfile', 'fail', 'package-lock.json belongs to a different package name.');
    } else {
      packageManager = { name: 'npm', installCommand: 'npm ci', lockfile: 'package-lock.json' };
      add('lockfile', 'Valid npm lockfile', 'pass', `package-lock.json v${lock.value.lockfileVersion} -> reproducible install with "npm ci"`);
    }
  } else if (packageJson) {
    packageManager = { name: 'npm', installCommand: 'npm install', lockfile: null };
    add('lockfile', 'Valid npm lockfile', 'warn', 'No package-lock.json: falling back to "npm install" (not reproducible).');
  }

  // 6. source folders exist
  if (factoryConfig) {
    const missing = factoryConfig.quality.include.filter((dir) => !fs.existsSync(path.join(projectDir, dir)));
    if (missing.length === factoryConfig.quality.include.length) {
      add('source-dirs', 'Source folders present', 'fail', `None of the quality folders exist: ${missing.join(', ')}`);
    } else if (missing.length) {
      add('source-dirs', 'Source folders present', 'warn', `Missing folders (skipped): ${missing.join(', ')}`);
    } else {
      add('source-dirs', 'Source folders present', 'pass', factoryConfig.quality.include.join(', '));
    }
  }

  const valid = checks.every((check) => check.status !== 'fail');
  return { valid, checks, packageJson, factoryConfig, packageManager };
}

module.exports = { validateProject, isSafeRelativePath };
