import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const script = fileURLToPath(new URL('../ci/pull-hosted-image.sh', import.meta.url));

test('every PostgreSQL service uses the same public PostgreSQL 17 image before checkout', () => {
  const services = workflow.split('\n').map(line => line.trim()).filter(line => line.startsWith('image:'));
  assert.deepEqual(services, [
    'image: &postgres-image public.ecr.aws/docker/library/postgres:17-alpine',
    'image: *postgres-image',
    'image: *postgres-image',
  ]);
  assert.match(workflow, /server-shard:\n.*?services: \*server-postgres/s);
});

// Run the actual helper with a shell function in place of the Docker daemon.
function pull(image, fail = '') {
  const result = spawnSync('bash', ['-c', `
    docker() {
      echo "$*"
      case "$FAIL:$1:$2" in
        all:*|tag:tag:*|mirror:pull:mirror.gcr.io/*) return 1 ;;
      esac
      return 0
    }
    source "$0" "$1"
  `, script, image], { encoding: 'utf8', env: { FAIL: fail } });
  return { status: result.status, calls: result.stdout.split('\n').filter(line => /^(pull|tag) /.test(line)) };
}

test('hosted checks reuse the exact image names consumed by the isolated jobs', () => {
  for (const [image, prefix] of [
    ['node:22-bookworm', 'public.ecr.aws/docker/library'],
    ['caddy:2.9.1-alpine', 'public.ecr.aws/docker/library'],
    ['cloudflare/cloudflared:2026.7.2', 'mirror.gcr.io'],
  ]) {
    assert.ok(workflow.includes('pull-hosted-image.sh ' + image));
    assert.deepEqual(pull(image), { status: 0, calls: [
      `pull ${prefix}/${image}`, `tag ${prefix}/${image} ${image}`,
    ] });
  }
  const platform = workflow.split('\n  platform-postgres-acceptance:')[1].split('\n  server:')[0];
  assert.match(platform, /- \*prepare-node-image.*?docker run/s);
});

test('a cache miss tries the original tag, while failed pulls or tagging still fail CI', () => {
  const image = 'cloudflare/cloudflared:2026.7.2';
  assert.deepEqual(pull(image, 'mirror'), {
    status: 0, calls: [`pull mirror.gcr.io/${image}`, `pull ${image}`],
  });
  assert.notEqual(pull(image, 'all').status, 0);
  assert.notEqual(pull(image, 'tag').status, 0);
  assert.deepEqual(pull('unrelated:latest'), { status: 2, calls: [] });
});
