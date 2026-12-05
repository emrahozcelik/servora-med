/**
 * UI-009 S3-B — publish a durable, reviewable record of one capture run and
 * derive the matrix Evidence/Status columns from every published record.
 *
 * Publish (default): reads the harness output (S3B_OUT or --out), recomputes a
 * SHA-256 for every evidence file, packs the output into one tar.gz bundle
 * (kept outside the repository, neutral owner fields), and writes a NEW
 * directory docs/evidence/ui-009-s3b-audit/runs/<run-id>/ with:
 *   - run.json    run metadata, counts, bundle name/size/sha256 and URL
 *   - cases.jsonl one line per case: ids, state, status, reason, files+hashes
 * The run id is <capture time>-<harness head>-<cases.jsonl digest>; an
 * existing run directory or an already published cases.jsonl is refused, so a
 * published record is never overwritten.
 *
 * Matrix: after publishing (or alone with --matrix-only) the Evidence and
 * Status columns of matrix-routes.md and matrix-surfaces.md are recomputed
 * from ALL committed runs. A row is CAPTURED only when every required state
 * (and the required viewports) is present as CAPTURED or recorded
 * NOT_APPLICABLE_FOR_HARNESS; otherwise it is PARTIAL with the missing items.
 *
 * Usage (from web/ or the repo root):
 *   node scripts/ui-009-s3b-publish-manifest.mjs [--out <dir>] [--bundle-dir <dir>] [--bundle-url <url>]
 *   node scripts/ui-009-s3b-publish-manifest.mjs --matrix-only
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';

const webRoot = existsSync(resolve(process.cwd(), 'src/App.tsx')) ? process.cwd() : resolve(process.cwd(), 'web');
const repo = resolve(webRoot, '..');
const docs = resolve(repo, 'docs/evidence/ui-009-s3b-audit');
const runsDir = resolve(docs, 'runs');

function arg(name, fallback) {
  const at = process.argv.indexOf(name);
  return at >= 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback;
}

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();

function readRuns() {
  if (!existsSync(runsDir)) return [];
  return readdirSync(runsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const dir = resolve(runsDir, entry.name);
      const run = JSON.parse(readFileSync(resolve(dir, 'run.json'), 'utf8'));
      const text = readFileSync(resolve(dir, 'cases.jsonl'), 'utf8');
      const cases = text.split('\n').filter(Boolean).map((line) => JSON.parse(line));
      const createdAt = run.harness?.createdAt ?? run.publishedAt ?? '';
      return { id: entry.name, run, cases, digest: sha256(text), createdAt };
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function publish() {
  const outDir = resolve(arg('--out', process.env.S3B_OUT || resolve(webRoot, '.ui-evidence/ui-009-s3b')));
  const bundleDir = resolve(arg('--bundle-dir', dirname(outDir)));
  const bundleUrl = arg('--bundle-url', null);

  const raw = JSON.parse(readFileSync(resolve(outDir, 'manifest.json'), 'utf8'));
  const cases = Array.isArray(raw) ? raw : raw.cases;
  const harnessRun = Array.isArray(raw) ? null : raw.run;
  if (!Array.isArray(cases) || cases.length === 0) throw new Error(`No cases in ${outDir}/manifest.json`);
  if (!harnessRun?.createdAt || !harnessRun?.gitHead) throw new Error('manifest.json has no run block (createdAt, gitHead).');

  // Recompute every file hash; a hash the harness recorded must match.
  const records = cases.map((entry) => {
    const files = (entry.files || []).map((file) => {
      const path = typeof file === 'string' ? file : file.path;
      const absolute = resolve(outDir, path);
      if (!existsSync(absolute)) throw new Error(`${entry.caseId}: missing evidence file ${path}`);
      const content = readFileSync(absolute);
      const digest = sha256(content);
      if (typeof file === 'object' && file.sha256 && file.sha256 !== digest) {
        throw new Error(`${entry.caseId}: sha256 mismatch for ${path}`);
      }
      return { path, sha256: digest, bytes: content.length };
    });
    return {
      caseId: entry.caseId,
      row: entry.row,
      route: entry.route,
      role: entry.role,
      state: entry.state,
      viewport: entry.viewport,
      status: entry.status,
      reason: entry.reason ?? entry.blockedReason ?? null,
      pageErrors: entry.pageErrors?.length ?? 0,
      unexpectedRequests: entry.unexpectedRequests?.length ?? 0,
      files,
    };
  });
  const casesText = `${records.map((record) => JSON.stringify(record)).join('\n')}\n`;
  const casesDigest = sha256(casesText);

  // Unique, never-overwritten run id: capture time + harness head + content digest.
  const stamp = harnessRun.createdAt.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const runId = `${stamp}-${harnessRun.gitHead.slice(0, 7)}-${casesDigest.slice(0, 8)}`;
  const runDir = resolve(runsDir, runId);
  if (existsSync(runDir)) throw new Error(`Run ${runId} is already published; refusing to overwrite it.`);
  const duplicate = readRuns().find((existing) => existing.digest === casesDigest);
  if (duplicate) throw new Error(`These cases are already published as run ${duplicate.id}.`);

  const counts = {};
  for (const record of records) counts[record.status] = (counts[record.status] || 0) + 1;

  mkdirSync(bundleDir, { recursive: true });
  const bundleName = `ui-009-s3b-evidence-${runId}.tar.gz`;
  const bundlePath = resolve(bundleDir, bundleName);
  const relativeBundle = relative(repo, bundlePath);
  if (!relativeBundle.startsWith('..') && !relativeBundle.startsWith('web/.ui-evidence')) {
    throw new Error('The bundle must stay outside tracked repository paths.');
  }
  if (existsSync(bundlePath)) throw new Error(`Bundle ${bundlePath} already exists; refusing to overwrite it.`);
  // Neutral owner fields so the published bundle carries no local account name (bsdtar flags).
  execFileSync('tar', ['--uid', '0', '--gid', '0', '--uname', 's3b', '--gname', 's3b',
    '-czf', bundlePath, '-C', dirname(outDir), basename(outDir)]);
  const bundle = readFileSync(bundlePath);

  const run = {
    runId,
    stage: 'UI-009 S3-B',
    harness: harnessRun,
    publishedFromHead: git('rev-parse', 'HEAD'),
    publishedAt: new Date().toISOString(),
    cases: records.length,
    casesSha256: casesDigest,
    counts,
    bundle: { name: bundleName, bytes: bundle.length, sha256: sha256(bundle), url: bundleUrl },
    verify: 'Download the bundle, check its sha256, extract it, and compare each file with cases.jsonl (sha256 per file).',
  };
  mkdirSync(runDir, { recursive: false });
  writeFileSync(resolve(runDir, 'run.json'), `${JSON.stringify(run, null, 2)}\n`);
  writeFileSync(resolve(runDir, 'cases.jsonl'), casesText);
  return run;
}

// ---- Matrix status: required states versus published cases -------------

const VIEWPORTS = ['390x844', '1440x960'];
const ROLE_LETTER = { ADMIN: 'A', MANAGER: 'M', STAFF: 'S', OPERATOR: 'O' };
const SURFACE_STATES = ['open', 'validation-error', 'pending', 'server-error', 'rejected', 'dismissed'];

// Matrix state name -> harness state names that capture it.
const ROUTE_STATE_ALIASES = {
  populated: (s) => s === 'populated' || ['in-progress', 'waiting-approval', 'revision-requested', 'completed'].includes(s),
  empty: (s) => s === 'empty' || s === 'empty-period',
  'empty-period': (s) => s === 'empty-period' || s === 'empty',
  loading: (s) => s === 'loading',
  error: (s) => s === 'error',
  'record-not-found': (s) => s === 'record-not-found',
  'filter-active': (s) => s === 'filter-active' || s.startsWith('view-'),
  initial: (s) => s === 'initial' || s === 'open',
  'validation-error': (s) => s.startsWith('validation-error'),
  'submit-pending': (s) => s === 'submit-pending' || s === 'pending',
  'server-error': (s) => s === 'server-error',
  saving: (s) => s === 'saving' || s === 'submit-pending' || s === 'pending',
  denied: (s) => s === 'denied',
  'capability-off': (s) => s === 'capability-off',
  'action-pending': (s) => s === 'action-pending',
  'decision-pending': (s) => s === 'decision-pending',
};
// Page actions on a route are captured by surface cases on the same route and role.
const SURFACE_BACKED = new Set(['action-pending', 'decision-pending', 'saving']);
const isPendingState = (s) => s === 'pending' || s.endsWith('-pending');

function surfaceStateMatches(required, state) {
  return state === required || state.endsWith(`-${required}`) || state.startsWith(`${required}-`);
}

function latestCases(runs) {
  // Newest run wins per case id; remember which run holds each case.
  const byCase = new Map();
  for (const run of runs) for (const record of run.cases) byCase.set(record.caseId, { ...record, runId: run.id });
  return [...byCase.values()];
}

function evaluate(required, matched, { highChecks = false, extraSatisfier = null } = {}) {
  const missing = [];
  for (const { state, roleRows } of required) {
    for (const caseRow of roleRows) {
      const rowCases = matched.filter((record) => record.row === caseRow || record.row.startsWith(`${caseRow}-`));
      const roleNotShown = rowCases.some((record) => record.state === 'surface-not-shown'
        && record.status === 'NOT_APPLICABLE_FOR_HARNESS');
      if (roleNotShown) continue;
      for (const viewport of VIEWPORTS) {
        const hit = rowCases.some((record) => state.match(record.state)
          && (record.status === 'NOT_APPLICABLE_FOR_HARNESS' || record.viewport === viewport)
          && record.status !== 'BLOCKED');
        if (hit) continue;
        if (extraSatisfier?.(state.name, caseRow, viewport)) continue;
        missing.push(`${state.name}${roleRows.length > 1 ? `[${caseRow}]` : ''}@${viewport.split('x')[0]}`);
      }
    }
  }
  if (highChecks) {
    const captured = matched.filter((record) => record.status === 'CAPTURED');
    if (!captured.some((record) => record.viewport === '320x800')) missing.push('reflow@320');
    if (!captured.some((record) => record.state.includes('text200'))) missing.push('text200');
  }
  return missing;
}

function summarize(matched, missing) {
  if (matched.length === 0) return null;
  const count = (status) => matched.filter((record) => record.status === status).length;
  const captured = count('CAPTURED');
  const notApplicable = count('NOT_APPLICABLE_FOR_HARNESS');
  const blocked = count('BLOCKED');
  const status = blocked > 0 || missing.length > 0
    ? 'PARTIAL'
    : captured > 0 ? 'CAPTURED' : 'NOT_APPLICABLE_FOR_HARNESS';
  const runIds = [...new Set(matched.map((record) => record.runId))];
  const label = [`${captured} captured`, notApplicable && `${notApplicable} n/a`, blocked && `${blocked} blocked`]
    .filter(Boolean).join(' · ');
  const links = runIds.map((id, index) => `[${index === 0 ? label : id}](runs/${id}/cases.jsonl)`).join(', ');
  const shown = missing.slice(0, 4).join(', ') + (missing.length > 4 ? ` +${missing.length - 4}` : '');
  return { status, evidence: missing.length ? `${links} · missing: ${shown}` : links };
}

function routeRequirement(cells) {
  // ID | Route | Screen | Role | Type | States | Patterns | Priority | Viewports | Capability | Runners | Evidence | Status
  const [id, , , role, type, states, , priority, , capability] = cells;
  const roles = role.split(',').map((value) => value.trim().split(' ')[0]);
  const roleRows = roles.length > 1 ? roles.map((value) => `${id}-${ROLE_LETTER[value]}`) : [id];
  const names = type === 'denied'
    ? ['denied']
    : states.split(' · ').map((value) => value.trim());
  if (capability && capability !== '—') names.push('capability-off');
  return {
    id,
    high: priority === 'High',
    required: names.map((name) => ({
      roleRows,
      state: { name, match: ROUTE_STATE_ALIASES[name] ?? ((s) => s === name) },
    })),
  };
}

function surfaceRequirement(cells) {
  // ID | Surface | Owner | Host | Kind | Opened by | Roles | Patterns | Priority | Runner | Evidence | Status
  const [id, , , , , , roles] = cells;
  const letters = roles.replace(/\(.*?\)/g, '').trim().split(/\s+/).filter((value) => /^[AMSO]$/.test(value));
  const roleRows = letters.map((letter) => `${id}-${letter}`);
  return {
    id,
    required: SURFACE_STATES.map((name) => ({
      roleRows,
      state: { name, match: (s) => surfaceStateMatches(name, s) },
    })),
  };
}

// Page forms captured through their route rows (README "Capture harness").
const COVERED_BY_ROUTE = { F02: 'R20', F03: 'R21', F12: 'R27' };

function updateMatrices(runs) {
  const all = latestCases(runs);
  const rowsOf = (id) => all.filter((record) => record.row === id || record.row.startsWith(`${id}-`));
  const results = new Map();

  const routeSatisfier = (requirementId) => (stateName, caseRow, viewport) => {
    if (!SURFACE_BACKED.has(stateName)) return false;
    const own = all.filter((record) => record.row === caseRow || record.row.startsWith(`${caseRow}-`));
    const routes = new Set(own.map((record) => record.route));
    const roles = new Set(own.map((record) => record.role));
    return all.some((record) => record.row.startsWith('F')
      && routes.has(record.route) && roles.has(record.role)
      && ((record.status === 'CAPTURED' && isPendingState(record.state) && record.viewport === viewport)
        || (record.status === 'NOT_APPLICABLE_FOR_HARNESS' && record.state === 'surface-not-shown')));
  };

  function rewrite(file, toRequirement, satisfierFor) {
    const path = resolve(docs, file);
    const lines = readFileSync(path, 'utf8').split('\n');
    let updated = 0;
    const next = lines.map((line) => {
      const match = /^\| ([RF][0-9][^ |]*) \|/.exec(line);
      if (!match) return line;
      const cells = line.slice(2, -2).split(' | ');
      const requirement = toRequirement(cells);
      if (!requirement) return line;
      let result;
      if (COVERED_BY_ROUTE[requirement.id] && results.has(COVERED_BY_ROUTE[requirement.id])) {
        const host = results.get(COVERED_BY_ROUTE[requirement.id]);
        result = { status: host.status, evidence: `via ${COVERED_BY_ROUTE[requirement.id]} (${host.status})` };
      } else {
        const matched = rowsOf(requirement.id);
        const missing = matched.length
          ? evaluate(requirement.required, matched, {
            highChecks: requirement.high, extraSatisfier: satisfierFor?.(requirement.id),
          })
          : [];
        result = summarize(matched, missing);
      }
      if (!result) {
        result = { status: 'NOT_RUN', evidence: '—' };
      }
      results.set(requirement.id, result);
      cells[cells.length - 2] = result.evidence;
      cells[cells.length - 1] = result.status;
      updated += 1;
      return `| ${cells.join(' | ')} |`;
    });
    writeFileSync(path, next.join('\n'));
    return updated;
  }

  // Route rows first so surface rows covered by a route can reuse its result.
  const routeRows = rewrite('matrix-routes.md', (cells) => (cells.length >= 13 ? routeRequirement(cells) : null), routeSatisfier);
  const surfaceRows = rewrite('matrix-surfaces.md', (cells) => (cells.length >= 12 ? surfaceRequirement(cells) : null));
  const tally = {};
  for (const { status } of results.values()) tally[status] = (tally[status] || 0) + 1;
  return { routeRows, surfaceRows, tally, partial: [...results].filter(([, r]) => r.status === 'PARTIAL').map(([id, r]) => `${id}: ${r.evidence.split('missing: ')[1]}`) };
}

const published = process.argv.includes('--matrix-only') ? null : publish();
const matrix = updateMatrices(readRuns());
console.log(JSON.stringify({ published: published && { runId: published.runId, counts: published.counts, bundle: published.bundle }, matrix }, null, 2));
