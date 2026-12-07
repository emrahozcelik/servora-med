/**
 * Regression tests for the UI-009 S3-B publisher (PR #612 review findings).
 * Run: cd web && node --test scripts/ui-009-s3b-publish-lib.test.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { computeMatrices, tarArgs } from './ui-009-s3b-publish-lib.mjs';

const VPS = ['390x844', '1440x960'];
let seq = 0;
function c(row, state, viewport, { status = 'CAPTURED', route = '/r', role = 'ADMIN' } = {}) {
  seq += 1;
  return { caseId: `${row}-${state}-${viewport}-${seq}`, row, route, role, state, viewport, status, files: [] };
}
const both = (row, state, options) => VPS.map((viewport) => c(row, state, viewport, options));
const runs = (cases) => [{ id: 'run-1', createdAt: '2026-12-05T00:00:00Z', cases }];
const routeLine = (id, role, states, priority = 'Low') => `| ${id} | \`/r\` | Screen | ${role} | detail | ${states} | P-03 | ${priority} | 390×844 · 1440×960 | — | — | — | NOT_RUN |`;
const surfaceLine = (id, roles, priority = 'Low') => `| ${id} | Surface | \`web/src/x.tsx:1\` | /r (R99) | drawer | trigger | ${roles} | P-02 | ${priority} | — | — | NOT_RUN |`;
const status = (result, id) => result.results.get(id)?.status;
const SURFACE_STATES = ['open', 'validation-error', 'pending', 'server-error', 'rejected', 'dismissed'];

// Finding 1: F02/F03/F12 page forms take their status from the host route's role rows.
test('page form covered by route is CAPTURED when every role row of its roles is CAPTURED', () => {
  const routes = ['R20-A', 'R20-M', 'R20-S'].map((id, i) => routeLine(id, ['ADMIN', 'MANAGER', 'STAFF'][i], 'initial')).join('\n');
  const cases = ['R20-A', 'R20-M', 'R20-S'].flatMap((id) => both(id, 'initial'));
  const result = computeMatrices(routes, surfaceLine('F02', 'A M S'), runs(cases));
  assert.equal(status(result, 'F02'), 'CAPTURED');
  assert.match(result.results.get('F02').evidence, /via R20-A \(CAPTURED\), R20-M \(CAPTURED\), R20-S \(CAPTURED\)/);
});

test('page form covered by route is PARTIAL when one of its role rows is PARTIAL', () => {
  const routes = ['R20-A', 'R20-M'].map((id, i) => routeLine(id, ['ADMIN', 'MANAGER'][i], 'initial · server-error')).join('\n');
  const cases = [...both('R20-A', 'initial'), ...both('R20-A', 'server-error'), ...both('R20-M', 'initial')];
  const result = computeMatrices(routes, surfaceLine('F02', 'A M'), runs(cases));
  assert.equal(status(result, 'R20-M'), 'PARTIAL');
  assert.equal(status(result, 'F02'), 'PARTIAL');
});

test('page form ignores route role rows outside its own roles (F12 is A M; R27-S is a read-only view)', () => {
  const routes = [routeLine('R27-A', 'ADMIN', 'initial'), routeLine('R27-M', 'MANAGER', 'initial'), routeLine('R27-S', 'STAFF', 'initial · server-error')].join('\n');
  const cases = [...both('R27-A', 'initial'), ...both('R27-M', 'initial'), ...both('R27-S', 'initial')];
  const result = computeMatrices(routes, surfaceLine('F12', 'A M'), runs(cases));
  assert.equal(status(result, 'R27-S'), 'PARTIAL');
  assert.equal(status(result, 'F12'), 'CAPTURED');
});

// Finding 2: High surfaces need 320 px reflow and 200% text on the open state.
function fullSurface(row) {
  return SURFACE_STATES.flatMap((state) => both(row, state));
}

test('High surface without open reflow/text200 is PARTIAL', () => {
  const result = computeMatrices('', surfaceLine('F40', 'A', 'High'), runs(fullSurface('F40-A')));
  assert.equal(status(result, 'F40'), 'PARTIAL');
  assert.deepEqual(result.results.get('F40').missing, ['reflow@320', 'text200@390']);
});

test('High surface with open reflow and text200 is CAPTURED', () => {
  const cases = [...fullSurface('F40-A'), c('F40-A', 'open', '320x800'), c('F40-A', 'open-text200', '390x844')];
  const result = computeMatrices('', surfaceLine('F40', 'A', 'High'), runs(cases));
  assert.equal(status(result, 'F40'), 'CAPTURED');
});

test('reflow on a non-open surface state does not satisfy the High open check', () => {
  const cases = [...fullSurface('F40-A'), c('F40-A', 'pending', '320x800'), c('F40-A', 'open-text200', '390x844')];
  const result = computeMatrices('', surfaceLine('F40', 'A', 'High'), runs(cases));
  assert.deepEqual(result.results.get('F40').missing, ['reflow@320']);
});

test('named open states (F45 approve-open) satisfy reflow and text200', () => {
  const cases = [...fullSurface('F45-A'), c('F45-A', 'approve-open', '320x800'), c('F45-A', 'approve-open-text200', '390x844')];
  const result = computeMatrices('', surfaceLine('F45', 'A', 'High'), runs(cases));
  assert.equal(status(result, 'F45'), 'CAPTURED');
});

test('text200 on a non-open surface state does not satisfy the High open check', () => {
  const cases = [...fullSurface('F45-A'), c('F45-A', 'approve-open', '320x800'), c('F45-A', 'pending-text200', '390x844')];
  const result = computeMatrices('', surfaceLine('F45', 'A', 'High'), runs(cases));
  assert.deepEqual(result.results.get('F45').missing, ['text200@390']);
});

test('Low surface has no reflow/text200 requirement', () => {
  const result = computeMatrices('', surfaceLine('F09', 'A'), runs(fullSurface('F09-A')));
  assert.equal(status(result, 'F09'), 'CAPTURED');
});

// Finding 3: tar flavour.
test('tarArgs uses bsdtar owner flags for bsdtar', () => {
  assert.deepEqual(tarArgs('bsdtar 3.5.3 - libarchive 3.7.4', 'b.tgz', '/d', 'n').slice(0, 8),
    ['--uid', '0', '--gid', '0', '--uname', 's3b', '--gname', 's3b']);
});

test('tarArgs uses GNU owner flags for GNU tar', () => {
  assert.deepEqual(tarArgs('tar (GNU tar) 1.35\nCopyright', 'b.tgz', '/d', 'n').slice(0, 2),
    ['--owner=s3b:0', '--group=s3b:0']);
});

test('tarArgs refuses an unknown tar', () => {
  assert.throws(() => tarArgs('busybox tar', 'b.tgz', '/d', 'n'), /Unsupported tar implementation/);
});

for (const bin of ['tar', 'gtar']) {
  let version = null;
  try { version = execFileSync(bin, ['--version'], { encoding: 'utf8' }); } catch { /* not installed */ }
  test(`real ${bin} packs with owner s3b`, { skip: version ? false : `${bin} not installed` }, () => {
    const dir = mkdtempSync(join(tmpdir(), 's3b-tar-'));
    mkdirSync(join(dir, 'out'));
    writeFileSync(join(dir, 'out', 'a.json'), '{}');
    const bundle = join(dir, 'b.tar.gz');
    execFileSync(bin, tarArgs(version, bundle, dir, 'out'));
    const listing = execFileSync(bin, ['-tvzf', bundle], { encoding: 'utf8' });
    assert.match(listing, /s3b/);
    assert.doesNotMatch(listing, new RegExp(process.env.USER || 'no-user-set'));
  });
}

