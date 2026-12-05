/**
 * UI-009 S3-B — publish a durable, reviewable record of one capture run.
 *
 * Reads the harness output (S3B_OUT, default web/.ui-evidence/ui-009-s3b),
 * recomputes a SHA-256 for every evidence file, packs the output into one
 * tar.gz bundle (kept outside the repository), and writes into
 * docs/evidence/ui-009-s3b-audit/runs/<run-id>/:
 *   - run.json    run metadata, counts, bundle name/size/sha256 and URL
 *   - cases.jsonl one line per case: ids, state, status, reason, files+hashes
 * It then fills the Evidence and Status columns of matrix-routes.md and
 * matrix-surfaces.md from that run. Screenshots are not committed.
 *
 * Usage (from web/ or the repo root):
 *   node scripts/ui-009-s3b-publish-manifest.mjs [--out <dir>] [--bundle-dir <dir>] [--bundle-url <url>]
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';

const webRoot = existsSync(resolve(process.cwd(), 'src/App.tsx')) ? process.cwd() : resolve(process.cwd(), 'web');
const repo = resolve(webRoot, '..');
const docs = resolve(repo, 'docs/evidence/ui-009-s3b-audit');

function arg(name, fallback) {
  const at = process.argv.indexOf(name);
  return at >= 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback;
}

const outDir = resolve(arg('--out', process.env.S3B_OUT || resolve(webRoot, '.ui-evidence/ui-009-s3b')));
const bundleDir = resolve(arg('--bundle-dir', dirname(outDir)));
const bundleUrl = arg('--bundle-url', null);

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();

const raw = JSON.parse(readFileSync(resolve(outDir, 'manifest.json'), 'utf8'));
const cases = Array.isArray(raw) ? raw : raw.cases;
const harnessRun = Array.isArray(raw) ? null : raw.run;
if (!Array.isArray(cases) || cases.length === 0) throw new Error(`No cases in ${outDir}/manifest.json`);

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

const counts = {};
for (const record of records) counts[record.status] = (counts[record.status] || 0) + 1;

const head = harnessRun?.gitHead ?? git('rev-parse', 'HEAD');
const runId = `${(harnessRun?.createdAt ?? new Date().toISOString()).slice(0, 10)}-${head.slice(0, 7)}`;
const runDir = resolve(docs, 'runs', runId);
mkdirSync(runDir, { recursive: true });

// One deterministic-name bundle of the whole output, outside the repository.
mkdirSync(bundleDir, { recursive: true });
const bundleName = `ui-009-s3b-evidence-${runId}.tar.gz`;
const bundlePath = resolve(bundleDir, bundleName);
if (relative(repo, bundlePath).split('/')[0] !== '..' && !relative(repo, bundlePath).startsWith('web/.ui-evidence')) {
  throw new Error('The bundle must stay outside tracked repository paths.');
}
// Neutral owner fields so the published bundle carries no local account name (bsdtar flags).
execFileSync('tar', ['--uid', '0', '--gid', '0', '--uname', 's3b', '--gname', 's3b', '-czf', bundlePath, '-C', dirname(outDir), basename(outDir)]);
const bundle = readFileSync(bundlePath);

const run = {
  runId,
  stage: 'UI-009 S3-B',
  harness: harnessRun ?? { gitHead: head, note: 'harness did not record run metadata' },
  publishedFromHead: git('rev-parse', 'HEAD'),
  cases: records.length,
  counts,
  bundle: { name: bundleName, bytes: bundle.length, sha256: sha256(bundle), url: bundleUrl },
  verify: 'Download the bundle, check its sha256, extract it, and compare each file with cases.jsonl (sha256 per file).',
};
writeFileSync(resolve(runDir, 'run.json'), `${JSON.stringify(run, null, 2)}\n`);
writeFileSync(resolve(runDir, 'cases.jsonl'), `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);

// Matrix rows: a matrix id covers the case rows equal to it or starting with "<id>-".
function rowStatus(id) {
  const matched = records.filter((record) => record.row === id || record.row.startsWith(`${id}-`));
  if (matched.length === 0) return null;
  const by = (status) => matched.filter((record) => record.status === status).length;
  const captured = by('CAPTURED');
  const blocked = by('BLOCKED');
  const notApplicable = by('NOT_APPLICABLE_FOR_HARNESS');
  const status = blocked > 0
    ? 'PARTIAL'
    : captured > 0 ? 'CAPTURED' : 'NOT_APPLICABLE_FOR_HARNESS';
  const parts = [`${captured} captured`];
  if (notApplicable) parts.push(`${notApplicable} n/a`);
  if (blocked) parts.push(`${blocked} blocked`);
  return { status, evidence: `[${parts.join(' · ')}](runs/${runId}/cases.jsonl)` };
}

// Page forms captured through their route rows (README "Capture harness").
const coveredBy = { F02: 'R20', F03: 'R21', F12: 'R27' };

function updateMatrix(file) {
  const path = resolve(docs, file);
  const lines = readFileSync(path, 'utf8').split('\n');
  let updated = 0;
  const next = lines.map((line) => {
    const match = /^\| ([RFX][0-9][^ |]*) \|/.exec(line);
    if (!match) return line;
    const cells = line.split(' | ');
    if (cells.length < 4) return line;
    const id = match[1];
    let result = rowStatus(id);
    if (!result && coveredBy[id]) {
      const host = coveredBy[id];
      const hostRows = records.filter((record) => record.row.startsWith(`${host}-`));
      if (hostRows.length) result = { status: 'CAPTURED', evidence: `via ${host} ([cases](runs/${runId}/cases.jsonl))` };
    }
    if (!result) return line;
    cells[cells.length - 2] = result.evidence;
    cells[cells.length - 1] = `${result.status} |`;
    updated += 1;
    return cells.join(' | ');
  });
  writeFileSync(path, next.join('\n'));
  return updated;
}

const routeRows = updateMatrix('matrix-routes.md');
const surfaceRows = updateMatrix('matrix-surfaces.md');
console.log(JSON.stringify({ runId, cases: records.length, counts, bundle: run.bundle, routeRows, surfaceRows }, null, 2));
