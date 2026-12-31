// Verify case identities, not just totals. Raw logs stay private to one disposable run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const roles = ['STAFF', 'MANAGER'];
const modes = ['small', 'phone', 'tablet', 'text', 'reflow', 'reduced', 'desktop'];
const sources = ['ROUTINE_ROOT', 'ACTIVE_MEMBER', 'NON_ROUTINE', 'UNKNOWN_LEGACY'];
const pairStates = ['STAFF submit-for-approval WAITING_APPROVAL', 'MANAGER approve COMPLETED'];
const compare = (keys, expected) => assert.deepEqual([...keys].sort(), [...expected].sort(), 'Case inventory mismatch');

export function verify(text, lane, suite, mode) {
  assert(['chrome', 'webkit', 'orca'].includes(lane));
  const availableModes = lane === 'chrome' ? [...modes, 'native400'] : modes;
  const engine = lane === 'webkit' ? 'WebKit' : 'Chrome';
  assert(new RegExp('^' + engine + ' [0-9]+(?:\\.[0-9]+)*$', 'm').test(text), 'Engine missing');
  assert(text.includes('PG17 isolated database verified'), 'PG17 missing');
  const rows = text.split(/\r?\n/);
  const records = prefix => rows.filter(line => line.startsWith(prefix)).map(line => line.slice(prefix.length));
  if (suite === 'core') {
    assert.notEqual(lane, 'orca');
    const actual = records('FP-16 verified ').map(line => line.split(' ').slice(0, 3).join(' '));
    compare(actual, sources.flatMap(s => roles.flatMap(r => availableModes.map(m => [r, m, s].join(' ')))));
    for (const marker of ['FP-15 aborted receipt write, all 20 table fingerprints unchanged',
      'SALE stale approval VERSION_CONFLICT no effects', 'FP-13 inconsistent ACTIVE_MEMBER tip refused',
      'PG17 dump/restore: 14 table fingerprints', 'FP-15 published prior client NOT RUN']) {
      assert(text.includes(marker), 'Required V1 boundary absent: ' + marker);
    }
    return actual.length + ' move cases; 20-table rollback and 14-table restore; published prior client not run';
  }
  if (suite === 'history') {
    assert.notEqual(lane, 'orca');
    const actual = records('HISTORY verified ');
    compare(actual, roles.flatMap(r => availableModes.map(m => r + ' ' + m + ' current only, previous disclosed, no writes')));
    return actual.length + ' read-only history cases';
  }
  if (suite === 'pair' || suite === 'orca-pair') {
    assert(availableModes.includes(mode) && (suite === 'orca-pair') === (lane === 'orca'));
    compare(records('BROWSER PAIR '), pairStates.map(state => mode + ' ' + state + ' real V1 POST, reload and exact repeat passed'));
    if (suite === 'pair') return 'pair: staff submit + manager approve, exact replay and reload';
    compare(records('ORCA verified '), [...roles.flatMap(r => ['open', 'link', 'confirm'].map(k => r + ' ' + k)), 'MANAGER delivery']);
    return '7 generated Orca sale announcements and both persisted commands';
  }
  assert.equal(suite, 'orca-move');
  assert.equal(lane, 'orca');
  assert(roles.includes(mode), 'Missing isolated Orca role');
  compare(records('ORCA verified '), ['choice', 'heading', 'field', 'submit', 'conflict', 'receipt'].map(k => mode + ' ' + k));
  compare(rows.filter(line => /^ORCA (STAFF|MANAGER) real /.test(line)),
    ['ORCA ' + mode + ' real 409 no effects, 200 persisted and reloaded']);
  return '6 generated Orca move announcements, conflict and persisted receipt for ' + mode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [lane, suite, mode, file] = process.argv.slice(2);
  console.log(lane + '/' + suite + (mode ? '/' + mode : '') + ': ' + verify(readFileSync(file, 'utf8'), lane, suite, mode));
}
