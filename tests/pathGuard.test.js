'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveProjectPath, isInside } = require('../backend/utils/pathGuard');
const { createTempFactory } = require('./helpers');

const { config, cleanup } = createTempFactory();
test.after(cleanup);

const rejectsWith = (input, code) => assert.throws(() => resolveProjectPath(config.workspaceDir, input), (err) => err.code === code);

test('accepts a project folder name inside the workspace', () => {
  const resolved = resolveProjectPath(config.workspaceDir, 'sample-project');
  assert.equal(path.basename(resolved), 'sample-project');
});

test('accepts an absolute path inside the workspace', () => {
  const absolute = path.join(config.workspaceDir, 'sample-project');
  assert.equal(resolveProjectPath(config.workspaceDir, absolute), fs.realpathSync(absolute));
});

test('rejects absolute paths outside the workspace', () => {
  rejectsWith(process.platform === 'win32' ? 'C:\\Windows' : '/etc', 'PATH_OUTSIDE_WORKSPACE');
});

test('rejects ".." traversal out of the workspace', () => {
  rejectsWith('..', 'PATH_OUTSIDE_WORKSPACE');
  rejectsWith('sample-project/../../', 'PATH_OUTSIDE_WORKSPACE');
});

test('rejects the workspace folder itself', () => {
  rejectsWith('.', 'PATH_OUTSIDE_WORKSPACE');
});

test('rejects empty, missing and malformed input', () => {
  rejectsWith('', 'PROJECT_REQUIRED');
  rejectsWith(undefined, 'PROJECT_REQUIRED');
  rejectsWith({ evil: true }, 'PROJECT_REQUIRED');
  rejectsWith('does-not-exist', 'PROJECT_NOT_FOUND');
  rejectsWith('x\0y', 'PATH_INVALID');
});

test('rejects a junction/symlink inside the workspace that points outside it', (t) => {
  const link = path.join(config.workspaceDir, 'escape-link');
  try {
    fs.symlinkSync(path.dirname(config.workspaceDir) + '/..', link, 'junction');
  } catch {
    t.skip('cannot create links on this system');
    return;
  }
  rejectsWith('escape-link', 'PATH_OUTSIDE_WORKSPACE');
  fs.rmSync(link, { force: true, recursive: false });
});

test('isInside handles sibling folders with a common prefix', () => {
  assert.equal(isInside(path.resolve('/a/work'), path.resolve('/a/workspace-evil')), false);
  assert.equal(isInside(path.resolve('/a/work'), path.resolve('/a/work/app')), true);
});
