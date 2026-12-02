'use strict';

/**
 * Central configuration for the Mini Software Factory.
 * Every directory the factory reads or writes is defined here.
 */
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');

const config = {
  rootDir: ROOT_DIR,

  // The dashboard is only reachable from this machine.
  host: '127.0.0.1',
  port: Number.parseInt(process.env.PORT, 10) || 3000,

  // SECURITY: the factory only builds projects located inside this folder.
  workspaceDir: path.join(ROOT_DIR, 'workspace'),

  // Output locations.
  artifactsDir: path.join(ROOT_DIR, 'artifacts'), // packaged .tgz files, one folder per build
  reportsDir: path.join(ROOT_DIR, 'reports'), // JSON reports + full logs, one per build
  buildsDir: path.join(ROOT_DIR, 'builds'), // isolated, temporary build working copies

  // How many old build working copies to keep on disk.
  keepBuildDirs: 5,

  // Maximum time (ms) each stage command may run before it is killed.
  timeouts: {
    install: 180_000,
    qualityPerFile: 15_000,
    test: 120_000,
    build: 120_000,
    package: 60_000,
  },
};

module.exports = config;
