import assert from 'node:assert/strict';
import test from 'node:test';
import { verify } from '../ci/eng-accept-coverage.mjs';

const engine = 'WebKit 26.0\nPG17 isolated database verified\n';
const history = ['STAFF', 'MANAGER'].flatMap(role =>
  ['small', 'phone', 'tablet', 'text', 'reflow', 'reduced', 'desktop'].map(mode =>
    'HISTORY verified ' + role + ' ' + mode + ' current only, previous disclosed, no writes'));

test('WebKit requires each role/mode identity, not just fourteen lines', () => {
  assert.match(verify(engine + history.join('\n'), 'webkit', 'history', ''), /^14 /);
  for (const rows of [[...history.slice(1),history[1]], history.slice(1), [...history,history[0]]])
    assert.throws(() => verify(engine + rows.join('\n'), 'webkit', 'history', ''), /Case inventory/);
  assert.throws(() => verify(engine + history.join('\n'), 'chrome', 'history', ''), /Engine missing/);
});
test('a missing manager decision or missing generated utterance fails the Orca sale suite', () => {
  const rows = ['Chrome 159.0.0.0', 'PG17 isolated database verified',
    'BROWSER PAIR desktop STAFF submit-for-approval WAITING_APPROVAL real V1 POST, reload and exact repeat passed',
    'BROWSER PAIR desktop MANAGER approve COMPLETED real V1 POST, reload and exact repeat passed',
    ...['STAFF open', 'STAFF link','STAFF confirm','MANAGER open','MANAGER link','MANAGER delivery','MANAGER confirm']
      .map(key => 'ORCA verified ' + key)];
  assert.match(verify(rows.join('\n'), 'orca', 'orca-pair', 'desktop'), /^7 /);
  assert.throws(() => verify(rows.filter(row => !row.includes('approve COMPLETED')).join('\n'), 'orca', 'orca-pair', 'desktop'));
  assert.throws(() => verify(rows.slice(0,-1).join('\n'), 'orca', 'orca-pair', 'desktop'));
});

test('core cannot trade a missing origin for a repeated one or omit the real restore', () => {
  const modes = ['small','phone','tablet','text','reflow','reduced','desktop'];
  const keys = ['ROUTINE_ROOT','ACTIVE_MEMBER','NON_ROUTINE','UNKNOWN_LEGACY'].flatMap(source =>
    ['STAFF','MANAGER'].flatMap(role => modes.map(mode => 'FP-16 verified ' + [role, mode, source].join(' '))));
  const boundary = ['FP-15 aborted receipt write, all 20 table fingerprints unchanged',
    'SALE stale approval VERSION_CONFLICT no effects','FP-13 inconsistent ACTIVE_MEMBER tip refused',
    'PG17 dump/restore: 14 table fingerprints','FP-15 published prior client NOT RUN'];
  const check = (cases, required) => verify(engine + [...cases, ...required].join('\n'), 'webkit', 'core', '');
  assert.match(check(keys, boundary), /^56 /);
  assert.throws(() => check([...keys.slice(1),keys[1]], boundary), /Case inventory/);
  assert.throws(() => check(keys, boundary.filter(b => !b.startsWith('PG17 dump'))), /Required V1 boundary/);
});
test('Orca move requires distinct heading/submit cases and the saved outcome for EACH role', () => {
  const roles = ['STAFF','MANAGER'];
  const keys = roles.flatMap(role => ['choice','heading','field','submit','conflict','receipt']
    .map(key => 'ORCA verified ' + role + ' ' + key));
  const effects = roles.map(role => 'ORCA ' + role + ' real 409 no effects, 200 persisted and reloaded');
  const check = (cases, outcomes) => verify('Chrome 159.0.0.0\nPG17 isolated database verified\n' +
    [...cases, ...outcomes].join('\n'), 'orca', 'orca-move', '');
  assert.match(check(keys, effects), /^12 /);
  assert.throws(() => check(keys.map(k => k.replace('MANAGER heading','MANAGER submit')), effects), /Case inventory/);
  assert.throws(() => check(keys, effects.slice(0,1)), /Case inventory/);
});
