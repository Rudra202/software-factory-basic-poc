'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseNodeTestOutput } = require('../backend/utils/testOutputParser');

test('parses the spec reporter summary and failing test names', () => {
  const output = [
    '✔ adds numbers (0.5ms)',
    '✖ applies discount (2.1ms)',
    'ℹ tests 2',
    'ℹ suites 0',
    'ℹ pass 1',
    'ℹ fail 1',
    'ℹ cancelled 0',
    'ℹ skipped 0',
    'ℹ todo 0',
    'ℹ duration_ms 120.7',
    '✖ failing tests:',
    '✖ applies discount (2.1ms)',
  ].join('\n');
  const result = parseNodeTestOutput(output);
  assert.equal(result.found, true);
  assert.equal(result.total, 2);
  assert.equal(result.passed, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.durationMs, 121);
  assert.deepEqual(result.failedTests, ['applies discount']);
});

test('parses the TAP reporter summary', () => {
  const output = ['ok 1 - a', 'not ok 2 - b', '# tests 2', '# pass 1', '# fail 1', '# duration_ms 50'].join('\n');
  const result = parseNodeTestOutput(output);
  assert.deepEqual([result.total, result.passed, result.failed, result.durationMs], [2, 1, 1, 50]);
  assert.deepEqual(result.failedTests, ['b']);
});

test('reports found=false when no summary is present', () => {
  assert.equal(parseNodeTestOutput('npm ERR! missing script: test').found, false);
});
