'use strict';

/** Human-readable explanation of why a command failed. */
function describeExit(result) {
  if (result.timedOut) return `timed out after ${result.durationMs} ms`;
  if (result.error) return `could not start: ${result.error}`;
  return `exit code ${result.exitCode}`;
}

module.exports = { describeExit };
