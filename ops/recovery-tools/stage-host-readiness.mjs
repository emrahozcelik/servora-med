// Build two review candidates outside the release. No installation or profile writer.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOLS } from './normal-deploy-transition.mjs';

const candidates = [
  ['bootstrap-fence.mjs', 'bootstrap-fence.mjs', 'd5085eeffd13645404c9c25b4be304703e90a869918b0ebe36a7193cbb1a0925'],
  ['bootstrap-fence.sh', 'bootstrap-fence', '3c34250f00b10b3ffae92afc38eb04b204553a0fddeabc98011f87d14005019b'],
];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function stageHostReadiness(output) {
  const root = resolve(output);
  mkdirSync(root, { mode: 0o700 });
  for (const [name, installed] of candidates) {
    const bytes = readFileSync(new URL('../scripts/' + name, import.meta.url));
    if (digest(bytes) !== TOOLS[installed].new) throw new Error('READINESS_SOURCE_MISMATCH ' + name);
    writeFileSync(join(root, name), bytes, { mode: TOOLS[installed].mode, flag: 'wx' });
  }
  // Apply to the two pinned copies. Ignore any surrounding checkout or user configuration.
  const patch = fileURLToPath(new URL('./host-readiness.patch', import.meta.url));
  execFileSync('git', ['apply', '-p3', '--unidiff-zero', '--whitespace=error-all', patch], {
    cwd: root, env: { PATH: '/usr/bin:/bin', GIT_CEILING_DIRECTORIES: dirname(root),
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
  });
  for (const [name, installed, expected] of candidates) {
    chmodSync(join(root, name), TOOLS[installed].mode);
    if (digest(readFileSync(join(root, name))) !== expected) throw new Error('READINESS_CANDIDATE_MISMATCH ' + name);
  }
  return root;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw new Error('Usage: stage-host-readiness.mjs NEW_DIRECTORY');
  console.log(stageHostReadiness(process.argv[2]));
}
