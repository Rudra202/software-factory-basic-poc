# Mini Software Factory: Local POC

A small but real **Software Factory** that runs entirely on a Windows laptop. Pick a project, press
**Start Pipeline**, and the factory validates, installs, quality-checks, tests, builds and packages it.
Every execution gets a JSON report, and you watch it all live on a dark-themed dashboard.

```
npm install      # once
npm start        # then open http://localhost:3000
```

---

## 1. What is a Software Factory?

A **Software Factory** is an organized combination of **tools, automation, reusable processes, quality
gates and standards** that turns source code into a trustworthy, deliverable product in a *repeatable*
way. It works like a manufacturing line:

| Manufacturing plant | Software Factory |
|---|---|
| Raw material inspection | Project intake & validation |
| Standard parts from approved suppliers | Locked dependencies (`npm ci` + lockfile) |
| Quality control stations | Code quality checks, automated tests |
| Assembly | Build |
| Boxing & labelling | Packaging (versioned artifact + checksum) |
| Production record | Execution report & logs |
| Defective item pulled off the line | Pipeline stops on failure, nothing is shipped |

The key idea: **every project goes through the same standardized line**, so quality doesn't depend on
which developer built it or on whose laptop.

## 2. Why is it used?

- **Consistency:** every build follows the same steps and standards.
- **Speed:** automation replaces manual, error-prone release work.
- **Quality gates:** broken code is stopped *before* it becomes a deliverable.
- **Traceability:** every artifact can be traced to a build ID, test results and a checksum.
- **Security & compliance:** controlled inputs, approved tools, audit trail.
- **Scale:** one platform team supports hundreds of product teams through reusable templates.
- **Developer focus:** developers write features; the factory handles the repetitive production work.

## 3. Real-world use cases

- **Enterprises / banks:** standardized "golden path" pipelines with mandatory security scans and approvals.
- **Defence & government:** e.g. software factories that deliver accredited software continuously with security baked in.
- **SaaS companies:** hundreds of microservices built, tested and deployed through shared templates.
- **Automotive / embedded:** reproducible builds with traceability for safety certification.
- **Agencies / IT services:** spinning up new client projects from approved templates with the same quality gates.
- **Platform engineering:** internal developer platforms (IDPs) offering self-service project creation and delivery.

## 4. How our POC works

```
 Developer
    |  selects project, clicks "Start Pipeline"
    v
 Dashboard (frontend/)  <---- Server-Sent Events (live stages + logs) ----+
    |  POST /api/pipeline/run { project }                                  |
    v                                                                      |
 Node.js Backend / Factory Engine (backend/)                               |
    |                                                                      |
    +-- 1. Project Intake ..... validate structure, snapshot source  -----+
    +-- 2. Install ............ npm ci (lockfile) in isolated copy
    +-- 3. Code Quality ....... node --check + coding rules (gate)
    +-- 4. Automated Tests .... npm test, parse results (gate)
    +-- 5. Build .............. npm run build + verify outputs
    +-- 6. Package ............ npm pack -> artifacts/<buildId>/*.tgz + SHA-256
    +-- 7. Execution Report ... reports/<buildId>.json + .log (always runs)
    v
 Generated Artifact + Execution Report
```

**Fail-fast rule:** if any stage fails, every following stage is marked **SKIPPED**. The overall
status is **FAILED** and no artifact is produced. The report stage still runs, so failures are
documented too.

**Isolation:** the factory never builds inside your source folder. Each build copies the project to
`builds/<buildId>/source` (without `node_modules`, `.git` or old `dist/`), so every build starts clean
and cannot reuse stale output.

## 5. Architecture and component responsibilities

```
mini-software-factory/
├── backend/
│   ├── server.js                 HTTP server, security middleware, error handling
│   ├── config.js                 Workspace / output folders, port, timeouts
│   ├── routes/
│   │   ├── projects.js           GET /api/projects, POST /api/projects/validate
│   │   ├── pipeline.js           POST /api/pipeline/run, GET /current, GET /events (SSE)
│   │   └── builds.js             GET /api/builds, /:id, /:id/log, /:id/artifact
│   ├── engine/
│   │   ├── pipelineEngine.js     Orchestrator: stage order, lock, fail-fast, events, report
│   │   ├── stages/               One module per stage (intake, install, quality, test, build, package)
│   │   └── quality/              Pluggable quality checkers (syntax, basic rules)
│   ├── services/
│   │   ├── projectValidator.js   Intake rules (package.json, scripts, factory.json, lockfile)
│   │   ├── projectService.js     Lists workspace projects
│   │   └── reportService.js      Saves / reads JSON reports and logs
│   └── utils/
│       ├── pathGuard.js          Rejects any path outside the workspace (incl. symlinks)
│       ├── runCommand.js         Safe child_process runner (no shell, timeouts, live output)
│       ├── testOutputParser.js   Reads Node test runner results
│       ├── fsUtils.js, errors.js
├── frontend/                     Dashboard: index.html, style.css, app.js (no frameworks)
├── workspace/                    The ONLY place the factory will build projects from
│   ├── sample-project/           invoice-calculator: Node.js library with 13 tests
│   └── invalid-project/          Deliberately broken: demonstrates intake rejection
├── artifacts/<buildId>/          Packaged .tgz + artifact-manifest.json (successful builds only)
├── reports/<buildId>.json|.log   One report + full log per execution
├── builds/<buildId>/source       Isolated build copies (last 5 kept)
├── scripts/demo-failure.js       Introduces / fixes a bug for the failure demo
├── scripts/reset.js              Clears artifacts, reports and builds
└── tests/                        The factory's own tests (28 tests)
```

