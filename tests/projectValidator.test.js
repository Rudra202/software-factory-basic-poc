'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateProject, isSafeRelativePath } = require('../backend/services/projectValidator');
const { createTempFactory } = require('./helpers');

const { config, cleanup } = createTempFactory();
test.after(cleanup);

const failedIds = (result) => result.checks.filter((c) => c.status === 'fail').map((c) => c.id);

test('the sample project passes every intake check', () => {
  const result = validateProject(path.join(config.workspaceDir, 'sample-project'));
  assert.equal(result.valid, true);
  assert.deepEqual(failedIds(result), []);
  assert.equal(result.packageManager.installCommand, 'npm ci');
  assert.equal(result.factoryConfig.build.outputDir, 'dist');
});

test('the invalid project is rejected with specific reasons', () => {
  const result = validateProject(path.join(config.workspaceDir, 'invalid-project'));
  assert.equal(result.valid, false);
  assert.deepEqual(failedIds(result).sort(), ['factory-json', 'package-name', 'package-version', 'script-build'].sort());
});

test('a factory.json that points outside the project is rejected', () => {
  const dir = path.join(config.workspaceDir, 'sample-project');
  const file = path.join(dir, 'factory.json');
  const original = fs.readFileSync(file, 'utf8');
  try {
    fs.writeFileSync(file, JSON.stringify({ build: { outputDir: '../../outside', expectedFiles: [] } }));
    assert.ok(failedIds(validateProject(dir)).includes('factory-json'));
  } finally {
    fs.writeFileSync(file, original);
  }
});

test('isSafeRelativePath', () => {
  assert.equal(isSafeRelativePath('dist'), true);
  assert.equal(isSafeRelativePath('build/out'), true);
  assert.equal(isSafeRelativePath('../dist'), false);
  assert.equal(isSafeRelativePath('C:\\temp'), false);
  assert.equal(isSafeRelativePath(''), false);
  assert.equal(isSafeRelativePath(42), false);
});
