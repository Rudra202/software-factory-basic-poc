'use strict';

/** Lists the projects available in the configured workspace. */
const fs = require('node:fs');
const path = require('node:path');
const { readJsonSafe } = require('../utils/fsUtils');
const { validateProject } = require('./projectValidator');

function listProjects(workspaceDir) {
  if (!fs.existsSync(workspaceDir)) return [];
  return fs
    .readdirSync(workspaceDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => {
      const dir = path.join(workspaceDir, entry.name);
      const pkg = readJsonSafe(path.join(dir, 'package.json'));
      const validation = validateProject(dir);
      return {
        id: entry.name,
        appName: pkg.ok && typeof pkg.value.name === 'string' ? pkg.value.name : null,
        version: pkg.ok && typeof pkg.value.version === 'string' ? pkg.value.version : null,
        description: pkg.ok && typeof pkg.value.description === 'string' ? pkg.value.description : '',
        valid: validation.valid,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

module.exports = { listProjects };