// Finding 4: a surface not shown to the role never meets a route pending requirement.
test('route action-pending is not met by a surface-not-shown record', () => {
  const routes = routeLine('R41-A', 'ADMIN', 'populated · action-pending');
  const cases = [...both('R41-A', 'populated'), c('F20-A', 'surface-not-shown', '390x844', { status: 'NOT_APPLICABLE_FOR_HARNESS' })];
  const result = computeMatrices(routes, '', runs(cases));
  assert.equal(status(result, 'R41-A'), 'PARTIAL');
  assert.deepEqual(result.results.get('R41-A').missing, ['action-pending@390', 'action-pending@1440']);
});

test('route action-pending is met by a CAPTURED pending surface case on the same route and role', () => {
  const routes = routeLine('R41-A', 'ADMIN', 'populated · action-pending');
  const cases = [...both('R41-A', 'populated'), ...both('F21-A', 'pending'), c('F20-A', 'surface-not-shown', '390x844', { status: 'NOT_APPLICABLE_FOR_HARNESS' })];
  const result = computeMatrices(routes, '', runs(cases));
  assert.equal(status(result, 'R41-A'), 'CAPTURED');
});

test('route action-pending is not met by a pending surface case of another role', () => {
  const routes = routeLine('R41-A', 'ADMIN', 'populated · action-pending');
  const cases = [...both('R41-A', 'populated'), ...both('F20-S', 'pending', { role: 'STAFF' })];
  const result = computeMatrices(routes, '', runs(cases));
  assert.equal(status(result, 'R41-A'), 'PARTIAL');
});

test('route action-pending is met by the route row own NOT_APPLICABLE record', () => {
  const routes = routeLine('R42-S', 'STAFF', 'populated · action-pending');
  const cases = [...both('R42-S', 'populated', { role: 'STAFF' }), c('R42-S', 'action-pending', '390x844', { status: 'NOT_APPLICABLE_FOR_HARNESS', role: 'STAFF' })];
  const result = computeMatrices(routes, '', runs(cases));
  assert.equal(status(result, 'R42-S'), 'CAPTURED');
});

// Earlier findings kept covered: requirement-based status and newest run wins.
test('route row missing a required state is PARTIAL (R25-A action-pending case)', () => {
  const routes = routeLine('R25-A', 'ADMIN', 'populated · record-not-found · error · action-pending');
  const cases = ['populated', 'record-not-found', 'error'].flatMap((state) => both('R25-A', state));
  const result = computeMatrices(routes, '', runs(cases));
  assert.equal(status(result, 'R25-A'), 'PARTIAL');
});

test('newest run wins for the same case id', () => {
  const routes = routeLine('R30-A', 'ADMIN', 'populated');
  const old = both('R30-A', 'populated').map((record) => ({ ...record, status: 'BLOCKED' }));
  const fresh = old.map((record) => ({ ...record, status: 'CAPTURED' }));
  const result = computeMatrices(routes, '', [
    { id: 'old', createdAt: '2026-12-05T00:00:00Z', cases: old },
    { id: 'new', createdAt: '2026-12-06T00:00:00Z', cases: fresh },
  ]);
  assert.equal(status(result, 'R30-A'), 'CAPTURED');
  assert.match(result.results.get('R30-A').evidence, /runs\/new\//);
});
