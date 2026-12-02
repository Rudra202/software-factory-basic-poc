'use strict';

/** Test helpers: build a throw-away factory configuration in the OS temp folder. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const baseConfig = require('../backend/config');

function createTempFactory() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-test-'));
  const config = {
    ...baseConfig,
    workspaceDir: path.join(root, 'workspace'),
    artifactsDir: path.join(root, 'artifacts'),
    reportsDir: path.join(root, 'reports'),
    buildsDir: path.join(root, 'builds'),
  };
  fs.mkdirSync(config.workspaceDir, { recursive: true });
  // Copy the real sample project into the temp workspace (never modify the real one in tests).
  fs.cpSync(path.join(baseConfig.workspaceDir, 'sample-project'), path.join(config.workspaceDir, 'sample-project'), {
    recursive: true,
    filter: (src) => !/[\\/](node_modules|dist)([\\/]|$)/.test(src),
  });
  fs.cpSync(path.join(baseConfig.workspaceDir, 'invalid-project'), path.join(config.workspaceDir, 'invalid-project'), { recursive: true });
  const cleanup = () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  return { root, config, cleanup };
}

const GOOD = '  return roundMoney(amount * (1 - percent / 100));';
const BAD = '  return roundMoney(amount - percent); // BUG';

function setBug(config, broken) {
  const file = path.join(config.workspaceDir, 'sample-project', 'src', 'pricing.js');
  const source = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, broken ? source.replace(GOOD, BAD) : source.replace(BAD, GOOD));
}

module.exports = { createTempFactory, setBug };
