// Prepare reviewable host-helper bytes in a new directory. The historical
// bootstrap and OPS-DEPLOY-002 tools, pins, and installed files stay separate.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rebindPin = '7efd53bb22b73b003b6444dd68d0a73c6e98d55de98fa09ebb2f55e41fa22b1f';
const tools = [
  {
    path: 'ops/scripts/bootstrap-fence.sh', mode: 0o755,
    source: 'ffa7f31281f70a8c770eb54e2e59bf5e81929e8db5b62e03bbad086c5d8781df',
    candidate: '66a2d37c68e6e209861f0212f859d718bae97b64adbef009c28ae0ecbbdaeaf3',
  },
  {
    path: 'ops/scripts/bootstrap-fence.mjs', mode: 0o644,
    source: '7142119e49d25b8b28050dab9251879353ad4da40b37292556272f860d682926',
    candidate: '4c4ff6cf0161cf55cf0a253a2be09380030855c47c00ded8826e5cdac71e3725',
  },
  {
    path: 'ops/scripts/deploy-production-host.sh', mode: 0o755,
    source: '7a728ab1174a6ad9b3bc1550c4602fa013720d0199ea56d50e3a89200150a483',
    candidate: '52a984d42ec46f9951598de0fe9e1de5c7eb78f73645f759834a6d118a5bb627',
  },
  {
    path: 'ops/scripts/deployment-controller.mjs', mode: 0o644,
    source: '46e2f41bf2bea67979e5ba485027375eff2a69c853cc35951f2dc6c983d3124d',
    candidate: '5f67891d2df2ef0a6f5e2dba26ef4e3229cf60651142fb6d3a0976e2f706d101',
  },
];

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const repo = fileURLToPath(new URL('../../', import.meta.url));
const patch = fileURLToPath(new URL('./platform-db-access-host.patch', import.meta.url));

export function stagePlatformDbAccessHost(output) {
  const directory = path.resolve(output);
  const sources = tools.map((tool) => {
    const bytes = readFileSync(path.join(repo, tool.path));
    if (digest(bytes) !== tool.source) throw new Error(`PLATFORM_HOST_SOURCE_MISMATCH: ${tool.path}`);
    return { tool, bytes };
  });
  mkdirSync(directory, { mode: 0o700 });
  for (const { tool, bytes } of sources) {
    const destination = path.join(directory, tool.path);
    mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
    writeFileSync(destination, bytes, { flag: 'wx', mode: tool.mode });
  }
  // Both inputs and outputs are byte-checked. Zero-context application means
  // the checked-in patch carries only the lines changed by this candidate.
  execFileSync('/usr/bin/git', ['apply', '--unidiff-zero', '--whitespace=error-all', patch], {
    cwd: directory, env: { PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
  });
  for (const tool of tools) {
    if (digest(readFileSync(path.join(directory, tool.path))) !== tool.candidate) {
      throw new Error(`PLATFORM_HOST_CANDIDATE_MISMATCH: ${tool.path}`);
    }
  }
  const rebind = readFileSync(new URL('./v5b-rebind.mjs', import.meta.url));
  if (digest(rebind) !== rebindPin) throw new Error('PLATFORM_REBIND_SOURCE_MISMATCH');
  const rebindPath = 'ops/scripts/v5b-rebind.mjs';
  writeFileSync(path.join(directory, rebindPath), rebind, { mode: 0o644, flag: 'wx' });
  writeFileSync(path.join(directory, 'platform-host.sha256'),
    rebindPin + '  ' + rebindPath + '\n' +
    tools.map(({ candidate, path: file }) => `${candidate}  ${file}\n`).join(''), { mode: 0o600, flag: 'wx' });
  return directory;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw new Error('Usage: stage-platform-db-access-host.mjs NEW_DIRECTORY');
  console.log(stagePlatformDbAccessHost(process.argv[2]));
}