| Component | Responsibility |
|---|---|
| **Dashboard** | Project selection, start button, live stage view, logs, test results, artifact, history, report viewer. Shows only backend data. |
| **Server / routes** | Thin HTTP layer. Accepts only a *project name/path*, never a command. |
| **Pipeline Engine** | Runs stages in order, one pipeline at a time, fail-fast, emits live events, guarantees a report. |
| **Project Validator** | Checks the project follows factory standards *before running any of its code*. |
| **Dependency Installer** | `npm ci` with a lockfile (reproducible), `npm install` fallback, `--ignore-scripts`. |
| **Code Quality Checker** | Runs pluggable checkers; any *error* fails the quality gate. ESLint/SonarQube can plug in here. |
| **Test Runner** | Runs `npm test`, parses total/passed/failed/duration, fails on any failure or zero tests. |
| **Build Engine** | Runs `npm run build`, then *verifies* the expected outputs exist and are fresh. |
| **Packaging Engine** | `npm pack` into `artifacts/<buildId>/`, SHA-256 checksum + manifest. |
| **Report Generator** | Writes `reports/<buildId>.json` and `.log` for every run (success or failure). |

### The factory contract: `factory.json`

Each project declares how the factory should treat it:

```json
{
  "projectType": "node-library",
  "quality": { "include": ["src", "test", "scripts"] },
  "build":   { "outputDir": "dist", "expectedFiles": ["index.js", "pricing.js", "build-info.json"] },
  "package": { "enabled": true }
}
```

This is the "standardization" part of a Software Factory: projects follow a contract, and the factory
can process any project that follows it.

### Security controls

- **Workspace restriction:** `pathGuard.js` resolves `..`, absolute paths and symlinks/junctions and rejects anything outside `workspace/` (HTTP 403).
- **No arbitrary commands:** commands are fixed in the stage modules; the API accepts only a project reference.
- **No shell:** npm runs as `node npm-cli.js` with an argument array, so there is no shell injection.
- **Timeouts:** every command has a time limit and its whole process tree is killed when it is reached.
- **`--ignore-scripts`** on install and pack, so dependency install scripts cannot execute.
- **Local only:** the server binds to `127.0.0.1`, checks the `Host` header (DNS rebinding) and the `Origin` header, and requires JSON on POST (cross-site requests).
- **Validated IDs:** build IDs must match a strict pattern before any file is read.
- **Safe UI:** all data is inserted with `textContent` (no HTML injection), and a strict Content-Security-Policy is set.
- **Clean environment:** the factory's own environment variables (`npm_*`, `NODE_OPTIONS`, `NODE_TEST_CONTEXT`) are not leaked into builds.

### Report format (abridged)

```json
{
  "buildId": "build-20261130-203013-61ad",
  "application": { "name": "invoice-calculator", "version": "1.0.0", "project": "sample-project" },
  "status": "FAILED",
  "startedAt": "2026-11-30T15:00:13.120Z",
  "completedAt": "2026-11-30T15:00:17.530Z",
  "durationMs": 4410,
  "stages": [
    { "id": "intake",  "status": "PASSED",  "durationMs": 118,  "summary": "8/8 checks passed; source snapshot created" },
    { "id": "test",    "status": "FAILED",  "durationMs": 1040, "summary": "3 of 13 tests failed" },
    { "id": "build",   "status": "SKIPPED", "summary": "Skipped: an earlier stage failed" },
    { "id": "package", "status": "SKIPPED", "summary": "Skipped: an earlier stage failed" },
    { "id": "report",  "status": "PASSED" }
  ],
  "tests": { "total": 13, "passed": 10, "failed": 3, "durationMs": 272, "failedTests": ["applyDiscount applies a percentage discount", "..."] },
  "artifact": null,
  "failure": { "stage": "test", "stageName": "Automated Tests", "message": "3 of 13 tests failed" }
}
```

## 6. Technologies used

| Technology | Used for |
|---|---|
| Node.js 20+ (tested on v24) | Runtime for the factory and the sample app |
| Express 5 | HTTP API + static dashboard (the **only** dependency) |
| `child_process.spawn` | Running npm / node commands safely |
| Node.js built-in test runner (`node --test`) | Sample app tests *and* the factory's own tests |
| `npm ci` / `npm pack` | Reproducible install / packaging |
| Server-Sent Events | Real-time updates to the dashboard |
| HTML + CSS + vanilla JS | Dashboard (no build step, no CDN, works offline) |
| JSON files | Reports and manifests (no database) |

