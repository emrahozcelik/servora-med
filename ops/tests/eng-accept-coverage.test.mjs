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
