import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const script = fileURLToPath(new URL('../ci/pull-hosted-image.sh', import.meta.url));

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

test('all hosted PostgreSQL jobs start after checkout and keep six shards', () => {
  assert.doesNotMatch(workflow, /^    services:/m);
  assert.match(workflow, /index: \[1, 2, 3, 4, 5, 6\]/);
  for (const [job, start] of [
    ['server-checks', 'start-hosted-postgres.sh server'],
    ['server-shard', '*start-server-postgres'],
    ['platform-postgres-acceptance', 'start-hosted-postgres.sh platform'],
  ]) {
    const body = workflow.split('\n  ' + job + ':')[1].split(/\n  \S/)[0];
    assert.ok(body.includes('actions/checkout') && body.indexOf(start) > body.indexOf('actions/checkout'));
    assert.ok(body.indexOf(start) < body.indexOf('npm ci'));
  }
});

function postgres(mode, fail = '') {
  const start = fileURLToPath(new URL('../ci/start-hosted-postgres.sh', import.meta.url));
  const result = spawnSync('bash', ['-c', `
    sleep() { :; }
    timeout() { shift 3; "$@"; }
    docker() {
      echo "$*" >&2
      case "$FAIL:$1:$*" in
        all:pull:*|ecr:pull:*public.ecr.aws*|run:run:*) return 1 ;;
        unhealthy:inspect:*) echo unhealthy ;;
        *:inspect:*) echo healthy ;;
      esac
    }
    source "$0" "$1"
  `, start, mode], { encoding: 'utf8', env: { FAIL: fail, RUNNER_ENVIRONMENT: 'github-hosted' } });
  const calls = result.stderr.split('\n');
  return { status: result.status, pulls: calls.filter(x => x.startsWith('pull ')), runs: calls.filter(x => x.startsWith('run ')) };
}

test('PostgreSQL fallback uses the identical digest and never pulls on run', () => {
  const primary = postgres('server');
  assert.equal(primary.status, 0);
  assert.equal(primary.pulls.length, 1);
  assert.match(primary.pulls[0], /^pull public\.ecr\.aws\/docker\/library\/postgres@sha256:[a-f0-9]{64}$/);
  const fallback = postgres('server', 'ecr');
  assert.equal(fallback.status, 0);
  const hub = primary.pulls[0].replace('public.ecr.aws/docker', 'docker.io');
  assert.deepEqual(fallback.pulls, [primary.pulls[0], hub]);
  assert.equal(fallback.runs.length, 1);
  assert.ok(fallback.runs[0].endsWith(hub.slice(5)));
  assert.match(fallback.runs[0], /--pull=never .*127\.0\.0\.1:5432:5432 .*POSTGRES_DB=servora_med_test/);
});

test('platform shares one pull across two distinct, healthy instances', () => {
  const platform = postgres('platform');
  assert.equal(platform.status, 0);
  assert.equal(platform.pulls.length, 1);
  assert.equal(platform.runs.length, 2);
  for (const [i, port] of [55432, 55433].entries()) {
    assert.ok(platform.runs[i].includes('127.0.0.1:' + port + ':5432'));
    assert.match(platform.runs[i], /POSTGRES_USER=platform_pg_admin .*POSTGRES_DB=postgres/);
  }
});

test('exhausted registries, bad mode, failed start and unhealthy database fail closed', () => {
  const outage = postgres('server', 'all');
  assert.notEqual(outage.status, 0);
  assert.equal(outage.pulls.length, 4);
  assert.deepEqual(outage.runs, []);
  assert.deepEqual(postgres('unknown'), { status: 2, pulls: [], runs: [] });
  for (const failure of ['run', 'unhealthy']) {
    const result = postgres('server', failure);
    assert.notEqual(result.status, 0);
    assert.equal(result.pulls.length, 1);
  }
});
