'use strict';

/* ==========================================================
   Mini Software Factory - dashboard
   All data comes from the backend API; nothing is hardcoded.
   Live updates arrive through Server-Sent Events (/api/pipeline/events).
   ========================================================== */

const $ = (id) => document.getElementById(id);

const state = {
  stages: [], // stage definitions from the backend
  run: null, // current / last run
  running: false,
  projects: [],
  logLines: 0,
  tickTimer: null,
};

/* ---------------- helpers ---------------- */

/** Create an element safely (text is always set with textContent). */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function fmtDuration(ms) {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const m = Math.floor(ms / 60_000);
  return `${m}m ${Math.round((ms % 60_000) / 1000)}s`;
}
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString() : '—');
const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString() : '—');
function fmtBytes(bytes) {
  if (bytes === null || bytes === undefined) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const isJson = (response.headers.get('content-type') || '').includes('application/json');
  const body = isJson ? await response.json() : await response.text();
  if (!response.ok) {
    const message = isJson && body.error ? body.error.message : `Request failed (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return body;
}

function showMessage(kind, text) {
  const box = $('intakeMessage');
  box.hidden = !text;
  box.dataset.kind = kind;
  box.textContent = text || '';
}

function selectedProject() {
  const custom = $('customPath').value.trim();
  return custom || $('projectSelect').value;
}

/* ---------------- project intake ---------------- */

async function loadProjects() {
  try {
    const data = await api('/api/projects');
    state.projects = data.projects;
    $('workspacePath').textContent = data.workspaceDir;
    const select = $('projectSelect');
    const previous = select.value;
    select.replaceChildren(
      ...data.projects.map((p) =>
        el('option', { value: p.id, text: `${p.id}${p.appName ? `  (${p.appName}${p.version ? ' v' + p.version : ''})` : ''}${p.valid ? '' : '  ⚠ invalid'}` })
      )
    );
    if (previous && data.projects.some((p) => p.id === previous)) select.value = previous;
    else if (data.projects.some((p) => p.id === 'sample-project')) select.value = 'sample-project';
    describeProject();
  } catch (err) {
    showMessage('error', `Could not load projects: ${err.message}`);
  }
}

function describeProject() {
  const project = state.projects.find((p) => p.id === $('projectSelect').value);
  $('projectDesc').textContent = project ? project.description || '' : 'No projects found in the workspace folder.';
  $('validationList').replaceChildren();
  showMessage('', '');
}

function renderChecks(checks) {
  const icons = { pass: '✓', warn: '!', fail: '✕' };
  $('validationList').replaceChildren(
    ...checks.map((check) =>
      el('li', { dataset: { status: check.status } },
        el('span', { class: 'ci', text: icons[check.status] }),
        el('span', {}, check.label, el('span', { class: 'cm', text: check.message })))
    )
  );
}

async function validateSelected() {
  $('validateBtn').disabled = true;
  try {
    const result = await api('/api/projects/validate', { method: 'POST', body: JSON.stringify({ project: selectedProject() }) });
    renderChecks(result.checks);
    const failed = result.checks.filter((c) => c.status === 'fail').length;
    showMessage(result.valid ? 'ok' : 'error', result.valid ? 'Project meets the factory standards.' : `${failed} validation check(s) failed. The pipeline would stop at Project Intake.`);
  } catch (err) {
    $('validationList').replaceChildren();
    showMessage('error', err.message);
  } finally {
    $('validateBtn').disabled = false;
  }
}

async function startPipeline() {
  setRunning(true); // optimistic: prevents double clicks immediately
  showMessage('', '');
  try {
    const result = await api('/api/pipeline/run', { method: 'POST', body: JSON.stringify({ project: selectedProject() }) });
    showMessage('info', `Pipeline ${result.buildId} started.`);
    // Fallback in case the SSE event was missed.
    if (!state.run || state.run.buildId !== result.buildId) applyRun(result.run, true);
  } catch (err) {
    showMessage('error', err.message);
    if (err.status !== 409) setRunning(false);
  }
}

/* ---------------- run rendering ---------------- */

function setRunning(running) {
  state.running = running;
  $('runBtn').disabled = running;
  $('projectSelect').disabled = running;
  $('customPath').disabled = running;
  clearInterval(state.tickTimer);
  if (running) state.tickTimer = setInterval(renderDuration, 200);
}

function applyRun(run, resetLog = false) {
  state.run = run;
  if (resetLog) clearLog();
  renderRun();
}

function renderDuration() {
  const run = state.run;
  if (!run) return ($('duration').textContent = '');
  const ms = run.durationMs ?? (run.status === 'RUNNING' ? Date.now() - Date.parse(run.startedAt) : null);
  $('duration').textContent = fmtDuration(ms);
}

function renderRun() {
  const run = state.run;
  renderPipeline();
  renderDuration();
  if (!run) return;

  $('statusBanner').dataset.status = run.status;
  $('statusText').textContent = run.status;
  $('buildId').textContent = run.buildId;
  $('appName').textContent = run.application && run.application.name
    ? `${run.application.name}${run.application.version ? ' v' + run.application.version : ''}`
    : `workspace/${run.application ? run.application.project : '?'}`;
  $('startedAt').textContent = fmtDateTime(run.startedAt);
  $('completedAt').textContent = run.completedAt ? fmtDateTime(run.completedAt) : run.status === 'RUNNING' ? 'running…' : '—';

  const failureBox = $('failureBox');
  failureBox.hidden = !run.failure;
  if (run.failure) {
    failureBox.replaceChildren(el('strong', { text: `Failed at: ${run.failure.stageName || 'unknown stage'}` }), run.failure.message);
  }

  if (run.stages) {
    const failedStage = run.stages.find((s) => s.status === 'FAILED');
    const runningStage = run.stages.find((s) => s.status === 'RUNNING');
    $('pipelineCaption').textContent =
      run.status === 'RUNNING' ? `${run.buildId} · running: ${runningStage ? runningStage.name : '…'}`
        : run.status === 'SUCCESS' ? `${run.buildId} · all stages passed`
          : `${run.buildId} · stopped at ${failedStage ? failedStage.name : 'an error'}`;
  }

  renderTests(run.tests);
  renderArtifact(run);
}

function renderPipeline() {
  const list = $('pipeline');
  const stagesById = new Map(((state.run && state.run.stages) || []).map((s) => [s.id, s]));
  list.replaceChildren(
    ...state.stages.map((def, index) => {
      const stage = stagesById.get(def.id) || { status: 'PENDING' };
      const icon = { PASSED: '✓', FAILED: '✕', SKIPPED: '–', RUNNING: '' }[stage.status] ?? String(index + 1);
      return el('li', { class: 'stage', dataset: { status: stage.status }, title: def.description },
        el('div', { class: 'stage-top' },
          el('span', { class: 'stage-icon', text: icon }),
          el('span', { class: 'stage-name', text: def.name })),
        el('span', { class: 'stage-status', text: stage.status }),
        el('span', { class: 'stage-summary', text: stage.summary || def.description }),
        el('span', { class: 'stage-time', text: stage.durationMs !== null && stage.durationMs !== undefined ? fmtDuration(stage.durationMs) : '' }));
    })
  );
}

function renderTests(tests) {
  $('testsTotal').textContent = tests ? tests.total : '—';
  $('testsPassed').textContent = tests ? tests.passed : '—';
  $('testsFailed').textContent = tests ? tests.failed : '—';
  $('testsFailed').parentElement.dataset.nonzero = String(Boolean(tests && tests.failed > 0));
  $('testsDuration').textContent = tests ? fmtDuration(tests.durationMs) : '—';
  $('failedTests').replaceChildren(...(tests && tests.failedTests ? tests.failedTests.map((name) => el('li', { text: name })) : []));
}

function renderArtifact(run) {
  const box = $('artifactBox');
  if (!run) {
    box.dataset.state = 'empty';
    box.textContent = 'No pipeline has run yet.';
    return;
  }
  if (run.status === 'RUNNING') {
    box.dataset.state = 'waiting';
    box.textContent = `Waiting for build ${run.buildId} to reach the Package stage…`;
    return;
  }
  if (run.status !== 'SUCCESS' || !run.artifact) {
    box.dataset.state = 'blocked';
    box.replaceChildren(
      el('strong', { text: 'No artifact produced. ' }),
      `Build ${run.buildId} ${run.failure ? `failed at "${run.failure.stageName}"` : `ended with status ${run.status}`}. ` +
        'Packaging only happens after every quality gate passes; artifacts of earlier builds are never reused.'
    );
    return;
  }
  const a = run.artifact;
  box.dataset.state = 'ready';
  box.replaceChildren(
    el('div', { class: 'file' }, '📦 ', a.fileName),
    el('dl', { class: 'meta' },
      el('dt', { text: 'Build' }), el('dd', { text: run.buildId }),
      el('dt', { text: 'Size' }), el('dd', { text: `${fmtBytes(a.sizeBytes)} · ${a.entryCount} files` }),
      el('dt', { text: 'SHA-256' }), el('dd', { text: `${a.sha256.slice(0, 20)}…`, title: a.sha256 }),
      el('dt', { text: 'Location' }), el('dd', { text: a.path })),
    el('a', { class: 'btn secondary small', href: `/api/builds/${encodeURIComponent(run.buildId)}/artifact`, download: a.fileName }, 'Download artifact')
  );
}

/* ---------------- logs ---------------- */

function clearLog() {
  $('log').replaceChildren();
  state.logLines = 0;
  $('logCount').textContent = '0 lines';
}

function appendLogs(entries) {
  if (!entries.length) return;
  const log = $('log');
  const fragment = document.createDocumentFragment();
  for (const entry of entries) {
    fragment.append(
      el('div', { class: 'line', dataset: { level: entry.level } },
        el('span', { class: 't', text: fmtTime(entry.time) }),
        el('span', { class: 's', text: entry.stage }),
        el('span', { class: 'm', text: entry.message }))
    );
  }
  log.append(fragment);
  state.logLines += entries.length;
  while (log.childElementCount > 4000) log.firstElementChild.remove();
  $('logCount').textContent = `${state.logLines} lines`;
  if ($('autoScroll').checked) log.scrollTop = log.scrollHeight;
}

/* ---------------- history & reports ---------------- */

async function loadHistory() {
  try {
    const { builds } = await api('/api/builds');
    const body = $('historyBody');
    if (!builds.length) {
      body.replaceChildren(el('tr', { class: 'empty-row' }, el('td', { colspan: '8', text: 'No executions yet. Start a pipeline to create the first report.' })));
      return;
    }
    body.replaceChildren(
      ...builds.map((b) =>
        el('tr', { dataset: { current: String(Boolean(state.run && state.run.buildId === b.buildId)) } },
          el('td', { class: 'mono', text: b.buildId }),
          el('td', { text: b.application && b.application.name ? `${b.application.name}${b.application.version ? ' v' + b.application.version : ''}` : `workspace/${b.application ? b.application.project : '?'}` }),
          el('td', {}, el('span', { class: 'badge', dataset: { status: b.status }, text: b.status })),
          el('td', { text: fmtDateTime(b.startedAt) }),
          el('td', { text: fmtDuration(b.durationMs) }),
          el('td', { text: b.tests ? `${b.tests.passed}/${b.tests.total}` : '—' }),
          el('td', { class: 'mono', text: b.artifact ? b.artifact.fileName : b.failedStage ? `none (failed: ${b.failedStage})` : '—' }),
          el('td', {}, el('button', { class: 'btn ghost small', type: 'button', onclick: () => openReport(b.buildId) }, 'View report')))
      )
    );
  } catch (err) {
    console.error(err);
  }
}

async function openReport(buildId) {
  const dialog = $('reportDialog');
  $('reportTitle').textContent = 'Execution Report';
  $('reportSubtitle').textContent = buildId;
  $('tab-summary').replaceChildren(el('p', { class: 'muted', text: 'Loading…' }));
  $('tab-json').textContent = '';
  $('tab-log').textContent = '';
  dialog.dataset.buildId = buildId;
  selectTab('summary');
  if (!dialog.open) dialog.showModal();
  try {
    const report = await api(`/api/builds/${encodeURIComponent(buildId)}`);
    $('reportTitle').textContent = `Execution Report · ${report.status}`;
    $('reportSubtitle').textContent = `${report.buildId} · ${report.files ? report.files.report : ''}`;
    $('tab-json').textContent = JSON.stringify(report, null, 2);
    renderReportSummary(report);
  } catch (err) {
    $('tab-summary').replaceChildren(el('p', { class: 'message', dataset: { kind: 'error' }, text: err.message }));
  }
}

function renderReportSummary(r) {
  const stat = (label, value) => el('div', { class: 'stat' }, el('span', { class: 'stat-value', text: value }), el('span', { class: 'stat-label', text: label }));
  const parts = [
    el('div', { class: 'summary-grid' },
      stat('Status', r.status),
      stat('Duration', fmtDuration(r.durationMs)),
      stat('Tests', r.tests ? `${r.tests.passed}/${r.tests.total}` : '—'),
      stat('Artifact', r.artifact ? 'yes' : 'none')),
    el('table', { class: 'report-table' },
      el('tbody', {},
        el('tr', {}, el('th', { text: 'Application' }), el('td', { text: r.application ? `${r.application.name || '?'} ${r.application.version || ''} (workspace/${r.application.project})` : '—' })),
        el('tr', {}, el('th', { text: 'Started' }), el('td', { text: fmtDateTime(r.startedAt) })),
        el('tr', {}, el('th', { text: 'Completed' }), el('td', { text: fmtDateTime(r.completedAt) })),
        el('tr', {}, el('th', { text: 'Environment' }), el('td', { text: r.environment ? `Node ${r.environment.node} · ${r.environment.platform}` : '—' }))))
  ];

  if (r.failure) {
    parts.push(el('div', { class: 'report-section' }, el('h3', { text: 'Failure details' }),
      el('div', { class: 'failure' }, el('strong', { text: `Stage: ${r.failure.stageName || '—'}` }), r.failure.message)));
  }

  parts.push(el('div', { class: 'report-section' }, el('h3', { text: 'Stages' }),
    el('table', { class: 'report-table' },
      el('thead', {}, el('tr', {}, el('th', { text: 'Stage' }), el('th', { text: 'Status' }), el('th', { text: 'Duration' }), el('th', { text: 'Summary' }))),
      el('tbody', {}, ...(r.stages || []).map((s) =>
        el('tr', {},
          el('td', { text: s.name }),
          el('td', {}, el('span', { class: 'badge', dataset: { status: s.status }, text: s.status })),
          el('td', { class: 'mono', text: fmtDuration(s.durationMs) }),
          el('td', { class: 'wrap', text: s.summary || '' })))))));

  const intake = (r.stages || []).find((s) => s.id === 'intake');
  if (intake && intake.details && intake.details.checks) {
    parts.push(el('div', { class: 'report-section' }, el('h3', { text: 'Intake validation checks' }),
      el('table', { class: 'report-table' }, el('tbody', {}, ...intake.details.checks.map((c) =>
        el('tr', {}, el('td', {}, el('span', { class: 'badge', dataset: { status: c.status === 'pass' ? 'PASSED' : c.status === 'fail' ? 'FAILED' : 'SKIPPED' }, text: c.status.toUpperCase() })),
          el('td', { text: c.label }), el('td', { class: 'wrap', text: c.message })))))));
  }

  if (r.tests && r.tests.failedTests && r.tests.failedTests.length) {
    parts.push(el('div', { class: 'report-section' }, el('h3', { text: 'Failed tests' }),
      el('ul', { class: 'failed-tests' }, ...r.tests.failedTests.map((t) => el('li', { text: t })))));
  }

  if (r.quality) {
    parts.push(el('div', { class: 'report-section' }, el('h3', { text: 'Code quality' }),
      el('p', { class: 'muted', text: `${r.quality.filesChecked} files · ${r.quality.errors} errors · ${r.quality.warnings} warnings · ${r.quality.infos} info` }),
      r.quality.issues.length ? el('table', { class: 'report-table' }, el('tbody', {}, ...r.quality.issues.map((i) =>
        el('tr', {}, el('td', { text: i.severity }), el('td', { class: 'mono', text: `${i.file}${i.line ? ':' + i.line : ''}` }), el('td', { class: 'wrap', text: `${i.rule}: ${i.message}` }))))) : null));
  }

  if (r.artifact) {
    parts.push(el('div', { class: 'report-section' }, el('h3', { text: 'Artifact' }),
      el('table', { class: 'report-table' }, el('tbody', {},
        el('tr', {}, el('th', { text: 'File' }), el('td', { class: 'mono', text: r.artifact.path })),
        el('tr', {}, el('th', { text: 'Size' }), el('td', { text: fmtBytes(r.artifact.sizeBytes) })),
        el('tr', {}, el('th', { text: 'SHA-256' }), el('td', { class: 'mono wrap', text: r.artifact.sha256 })),
        el('tr', {}, el('th', { text: 'Contents' }), el('td', { class: 'mono wrap', text: (r.artifact.files || []).join(', ') })))),
      el('p', {}, el('a', { class: 'btn secondary small', href: `/api/builds/${encodeURIComponent(r.buildId)}/artifact`, download: r.artifact.fileName }, 'Download artifact'))));
  }

  $('tab-summary').replaceChildren(...parts);
}

async function selectTab(name) {
  for (const tab of document.querySelectorAll('.tab')) tab.setAttribute('aria-selected', String(tab.dataset.tab === name));
  for (const panel of ['summary', 'json', 'log']) $(`tab-${panel}`).hidden = panel !== name;
  const buildId = $('reportDialog').dataset.buildId;
  if (name === 'log' && buildId && !$('tab-log').textContent) {
    try {
      $('tab-log').textContent = await api(`/api/builds/${encodeURIComponent(buildId)}/log`);
    } catch (err) {
      $('tab-log').textContent = `Log not available: ${err.message}`;
    }
  }
}

/* ---------------- live updates (SSE) ---------------- */

function connectEvents() {
  const conn = $('conn');
  const source = new EventSource('/api/pipeline/events');

  source.onopen = () => {
    conn.dataset.state = 'live';
    $('connText').textContent = 'Live: connected to factory';
  };
  source.onerror = () => {
    conn.dataset.state = 'down';
    $('connText').textContent = 'Disconnected: retrying…';
  };
  source.onmessage = (message) => {
    const event = JSON.parse(message.data);
    switch (event.type) {
      case 'snapshot':
        setRunning(event.running);
        applyRun(event.run, true);
        appendLogs(event.logs || []);
        break;
      case 'run-started':
        setRunning(true);
        applyRun(event.run, true);
        loadHistory();
        break;
      case 'stage-updated':
        if (state.run && state.run.buildId === event.buildId) {
          if (event.run) state.run = event.run;
          else state.run.stages = state.run.stages.map((s) => (s.id === event.stage.id ? event.stage : s));
          renderRun();
        }
        break;
      case 'log':
        if (state.run && state.run.buildId === event.buildId) appendLogs([event.entry]);
        break;
      case 'run-finished':
        applyRun(event.run);
        setRunning(false);
        renderDuration();
        loadHistory();
        showMessage(event.run.status === 'SUCCESS' ? 'ok' : 'error',
          event.run.status === 'SUCCESS' ? `Build ${event.run.buildId} succeeded.` : `Build ${event.run.buildId} failed: ${event.run.failure ? event.run.failure.message : event.run.status}`);
        break;
      default:
        break;
    }
  };
}

/* ---------------- init ---------------- */

async function init() {
  $('projectSelect').addEventListener('change', describeProject);
  $('validateBtn').addEventListener('click', validateSelected);
  $('runBtn').addEventListener('click', startPipeline);
  $('refreshHistory').addEventListener('click', loadHistory);
  $('closeReport').addEventListener('click', () => $('reportDialog').close());
  $('reportDialog').addEventListener('click', (e) => { if (e.target === $('reportDialog')) $('reportDialog').close(); });
  for (const tab of document.querySelectorAll('.tab')) tab.addEventListener('click', () => selectTab(tab.dataset.tab));

  try {
    state.stages = (await api('/api/pipeline/stages')).stages;
  } catch (err) {
    showMessage('error', `Cannot reach the factory backend: ${err.message}`);
  }
  renderPipeline();
  renderArtifact(null);
  await Promise.all([loadProjects(), loadHistory()]);
  connectEvents();
}

init();
