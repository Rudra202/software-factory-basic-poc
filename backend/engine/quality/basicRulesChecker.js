'use strict';

/**
 * Quality checker: a few simple, explainable coding rules.
 * In a real factory this is where ESLint / SonarQube would plug in.
 */
const fs = require('node:fs');
const path = require('node:path');

const MAX_FILE_LINES = 400;

const LINE_RULES = [
  { rule: 'no-eval', severity: 'error', pattern: /\beval\s*\(/, message: 'eval() is not allowed (security risk)' },
  { rule: 'no-debugger', severity: 'error', pattern: /^\s*debugger\s*;?\s*$/, message: 'debugger statement left in code' },
  { rule: 'no-console-in-src', severity: 'warning', pattern: /\bconsole\.log\s*\(/, message: 'console.log in production source', onlyIn: 'src/' },
  { rule: 'todo-comment', severity: 'info', pattern: /\/\/.*\b(TODO|FIXME)\b/, message: 'unresolved TODO/FIXME comment' },
];

module.exports = {
  id: 'rules',
  name: 'Basic coding rules',

  async run({ files, workDir }) {
    const issues = [];
    for (const file of files) {
      const relative = path.relative(workDir, file).replace(/\\/g, '/');
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      if (lines.length > MAX_FILE_LINES) {
        issues.push({ file: relative, line: null, severity: 'warning', rule: 'max-file-length', message: `file has ${lines.length} lines (max ${MAX_FILE_LINES})` });
      }
      lines.forEach((text, index) => {
        for (const rule of LINE_RULES) {
          if (rule.onlyIn && !relative.startsWith(rule.onlyIn)) continue;
          if (rule.pattern.test(text)) {
            issues.push({ file: relative, line: index + 1, severity: rule.severity, rule: rule.rule, message: rule.message });
          }
        }
      });
    }
    return { issues };
  },
};