## 7. Install and run locally (Windows 11, PowerShell)

Prerequisite: Node.js 20 or newer (`node --version`).

```powershell
cd "C:\Users\user\Desktop\software factory POC\mini-software-factory"
npm install          # installs Express (first time only)
npm start            # starts the factory
```

Open **http://localhost:3000**.

Other commands:

| Command | Purpose |
|---|---|
| `npm test` | Run the factory's own 28 tests (unit + security + end-to-end), about 30 s |
| `npm run demo:break` / `demo:fix` / `demo:status` | Failure demonstration helpers |
| `npm run reset` | Delete all artifacts, reports and build folders (stop the server first) |
| `$env:PORT=3001; npm start` | Use another port if 3000 is busy |

## 8. Executing a pipeline

1. Open the dashboard. The connection pill (top right) shows **Live**.
2. Under **Project Intake**, choose `sample-project`, then optionally click **Validate** to see the intake checklist.
3. Click **Start Pipeline**. The button is disabled while the build runs, and the server also rejects a second start with HTTP 409.
4. Watch the stages turn blue (running), then green (passed). Logs stream live.
5. When it finishes you see test results, the artifact (file, size, SHA-256, download) and a new history row.
6. Click **View report** in the history to see the summary, the raw JSON and the full log.

Files produced:

```
artifacts/build-YYYYMMDD-HHMMSS-xxxx/invoice-calculator-1.0.0.tgz
artifacts/build-YYYYMMDD-HHMMSS-xxxx/artifact-manifest.json
reports/build-YYYYMMDD-HHMMSS-xxxx.json
reports/build-YYYYMMDD-HHMMSS-xxxx.log
```

## 9. Demonstrating a pipeline failure

In a **second** PowerShell terminal (keep the server running):

```powershell
npm run demo:break     # introduces a bug in workspace/sample-project/src/pricing.js
```

The bug: `applyDiscount()` subtracts the percentage as if it were money (200 with 10% gives 190 instead of 180).
You can also make the edit by hand in VS Code to show it is a real code change.

Start the pipeline in the dashboard. Expected result:

- Intake, Install and Code Quality **pass** (the code is syntactically fine).
- **Automated Tests FAIL**: 13 total, 10 passed, **3 failed**, with the failing test names listed.
- **Build and Package are SKIPPED**, and the overall status is **FAILED**.
- The artifact panel says **"No artifact produced"**; no `artifacts/<buildId>` folder exists for this build.
- A failure report is written to `reports/<buildId>.json` with `"artifact": null` and `failure.stage = "test"`.

Then fix it and run again:

```powershell
npm run demo:fix
```

Start the pipeline again: all stages pass and a **new** artifact appears under a **new** build ID.

To show **intake validation**, select `invalid-project` and click **Validate** or **Start Pipeline**.
To show the **workspace security rule**, open "Use a custom path", type `C:\Windows` and start: it is rejected.

## 10. Current limitations

- Supports **Node.js/npm** projects only (yarn/pnpm projects are rejected at intake).
- One pipeline at a time, on one machine (no queue, no parallel agents).
- Quality checks are basic (syntax + a few rules), not ESLint or SonarQube.
- Test parsing understands the Node.js built-in test runner output (spec/TAP).
- No Git integration: projects are taken from the local `workspace/` folder, not from commits/branches.
- No deployment stage, no artifact repository, no users/authentication (local single-user tool).
- Project code (tests, build script) still runs with your user's permissions. The workspace rule limits *which* projects run, but this is not a sandbox. Enterprise factories use containers/VMs for that.
- State lives in JSON files; history is limited to the 50 most recent reports in the UI.

## 11. Future improvements

- **Source control trigger:** build automatically on `git push` / pull request (webhooks).
- **Containers:** run each stage in a Docker container for true isolation and reproducibility.
- **More quality gates:** ESLint, Prettier, SonarQube, code-coverage thresholds.
- **Security scanning:** `npm audit`, SAST (Semgrep/CodeQL), secret scanning, SBOM generation (CycloneDX), license checks.
- **Artifact repository:** publish to Nexus/Artifactory/GitHub Packages; sign artifacts (Sigstore/cosign).
- **Deployment stages:** dev → staging → production with approvals and rollback.
- **Templates:** "create new project" scaffolding so every project starts factory-compliant.
- **Multi-language:** Java/Maven, Python, .NET adapters behind the same stage interface.
- **Queue + workers:** many concurrent builds across build agents.
- **Metrics:** DORA metrics (deployment frequency, lead time, failure rate, MTTR) on the dashboard.
- **AI assistance:** failure summarization, test generation and code-review suggestions (see MENTOR-DEMO.md).
