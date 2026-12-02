'use strict';

/**
 * Path Guard - the factory's first security control.
 *
 * Every project path coming from the dashboard/API is resolved here. A path is
 * accepted only if it points to an existing directory INSIDE the configured
 * workspace, after resolving "..", absolute paths and symbolic links/junctions.
 */
const fs = require('node:fs');
const path = require('node:path');
const { FactoryError } = require('./errors');

/** True when `child` is strictly inside `parent` (not equal to it). */
function isInside(parent, child) {
  const relative = path.relative(parent, child);
  if (relative === '' || path.isAbsolute(relative)) return false;
  return relative.split(path.sep)[0] !== '..';
}

/**
 * Resolve a user-supplied project reference (a folder name such as
 * "sample-project" or a full path) to a safe absolute directory.
 * @throws {FactoryError} when the path is invalid or outside the workspace.
 */
function resolveProjectPath(workspaceDir, input) {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new FactoryError('PROJECT_REQUIRED', 'A project must be selected.');
  }
  const value = input.trim();
  if (value.length > 260 || value.includes('\0')) {
    throw new FactoryError('PATH_INVALID', 'The project path is not valid.');
  }

  const workspaceReal = fs.realpathSync(workspaceDir);
  // Relative values are resolved against the workspace; absolute values stay absolute.
  const candidate = path.resolve(workspaceReal, value);

  if (!isInside(workspaceReal, candidate)) {
    throw new FactoryError(
      'PATH_OUTSIDE_WORKSPACE',
      `Rejected: "${value}" is outside the configured workspace (${workspaceReal}). ` +
        'The factory only builds projects inside its workspace folder.',
      403
    );
  }
  if (!fs.existsSync(candidate)) {
    throw new FactoryError('PROJECT_NOT_FOUND', `Project folder not found: ${path.relative(workspaceReal, candidate)}`, 404);
  }

  // Resolve symlinks/junctions and check again, so a link cannot escape the workspace.
  const real = fs.realpathSync(candidate);
  if (!isInside(workspaceReal, real)) {
    throw new FactoryError('PATH_OUTSIDE_WORKSPACE', `Rejected: "${value}" links to a location outside the workspace.`, 403);
  }
  if (!fs.statSync(real).isDirectory()) {
    throw new FactoryError('PATH_NOT_DIRECTORY', `"${value}" is not a folder.`);
  }
  return real;
}

module.exports = { resolveProjectPath, isInside };
