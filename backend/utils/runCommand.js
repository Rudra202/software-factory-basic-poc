'use strict';

/**
 * Safe command runner built on Node.js child_process.spawn.
 *
 * - Commands are FIXED by the factory stages (never taken from the dashboard).
 * - No shell is used, so arguments cannot be interpreted as shell syntax.
 * - Output is streamed line by line to a callback (for live logs).
 * - Every command has a timeout; on timeout the whole process tree is killed.
 * - The promise always resolves with { exitCode, timedOut, durationMs, output, ... }.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const MAX_CAPTURED_CHARS = 2_000_000;

/** Locate npm's JavaScript entry point so npm can be run with `node npm-cli.js` (no shell). */
function resolveNpm() {
  const candidates = [
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    process.env.npm_execpath,
  ];
  for (const candidate of candidates) {
    if (candidate && candidate.endsWith('npm-cli.js') && fs.existsSync(candidate)) {
      return { command: process.execPath, prefixArgs: [candidate], shell: false };
    }
  }
  // Fallback: rely on npm being on PATH. Windows needs a shell to run npm.cmd.
  const isWindows = process.platform === 'win32';
  return { command: isWindows ? 'npm.cmd' : 'npm', prefixArgs: [], shell: isWindows };
}

const NPM = resolveNpm();

/** Variables of the factory's own process that must NOT leak into a project build. */
const BLOCKED_ENV = new Set(['FORCE_COLOR', 'NODE_OPTIONS', 'NODE_TEST_CONTEXT']);

/** Environment for child processes: inherit PATH etc., but drop npm_* variables
 *  from the factory's own `npm start` and Node.js runner internals (for example
 *  NODE_TEST_CONTEXT, which would change how the project's `node --test` reports). */
function childEnv() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (/^npm_/i.test(key) || BLOCKED_ENV.has(key.toUpperCase())) continue;
    env[key] = value;
  }
  env.CI = 'true';
  env.NO_COLOR = '1';
  return env;
}

function killTree(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => {});
  } else {
    child.kill('SIGKILL');
  }
}

function quoteForShell(arg) {
  return /[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}

/**
 * @param {object} options
 * @param {string} options.command  executable
 * @param {string[]} [options.args]
 * @param {string} options.cwd
 * @param {number} [options.timeoutMs]
 * @param {(line: string, stream: 'stdout'|'stderr') => void} [options.onLine]
 * @param {boolean} [options.shell]
 */
function runCommand({ command, args = [], cwd, timeoutMs = 120_000, onLine = () => {}, shell = false }) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let output = ''; // stdout + stderr combined (for logs / parsing)
    let stdout = ''; // stdout only (for machine-readable output such as `npm pack --json`)
    let timedOut = false;
    let settled = false;
    let child;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...result, timedOut, durationMs: Date.now() - startedAt, output, stdout });
    };

    try {
      const finalArgs = shell ? args.map(quoteForShell) : args;
      child = spawn(command, finalArgs, { cwd, env: childEnv(), shell, windowsHide: true });
    } catch (err) {
      resolve({ exitCode: null, error: err.message, timedOut: false, durationMs: 0, output: '', stdout: '' });
      return;
    }

    const attach = (stream, name) => {
      let pending = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        if (output.length < MAX_CAPTURED_CHARS) output += chunk;
        if (name === 'stdout' && stdout.length < MAX_CAPTURED_CHARS) stdout += chunk;
        pending += chunk;
        const lines = pending.split(/\r?\n/);
        pending = lines.pop();
        for (const line of lines) onLine(line, name);
      });
      stream.on('end', () => {
        if (pending) onLine(pending, name);
        pending = '';
      });
    };
    attach(child.stdout, 'stdout');
    attach(child.stderr, 'stderr');

    const timer = setTimeout(() => {
      timedOut = true;
      onLine(`Command timed out after ${timeoutMs} ms - terminating process tree`, 'stderr');
      killTree(child);
    }, timeoutMs);

    child.on('error', (err) => finish({ exitCode: null, error: err.message }));
    child.on('close', (code, signal) => finish({ exitCode: code, signal }));
  });
}

/** Run an npm command, e.g. runNpm(['ci'], {...}). */
function runNpm(args, options) {
  return runCommand({ ...options, command: NPM.command, args: [...NPM.prefixArgs, ...args], shell: NPM.shell });
}

/** Run the current Node.js executable, e.g. runNode(['--check', 'file.js'], {...}). */
function runNode(args, options) {
  return runCommand({ ...options, command: process.execPath, args, shell: false });
}

module.exports = { runCommand, runNpm, runNode, NPM };
