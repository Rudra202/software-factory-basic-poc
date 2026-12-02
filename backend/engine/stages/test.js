'use strict';

/**
 * Stage 4 - Automated Tests
 *
 * Runs the project's "npm test" script and parses the Node.js test runner
 * summary. The stage FAILS (and the pipeline stops) when:
 *   - the test command exits with a non-zero code,
 *   - any test fails, or
 *   - no tests were found (a factory should never ship untested code).
 */
const { runNpm } = require('../../utils/runCommand');
const { parseNodeTestOutput } = require('../../utils/testOutputParser');
const { StageError } = require('../../utils/errors');
const { describeExit } = require('./helpers');

module.exports = {
  id: 'test',
  name: 'Automated Tests',
  description: 'Run the test suite; the factory stops if any test fails',

  async run(ctx) {
    ctx.log('$ npm test', 'cmd');
    const result = await runNpm(['test'], { cwd: ctx.workDir, timeoutMs: ctx.config.timeouts.test, onLine: ctx.logLine });
    const parsed = parseNodeTestOutput(result.output);

    const tests = {
      total: parsed.total,
      passed: parsed.passed,
      failed: parsed.failed,
      skipped: parsed.skipped,
      durationMs: parsed.durationMs ?? result.durationMs,
      failedTests: parsed.failedTests,
      exitCode: result.exitCode,
      resultsDetected: parsed.found,
    };
    ctx.results.tests = tests;

    if (result.timedOut || result.error) {
      throw new StageError(`Test command did not complete (${describeExit(result)})`, tests);
    }
    if (!parsed.found) {
      throw new StageError(`Could not read test results from the output (${describeExit(result)})`, tests);
    }
    if (parsed.total === 0) {
      throw new StageError('No automated tests were found - the factory requires tests', tests);
    }
    if (parsed.failed > 0 || result.exitCode !== 0) {
      for (const name of parsed.failedTests) ctx.log(`  ✖ failed: ${name}`, 'error');
      throw new StageError(`${parsed.failed} of ${parsed.total} tests failed`, tests);
    }
    return {
      summary: `${parsed.passed}/${parsed.total} tests passed in ${tests.durationMs} ms`,
      details: tests,
    };
  },
};
