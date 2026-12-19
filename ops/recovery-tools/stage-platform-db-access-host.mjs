// Prepare reviewable host-helper bytes in a new directory. The historical
// bootstrap and OPS-DEPLOY-002 tools, pins, and installed files stay separate.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const evidencePin = 'a4a5c59ce8c50ee05317f83a875a937bbcfb3175d48562f571069a1ea31cab5a';
const rebindPin = '2d813b62152a1bb089a4e4030cb65e0f7e078753095aab2b05415c0a08fb83e8';
const tools = [
  {
    path: 'ops/scripts/bootstrap-fence.sh', mode: 0o755,
    source: 'ffa7f31281f70a8c770eb54e2e59bf5e81929e8db5b62e03bbad086c5d8781df',
    candidate: '3af5037cf6c72b100ee0b0f740bfdfd6371f03254122031d002dbd9d0d3c0ecb',
  },
  {
    path: 'ops/scripts/bootstrap-fence.mjs', mode: 0o644,
    source: '7142119e49d25b8b28050dab9251879353ad4da40b37292556272f860d682926',
    candidate: '4b495f062b1f9023c6702166ec166cc9b7fcaa59182ad80b36330418741ba98a',
  },
  {
    path: 'ops/scripts/deploy-production-host.sh', mode: 0o755,
    source: '7a728ab1174a6ad9b3bc1550c4602fa013720d0199ea56d50e3a89200150a483',
    candidate: 'bdd60118c0be6d421c1e8d7461865a8fc1f250e14e87c847ed995655ec3caa8f',
  },
  {
    path: 'ops/scripts/deployment-controller.mjs', mode: 0o644,
    source: '46e2f41bf2bea67979e5ba485027375eff2a69c853cc35951f2dc6c983d3124d',
    candidate: '9f0ad728fc4d32dc58604bc76fd98e4b27c5caea665d939b044fea293816f07b',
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
  const manifest = tools.map(({ candidate, path: file }) => candidate + '  ' + file);
  for (const [name,pin] of [['host-evidence.mjs',evidencePin],['v5b-rebind.mjs',rebindPin]]) {
    const bytes = readFileSync(new URL('./'+name,import.meta.url));
    if (digest(bytes) !== pin) throw new Error('PLATFORM_HOST_SOURCE_MISMATCH: '+name);
    const file = 'ops/scripts/'+name;
    writeFileSync(path.join(directory,file),bytes,{mode:0o644,flag:'wx'});
    manifest.push(pin+'  '+file);
  }
  writeFileSync(path.join(directory, 'platform-host.sha256'),manifest.join('\n')+'\n',{mode:0o600,flag:'wx'});
  return directory;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw new Error('Usage: stage-platform-db-access-host.mjs NEW_DIRECTORY');
  console.log(stagePlatformDbAccessHost(process.argv[2]));
}
