'use strict';

/**
 * Quality checker: JavaScript syntax.
 * Runs `node --check <file>` for every file - Node parses the file without executing it.
 */
const path = require('node:path');
const { runNode } = require('../../utils/runCommand');

module.exports = {
  id: 'syntax',
  name: 'JavaScript syntax check (node --check)',

  async run({ files, workDir, timeoutMs }) {
    const issues = [];
    for (const file of files) {
      const relative = path.relative(workDir, file).replace(/\\/g, '/');
      const result = await runNode(['--check', file], { cwd: workDir, timeoutMs });
      if (result.exitCode !== 0) {
        const lineMatch = result.output.match(/:(\d+)\r?\n/);
        const errorLine = result.output.split(/\r?\n/).find((line) => /Error:/.test(line));
        issues.push({
          file: relative,
          line: lineMatch ? Number(lineMatch[1]) : null,
          severity: 'error',
          rule: 'syntax',
          message: errorLine ? errorLine.trim() : `node --check failed (exit code ${result.exitCode})`,
        });
      }
    }
    return { issues };
  },
};
