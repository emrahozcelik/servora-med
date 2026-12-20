import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = resolve(repoRoot, 'ops/ci/apt-ubuntu-sources-only.sh');
const GUARD = 'sudo bash ../ops/ci/apt-ubuntu-sources-only.sh';

function withAptRoot(callback) {
  const root = mkdtempSync(join(tmpdir(), 'servora-apt-sources-'));
  try {
    mkdirSync(join(root, 'etc/apt/sources.list.d'), { recursive: true });
    callback(root, join(root, 'etc/apt'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const run = (root) => spawnSync('/bin/bash', [script], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', APT_ROOT: root } });

test('apt guard disables third-party sources and keeps Ubuntu and PGDG sources', () => {
  withAptRoot((root, apt) => {
    // ubuntu-24.04/26.04 runner layout: Ubuntu via mirror+file, Microsoft as a one-line list.
    const ubuntu = [
      'Types: deb',
      'URIs: mirror+file:/etc/apt/apt-mirrors.txt',
      'Suites: resolute resolute-updates resolute-backports resolute-security',
      'Components: main universe restricted multiverse',
      'Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg',
      '',
    ].join('\n');
    const legacy = 'deb http://archive.ubuntu.com/ubuntu resolute universe\n';
    const pgdg = 'deb [signed-by=/usr/share/keyrings/postgresql.gpg] http://apt.postgresql.org/pub/repos/apt resolute-pgdg main\n';
    const microsoft = 'deb [arch=amd64,arm64,armhf] https://packages.microsoft.com/ubuntu/26.04/prod resolute main\n';
    const otherDeb822 = 'Types: deb\nURIs: https://cli.github.com/packages\nSuites: stable\nComponents: main\n';
    writeFileSync(join(apt, 'sources.list'), '# Ubuntu sources have moved to /etc/apt/sources.list.d/ubuntu.sources\n');
    writeFileSync(join(apt, 'sources.list.d/ubuntu.sources'), ubuntu);
    writeFileSync(join(apt, 'sources.list.d/legacy.list'), legacy);
    writeFileSync(join(apt, 'sources.list.d/pgdg.list'), pgdg);
    writeFileSync(join(apt, 'sources.list.d/microsoft-prod.list'), microsoft);
    writeFileSync(join(apt, 'sources.list.d/github-cli.sources'), otherDeb822);

    const first = run(root);
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /APT_UBUNTU_SOURCES_ONLY_READY disabled=2\n$/);
    assert.match(first.stdout, /disabled apt source: \/etc\/apt\/sources\.list\.d\/microsoft-prod\.list/);

    assert.deepEqual(readdirSync(join(apt, 'sources.list.d')).sort(), ['legacy.list', 'pgdg.list', 'ubuntu.sources']);
    assert.equal(readFileSync(join(apt, 'sources.list.d/ubuntu.sources'), 'utf8'), ubuntu);
    assert.equal(readFileSync(join(apt, 'sources.list.d/legacy.list'), 'utf8'), legacy);
    assert.equal(readFileSync(join(apt, 'sources.list.d/pgdg.list'), 'utf8'), pgdg);
    const disabledDir = join(apt, 'sources.list.d.servora-ci-disabled');
    assert.equal(readFileSync(join(disabledDir, 'microsoft-prod.list'), 'utf8'), microsoft);
    assert.equal(readFileSync(join(disabledDir, 'github-cli.sources'), 'utf8'), otherDeb822);
    const retries = readFileSync(join(apt, 'apt.conf.d/80-servora-ci-retries'), 'utf8');
    assert.match(retries, /Acquire::Retries "5";/);
    assert.match(retries, /Acquire::https::Timeout "30";/);

    // Reruns change nothing.
    const second = run(root);
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /^APT_UBUNTU_SOURCES_ONLY_READY disabled=0\n$/);
    assert.deepEqual(readdirSync(join(apt, 'sources.list.d')).sort(), ['legacy.list', 'pgdg.list', 'ubuntu.sources']);
  });
});

test('apt guard fails closed without an Ubuntu source or apt directory', () => {
  withAptRoot((root, apt) => {
    writeFileSync(join(apt, 'sources.list.d/microsoft-prod.list'), 'deb https://packages.microsoft.com/ubuntu/26.04/prod resolute main\n');
    const result = run(root);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /APT_UBUNTU_SOURCE_MISSING/);
  });
  const missing = mkdtempSync(join(tmpdir(), 'servora-apt-missing-'));
  try {
    const result = run(missing);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /APT_CONFIG_DIR_MISSING/);
    assert.equal(existsSync(join(missing, 'etc')), false);
  } finally {
    rmSync(missing, { recursive: true, force: true });
  }
});

test('every CI apt-get update and Playwright --with-deps install runs after the Ubuntu-only source guard', () => {
  const ci = readFileSync(resolve(repoRoot, '.github/workflows/ci.yml'), 'utf8');
  const steps = ci.split(/\n(?= {6}- )/).filter((step) => step.includes('apt-get update'));
  assert.ok(steps.length >= 3, 'expected the shellcheck, systemd and PostgreSQL client apt steps');
  for (const step of steps) {
    const guard = step.indexOf(GUARD);
    assert.notEqual(guard, -1, `apt step must run the guard first:\n${step.slice(0, 200)}`);
    assert.ok(guard < step.indexOf('apt-get update'), `guard must precede apt-get update:\n${step.slice(0, 200)}`);
  }
  // Playwright `--with-deps` runs its own apt-get update (2026-12-15 deploy failure).
  for (const file of ['ci.yml', 'deploy-production.yml']) {
    const source = readFileSync(resolve(repoRoot, '.github/workflows', file), 'utf8');
    const installs = source.split(/\n(?= {6}- )/).filter((step) => step.includes('playwright install --with-deps'));
    assert.ok(installs.length >= 1, `${file}: expected a Playwright --with-deps step`);
    for (const step of installs) {
      const guard = step.indexOf(GUARD);
      assert.notEqual(guard, -1, `${file}: Playwright step must run the guard:\n${step.slice(0, 200)}`);
      assert.ok(guard < step.indexOf('playwright install --with-deps'), `${file}: guard must precede the install`);
    }
  }
  const shellcheckLists = ci.match(/\.\.\/ops\/ci\/apt-ubuntu-sources-only\.sh \\\n/g) ?? [];
  assert.equal(shellcheckLists.length, 2, 'guard must be in both shell syntax/shellcheck lists');
});
