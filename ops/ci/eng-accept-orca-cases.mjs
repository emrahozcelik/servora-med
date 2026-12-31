// Fixed, independent first attempts. Never hide a failure or retry until green.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function firstAttempts(run, report) {
  let passed = true;
  for (const scope of ['staff', 'manager', 'pair']) {
    const ok = run(scope);
    report('Orca first attempt ' + scope + ': ' + (ok ? 'PASS' : 'FAIL'));
    if (!ok) passed = false;
  }
  return passed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = firstAttempts(scope =>
    spawnSync('bash', ['ops/ci/eng-accept-v1.sh', 'orca', scope], { stdio: 'inherit' }).status === 0,
  console.log) ? 0 : 1;
}
