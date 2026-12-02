'use strict';

/** HTTP API tests: starts the real Express app on a random local port. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../backend/server');
const { createTempFactory } = require('./helpers');

const { config, cleanup } = createTempFactory();
const { app, engine } = createApp({ config });
let server;
let base;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  await engine.whenIdle();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  cleanup();
});

const post = (path, body, headers = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('serves the dashboard with security headers', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Mini Software Factory/);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('lists workspace projects', async () => {
  const body = await (await fetch(base + '/api/projects')).json();
  assert.deepEqual(body.projects.map((p) => p.id), ['invalid-project', 'sample-project']);
});

test('validates a project without running it', async () => {
  const body = await (await post('/api/projects/validate', { project: 'invalid-project' })).json();
  assert.equal(body.valid, false);
});

test('rejects paths outside the workspace (403)', async () => {
  const res = await post('/api/pipeline/run', { project: process.platform === 'win32' ? 'C:\\Windows' : '/etc' });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error.code, 'PATH_OUTSIDE_WORKSPACE');
});

test('rejects non-JSON (form) posts and cross-site origins', async () => {
  const form = await fetch(base + '/api/pipeline/run', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'project=sample-project' });
  assert.equal(form.status, 415);
  const cross = await post('/api/pipeline/run', { project: 'sample-project' }, { Origin: 'https://evil.example' });
  assert.equal(cross.status, 403);
});

test('rejects malformed build IDs (no path traversal into files)', async () => {
  assert.equal((await fetch(base + '/api/builds/..%2F..%2Fpackage')).status, 400);
  assert.equal((await fetch(base + '/api/builds/build-20990101-000000-abcd')).status, 404);
});

test('starts a pipeline (202), rejects a duplicate (409), and serves the report', { timeout: 120_000 }, async () => {
  const first = await post('/api/pipeline/run', { project: 'sample-project' });
  assert.equal(first.status, 202);
  const { buildId } = await first.json();
  const second = await post('/api/pipeline/run', { project: 'sample-project' });
  assert.equal(second.status, 409);

  await engine.whenIdle();
  const report = await (await fetch(`${base}/api/builds/${buildId}`)).json();
  assert.equal(report.status, 'SUCCESS');
  const artifact = await fetch(`${base}/api/builds/${buildId}/artifact`);
  assert.equal(artifact.status, 200);
  assert.ok((await artifact.arrayBuffer()).byteLength > 0);
  const history = await (await fetch(base + '/api/builds')).json();
  assert.equal(history.builds[0].buildId, buildId);
});
