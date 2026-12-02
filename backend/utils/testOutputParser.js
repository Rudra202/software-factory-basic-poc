'use strict';

/**
 * Parses the summary printed by the Node.js built-in test runner.
 *
 * Supports the "spec" reporter:   ℹ tests 13   /  ✖ failing test name (1.2ms)
 * and the "tap" reporter:         # tests 13   /  not ok 3 - failing test name
 */
function parseNodeTestOutput(output) {
  const text = String(output || '');
  const counts = {};
  const summaryRe = /^\s*(?:ℹ|#)\s*(tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\s+([\d.]+)\s*$/gm;
  for (const match of text.matchAll(summaryRe)) {
    counts[match[1]] = Number(match[2]);
  }

  const failedTests = new Set();
  // spec reporter: "✖ name (12.3ms)" - skip the "✖ failing tests:" heading.
  for (const match of text.matchAll(/^\s*✖\s+(.+?)\s+\([\d.]+m?s\)\s*$/gm)) {
    failedTests.add(match[1]);
  }
  // tap reporter: "not ok 3 - name"
  for (const match of text.matchAll(/^\s*not ok \d+ - (.+?)\s*$/gm)) {
    failedTests.add(match[1].replace(/\s+#.*$/, ''));
  }

  const found = counts.tests !== undefined;
  return {
    found,
    total: counts.tests ?? 0,
    passed: counts.pass ?? 0,
    failed: (counts.fail ?? 0) + (counts.cancelled ?? 0),
    skipped: (counts.skipped ?? 0) + (counts.todo ?? 0),
    durationMs: counts.duration_ms !== undefined ? Math.round(counts.duration_ms) : null,
    failedTests: [...failedTests],
  };
}

module.exports = { parseNodeTestOutput };
