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
import { computeMatrices, tarArgs } from './ui-009-s3b-publish-lib.mjs';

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
  // Neutral owner fields so the published bundle carries no local account name.
  // S3B_TAR selects the tar binary; GNU tar and bsdtar are both supported.
  const tarBin = process.env.S3B_TAR || 'tar';
  const version = execFileSync(tarBin, ['--version'], { encoding: 'utf8' });
  execFileSync(tarBin, tarArgs(version, bundlePath, dirname(outDir), basename(outDir)));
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

// ---- Matrix status ------------------------------------------------------

function updateMatrices(runs) {
  const routesPath = resolve(docs, 'matrix-routes.md');
  const surfacesPath = resolve(docs, 'matrix-surfaces.md');
  const { routes, surfaces, results } = computeMatrices(
    readFileSync(routesPath, 'utf8'), readFileSync(surfacesPath, 'utf8'), runs,
  );
  writeFileSync(routesPath, routes);
  writeFileSync(surfacesPath, surfaces);
  const tally = {};
  for (const { status } of results.values()) tally[status] = (tally[status] || 0) + 1;
  const partial = [...results].filter(([, r]) => r.status === 'PARTIAL').map(([id, r]) => `${id}: ${r.missing.join(', ')}`);
  return { rows: results.size, tally, partial };
}

const published = process.argv.includes('--matrix-only') ? null : publish();
const matrix = updateMatrices(readRuns());
console.log(JSON.stringify({ published: published && { runId: published.runId, counts: published.counts, bundle: published.bundle }, matrix }, null, 2));
