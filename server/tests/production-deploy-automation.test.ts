import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import {
  classifyMigrationState,
  formatMigrationVersions,
} from '../../ops/scripts/migration-reconciliation.mjs';

const runner = fileURLToPath(new URL('../../ops/deploy-production.sh', import.meta.url));
const sshFiles = fileURLToPath(new URL('../../ops/local-ci/lib/ssh-files.sh', import.meta.url));
const hostHelper = fileURLToPath(new URL('../../ops/scripts/deploy-production-host.sh', import.meta.url));
const recoveryHelper = fileURLToPath(new URL('../../ops/scripts/production-recovery.sh', import.meta.url));
const patchedHostHelper = (() => {
  const p = join(tmpdir(), `patched-host-${process.pid}.sh`);
  try {
    const content = readFileSync(hostHelper, 'utf8')
      .replace(
        'readonly APP_ENV_FILE="/etc/servora-med/servora-med.env"',
        'APP_ENV_FILE="${APP_ENV_FILE:-/etc/servora-med/servora-med.env}"',
      )
      .replace(
        'readonly PREDEPLOY_LAUNCHER="/usr/local/libexec/servora-med/predeploy-backup-launcher"',
        'PREDEPLOY_LAUNCHER="${PREDEPLOY_LAUNCHER:-/usr/local/libexec/servora-med/predeploy-backup-launcher}"',
      )
      .replace(
        'readonly PREDEPLOY_UNIT="/etc/systemd/system/servora-med-predeploy-backup@.service"',
        'PREDEPLOY_UNIT="${PREDEPLOY_UNIT:-/etc/systemd/system/servora-med-predeploy-backup@.service}"',
      )
      .replace(
        'readonly SCHEDULED_BACKUP_UNIT="/etc/systemd/system/servora-med-backup.service"',
        'SCHEDULED_BACKUP_UNIT="${SCHEDULED_BACKUP_UNIT:-/etc/systemd/system/servora-med-backup.service}"',
      )
      .replace(
        'readonly SCHEDULED_BACKUP_TIMER="/etc/systemd/system/servora-med-backup.timer"',
        'SCHEDULED_BACKUP_TIMER="${SCHEDULED_BACKUP_TIMER:-/etc/systemd/system/servora-med-backup.timer}"',
      )
      .replace(
        'readonly MANUAL_BACKUP_UNIT="/etc/systemd/system/servora-med-backup-manual.service"',
        'MANUAL_BACKUP_UNIT="${MANUAL_BACKUP_UNIT:-/etc/systemd/system/servora-med-backup-manual.service}"',
      )
      .replace(
        'readonly POSTDEPLOY_BACKUP_UNIT="/etc/systemd/system/${POSTDEPLOY_BACKUP_UNIT_NAME}"',
        'POSTDEPLOY_BACKUP_UNIT="${POSTDEPLOY_BACKUP_UNIT:-/etc/systemd/system/${POSTDEPLOY_BACKUP_UNIT_NAME}}"',
      )
      .replace(
        'readonly BACKUP_ENV_FILE="/etc/servora-med/servora-med-backup.env"',
        'BACKUP_ENV_FILE="${BACKUP_ENV_FILE:-/etc/servora-med/servora-med-backup.env}"',
      )
      .replace(
        'readonly OBSERVATION_STATE_DIR="/var/lib/servora-med-backup"',
        'OBSERVATION_STATE_DIR="${OBSERVATION_STATE_DIR:-/var/lib/servora-med-backup}"',
      )
      .replace(
        'readonly OBSERVATION_STATE_FILE="/var/lib/servora-med-backup/observation-v1.json"',
        'OBSERVATION_STATE_FILE="${OBSERVATION_STATE_FILE:-/var/lib/servora-med-backup/observation-v1.json}"',
      );
    writeFileSync(p, content, { mode: 0o755 });
  } catch {}
  return p;
})();
const migrationState = fileURLToPath(new URL('../../ops/scripts/migration-state.mjs', import.meta.url));
const migrationReconciliation = fileURLToPath(new URL('../../ops/scripts/migration-reconciliation.mjs', import.meta.url));
const dbGuard = fileURLToPath(new URL('../../ops/scripts/deployment-db-guard.mjs', import.meta.url));
const browserSmoke = fileURLToPath(new URL('../../web/scripts/production-browser-smoke.mjs', import.meta.url));
const workflow = fileURLToPath(new URL('../../.github/workflows/deploy-production.yml', import.meta.url));
const deploymentDoc = fileURLToPath(new URL('../../docs/operations/production-deployment.md', import.meta.url));
const scheduledBackupUnit = fileURLToPath(new URL('../../ops/systemd/servora-med-backup.service', import.meta.url));
const scheduledBackupTimer = fileURLToPath(new URL('../../ops/systemd/servora-med-backup.timer', import.meta.url));
const postdeployBackupUnit = fileURLToPath(new URL('../../ops/systemd/servora-med-postdeploy-backup.service', import.meta.url));
const predeployBackupUnit = fileURLToPath(new URL('../../ops/systemd/servora-med-predeploy-backup@.service', import.meta.url));
const manualBackupUnit = fileURLToPath(new URL('../../ops/systemd/servora-med-backup-manual.service', import.meta.url));
const predeployBackupLauncher = fileURLToPath(new URL('../../ops/scripts/predeploy-backup-launcher.sh', import.meta.url));
const baseScheduledBackupUnit = fileURLToPath(
  new URL('../../ops/ci/fixtures/servora-med-backup.base.service', import.meta.url),
);

const TEST_SHA = '0123456789abcdef0123456789abcdef01234567';
const OLD_RELEASE_SHA = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

function temporaryDirectory(prefix: string) {
  return mkdtempSync(join(tmpdir(), `servora-deploy-${prefix}-`));
}

function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function runSourced(script: string, body: string, args: string[] = [], env: NodeJS.ProcessEnv = {}) {
  return spawnSync('bash', ['-c', `source "$1"\n${body}`, 'sourced-test', script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

function copyRunnerFiles(directory: string) {
  mkdirSync(join(directory, 'ops/local-ci/lib'), { recursive: true });
  copyFileSync(runner, join(directory, 'ops/deploy-production.sh'));
  copyFileSync(sshFiles, join(directory, 'ops/local-ci/lib/ssh-files.sh'));
}

function createGitFixture() {
  const root = temporaryDirectory('source');
  const bare = temporaryDirectory('origin');
  mkdirSync(join(root, 'ops'), { recursive: true });
  copyRunnerFiles(root);
  chmodSync(join(root, 'ops', 'deploy-production.sh'), 0o755);
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  execFileSync('git', ['-C', root, 'config', 'user.email', 'fixture@example.test']);
  execFileSync('git', ['-C', root, 'config', 'user.name', 'Deployment Fixture']);
  execFileSync('git', ['-C', root, 'add', 'ops/deploy-production.sh', 'ops/local-ci/lib/ssh-files.sh']);
  execFileSync('git', ['-C', root, 'commit', '-qm', 'fixture']);
  execFileSync('git', ['init', '--bare', '-q', bare]);
  execFileSync('git', ['-C', root, 'remote', 'add', 'origin', bare]);
  execFileSync('git', ['-C', root, 'push', '-q', 'origin', 'main']);
  const sha = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const bin = join(root, '.fixture-bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  return {
    root,
    sha,
    path: join(root, 'ops', 'deploy-production.sh'),
    env: { PATH: `${bin}:${process.env.PATH ?? ''}`, GH_TOKEN: 'fixture-token' },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function runHostHarness(body: string, args: string[] = [], env: NodeJS.ProcessEnv = {}) {
  return runSourced(hostHelper, body, args, env);
}

function runChecksumCheck(script: string, artifact: string, artifactSha: string) {
  return runSourced(
    script,
    'ARTIFACT="$2"; ARTIFACT_SHA="$3"; PHASE=TEST; SHA="$4"; verify_artifact_checksum',
    [artifact, artifactSha, TEST_SHA],
  );
}

function runRunnerSidecarCheck(artifact: string) {
  return runSourced(
    runner,
    'ARTIFACT="$2"; verify_artifact_sidecar',
    [artifact],
  );
}

function runCiContractFixture(serverConclusion: string, webConclusion: string, listOutput = '123') {
  const run = {
    databaseId: 123,
    attempt: 1,
    workflowName: 'CI',
    headSha: TEST_SHA,
    headBranch: 'main',
    event: 'push',
    status: 'completed',
    conclusion: 'success',
    jobs: [
      { name: 'Auth KDF benchmark smoke', databaseId: 100, status: 'completed', conclusion: 'success' },
      { name: 'server', databaseId: 101, status: 'completed', conclusion: serverConclusion },
      { name: 'web', databaseId: 102, status: 'completed', conclusion: webConclusion },
    ],
  };
  return runSourced(
    runner,
    `SHA="${TEST_SHA}"
GH_TOKEN=fixture-token
gh() {
  if [[ "$1" == run && "$2" == list ]]; then printf '%s\\n' "${listOutput}"; return 0; fi
  if [[ "$1" == run && "$2" == view ]]; then cat <<'CI_JSON'
${JSON.stringify(run)}
CI_JSON
    return 0
  fi
  return 1
}
verify_exact_main_ci
printf 'GITHUB_CI_STATUS=%s\\n' "$CI_STATUS"`,
  );
}

function runDeployPhaseHarness(
  mode:
    | 'backup-failure'
    | 'checksum-failure'
    | 'zero-rollback'
    | 'migrated-no-rollback'
    | 'pending-default'
    | 'pending-allow'
    | 'divergent-allow'
    | 'ahead-allow'
    | 'enable-failure',
  extraEnv: NodeJS.ProcessEnv = {},
) {
  const root = temporaryDirectory(`phase-${mode}`);
  const eventLog = join(root, 'events.log');
  const body = `
EVENT_LOG="$2"
SHA="${TEST_SHA}"
FQDN="fixture.example"
ARTIFACT="/tmp/fixture.tar.gz"
ARTIFACT_SHA="${'a'.repeat(64)}"
if [[ "${mode}" == pending-allow || "${mode}" == divergent-allow || "${mode}" == ahead-allow ]]; then ALLOW_MIGRATIONS=true; fi
log_event() { printf '%s\\n' "$1" >>"$EVENT_LOG"; }
require_commands() { log_event require; }
# Host admission is exercised by the real R4 host suite; isolate phase-order tests here.
servora_assert_no_pending_attempt() { :; }
validate_sha() { log_event validate_sha; }
validate_fqdn() { :; }
validate_artifact() { :; }
assert_env_contract() { :; }
assert_host_backup_contract() { :; }
assert_release_dir() { return 0; }
current_release() { printf '%s\\n' "\${HARNESS_OLD_RELEASE:-/opt/servora-med/releases/old}"; }
assert_service_and_health() { log_event preflight; }
verify_archive_entries() { log_event archive; }
verify_artifact_checksum() { log_event checksum; ${mode === 'checksum-failure' ? 'fail ARTIFACT_CHECKSUM_MISMATCH' : ':'}; }
stage_release() { log_event stage; }
validate_release_tree() { :; }
assert_candidate_backup_contract() { :; }
run_predeploy_backup() { log_event backup; ${mode === 'backup-failure' ? 'fail PREDEPLOY_BACKUP_FAILED' : ':'}; }
run_schema_check() { log_event schema; return 0; }
transition_health_schema_version() { log_event "transition:$STATE_CATALOG_HEAD:$MIGRATIONS_APPLIED"; return 0; }
transition_release_sha() { log_event "release_transition:\${1:-$SHA}"; return 0; }
write_state() { log_event write_state; }
atomic_switch() { log_event "switch:$1"; CURRENT_SWITCHED=true; }
health_gate() { log_event health; return 0; }
verify_release_identity() { log_event "release_identity:\${1:-$SHA}"; return 0; }
restart_candidate_or_fail() { log_event candidate_start; ${mode === 'zero-rollback' || mode === 'migrated-no-rollback' ? 'return 1' : 'return 0'}; }
systemctl() {
  log_event "systemctl:$*"
  if [[ "$1" == enable && "${mode}" == enable-failure ]]; then return 1; fi
  return 0
}
STATE_READ_COUNT=0
read_migration_state() {
  STATE_READ_COUNT=$((STATE_READ_COUNT + 1))
  STATE_CATALOG_COUNT=1; STATE_CATALOG_HEAD=001_fixture; STATE_APPLIED_HEAD=001_fixture
  if [[ "$STATE_READ_COUNT" -gt 1 && ("${mode}" == migrated-no-rollback || "${mode}" == pending-allow) ]]; then STATE_APPLIED_COUNT=1; else STATE_APPLIED_COUNT=0; fi
  STATE_PENDING_VERSIONS=""; STATE_PENDING_COUNT=0; STATE_UNEXPECTED_VERSIONS=""; STATE_UNEXPECTED_COUNT=0
  STATE_MIGRATION_STATUS=EXACT; STATE_MIGRATION_REASON=EXACT; STATE_DUPLICATE_VERSIONS=""; STATE_EXACT_CATALOG=true
  if [[ "$STATE_READ_COUNT" -eq 1 && ("${mode}" == pending-default || "${mode}" == pending-allow) ]]; then
    STATE_PENDING_VERSIONS=002_fixture; STATE_PENDING_COUNT=1; STATE_MIGRATION_STATUS=PREFIX_WITH_PENDING; STATE_MIGRATION_REASON=PREFIX_WITH_PENDING; STATE_EXACT_CATALOG=false
  elif [[ "$STATE_READ_COUNT" -eq 1 && "${mode}" == divergent-allow ]]; then
    STATE_PENDING_VERSIONS=002_fixture; STATE_PENDING_COUNT=1; STATE_UNEXPECTED_VERSIONS=003_other; STATE_UNEXPECTED_COUNT=1; STATE_MIGRATION_STATUS=DIVERGENT; STATE_MIGRATION_REASON=NON_PREFIX_HISTORY; STATE_EXACT_CATALOG=false
  elif [[ "$STATE_READ_COUNT" -eq 1 && "${mode}" == ahead-allow ]]; then
    STATE_UNEXPECTED_VERSIONS=002_ahead; STATE_UNEXPECTED_COUNT=1; STATE_MIGRATION_STATUS=DATABASE_AHEAD; STATE_MIGRATION_REASON=DATABASE_AHEAD_OF_CANDIDATE; STATE_EXACT_CATALOG=false
  fi
  STATE_ORGANIZATIONS=0; STATE_ADMINS=0; STATE_STAFF=0; STATE_CUSTOMERS=0; STATE_PRODUCTS=0; STATE_JOBS=0; STATE_DEMO_DATA=0
}
run_release_node() { log_event migrate; return 0; }
deploy_phase
`;
  const result = runHostHarness(body, [eventLog], extraEnv);
  const events = existsSync(eventLog) ? readFileSync(eventLog, 'utf8').trim().split('\n').filter(Boolean) : [];
  return { result, events, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

type BootEnablementMode = 'disabled' | 'enabled' | 'failure';

function runBootEnablementHarness(script: string, mode: BootEnablementMode) {
  const root = temporaryDirectory(`boot-enablement-${mode}`);
  const eventLog = join(root, 'events.log');
  const body = `
EVENT_LOG="$2"
SHA="${TEST_SHA}"
FQDN="fixture.example"
ARTIFACT="/tmp/fixture.tar.gz"
ARTIFACT_SHA="${'a'.repeat(64)}"
SERVICE_STATE="${mode === 'enabled' ? 'enabled' : 'disabled'}"
SERVICE_STARTED=false
log_event() { printf '%s\\n' "$1" >>"$EVENT_LOG"; }
require_commands() { log_event require; }
# Host admission is exercised by the real R4 host suite; isolate phase-order tests here.
servora_assert_no_pending_attempt() { :; }
validate_sha() { log_event validate_sha; }
validate_fqdn() { :; }
validate_artifact() { :; }
assert_env_contract() { :; }
assert_host_backup_contract() { :; }
assert_release_dir() { return 0; }
current_release() { printf '%s\\n' /opt/servora-med/releases/old; }
assert_service_and_health() { log_event preflight; }
verify_archive_entries() { log_event archive; }
verify_artifact_checksum() { log_event checksum; }
stage_release() { log_event stage; }
validate_release_tree() { :; }
assert_candidate_backup_contract() { :; }
run_predeploy_backup() { log_event backup; }
read_migration_state() {
  STATE_CATALOG_COUNT=41; STATE_CATALOG_HEAD=041_user_lifecycle_reconciliation
  STATE_APPLIED_COUNT=41; STATE_APPLIED_HEAD=041_user_lifecycle_reconciliation
  STATE_PENDING_VERSIONS=""; STATE_PENDING_COUNT=0
  STATE_UNEXPECTED_VERSIONS=""; STATE_UNEXPECTED_COUNT=0
  STATE_MIGRATION_STATUS=EXACT; STATE_MIGRATION_REASON=EXACT
  STATE_DUPLICATE_VERSIONS=""; STATE_EXACT_CATALOG=true
  STATE_ORGANIZATIONS=0; STATE_ADMINS=0; STATE_STAFF=0; STATE_CUSTOMERS=0
  STATE_PRODUCTS=0; STATE_JOBS=0; STATE_DEMO_DATA=0
}
capture_data_invariants() { :; }
assert_data_invariants_unchanged() { :; }
run_schema_check() { log_event schema; return 0; }
transition_health_schema_version() { log_event transition; return 0; }
transition_release_sha() { log_event "release_transition:\${1:-$SHA}"; return 0; }
write_state() { log_event write_state; }
atomic_switch() { log_event "switch:$1"; CURRENT_SWITCHED=true; }
health_gate() { log_event health; return 0; }
verify_release_identity() { log_event release_identity; return 0; }
restart_candidate_or_fail() { log_event candidate_start; SERVICE_STARTED=true; return 0; }
run_release_node() { log_event migrate; return 0; }
systemctl() {
  log_event "systemctl:$*"
  case "$1" in
    enable)
      if [[ "${mode}" == failure ]]; then return 1; fi
      SERVICE_STATE=enabled
      return 0
      ;;
    start|restart)
      SERVICE_STARTED=true
      return 0
      ;;
    *)
      return 0
      ;;
  esac
}
deploy_phase
printf 'final_state=%s\\nstarted=%s\\n' "$SERVICE_STATE" "$SERVICE_STARTED" >>"$EVENT_LOG"
`;
  const result = runSourced(script, body, [eventLog]);
  const events = existsSync(eventLog)
    ? readFileSync(eventLog, 'utf8').trim().split('\n').filter(Boolean)
    : [];
  const finalState = events.find((event) => event.startsWith('final_state='))?.split('=', 2)[1];
  const started = events.find((event) => event.startsWith('started='))?.split('=', 2)[1];
  return {
    result,
    events,
    finalState,
    started,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function isServiceActivationEvent(event: string) {
  return /^(?:systemctl:(?:start|restart) servora-med\.service|systemctl:enable --now servora-med\.service)$/.test(
    event,
  );
}

function earlyServiceActivationEvents(events: string[]) {
  const enableIndex = events.indexOf('systemctl:enable servora-med.service');
  const activationBoundaryIndex = events.findIndex((event) => event.startsWith('switch:'));
  if (enableIndex === -1 || activationBoundaryIndex <= enableIndex) {
    throw new Error('BOOT_ENABLEMENT_ACTIVATION_BOUNDARY_MISSING');
  }

  return events.slice(enableIndex + 1, activationBoundaryIndex).filter(isServiceActivationEvent);
}

function assertNoEarlyServiceActivation(events: string[]) {
  expect(earlyServiceActivationEvents(events)).toEqual([]);
}

function assertBootEnablementContract(result: ReturnType<typeof runBootEnablementHarness>) {
  expect(result.result.status).toBe(0);
  expect(result.finalState).toBe('enabled');
  expect(result.events).toContain('systemctl:enable servora-med.service');
}

function runPostdeployBackupFailureHarness() {
  const root = temporaryDirectory('postdeploy-failure');
  const eventLog = join(root, 'events.log');
  const body = `
EVENT_LOG="$2"
SHA="${TEST_SHA}"
FQDN="fixture.example"
log_event() { printf '%s\\n' "$1" >>"$EVENT_LOG"; }
require_commands() { log_event require; }
# Host admission is exercised by the real R4 host suite; isolate phase-order tests here.
servora_assert_no_pending_attempt() { :; }
validate_sha() { :; }
validate_fqdn() { :; }
assert_env_contract() { :; }
read_state() { MIGRATIONS_APPLIED=0; OLD_RELEASE=/opt/servora-med/releases/old; }
current_release() { printf '/opt/servora-med/releases/%s\\n' "$SHA"; }
systemctl() {
  log_event "systemctl:$*"
  if [[ "$1" == start ]]; then return 1; fi
  return 0
}
health_gate() { log_event health; return 0; }
find() { return 0; }
postdeploy_phase
`;
  const result = runHostHarness(body, [eventLog]);
  const events = existsSync(eventLog) ? readFileSync(eventLog, 'utf8').trim().split('\n').filter(Boolean) : [];
  return { result, events, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function runImmutableCollisionHarness(matchingMarker: boolean) {
  const root = temporaryDirectory('collision');
  mkdirSync(join(root, 'releases'), { recursive: true });
  const releaseRoot = realpathSync(join(root, 'releases'));
  const release = join(releaseRoot, TEST_SHA);
  const payloadRoot = join(root, 'payload');
  const artifact = join(root, `servora-med-${TEST_SHA}.tar.gz`);
  mkdirSync(release, { recursive: true });
  mkdirSync(payloadRoot, { recursive: true });
  writeFileSync(join(payloadRoot, 'payload.txt'), 'immutable payload');
  copyFileSync(join(payloadRoot, 'payload.txt'), join(release, 'payload.txt'));
  execFileSync('tar', ['-czf', artifact, '-C', payloadRoot, 'payload.txt']);
  const artifactDigest = execFileSync('sha256sum', [artifact], { encoding: 'utf8' }).split(/\s+/)[0];
  const markerDigest = matchingMarker ? artifactDigest : 'b'.repeat(64);
  writeFileSync(join(release, '.servora-release-artifact.sha256'), `${markerDigest}\n`, { mode: 0o600 });
  const payloadDigest = sha256('immutable payload');
  writeFileSync(join(release, '.servora-release-content.sha256'), `f ./payload.txt ${payloadDigest}\n`, { mode: 0o600 });
  const body = `
SHA="${TEST_SHA}"
ARTIFACT="${artifact}"
ARTIFACT_SHA="${artifactDigest}"
PHASE=PACKAGE
tar() {
  local arg; local -a filtered=()
  for arg in "$@"; do [[ "$arg" == --no-overwrite-dir ]] || filtered+=("$arg"); done
  command tar "\${filtered[@]}"
}
stat() {
  case "$*" in
    *'.servora-release-artifact.sha256') printf 'root:root:600\\n'; return 0 ;;
    *'.servora-release-content.sha256') printf 'root:root:600\\n'; return 0 ;;
  esac
  command stat "$@"
}
validate_release_tree() { :; }
assert_candidate_backup_contract() { :; }
assert_candidate_host_helper_contract() { :; }
set_release_permissions() { :; }
apply_caddy_acl() { :; }
release_content_manifest() { printf 'f ./payload.txt ${payloadDigest}\\n'; }
stage_release
`;
  const result = runHostHarness(body, [], {
    SERVORA_DEPLOY_TEST_MODE: '1',
    SERVORA_TEST_RELEASE_ROOT: releaseRoot,
  });
  return { result, release, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function createEnvFile(root: string, content: string) {
  const envFile = join(root, 'servora-med.env');
  writeFileSync(envFile, content);
  return envFile;
}

function runPatchedHost(body: string, extraEnv: NodeJS.ProcessEnv = {}, args: string[] = []) {
  return runSourced(patchedHostHelper, body, args, extraEnv);
}

function runHostBackupContractFixture(scheduledUnitSource: string) {
  const root = temporaryDirectory('host-backup-contract');
  const paths = {
    scheduled: join(root, 'servora-med-backup.service'),
    timer: join(root, 'servora-med-backup.timer'),
    postdeploy: join(root, 'servora-med-postdeploy-backup.service'),
    predeploy: join(root, 'servora-med-predeploy-backup@.service'),
    manual: join(root, 'servora-med-backup-manual.service'),
    launcher: join(root, 'predeploy-backup-launcher'),
    backupEnv: join(root, 'servora-med-backup.env'),
    observation: join(root, 'observation-v1.json'),
  };
  copyFileSync(scheduledUnitSource, paths.scheduled);
  copyFileSync(scheduledBackupTimer, paths.timer);
  copyFileSync(postdeployBackupUnit, paths.postdeploy);
  copyFileSync(predeployBackupUnit, paths.predeploy);
  copyFileSync(manualBackupUnit, paths.manual);
  copyFileSync(predeployBackupLauncher, paths.launcher);
  writeFileSync(paths.backupEnv, `BACKUP_OBSERVATION_PATH=${paths.observation}\n`);
  const result = runPatchedHost(
    `PHASE=TEST
SHA="${TEST_SHA}"
stat() {
  local path="\${@: -1}"
  case "$path" in
    *predeploy-backup-launcher) printf 'root:root:755\\n' ;;
    *servora-med-backup.env) printf 'root:servora-med:640\\n' ;;
    *) printf 'root:root:644\\n' ;;
  esac
}
assert_host_backup_contract`,
    {
      SCHEDULED_BACKUP_UNIT: paths.scheduled,
      SCHEDULED_BACKUP_TIMER: paths.timer,
      POSTDEPLOY_BACKUP_UNIT: paths.postdeploy,
      PREDEPLOY_UNIT: paths.predeploy,
      MANUAL_BACKUP_UNIT: paths.manual,
      PREDEPLOY_LAUNCHER: paths.launcher,
      BACKUP_ENV_FILE: paths.backupEnv,
      OBSERVATION_STATE_FILE: paths.observation,
    },
  );
  return { result, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function runObservationAcceptanceFixture(document: unknown) {
  const root = temporaryDirectory('observation-acceptance');
  const state = join(root, 'observation-v1.json');
  if (document && typeof document === 'object' && 'schemaVersion' in document && document.schemaVersion===2) {
    const raw=document as Record<string,unknown>;
    raw.latestAttemptId='11111111-1111-4111-8111-111111111111';
    raw.latestVerifiedProof={formatVersion:1,attemptId:raw.latestAttemptId,trigger:raw.latestVerifiedTrigger,
      artifactSha256:'a'.repeat(64),after:{wallAtUTC:typeof raw.latestVerifiedAt==='string'?raw.latestVerifiedAt.replace('Z','.000Z'):null}};
  }
  writeFileSync(state, `${JSON.stringify(document)}\n`, { mode: 0o600 });
  const result = runPatchedHost(
    `PHASE=POSTDEPLOY_BACKUP
SHA="${TEST_SHA}"
stat() {
  local path="\${@: -1}"
  if [[ "$path" == "$OBSERVATION_STATE_DIR" ]]; then
    printf 'servora-med:servora-med:700\\n'
  else
    printf 'servora-med:servora-med:600\\n'
  fi
}
assert_observation_state_contract 2026-09-21T17:00:00Z 2026-09-21T17:00:10Z`,
    { OBSERVATION_STATE_DIR: root, OBSERVATION_STATE_FILE: state },
  );
  return { result, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function runHealthTransitionHarness(
  envContent: string,
  stateHead: string,
  migrationsApplied: number,
  extraSetup = '',
) {
  const root = temporaryDirectory('health-transition');
  const envFile = createEnvFile(root, envContent);
  const body = `
STATE_CATALOG_HEAD="${stateHead}"
MIGRATIONS_APPLIED=${migrationsApplied}
chown() { return 0; }
stat() {
  case "$*" in
    *servora-med.env*) printf 'root:servora-med:640\\n'; return 0 ;;
    *) command stat "$@" ;;
  esac
}
${extraSetup}
transition_health_schema_version
`;
  const result = runPatchedHost(body, { APP_ENV_FILE: envFile });
  const envAfter = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
  return { result, envFile, envAfter, root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function runDeployEnvHarness(opts: {
  mode: 'backup-failure' | 'partial-migration' | 'full-success' | 'zero-migration';
  initialEnv: string;
  allowMigrations?: boolean;
}) {
  const root = temporaryDirectory(`deploy-env-${opts.mode}`);
  const eventLog = join(root, 'events.log');
  const envFile = createEnvFile(root, opts.initialEnv);
  const body = `
EVENT_LOG="$2"
ENV_FILE="${envFile}"
SHA="${TEST_SHA}"
FQDN="fixture.example"
ARTIFACT="/tmp/fixture.tar.gz"
ARTIFACT_SHA="${'a'.repeat(64)}"
ALLOW_MIGRATIONS=${opts.allowMigrations ? 'true' : 'false'}
log_event() { printf '%s\\n' "$1" >>"$EVENT_LOG"; }
require_commands() { log_event require; }
# Host admission is exercised by the real R4 host suite; isolate phase-order tests here.
servora_assert_no_pending_attempt() { :; }
validate_sha() { log_event validate_sha; }
validate_fqdn() { :; }
validate_artifact() { :; }
assert_env_contract() { :; }
assert_host_backup_contract() { :; }
assert_release_dir() { return 0; }
current_release() { printf '%s\\n' /opt/servora-med/releases/old; }
assert_service_and_health() { log_event preflight; }
verify_archive_entries() { log_event archive; }
verify_artifact_checksum() { log_event checksum; :; }
stage_release() { log_event stage; }
validate_release_tree() { :; }
assert_candidate_backup_contract() { :; }
run_predeploy_backup() { log_event backup; ${opts.mode === 'backup-failure' ? 'fail PREDEPLOY_BACKUP_FAILED' : ':'}; }
# Mock chown/stat for env transition, curl for release-identity verification
chown() { return 0; }
curl() { printf '{"status":"ok","releaseSha":"%s"}' "$SHA"; return 0; }
stat() {
  case "$*" in
    *servora-med.env*) printf 'root:servora-med:640\\n'; return 0 ;;
    *) command stat "$@" ;;
  esac
}
STATE_READ_COUNT=0
read_migration_state() {
  STATE_READ_COUNT=$((STATE_READ_COUNT + 1))
  STATE_CATALOG_COUNT=41
  STATE_CATALOG_HEAD=041_user_lifecycle_reconciliation
  STATE_APPLIED_HEAD=041_user_lifecycle_reconciliation
  STATE_PENDING_VERSIONS=""; STATE_PENDING_COUNT=0; STATE_UNEXPECTED_VERSIONS=""; STATE_UNEXPECTED_COUNT=0
  STATE_MIGRATION_STATUS=EXACT; STATE_MIGRATION_REASON=EXACT; STATE_DUPLICATE_VERSIONS=""; STATE_EXACT_CATALOG=true
  STATE_ORGANIZATIONS=0; STATE_ADMINS=0; STATE_STAFF=0; STATE_CUSTOMERS=0; STATE_PRODUCTS=0; STATE_JOBS=0; STATE_DEMO_DATA=0
  if [[ "${opts.mode}" == "zero-migration" ]]; then
    STATE_APPLIED_COUNT=41; STATE_APPLIED_HEAD=041_user_lifecycle_reconciliation
  elif [[ "${opts.mode}" == "partial-migration" ]]; then
    if [[ "$STATE_READ_COUNT" -eq 1 ]]; then
      STATE_APPLIED_COUNT=37; STATE_APPLIED_HEAD=037_staff_offboarding_audit
      STATE_PENDING_VERSIONS="038_demo_dataset_audit_types 039_contact_deleted_audit"; STATE_PENDING_COUNT=2
      STATE_MIGRATION_STATUS=PREFIX_WITH_PENDING; STATE_MIGRATION_REASON=PREFIX_WITH_PENDING; STATE_EXACT_CATALOG=false
    else
      # After partial failure, 038 was committed, count=38
      STATE_APPLIED_COUNT=38; STATE_APPLIED_HEAD=038_demo_dataset_audit_types
      STATE_PENDING_VERSIONS=""; STATE_PENDING_COUNT=0
      STATE_MIGRATION_STATUS=EXACT; STATE_MIGRATION_REASON=EXACT; STATE_EXACT_CATALOG=true
    fi
  elif [[ "${opts.mode}" == "full-success" ]]; then
    if [[ "$STATE_READ_COUNT" -eq 1 ]]; then
      STATE_APPLIED_COUNT=37; STATE_APPLIED_HEAD=037_staff_offboarding_audit
      STATE_PENDING_VERSIONS="038_demo_dataset_audit_types 039_contact_deleted_audit 040_demo_lifecycle_simplification 041_user_lifecycle_reconciliation"; STATE_PENDING_COUNT=4
      STATE_MIGRATION_STATUS=PREFIX_WITH_PENDING; STATE_MIGRATION_REASON=PREFIX_WITH_PENDING; STATE_EXACT_CATALOG=false
    else
      STATE_APPLIED_COUNT=41; STATE_APPLIED_HEAD=041_user_lifecycle_reconciliation
    fi
  else
    STATE_APPLIED_COUNT=37; STATE_APPLIED_HEAD=037_staff_offboarding_audit
  fi
  CAPTURED_APPLIED_COUNT="$STATE_APPLIED_COUNT"
}
capture_data_invariants() { :; }
assert_data_invariants_unchanged() { :; }
run_schema_check() { log_event schema; return 0; }
write_state() { log_event write_state; }
atomic_switch() { log_event "switch:$1"; CURRENT_SWITCHED=true; }
health_gate() { log_event health; return 0; }
restart_candidate_or_fail() { log_event candidate_start; return 0; }
systemctl() { log_event "systemctl:$*"; return 0; }
run_release_node() {
  log_event migrate
  if [[ "${opts.mode}" == "partial-migration" ]]; then
    return 1
  fi
  return 0
}
deploy_phase
`;
  const result = runPatchedHost(body, { APP_ENV_FILE: envFile }, [eventLog]);
  const events = existsSync(eventLog) ? readFileSync(eventLog, 'utf8').trim().split('\n').filter(Boolean) : [];
  const envAfter = readFileSync(envFile, 'utf8');
  return { result, events, envAfter, envFile, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

// The host helper pins PATH to its SAFE_PATH, so the `node` it runs is the
// host/runner-image binary, not the Node that runs Vitest. On GitHub-hosted
// runners the first exec of that (cold, not-yet-cached) binary landed inside
// the first fixture that runs it, the stale-predeploy observation test: 0.3-5.2 s
// in 34 of 169 hosted server jobs (2026-11-05..19, two 5 s timeouts), while the
// next test, which execs the same node five times, stayed <= 0.37 s; ~30 ms locally.
// Pay that one-time environmental cost in setup, with an explicit budget, so
// per-test durations measure only the fixture. Assertions are unchanged and a
// missing SAFE_PATH node still fails the fixtures that need it.
const HOST_SAFE_PATH = /^readonly SAFE_PATH="([^"]+)"$/m.exec(readFileSync(hostHelper, 'utf8'))?.[1];
beforeAll(() => {
  expect(HOST_SAFE_PATH).toBeTruthy();
  const started = performance.now();
  const warmup = spawnSync('/usr/bin/env', ['-i', `PATH=${HOST_SAFE_PATH}`, 'node', '--version'], { encoding: 'utf8' });
  console.log(`HOST_SAFE_PATH_NODE_WARMUP status=${warmup.status} version=${warmup.stdout.trim() || 'none'} `
    + `ms=${Math.round(performance.now() - started)}`);
}, 60_000);

describe('controlled production deployment automation contract', () => {
  it('keeps shell and Node helpers syntactically valid', () => {
    execFileSync('bash', ['-n', runner], { stdio: 'pipe' });
    execFileSync('bash', ['-n', hostHelper], { stdio: 'pipe' });
    execFileSync(process.execPath, ['--check', migrationState], { stdio: 'pipe' });
    execFileSync(process.execPath, ['--check', migrationReconciliation], { stdio: 'pipe' });
    execFileSync(process.execPath, ['--check', browserSmoke], { stdio: 'pipe' });
  });

  it('enables a disabled service before deployment safety gates without early start', () => {
    const source = readFileSync(hostHelper, 'utf8');
    expect(source).toContain('systemctl enable "$SERVICE"');
    expect(source).not.toContain('systemctl enable --now');

    const harness = runBootEnablementHarness(hostHelper, 'disabled');
    try {
      assertBootEnablementContract(harness);
      const enableIndex = harness.events.indexOf('systemctl:enable servora-med.service');
      const backupIndex = harness.events.indexOf('backup');
      const switchIndex = harness.events.findIndex((event) => event.startsWith('switch:'));
      const activationStartIndex = harness.events.indexOf('candidate_start');
      expect(enableIndex).toBeGreaterThan(-1);
      expect(enableIndex).toBeLessThan(backupIndex);
      expect(activationStartIndex).toBeGreaterThan(switchIndex);
      expect(harness.events.some((event) => event.includes('systemctl:enable --now'))).toBe(false);
      expect(harness.events).not.toContain('systemctl:start servora-med.service');
      expect(earlyServiceActivationEvents(harness.events)).toEqual([]);
    } finally {
      harness.cleanup();
    }
  });

  it('pins the release SHA before activation and verifies identity after health', () => {
    const harness = runBootEnablementHarness(hostHelper, 'disabled');
    try {
      expect(harness.result.status).toBe(0);
      const transitionIndex = harness.events.indexOf(`release_transition:${TEST_SHA}`);
      const switchIndex = harness.events.findIndex((event) => event.startsWith('switch:'));
      const healthIndex = harness.events.indexOf('health');
      const identityIndex = harness.events.indexOf('release_identity');
      expect(transitionIndex).toBeGreaterThan(-1);
      expect(switchIndex).toBeGreaterThan(transitionIndex);
      expect(healthIndex).toBeGreaterThan(-1);
      expect(identityIndex).toBeGreaterThan(healthIndex);
    } finally {
      harness.cleanup();
    }
  });

  it('detects a plain restart inserted before the activation boundary', () => {
    const root = temporaryDirectory('early-restart-mutation');
    const mutatedHelper = join(root, 'deploy-production-host.sh');
    const source = readFileSync(hostHelper, 'utf8');
    const marker = '  if [[ "$fenced_resume" == false ]]; then enable_service_for_boot; fi\n\n  PHASE=PREFLIGHT';
    const mutatedSource = source.replace(
      marker,
      '  if [[ "$fenced_resume" == false ]]; then enable_service_for_boot; fi\n  systemctl restart "$SERVICE"\n\n  PHASE=PREFLIGHT',
    );
    expect(mutatedSource).not.toBe(source);
    writeFileSync(mutatedHelper, mutatedSource, { mode: 0o755 });

    const baseline = runBootEnablementHarness(hostHelper, 'disabled');
    const mutated = runBootEnablementHarness(mutatedHelper, 'disabled');
    try {
      expect(() => assertNoEarlyServiceActivation(baseline.events)).not.toThrow();
      expect(mutated.events).toContain('systemctl:restart servora-med.service');
      expect(() => assertNoEarlyServiceActivation(mutated.events)).toThrow();
    } finally {
      baseline.cleanup();
      mutated.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('allows a plain restart at the final activation boundary', () => {
    const root = temporaryDirectory('final-restart-mutation');
    const mutatedHelper = join(root, 'deploy-production-host.sh');
    const source = readFileSync(hostHelper, 'utf8');
    const marker = '  atomic_switch "$release"\n';
    const mutatedSource = source.replace(
      marker,
      '  atomic_switch "$release"\n  systemctl restart "$SERVICE"\n',
    );
    expect(mutatedSource).not.toBe(source);
    writeFileSync(mutatedHelper, mutatedSource, { mode: 0o755 });

    const harness = runBootEnablementHarness(mutatedHelper, 'disabled');
    try {
      expect(harness.result.status).toBe(0);
      expect(harness.events).toContain('systemctl:restart servora-med.service');
      expect(() => assertNoEarlyServiceActivation(harness.events)).not.toThrow();
    } finally {
      harness.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps enablement idempotent when the service is already enabled', () => {
    const harness = runBootEnablementHarness(hostHelper, 'enabled');
    try {
      assertBootEnablementContract(harness);
      expect(harness.events.filter((event) => event === 'systemctl:enable servora-med.service')).toHaveLength(1);
      expect(harness.events.some((event) => event.includes('systemctl:enable --now'))).toBe(false);
      expect(harness.events).not.toContain('systemctl:start servora-med.service');
      expect(earlyServiceActivationEvents(harness.events)).toEqual([]);
    } finally {
      harness.cleanup();
    }
  });

  it('fails closed when systemctl enable fails', () => {
    const harness = runBootEnablementHarness(hostHelper, 'failure');
    try {
      expect(harness.result.status).not.toBe(0);
      expect(`${harness.result.stdout}${harness.result.stderr}`).toContain('SERVICE_BOOT_ENABLEMENT_FAILED');
      expect(harness.events).toEqual([
        'require',
        'validate_sha',
        'systemctl:enable servora-med.service',
      ]);
      expect(harness.events).not.toContain('preflight');
      expect(harness.events).not.toContain('backup');
      expect(harness.events).not.toContain('migrate');
      expect(harness.events.some((event) => event.startsWith('switch:'))).toBe(false);
    } finally {
      harness.cleanup();
    }
  });

  it('detects removal of the boot enablement invocation', () => {
    const root = temporaryDirectory('boot-enablement-removal');
    const modifiedHelper = join(root, 'deploy-production-host.sh');
    const source = readFileSync(hostHelper, 'utf8');
    const withoutEnablement = source.replace('then enable_service_for_boot; fi', 'then :; fi');
    expect(withoutEnablement).not.toBe(source);
    writeFileSync(modifiedHelper, withoutEnablement, { mode: 0o755 });

    const baseline = runBootEnablementHarness(hostHelper, 'disabled');
    const removed = runBootEnablementHarness(modifiedHelper, 'disabled');
    try {
      assertBootEnablementContract(baseline);
      expect(removed.result.status).toBe(0);
      expect(removed.finalState).toBe('disabled');
      expect(removed.events).not.toContain('systemctl:enable servora-med.service');
      expect(() => assertBootEnablementContract(removed)).toThrow();
    } finally {
      baseline.cleanup();
      removed.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('enforces main-only source and exact-head CI gates in the runner', () => {
    const content = readFileSync(runner, 'utf8');
    expect(content).toMatch(/\^\[0-9a-f\]\{40\}\$/);
    expect(content).toContain('refs/heads/main');
    expect(content).toContain('ls-remote origin refs/heads/main');
    expect(content).toContain('--event push');
    expect(content).toContain('--commit "$SHA"');
    expect(content).toContain('EXACT_MAIN_CI_NOT_GREEN');
    expect(content).toContain('GITHUB_CI_PROOF_INVALID');
    expect(content).toContain('github-ci-evidence.mjs');
    expect(content).toContain('--run-id "$run_id"');
    expect(content).toContain('--require-package');
    expect(content).not.toContain('StrictHostKeyChecking=no');
    expect(content).not.toContain('git pull');
  });

  it('rejects an invalid SHA in local contract mode before any network setup', () => {
    const result = spawnSync('bash', [runner, '--check', '--sha', 'not-a-sha'], {
      encoding: 'utf8',
      env: { ...process.env, SERVORA_PROD_HOST: '', SERVORA_PROD_SSH_KEY: '' },
    });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain('INVALID_SHA');
  });

  it('keeps release packaging and privileged operations fail-closed', () => {
    const runnerContent = readFileSync(runner, 'utf8');
    const hostContent = readFileSync(hostHelper, 'utf8');
    for (const forbidden of ['host.md', '*/.env.*', '*/credentials/*', '*/passwords/*', '*/db-dumps/*', '*/._*']) {
      expect(runnerContent).toContain(forbidden);
      expect(hostContent).toContain(forbidden);
    }
    expect(hostContent).toContain('IMMUTABLE_RELEASE_COLLISION');
    expect(hostContent).toContain('ARTIFACT_CHECKSUM_MISMATCH');
    expect(hostContent).toContain('PENDING_MIGRATIONS_REQUIRE_EXPLICIT_AUTHORIZATION');
    expect(hostContent).toContain('MIGRATIONS_APPLIED');
    expect(hostContent).toContain('SERVICE_USER="servora-med"');
    expect(hostContent).toContain('sudo -u "$SERVICE_USER"');
    expect(hostContent).toContain('BUSINESS_DATA_INVARIANT_CHANGED');
    expect(hostContent).toContain('ARTIFACT_SHA_NAME_MISMATCH');
    expect(hostContent).toContain('HOST_HELPER_SOURCE_DRIFT');
    expect(runnerContent).toContain('SOURCE_TREE_NOT_EXACT');
    expect(runnerContent).toContain('*temporary-password*');
    expect(hostContent).toContain('ARTIFACT_CHECKSUM_SIDECAR_INVALID');
    expect(hostContent).toContain('STATE_MIGRATION_STATUS');
    expect(hostContent).toContain('mv -Tf -- "$temporary" "$CURRENT_LINK"');
    expect(hostContent).not.toContain('git pull');
    expect(hostContent).not.toContain('pg_restore.*--clean');
    expect(hostContent).toContain('MIGRATIONS_APPLIED=1');
  });

  it('never exposes importers, seed, bootstrap, or database restore in deploy paths', () => {
    const runnerContent = readFileSync(runner, 'utf8');
    const hostContent = readFileSync(hostHelper, 'utf8');
    for (const content of [runnerContent, hostContent]) {
      expect(content).not.toMatch(/import-customers|import-personnel|bootstrap-admin|seed-dev|demo-dev/);
      expect(content).not.toMatch(/restore-rehearsal|restore-dr-acceptance|pg_restore\s+.*--clean/);
    }
  });

  it('reports only aggregate migration/data state from the protected database', () => {
    const content = readFileSync(migrationState, 'utf8');
    const guardContent = readFileSync(dbGuard, 'utf8');
    expect(content).toContain('schema_migrations ORDER BY version ASC');
    expect(content).toContain('migration_status=');
    expect(content).toContain('classifyMigrationState');
    // The aggregate invariant SQL is a single source of truth shared by the
    // deploy state reader and the service-UID recovery guard.
    expect(content).toContain("from './deployment-db-guard.mjs'");
    expect(content).toContain('BUSINESS_DATA_INVARIANTS_SQL');
    expect(content).toContain('validateBusinessInvariantCounts');
    expect(guardContent).toContain('COUNT(*) FROM organizations');
    expect(guardContent).toContain('COUNT(*) FROM demo_datasets');
    expect(guardContent).toContain("'organizations', 'admins', 'staff', 'customers', 'products', 'jobs', 'demo_data'");
    for (const source of [content, guardContent]) {
      expect(source).not.toMatch(/password_hash|SELECT\s+\*|DATABASE_URL.*console/);
    }
  });

  it('keeps browser smoke anonymous and checks the historical blank-page failure', () => {
    const content = readFileSync(browserSmoke, 'utf8');
    expect(content).toContain("const routes = ['/', '/login'];");
    expect(content).toContain("locator('#root')");
    expect(content).toContain('TypeError:\\s*pt is not a function');
    expect(content).toContain('newContext()');
    expect(content).not.toMatch(/password|DATABASE_URL|SSH_KEY|set-cookie/i);
  });

  it('requires a manually started production environment workflow with minimum permissions', () => {
    const content = readFileSync(workflow, 'utf8');
    expect(content).toContain('workflow_dispatch:');
    expect(content).not.toMatch(/^\s+push:/m);
    expect(content).toContain('contents: read');
    expect(content).toContain('actions: read');
    expect(content).toContain('group: production-deploy');
    expect(content).toContain('cancel-in-progress: false');
    expect(content).toContain('name: production');
    expect(content).toContain('SERVORA_PROD_HOST');
    expect(content).toContain('SERVORA_PROD_SSH_KEY');
    expect(content).toContain('SERVORA_PROD_KNOWN_HOSTS');
    expect(content).not.toContain('StrictHostKeyChecking=no');
  });

  it('binds production deployment to the exact main SHA before checkout', () => {
    const content = readFileSync(workflow, 'utf8');
    const validationIndex = content.indexOf('name: Validate deployment identity');
    const checkoutIndex = content.indexOf('uses: actions/checkout@v6');
    const checkoutVerificationIndex = content.indexOf('name: Verify checked out deployment SHA');
    const resolveIndex = content.indexOf('name: Resolve exact-main CI run for this SHA');
    const deployStepIndex = content.indexOf(
      'name: Transfer, activate, smoke, back up and observe exact main SHA',
    );
    const deployIndex = content.indexOf('bash ops/deploy-production.sh');

    // OPS-DEPLOY-002: no hand-entered SHA, attempt UUID or CI run id.
    for (const removed of ['deploy_sha:', 'attempt_id:', 'ci_run_id:', 'main_ref:', 'inputs.deploy_sha',
      'inputs.attempt_id', 'inputs.ci_run_id', '--attempt-id', 'ref: main']) {
      expect(content).not.toContain(removed);
    }
    expect(content).toMatch(/allow_migrations:[\s\S]*?required: false[\s\S]*?default: false[\s\S]*?type: boolean/);

    expect(validationIndex).toBeGreaterThan(-1);
    expect(checkoutIndex).toBeGreaterThan(validationIndex);
    expect(checkoutVerificationIndex).toBeGreaterThan(checkoutIndex);
    expect(resolveIndex).toBeGreaterThan(checkoutVerificationIndex);
    expect(deployIndex).toBeGreaterThan(resolveIndex);

    const validationBlock = content.slice(validationIndex, checkoutIndex);
    expect(validationBlock).toContain('[[ "$GITHUB_REF" == "refs/heads/main" ]]');
    expect(validationBlock).toContain('[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]');
    expect(validationBlock).toContain('echo "DEPLOY_SHA=$GITHUB_SHA" >>"$GITHUB_ENV"');
    expect(content).toContain('ref: ${{ github.sha }}');

    const checkoutVerificationBlock = content.slice(checkoutVerificationIndex, resolveIndex);
    expect(checkoutVerificationBlock).toContain('git rev-parse --verify HEAD');
    expect(checkoutVerificationBlock).toContain('[[ "$CHECKED_OUT_SHA" == "$DEPLOY_SHA" ]]');

    const resolveBlock = content.slice(resolveIndex, deployStepIndex);
    expect(resolveBlock).toContain('--workflow ci.yml --branch main --event push --commit "$DEPLOY_SHA"');
    expect(resolveBlock).toContain('EXACT_MAIN_CI_NOT_GREEN');

    const deployBlock = content.slice(deployStepIndex);
    expect(deployBlock).toContain('ALLOW_MIGRATIONS: ${{ inputs.allow_migrations }}');
    expect(deployBlock).toContain('deploy_args=(--sha "$DEPLOY_SHA" --ci-mode github --ci-run-id "$CI_RUN_ID"');
    expect(deployBlock).toContain('--artifact "$RUNNER_TEMP/servora-release/');
    expect(deployBlock).toContain('[[ "$ALLOW_MIGRATIONS" != true ]] || deploy_args+=(--allow-migrations)');
  });

  it('documents the environment approval and one-time host bootstrap boundary', () => {
    const content = readFileSync(deploymentDoc, 'utf8');
    expect(content).toContain('Production Deploy');
    expect(content).toContain('production');
    expect(content).toContain('SERVORA_PROD_SSH_KEY');
    expect(content).toContain('SERVORA_PROD_KNOWN_HOSTS');
    expect(content).toContain('required reviewers');
    expect(content).toContain('deploy-production-host');
    expect(content).toContain('No business-data import');
    expect(content).toContain('PREFIX_WITH_PENDING');
    expect(content).toContain('ARTIFACT_CHECKSUM_SIDECAR_INVALID');
    expect(content).toContain('SOURCE_TREE_NOT_EXACT');
    expect(content).toContain('systemctl enable servora-med.service');
    expect(content).toContain('does not start the process');
    expect(content).not.toContain('systemctl enable --now servora-med.service');
    expect(content).toContain('ops/systemd/servora-med-backup.service');
    expect(content).toContain('ops/systemd/servora-med-backup.timer');
    expect(content).toContain('ops/systemd/servora-med-predeploy-backup@.service');
    expect(content).toContain('ops/systemd/servora-med-postdeploy-backup.service');
    expect(content).toContain('ops/systemd/servora-med-backup-manual.service');
    expect(content).toContain('sudo systemctl daemon-reload');
    expect(content).toContain(
      'BACKUP_OBSERVATION_PATH=/var/lib/servora-med-backup/observation-v1.json',
    );
    expect(content).toContain('Public-health provider activation is a later');
    expect(content).toContain('BACKUP_PROVIDER=host-observation');
  });

  it('rejects the exact base scheduled unit that omits --trigger=scheduled', () => {
    const fixture = runHostBackupContractFixture(baseScheduledBackupUnit);
    try {
      expect(fixture.result.status).not.toBe(0);
      expect(`${fixture.result.stdout}${fixture.result.stderr}`).toContain(
        'SCHEDULED_BACKUP_HOST_CONTRACT_DRIFT',
      );
    } finally {
      fixture.cleanup();
    }
  });

  it('accepts only the reviewed trigger-provenance host backup files', () => {
    const fixture = runHostBackupContractFixture(scheduledBackupUnit);
    try {
      expect(fixture.result.status).toBe(0);
      expect(readFileSync(scheduledBackupUnit, 'utf8')).toContain('--trigger=scheduled');
      expect(readFileSync(postdeployBackupUnit, 'utf8')).toContain('--trigger=postdeploy');
      expect(readFileSync(predeployBackupLauncher, 'utf8')).toContain('--trigger=predeploy');
      expect(readFileSync(manualBackupUnit, 'utf8')).toContain('--trigger=manual');
    } finally {
      fixture.cleanup();
    }
  });

  it('rejects a stale predeploy observation after the postdeploy backup', () => {
    const fixture = runObservationAcceptanceFixture({
      schemaVersion: 2,
      latestAttemptTrigger: 'predeploy',
      latestAttemptResult: 'success',
      latestAttemptCompletedAt: '2026-09-21T17:00:05Z',
      latestVerifiedAt: '2026-09-21T17:00:05Z',
      latestVerifiedTrigger: 'predeploy',
    });
    try {
      expect(fixture.result.status).not.toBe(0);
      expect(`${fixture.result.stdout}${fixture.result.stderr}`).toContain(
        'OBSERVATION_STATE_FILE_CONTRACT_INVALID',
      );
    } finally {
      fixture.cleanup();
    }
  });

  it('accepts only current, internally consistent postdeploy success evidence', () => {
    const cases: Array<{ label: string; document: unknown; accepted: boolean }> = [
      {
        label: 'stale scheduled observation',
        document: {
          schemaVersion: 2,
          latestAttemptTrigger: 'scheduled',
          latestAttemptResult: 'success',
          latestAttemptCompletedAt: '2026-09-21T17:00:05Z',
          latestVerifiedAt: '2026-09-21T17:00:05Z',
          latestVerifiedTrigger: 'scheduled',
        },
        accepted: false,
      },
      {
        label: 'current postdeploy success',
        document: {
          schemaVersion: 2,
          latestAttemptTrigger: 'postdeploy',
          latestAttemptResult: 'success',
          latestAttemptCompletedAt: '2026-09-21T17:00:05Z',
          latestVerifiedAt: '2026-09-21T17:00:05Z',
          latestVerifiedTrigger: 'postdeploy',
        },
        accepted: true,
      },
      {
        label: 'malformed timestamp',
        document: {
          schemaVersion: 2,
          latestAttemptTrigger: 'postdeploy',
          latestAttemptResult: 'success',
          latestAttemptCompletedAt: 'not-an-instant',
          latestVerifiedAt: 'not-an-instant',
          latestVerifiedTrigger: 'postdeploy',
        },
        accepted: false,
      },
      {
        label: 'future timestamp',
        document: {
          schemaVersion: 2,
          latestAttemptTrigger: 'postdeploy',
          latestAttemptResult: 'success',
          latestAttemptCompletedAt: '2026-09-21T17:00:11Z',
          latestVerifiedAt: '2026-09-21T17:00:11Z',
          latestVerifiedTrigger: 'postdeploy',
        },
        accepted: false,
      },
      {
        label: 'verified timestamp does not correspond to completed attempt',
        document: {
          schemaVersion: 2,
          latestAttemptTrigger: 'postdeploy',
          latestAttemptResult: 'success',
          latestAttemptCompletedAt: '2026-09-21T17:00:05Z',
          latestVerifiedAt: '2026-09-21T17:00:04Z',
          latestVerifiedTrigger: 'postdeploy',
        },
        accepted: false,
      },
    ];
    for (const fixtureCase of cases) {
      const fixture = runObservationAcceptanceFixture(fixtureCase.document);
      try {
        if (fixtureCase.accepted) {
          expect(fixture.result.status, fixtureCase.label).toBe(0);
        } else {
          expect(fixture.result.status, fixtureCase.label).not.toBe(0);
        }
      } finally {
        fixture.cleanup();
      }
    }
  });

  it('executes strict checksum sidecar validation for valid and malicious fixtures', () => {
    const root = temporaryDirectory('checksum');
    const artifact = join(root, `servora-med-${TEST_SHA}.tar.gz`);
    const artifactContent = 'isolated-artifact-fixture';
    const digest = sha256(artifactContent);
    writeFileSync(artifact, artifactContent);
    try {
      writeFileSync(`${artifact}.sha256`, `${digest}  ${artifact.split('/').at(-1)}\n`);
      const hostValid = runChecksumCheck(hostHelper, artifact, digest);
      const runnerValid = runRunnerSidecarCheck(artifact);
      expect(hostValid.status).toBe(0);
      expect(runnerValid.status).toBe(0);

      const invalidSidecars = [
        `${digest}  /dev/zero\n`,
        `${digest}  /etc/passwd\n`,
        `${digest}  ../other-file\n`,
        `${digest}  subdir/artifact\n`,
        `${digest}  wrong-artifact.tar.gz\n`,
        `${digest}  ${artifact.split('/').at(-1)}\n${digest}  ${artifact.split('/').at(-1)}\n`,
        `abc  ${artifact.split('/').at(-1)}\n`,
        `${digest.toUpperCase()}  ${artifact.split('/').at(-1)}\n`,
        `${digest.slice(0, 63)}  ${artifact.split('/').at(-1)}\n`,
        `${digest}  ${artifact.split('/').at(-1)} extra\n`,
        `${digest}\t${artifact.split('/').at(-1)}\n`,
      ];
      for (const sidecar of invalidSidecars) {
        writeFileSync(`${artifact}.sha256`, sidecar);
        const hostResult = runChecksumCheck(hostHelper, artifact, digest);
        const runnerResult = runRunnerSidecarCheck(artifact);
        expect(hostResult.status).not.toBe(0);
        expect(`${hostResult.stdout}${hostResult.stderr}`).toContain('ARTIFACT_CHECKSUM_SIDECAR_INVALID');
        expect(runnerResult.status).not.toBe(0);
        expect(`${runnerResult.stdout}${runnerResult.stderr}`).toContain('ARTIFACT_CHECKSUM_SIDECAR_INVALID');
      }
      writeFileSync(`${artifact}.sha256`, Buffer.from(`${digest}  ${artifact.split('/').at(-1)}\0\n`));
      const binaryHostResult = runChecksumCheck(hostHelper, artifact, digest);
      const binaryRunnerResult = runRunnerSidecarCheck(artifact);
      expect(binaryHostResult.status).not.toBe(0);
      expect(binaryRunnerResult.status).not.toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('classifies migration history by ordered prefix rather than set membership', () => {
    const catalog = ['001_alpha', '002_beta', '003_gamma'];
    expect(classifyMigrationState(catalog, catalog).status).toBe('EXACT');
    expect(classifyMigrationState(catalog, ['001_alpha', '002_beta']).status).toBe('PREFIX_WITH_PENDING');
    expect(classifyMigrationState(catalog, ['001_alpha', '003_gamma']).status).toBe('DIVERGENT');
    expect(classifyMigrationState(catalog, ['001_alpha', '002_beta', '004_delta']).status).toBe('DIVERGENT');
    expect(classifyMigrationState(['001_alpha', '002_beta'], ['001_alpha', '002_beta', '003_gamma']).status).toBe('DATABASE_AHEAD');
    expect(classifyMigrationState(catalog, ['001_alpha', '002_beta', '002_beta']).status).toBe('DUPLICATE_HISTORY');
    expect(classifyMigrationState(catalog, ['001_alpha', '002_beta', '002_other']).status).toBe('DUPLICATE_HISTORY');
    expect(classifyMigrationState(catalog, ['001_alpha', '003_gamma', '002_beta']).status).toBe('DIVERGENT');
    expect(classifyMigrationState(catalog, []).pendingVersions).toEqual(catalog);
  });

  it('does not emit untrusted migration identifiers verbatim', () => {
    const output = formatMigrationVersions(['001_safe', 'secret-password\nINJECTED=1', '/etc/passwd']);
    expect(output).toBe('001_safe,INVALID,INVALID');
    expect(output).not.toContain('secret-password');
    expect(output).not.toContain('INJECTED');
    expect(formatMigrationVersions(['secret-password'])).toBe('INVALID');
  });

  it('executes the manual source-purity gate without rejecting safe root notes', () => {
    const fixture = createGitFixture();
    try {
      const wrongSha = spawnSync('bash', [fixture.path, '--sha', 'a'.repeat(40)], {
        encoding: 'utf8',
        env: fixture.env,
      });
      expect(wrongSha.status).not.toBe(0);
      expect(`${wrongSha.stdout}${wrongSha.stderr}`).toContain('LOCAL_HEAD_MISMATCH');

      for (const sourcePath of ['server/src/example.ts', 'web/src/example.tsx', 'web/vite.config.ts']) {
        mkdirSync(join(fixture.root, sourcePath.split('/').slice(0, -1).join('/')), { recursive: true });
        writeFileSync(join(fixture.root, sourcePath), 'fixture');
        const blocked = spawnSync('bash', [fixture.path, '--sha', fixture.sha], {
          encoding: 'utf8',
          env: fixture.env,
        });
        expect(blocked.status).not.toBe(0);
        expect(`${blocked.stdout}${blocked.stderr}`).toContain('SOURCE_TREE_NOT_EXACT');
        rmSync(join(fixture.root, sourcePath), { force: true });
      }

      mkdirSync(join(fixture.root, '.codebase-memory'), { recursive: true });
      writeFileSync(join(fixture.root, '.codebase-memory', 'graph.db.zst'), 'generated graph');
      writeFileSync(join(fixture.root, 'example-local-note.txt'), 'preserve me');
      const safeNote = spawnSync('bash', [fixture.path, '--sha', fixture.sha], {
        encoding: 'utf8',
        env: fixture.env,
      });
      expect(safeNote.status).not.toBe(0);
      expect(`${safeNote.stdout}${safeNote.stderr}`).toContain('EXACT_MAIN_CI_NOT_GREEN');
      expect(`${safeNote.stdout}${safeNote.stderr}`).not.toContain('SOURCE_TREE_NOT_EXACT');
      expect(existsSync(join(fixture.root, 'example-local-note.txt'))).toBe(true);
      expect(existsSync(join(fixture.root, '.codebase-memory', 'graph.db.zst'))).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });

  it('executes CI provenance classification for stale and failed job fixtures', () => {
    const stale = runCiContractFixture('success', 'success', '');
    expect(stale.status).not.toBe(0);
    expect(`${stale.stdout}${stale.stderr}`).toContain('EXACT_MAIN_CI_NOT_GREEN');

    const successful = runCiContractFixture('success', 'success');
    expect(successful.status).toBe(0);
    expect(successful.stdout).toContain('GITHUB_CI_STATUS=PASS');

    const serverFailed = runCiContractFixture('failure', 'success');
    expect(serverFailed.status).not.toBe(0);
    expect(`${serverFailed.stdout}${serverFailed.stderr}`).toContain('GITHUB_CI_PROOF_INVALID');

    const webFailed = runCiContractFixture('success', 'failure');
    expect(webFailed.status).not.toBe(0);
    expect(`${webFailed.stdout}${webFailed.stderr}`).toContain('GITHUB_CI_PROOF_INVALID');
  });

  it('excludes explicit secret artifact names while retaining legitimate source names', () => {
    const root = temporaryDirectory('packaging');
    const artifact = join(root, 'fixture.tar.gz');
    mkdirSync(join(root, 'ops'), { recursive: true });
    mkdirSync(join(root, 'server', 'dist'), { recursive: true });
    mkdirSync(join(root, 'server', 'dist', 'modules', 'crm'), { recursive: true });
    mkdirSync(join(root, 'server', 'src'), { recursive: true });
    mkdirSync(join(root, 'server', 'node_modules'), { recursive: true });
    mkdirSync(join(root, 'web', 'dist'), { recursive: true });
    writeFileSync(join(root, 'server', 'package.json'), '{}');
    writeFileSync(join(root, 'server', 'package-lock.json'), '{}');
    copyRunnerFiles(root);
    chmodSync(join(root, 'ops', 'deploy-production.sh'), 0o755);
    writeFileSync(join(root, 'server', 'dist', 'index.js'), 'fixture');
    writeFileSync(
      join(root, 'server', 'dist', 'modules', 'crm', 'customer-onboarding-import.d.ts.map'),
      '{}',
    );
    writeFileSync(join(root, 'server', 'src', 'credentials.ts'), 'export const safe = true;');
    writeFileSync(join(root, 'web', 'dist', 'index.html'), '<div id="root"></div>');
    const secretNames = [
      'servora-med-shared-temporary-password',
      'temporary-password.txt',
      'servora-med-personnel-onboarding-credentials.json',
      'personnel-onboarding-credentials.json',
      'servora-med-personnel-onboarding-manifest.json',
      'personnel-onboarding-manifest.json',
      'servora-med-customer-onboarding-manifest-production.json',
      'customer-onboarding.json',
      'customer-onboarding.yaml',
      'production-mapping.json',
      'fixture-production-mapping.yml',
      'fixture-credential.json',
      'credentials.csv',
    ];
    for (const name of secretNames) writeFileSync(join(root, 'ops', name), 'secret fixture');
    writeFileSync(join(root, 'ops', 'credentials.ts'), 'export const safe = true;');
    try {
      const result = runSourced(
        join(root, 'ops', 'deploy-production.sh'),
        'package_artifact "$2"; ARTIFACT="$2"; verify_archive_entries',
        [artifact],
      );
      expect(result.status).toBe(0);
      const inventory = execFileSync('tar', ['-tzf', artifact], { encoding: 'utf8' });
      for (const name of secretNames) expect(inventory).not.toContain(name);
      expect(inventory).toContain('ops/credentials.ts');

      const legitimateHostArchive = join(root, 'legitimate-host.tar.gz');
      execFileSync('tar', [
        '-czf',
        legitimateHostArchive,
        '-C',
        root,
        'server/dist/modules/crm/customer-onboarding-import.d.ts.map',
        'server/src/credentials.ts',
      ]);
      const legitimateHostResult = runSourced(
        hostHelper,
        'ARTIFACT="$2"; verify_archive_entries',
        [legitimateHostArchive],
      );
      expect(legitimateHostResult.status).toBe(0);

      for (const name of secretNames) {
        const malicious = join(root, `malicious-${name.replace(/[^A-Za-z0-9_.-]/g, '_')}.tar.gz`);
        execFileSync('tar', ['-czf', malicious, '-C', root, `ops/${name}`]);
        const rejected = runSourced(hostHelper, 'ARTIFACT="$2"; verify_archive_entries', [malicious]);
        expect(rejected.status).not.toBe(0);
        expect(`${rejected.stdout}${rejected.stderr}`).toContain('ARTIFACT_FORBIDDEN_CONTENT');
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  describe('deploy artifact portability — macOS xattr suppression', () => {
    it('selects portable-archive suppression flags on Darwin and none on Linux', () => {
      const darwin = runSourced(runner, 'uname() { echo Darwin; }; get_tar_portability_args');
      expect(darwin.status).toBe(0);
      expect(darwin.stdout).toContain('--no-xattrs');
      expect(darwin.stdout).toContain('--no-acls');
      expect(darwin.stdout).toContain('--no-fflags');
      expect(darwin.stdout).toContain('--no-mac-metadata');
      const linux = runSourced(runner, 'uname() { echo Linux; }; get_tar_portability_args');
      expect(linux.status).toBe(0);
      expect(linux.stdout.trim()).toBe('');
    });

    it('keeps canonical packaging command strict and portable', () => {
      const content = readFileSync(runner, 'utf8');
      expect(content).toContain('COPYFILE_DISABLE=1');
      expect(content).toContain('--no-xattrs');
      expect(content).toContain('--no-acls');
      expect(content).toContain('--no-fflags');
      expect(content).toContain('--no-mac-metadata');
      expect(content).toContain('get_tar_portability_args');
      expect(content).toContain('tar_extra_args');
      // Must not mutate source xattrs as fix
      expect(content).not.toMatch(/xattr\s+-c/);
      // Must not post-filter archive bytes
      expect(content).not.toContain('ARCHIVE_BYTE_STREAM_POST_FILTER');
      expect(content).not.toContain('eval ');
    });

    it('creates macOS artifact without LIBARCHIVE/SCHILY xattr and AppleDouble even from xattr-bearing source', () => {
      const staging = temporaryDirectory('portability-real');
      const artifact = join(staging, 'fixture.tar.gz');
      const srcDir = join(staging, 'src');
      mkdirSync(join(srcDir, 'ops'), { recursive: true });
      mkdirSync(join(srcDir, 'server', 'dist'), { recursive: true });
      mkdirSync(join(srcDir, 'server', 'node_modules'), { recursive: true });
      mkdirSync(join(srcDir, 'web', 'dist'), { recursive: true });
      writeFileSync(join(srcDir, 'server', 'package.json'), '{}');
      writeFileSync(join(srcDir, 'server', 'package-lock.json'), '{}');
      writeFileSync(join(srcDir, 'server', 'dist', 'index.js'), 'fixture');
      writeFileSync(join(srcDir, 'web', 'dist', 'index.html'), '<div id="root"></div>');
      copyRunnerFiles(srcDir);
      // Mark a file with provenance xattr to prove suppression at archive creation time
      const provenanceFile = join(srcDir, 'server', 'dist', 'index.js');
      const xattrResult = spawnSync('xattr', ['-w', 'com.apple.provenance', 'test-provenance', provenanceFile]);
      // If xattr unsupported in this env, skip provenance-specific check but still verify absence in archive
      const sourceHasXattr = spawnSync('xattr', ['-p', 'com.apple.provenance', provenanceFile]).status === 0;
      try {
        const result = runSourced(join(srcDir, 'ops', 'deploy-production.sh'), 'package_artifact "$2"', [artifact]);
        expect(result.status).toBe(0);
        const list = execFileSync('tar', ['-tzf', artifact], { encoding: 'utf8' });
        expect(list).toContain('server/dist/index.js');
        // No AppleDouble
        expect(list).not.toMatch(/(^|\/)\._/);
        // No absolute or traversal
        expect(list).not.toMatch(/^\//);
        expect(list).not.toContain('../');
        // Verify PAX headers contain no xattr/provenance/ACL/mac-metadata
        const verbose = execFileSync('tar', ['-tvzf', artifact], { encoding: 'utf8' });
        expect(verbose).not.toContain('LIBARCHIVE.xattr');
        expect(verbose).not.toContain('SCHILY.xattr');
        expect(verbose).not.toContain('com.apple');
        // Byte-level scan for PAX xattr records (also covers SCHILY)
        const rawList = execFileSync('tar', ['--list', '--verbose', '-f', artifact], { encoding: 'utf8' });
        // Use hex/raw inspection: look for any xattr string in raw tar tv output + pax headers via tar --list -v -O not needed; check via tar tv + od
        // Also verify via tar's pax header dump: bsdtar stores xattrs as pax headers containing 'xattr'
        const paxDump = (() => {
          try {
            return execFileSync('bash', ['-c', `tar -tzvf "${artifact}" 2>&1 | cat; echo "---"; tar --list --format=pax -f "${artifact}" 2>&1 | head -n 200`], { encoding: 'utf8' });
          } catch { return verbose; }
        })();
        expect(paxDump).not.toContain('com.apple.provenance');
        if (sourceHasXattr) {
          // Ensure suppression was effective even though source had xattr
          expect(paxDump).not.toContain('provenance');
        }
      } finally {
        rmSync(staging, { recursive: true, force: true });
      }
    });

    it('verifies that a built artifact carries exactly the canonical source migrations', () => {
      const cases: Array<{ name: string; arrange: (root: string) => void; code: string | null }> = [
        { name: 'matching inventory', arrange: () => {}, code: null },
        {
          name: 'legacy placeholder in dist',
          arrange: (root) => writeFileSync(join(root, 'server', 'dist', 'db', 'migrations', '.gitkeep'), '\n'),
          code: 'ARTIFACT_MIGRATION_INVENTORY_INVALID',
        },
        {
          name: 'stale migration in dist',
          arrange: (root) => writeFileSync(join(root, 'server', 'dist', 'db', 'migrations', '000_removed.sql'), 'SELECT 0;'),
          code: 'ARTIFACT_MIGRATION_INVENTORY_MISMATCH',
        },
        {
          name: 'missing migration in dist',
          arrange: (root) => rmSync(join(root, 'server', 'dist', 'db', 'migrations', '002_next.sql')),
          code: 'ARTIFACT_MIGRATION_INVENTORY_MISMATCH',
        },
        {
          name: 'placeholder in source',
          arrange: (root) => writeFileSync(join(root, 'server', 'src', 'db', 'migrations', '.gitkeep'), '\n'),
          code: 'ARTIFACT_MIGRATION_INVENTORY_MISMATCH',
        },
      ];
      for (const testCase of cases) {
        const root = temporaryDirectory('migration-inventory');
        const artifact = join(root, 'fixture.tar.gz');
        for (const dir of ['ops', 'server/dist/db/migrations', 'server/src/db/migrations', 'server/node_modules', 'web/dist']) {
          mkdirSync(join(root, dir), { recursive: true });
        }
        writeFileSync(join(root, 'server', 'package.json'), '{}');
        writeFileSync(join(root, 'server', 'package-lock.json'), '{}');
        writeFileSync(join(root, 'web', 'dist', 'index.html'), '<div id="root"></div>');
        for (const name of ['001_initial.sql', '002_next.sql']) {
          writeFileSync(join(root, 'server', 'src', 'db', 'migrations', name), 'SELECT 1;');
          writeFileSync(join(root, 'server', 'dist', 'db', 'migrations', name), 'SELECT 1;');
        }
        copyRunnerFiles(root);
        testCase.arrange(root);
        try {
          const result = runSourced(join(root, 'ops', 'deploy-production.sh'),
            'package_artifact "$2"; ARTIFACT="$2"; verify_artifact_migration_inventory', [artifact]);
          const output = `${result.stdout}${result.stderr}`;
          if (testCase.code === null) {
            expect(result.status, `${testCase.name}: ${output}`).toBe(0);
          } else {
            expect(result.status, testCase.name).not.toBe(0);
            expect(output, testCase.name).toContain(testCase.code);
          }
        } finally {
          rmSync(root, { recursive: true, force: true });
        }
      }
    });

    it('existing artifact excludes and payload paths remain preserved after portability change', () => {
      const root = temporaryDirectory('portability-excludes');
      const artifact = join(root, 'fixture.tar.gz');
      mkdirSync(join(root, 'ops'), { recursive: true });
      mkdirSync(join(root, 'server', 'dist'), { recursive: true });
      mkdirSync(join(root, 'server', 'node_modules'), { recursive: true });
      mkdirSync(join(root, 'web', 'dist'), { recursive: true });
      writeFileSync(join(root, 'server', 'package.json'), '{}');
      writeFileSync(join(root, 'server', 'package-lock.json'), '{}');
      copyRunnerFiles(root);
      writeFileSync(join(root, 'server', 'dist', 'index.js'), 'fixture');
      writeFileSync(join(root, 'web', 'dist', 'index.html'), '<div id="root"></div>');
      writeFileSync(join(root, 'ops', 'credentials.ts'), 'export const safe = true;');
      try {
        const result = runSourced(join(root, 'ops', 'deploy-production.sh'), 'package_artifact "$2"', [artifact]);
        expect(result.status).toBe(0);
        const inventory = execFileSync('tar', ['-tzf', artifact], { encoding: 'utf8' });
        expect(inventory).toContain('server/dist/index.js');
        expect(inventory).toContain('web/dist/index.html');
        expect(inventory).toContain('ops/credentials.ts');
        expect(inventory).toContain('server/package.json');
        // Excludes still enforced
        expect(inventory).not.toContain('host.md');
        expect(inventory).not.toContain('.git');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });

  it('executes immutable collision identity checks without overwriting a release', () => {
    const matching = runImmutableCollisionHarness(true);
    try {
      expect(matching.result.status).toBe(0);
      expect(`${matching.result.stdout}${matching.result.stderr}`).toContain('RELEASE_STAGE=EXISTING_BYTE_IDENTICAL');
    } finally {
      matching.cleanup();
    }

    const collision = runImmutableCollisionHarness(false);
    try {
      expect(collision.result.status).not.toBe(0);
      expect(`${collision.result.stdout}${collision.result.stderr}`).toContain('IMMUTABLE_RELEASE_COLLISION');
      expect(existsSync(join(collision.release, 'payload.txt'))).toBe(true);
    } finally {
      collision.cleanup();
    }
  });

  it('proves backup and checksum failures stop before migration or activation', () => {
    const backupFailure = runDeployPhaseHarness('backup-failure');
    try {
      expect(backupFailure.result.status).not.toBe(0);
      expect(backupFailure.events).toEqual(['require', 'validate_sha', 'systemctl:enable servora-med.service', 'preflight', 'archive', 'checksum', 'stage', 'backup']);
      expect(`${backupFailure.result.stdout}${backupFailure.result.stderr}`).toContain('PREDEPLOY_BACKUP_FAILED');
      expect(backupFailure.events).not.toContain('migrate');
      expect(backupFailure.events.some((event) => event.startsWith('switch:'))).toBe(false);
    } finally {
      backupFailure.cleanup();
    }

    const checksumFailure = runDeployPhaseHarness('checksum-failure');
    try {
      expect(checksumFailure.result.status).not.toBe(0);
      expect(checksumFailure.events).toEqual(['require', 'validate_sha', 'systemctl:enable servora-med.service', 'preflight', 'archive', 'checksum']);
      expect(`${checksumFailure.result.stdout}${checksumFailure.result.stderr}`).toContain('ARTIFACT_CHECKSUM_MISMATCH');
      expect(checksumFailure.events).not.toContain('backup');
      expect(checksumFailure.events).not.toContain('migrate');
    } finally {
      checksumFailure.cleanup();
    }
  });

  it('executes migration authorization and blocks divergence/ahead histories', () => {
    const pendingDefault = runDeployPhaseHarness('pending-default');
    try {
      expect(pendingDefault.result.status).not.toBe(0);
      expect(`${pendingDefault.result.stdout}${pendingDefault.result.stderr}`).toContain('PENDING_MIGRATIONS_REQUIRE_EXPLICIT_AUTHORIZATION');
      expect(pendingDefault.events).not.toContain('migrate');
      expect(pendingDefault.events.some((event) => event.startsWith('systemctl:stop'))).toBe(false);
    } finally {
      pendingDefault.cleanup();
    }

    const pendingAllowed = runDeployPhaseHarness('pending-allow');
    try {
      expect(pendingAllowed.result.status).toBe(0);
      expect(pendingAllowed.events).toContain('migrate');
      expect(pendingAllowed.events).toContain('systemctl:stop servora-med.service');
      const transitionIndex = pendingAllowed.events.indexOf(`release_transition:${TEST_SHA}`);
      const switchIndex = pendingAllowed.events.findIndex((event) => event.startsWith('switch:'));
      const healthIndex = pendingAllowed.events.indexOf('health');
      const identityIndex = pendingAllowed.events.findIndex((event) => event.startsWith('release_identity:'));
      expect(transitionIndex).toBeGreaterThan(-1);
      expect(switchIndex).toBeGreaterThan(transitionIndex);
      expect(identityIndex).toBeGreaterThan(healthIndex);
    } finally {
      pendingAllowed.cleanup();
    }

    for (const mode of ['divergent-allow', 'ahead-allow'] as const) {
      const blocked = runDeployPhaseHarness(mode);
      try {
        expect(blocked.result.status).not.toBe(0);
        expect(`${blocked.result.stdout}${blocked.result.stderr}`).toContain('MIGRATION_HISTORY_DIVERGED');
        expect(blocked.events).not.toContain('migrate');
        expect(blocked.events.some((event) => event.startsWith('systemctl:stop'))).toBe(false);
      } finally {
        blocked.cleanup();
      }
    }
  });

  it('executes zero-migration rollback and refuses automatic rollback after migration', () => {
    // Capable old target: real release dir carrying the exact marker, so the
    // rollback must prove exact API identity against the OLD SHA.
    const capableOldRoot = realpathSync(temporaryDirectory('capable-old-release'));
    const capableOldReleases = join(capableOldRoot, 'releases');
    const capableOldRelease = join(capableOldReleases, OLD_RELEASE_SHA);
    mkdirSync(join(capableOldRelease, 'ops', 'release-capabilities'), { recursive: true });
    writeFileSync(
      join(capableOldRelease, 'ops', 'release-capabilities', 'release-identity-v1'),
      'RELEASE_IDENTITY_V1\n',
    );
    const zeroRollback = runDeployPhaseHarness('zero-rollback', {
      HARNESS_OLD_RELEASE: capableOldRelease,
      SERVORA_DEPLOY_TEST_MODE: '1',
      SERVORA_TEST_RELEASE_ROOT: capableOldReleases,
    });
    try {
      expect(zeroRollback.result.status).toBe(0);
      expect(zeroRollback.events.some((event) => event === `switch:${capableOldRelease}`)).toBe(true);
      expect(zeroRollback.events).toContain('systemctl:restart servora-med.service');
      expect(zeroRollback.events.filter((event) => event.startsWith('switch:')).length).toBe(2);
      // Rollback restores the previous release identity before restarting.
      expect(zeroRollback.events.some((event) => event.startsWith('release_transition:'))).toBe(true);
      // Rollback identity verification must target the OLD release SHA,
      // never the failed candidate SHA. (The deploy-path verification
      // against the candidate SHA is asserted separately by the
      // release-identity failure harness with a stateful health stub.)
      const oldSwitchIndex = zeroRollback.events.findIndex(
        (event) => event === `switch:${capableOldRelease}`,
      );
      const oldVerifyIndex = zeroRollback.events.findIndex(
        (event) => event === `release_identity:${OLD_RELEASE_SHA}`,
      );
      expect(oldSwitchIndex).toBeGreaterThan(-1);
      expect(oldVerifyIndex).toBeGreaterThan(oldSwitchIndex);
    } finally {
      zeroRollback.cleanup();
      rmSync(capableOldRoot, { recursive: true, force: true });
    }

    const migrated = runDeployPhaseHarness('migrated-no-rollback');
    try {
      expect(migrated.result.status).not.toBe(0);
      expect(`${migrated.result.stdout}${migrated.result.stderr}`).toContain('ACTIVATION_SERVICE_START_FAILED_MANUAL_ROLLBACK_REQUIRED');
      expect(migrated.events.some((event) => event === 'switch:/opt/servora-med/releases/old')).toBe(false);
      expect(migrated.events).not.toContain('systemctl:restart servora-med.service');
    } finally {
      migrated.cleanup();
    }
  });

  it('classifies a live deployment with failed postdeploy backup without rollback', () => {
    const result = runPostdeployBackupFailureHarness();
    try {
      expect(result.result.status).toBe(2);
      expect(`${result.result.stdout}${result.result.stderr}`).toContain('LIVE_BUT_POSTDEPLOY_BACKUP_FAILED');
      expect(result.events).toContain('health');
      // The post-deploy safety backup runs through its own unit, so a deploy can
      // never record a `scheduled` run and hide a broken daily timer
      // (DECISIONS.md -> OPS-004 item 7).
      expect(result.events).toContain('systemctl:start servora-med-postdeploy-backup.service');
      expect(result.events).not.toContain('systemctl:start servora-med-backup.service');
      expect(result.events.some((event) => event.startsWith('switch:'))).toBe(false);
      expect(result.events).not.toContain('systemctl:restart servora-med.service');
    } finally {
      result.cleanup();
    }
  });
});

describe('HEALTH_SCHEMA_VERSION transition — derive and atomic ENV handling', () => {
  it('derives valid target 041_user_lifecycle_reconciliation', () => {
    const result = runSourced(hostHelper, 'STATE_CATALOG_HEAD="041_user_lifecycle_reconciliation"; derive_health_schema_target');
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('041_user_lifecycle_reconciliation');
  });

  it('derives 037_staff_offboarding_audit and rejects invalid patterns', () => {
    const valid = runSourced(hostHelper, 'STATE_CATALOG_HEAD="037_staff_offboarding_audit"; derive_health_schema_target');
    expect(valid.status).toBe(0);
    expect(valid.stdout.trim()).toBe('037_staff_offboarding_audit');
    const empty = runSourced(hostHelper, 'set +e; STATE_CATALOG_HEAD=""; derive_health_schema_target; echo EXIT:$?');
    expect(empty.stdout).toContain('EXIT:1');
    const badFormat = runSourced(hostHelper, 'set +e; STATE_CATALOG_HEAD="not-a-version"; derive_health_schema_target; echo EXIT:$?');
    expect(badFormat.stdout).toContain('EXIT:1');
    const uppercase = runSourced(hostHelper, 'set +e; STATE_CATALOG_HEAD="041_InvalidUpper"; derive_health_schema_target; echo EXIT:$?');
    expect(uppercase.stdout).toContain('EXIT:1');
  });

  it('transitions 037→041 atomically, mode 640, single entry, preserves other keys, secret-safe', () => {
    const root = temporaryDirectory('health-atomic');
    const envFile = createEnvFile(root, 'DATABASE_URL=postgresql://user:s3cr3t@localhost/servora_med\nHEALTH_SCHEMA_VERSION=037_staff_offboarding_audit\nOTHER=keep\n');
    try {
      const body = `
STATE_CATALOG_HEAD="041_user_lifecycle_reconciliation"
MIGRATIONS_APPLIED=1
chown() { return 0; }
stat() {
  case "$*" in
    *servora-med.env*) printf 'root:servora-med:640\\n'; return 0 ;;
    *) command stat "$@" ;;
  esac
}
transition_health_schema_version
`;
      const result = runPatchedHost(body, { APP_ENV_FILE: envFile });
      expect(result.status).toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('HEALTH_SCHEMA_VERSION_TRANSITION old=037_staff_offboarding_audit new=041_user_lifecycle_reconciliation');
      // Secret must not be logged
      expect(`${result.stdout}${result.stderr}`).not.toContain('s3cr3t');
      expect(`${result.stdout}${result.stderr}`).not.toContain('postgresql://');
      const after = readFileSync(envFile, 'utf8');
      expect(after).toContain('HEALTH_SCHEMA_VERSION=041_user_lifecycle_reconciliation');
      expect(after).toContain('DATABASE_URL=postgresql://user:s3cr3t@localhost/servora_med');
      expect(after).toContain('OTHER=keep');
      expect((after.match(/^HEALTH_SCHEMA_VERSION=/gm) || []).length).toBe(1);
      // Verify atomic: only one HEALTH line, no duplicate
      // Verify no duplicate remains (grep count)
      const count = (after.match(/^HEALTH_SCHEMA_VERSION=/gm) || []).length;
      expect(count).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('skips mutation when already current (idempotent, no duplicate)', () => {
    const root = temporaryDirectory('health-already');
    const envFile = createEnvFile(root, 'HEALTH_SCHEMA_VERSION=041_user_lifecycle_reconciliation\nOTHER=keep\n');
    const before = readFileSync(envFile, 'utf8');
    const beforeStat = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
    try {
      const body = `
STATE_CATALOG_HEAD="041_user_lifecycle_reconciliation"
MIGRATIONS_APPLIED=1
chown() { echo unexpected_chown; return 0; }
chmod() { echo unexpected_chmod; return 0; }
stat() {
  case "$*" in
    *servora-med.env*) printf 'root:servora-med:640\\n'; return 0 ;;
    *) command stat "$@" ;;
  esac
}
transition_health_schema_version
`;
      const result = runPatchedHost(body, { APP_ENV_FILE: envFile });
      expect(result.status).toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('reason=already_current');
      const after = readFileSync(envFile, 'utf8');
      expect(after).toBe(before);
      expect(`${result.stdout}${result.stderr}`).not.toContain('unexpected_chown');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('zero-migration preserves env untouched (no mutation)', () => {
    const harness = runHealthTransitionHarness(
      'HEALTH_SCHEMA_VERSION=037_staff_offboarding_audit\nOTHER=keep\n',
      '041_user_lifecycle_reconciliation',
      0,
    );
    try {
      expect(harness.result.status).toBe(0);
      expect(`${harness.result.stdout}${harness.result.stderr}`).toContain('reason=zero_migrations');
      expect(harness.envAfter).toContain('037_staff_offboarding_audit');
      expect(harness.envAfter).not.toContain('041_user_lifecycle_reconciliation');
      expect((harness.envAfter.match(/^HEALTH_SCHEMA_VERSION=/gm) || []).length).toBe(1);
    } finally {
      harness.cleanup();
    }
  });

  it('consolidates duplicate HEALTH_SCHEMA_VERSION entries to single canonical', () => {
    const root = temporaryDirectory('health-dedup');
    const envFile = createEnvFile(
      root,
      'HEALTH_SCHEMA_VERSION=037_staff_offboarding_audit\nHEALTH_SCHEMA_VERSION=037_staff_offboarding_audit\nOTHER=keep\n',
    );
    try {
      const body = `
STATE_CATALOG_HEAD="041_user_lifecycle_reconciliation"
MIGRATIONS_APPLIED=1
chown() { return 0; }
stat() {
  case "$*" in
    *servora-med.env*) printf 'root:servora-med:640\\n'; return 0 ;;
    *) command stat "$@" ;;
  esac
}
transition_health_schema_version
`;
      const result = runPatchedHost(body, { APP_ENV_FILE: envFile });
      expect(result.status).toBe(0);
      const after = readFileSync(envFile, 'utf8');
      expect((after.match(/^HEALTH_SCHEMA_VERSION=/gm) || []).length).toBe(1);
      expect(after).toContain('HEALTH_SCHEMA_VERSION=041_user_lifecycle_reconciliation');
      expect(after).toContain('OTHER=keep');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('fails when STATE_CATALOG_HEAD invalid and preserves env', () => {
    const root = temporaryDirectory('health-invalid');
    const envFile = createEnvFile(root, 'HEALTH_SCHEMA_VERSION=037_staff_offboarding_audit\n');
    const before = readFileSync(envFile, 'utf8');
    try {
      const body = `
set +e
STATE_CATALOG_HEAD=""
MIGRATIONS_APPLIED=1
chown() { return 0; }
stat() { printf 'root:servora-med:640\\n'; return 0; }
transition_health_schema_version
echo EXIT:$?
`;
      const result = runPatchedHost(body, { APP_ENV_FILE: envFile });
      expect(result.stdout).toContain('EXIT:1');
      expect(`${result.stdout}${result.stderr}`).toContain('HEALTH_SCHEMA_VERSION_TRANSITION_FAILED');
      expect(readFileSync(envFile, 'utf8')).toBe(before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps transition helper syntactically valid and secret-safe', () => {
    const hostContent = readFileSync(hostHelper, 'utf8');
    expect(hostContent).toContain('derive_health_schema_target');
    expect(hostContent).toContain('transition_health_schema_version');
    expect(hostContent).toContain('HEALTH_SCHEMA_VERSION_TRANSITION');
    expect(hostContent).toContain('already_current');
    expect(hostContent).toContain('zero_migrations');
    // Secret-safe: log only old/new identifiers, not DATABASE_URL
    expect(hostContent).not.toMatch(/echo.*DATABASE_URL/);
  });
});

const WRONG_RELEASE_SHA = 'cccccccccccccccccccccccccccccccccccccccc';

function runReleaseIdentityFailureHarness(opts: {
  mode:
    | 'schema-failure-zero'
    | 'schema-restore-failure'
    | 'identity-mismatch-zero'
    | 'identity-mismatch-migrated'
    | 'legacy-start-failure'
    | 'capable-missing-sha'
    | 'capable-wrong-sha'
    | 'legacy-health-failure'
    | 'marker-symlink'
    | 'marker-wrong-content';
}) {
  const root = realpathSync(temporaryDirectory(`release-identity-${opts.mode}`));
  const releases = join(root, 'releases');
  const oldRelease = join(releases, OLD_RELEASE_SHA);
  mkdirSync(oldRelease, { recursive: true });
  const currentLink = join(root, 'current');
  symlinkSync(oldRelease, currentLink);
  const eventLog = join(root, 'events.log');
  const envFile = createEnvFile(root, `OTHER=keep\nSERVORA_RELEASE_SHA=${OLD_RELEASE_SHA}\n`);
  const migrated = opts.mode === 'identity-mismatch-migrated';
  const schemaRc =
    opts.mode === 'schema-failure-zero' || opts.mode === 'schema-restore-failure' ? 1 : 0;
  const failRestoreTarget = opts.mode === 'schema-restore-failure' ? OLD_RELEASE_SHA : '';
  const failCandidateStart =
    opts.mode === 'legacy-start-failure' ||
    opts.mode === 'capable-missing-sha' ||
    opts.mode === 'capable-wrong-sha' ||
    opts.mode === 'legacy-health-failure' ||
    opts.mode === 'marker-symlink' ||
    opts.mode === 'marker-wrong-content'
      ? 1
      : 0;
  // Capability fixture: 6325e44-class legacy targets carry no marker;
  // capable targets carry the exact versioned marker file.
  const markerMode: 'absent' | 'ok' | 'symlink' | 'wrong' =
    opts.mode === 'identity-mismatch-zero' ||
    opts.mode === 'identity-mismatch-migrated' ||
    opts.mode === 'capable-missing-sha' ||
    opts.mode === 'capable-wrong-sha'
      ? 'ok'
      : opts.mode === 'marker-symlink'
        ? 'symlink'
        : opts.mode === 'marker-wrong-content'
          ? 'wrong'
          : 'absent';
  const markerDir = join(oldRelease, 'ops', 'release-capabilities');
  const markerPath = join(markerDir, 'release-identity-v1');
  if (markerMode !== 'absent') {
    mkdirSync(markerDir, { recursive: true });
    if (markerMode === 'ok') {
      writeFileSync(markerPath, 'RELEASE_IDENTITY_V1\n');
    } else if (markerMode === 'wrong') {
      writeFileSync(markerPath, 'RELEASE_IDENTITY_V0\n');
    } else {
      const target = join(root, 'marker-target.txt');
      writeFileSync(target, 'RELEASE_IDENTITY_V1\n');
      symlinkSync(target, markerPath);
    }
  }
  const curlMode =
    opts.mode === 'legacy-start-failure' || opts.mode === 'legacy-health-failure'
      ? 'legacy'
      : opts.mode === 'capable-missing-sha'
        ? 'wrongbody'
        : opts.mode === 'capable-wrong-sha'
          ? 'wrongsha'
          : 'stateful';
  const healthMode = opts.mode === 'legacy-health-failure' ? 'fail-old' : 'ok';
  const body = `
EVENT_LOG="$2"
SHA="${TEST_SHA}"
FQDN="fixture.example"
ARTIFACT="/tmp/fixture.tar.gz"
ARTIFACT_SHA="${'a'.repeat(64)}"
ALLOW_MIGRATIONS=false
TEST_LINK="${currentLink}"
OLD_PTR="${oldRelease}"
CANDIDATE_PTR="${join(releases, TEST_SHA)}"
CURRENT_PTR="$OLD_PTR"
FAIL_RESTORE_TARGET="${failRestoreTarget}"
FAIL_CANDIDATE_START="${failCandidateStart}"
CURL_MODE="${curlMode}"
HEALTH_MODE="${healthMode}"
log_event() { printf '%s\\n' "\$1" >>"\$EVENT_LOG"; }
require_commands() { log_event require; }
# Host admission is exercised by the real R4 host suite; isolate phase-order tests here.
servora_assert_no_pending_attempt() { :; }
validate_sha() { :; }
validate_fqdn() { :; }
validate_artifact() { :; }
assert_env_contract() { :; }
assert_host_backup_contract() { :; }
assert_service_and_health() { log_event preflight; }
verify_archive_entries() { :; }
verify_artifact_checksum() { :; }
stage_release() { log_event stage; }
validate_release_tree() { :; }
assert_candidate_backup_contract() { :; }
run_predeploy_backup() { log_event backup; }
chown() { return 0; }
stat() {
  case "\$*" in
    *servora-med.env*) printf 'root:servora-med:640\\n'; return 0 ;;
    *) command stat "\$@" ;;
  esac
}
curl() {
  log_event "curl:\$*"
  if [[ "\$CURL_MODE" == legacy || "\$CURL_MODE" == wrongbody ]]; then
    printf '{"status":"ok"}'
  elif [[ "\$CURL_MODE" == wrongsha ]]; then
    printf '{"status":"ok","releaseSha":"${WRONG_RELEASE_SHA}"}'
  elif [[ "\$CURRENT_PTR" == "\$CANDIDATE_PTR" ]]; then
    printf '{"status":"ok"}'
  else
    printf '{"status":"ok","releaseSha":"${OLD_RELEASE_SHA}"}'
  fi
  return 0
}
START_COUNT=0
systemctl() {
  log_event "systemctl:\$*"
  case "\$1" in
    is-active) return 0 ;;
    stop) CURRENT_PTR="stopped"; return 0 ;;
    start|restart)
      START_COUNT=\$((START_COUNT + 1))
      if [[ "\$FAIL_CANDIDATE_START" == 1 && "\$START_COUNT" -eq 1 ]]; then return 1; fi
      CURRENT_PTR="\$(readlink "\$TEST_LINK")"; return 0 ;;
    *) return 0 ;;
  esac
}
STATE_READ_COUNT=0
read_migration_state() {
  STATE_READ_COUNT=\$((STATE_READ_COUNT + 1))
  STATE_CATALOG_COUNT=41; STATE_CATALOG_HEAD=041_user_lifecycle_reconciliation
  STATE_APPLIED_HEAD=041_user_lifecycle_reconciliation
  STATE_APPLIED_COUNT=41
  ${migrated ? 'if [[ "$STATE_READ_COUNT" -gt 1 ]]; then STATE_APPLIED_COUNT=42; fi' : ':'}
  STATE_PENDING_VERSIONS=""; STATE_PENDING_COUNT=0; STATE_UNEXPECTED_VERSIONS=""; STATE_UNEXPECTED_COUNT=0
  STATE_MIGRATION_STATUS=EXACT; STATE_MIGRATION_REASON=EXACT; STATE_DUPLICATE_VERSIONS=""; STATE_EXACT_CATALOG=true
  STATE_ORGANIZATIONS=0; STATE_ADMINS=0; STATE_STAFF=0; STATE_CUSTOMERS=0; STATE_PRODUCTS=0; STATE_JOBS=0; STATE_DEMO_DATA=0
}
capture_data_invariants() { :; }
assert_data_invariants_unchanged() { :; }
run_release_node() {
  log_event "migrate:\$2"
  if [[ "\$2" == *schema-check* ]]; then return ${schemaRc}; fi
  return 0
}
write_state() { log_event write_state; }
atomic_switch() {
  log_event "switch:\$1"
  rm -f -- "\$TEST_LINK"
  ln -s -- "\$1" "\$TEST_LINK"
  CURRENT_SWITCHED=true
  CURRENT_PTR="\$1"
}
health_gate() {
  log_event health
  if [[ "$HEALTH_MODE" == fail-old && "$CURRENT_PTR" == "$OLD_PTR" ]]; then return 1; fi
  return 0
}
_real_transition_src="$(declare -f transition_release_sha)"
eval "_real_transition_release_sha\${_real_transition_src#transition_release_sha}"
transition_release_sha() {
  log_event "release_transition:\${1:-\$SHA}"
  if [[ -n "\$FAIL_RESTORE_TARGET" && "\${1:-\$SHA}" == "\$FAIL_RESTORE_TARGET" ]]; then
    log_event "release_transition_injected_failure:\${1:-\$SHA}"
    return 1
  fi
  _real_transition_release_sha "\$@"
}
deploy_phase
`;
  const result = runPatchedHost(
    body,
    {
      APP_ENV_FILE: envFile,
      SERVORA_DEPLOY_TEST_MODE: '1',
      SERVORA_TEST_RELEASE_ROOT: releases,
      SERVORA_TEST_CURRENT_LINK: currentLink,
    },
    [eventLog],
  );
  const events = existsSync(eventLog)
    ? readFileSync(eventLog, 'utf8').trim().split('\n').filter(Boolean)
    : [];
  const envAfter = readFileSync(envFile, 'utf8');
  const pointer = readlinkSync(currentLink);
  return {
    result,
    events,
    envAfter,
    pointer,
    releases,
    oldRelease,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function runExplicitLegacyRollbackHarness() {
  // Operator is live on a capable candidate; rollback target is a
  // 6325e44-class legacy release (no marker, pre-identity health body).
  const root = realpathSync(temporaryDirectory('explicit-legacy-rollback'));
  const releases = join(root, 'releases');
  const oldRelease = join(releases, OLD_RELEASE_SHA);
  const candidateRelease = join(releases, TEST_SHA);
  mkdirSync(oldRelease, { recursive: true });
  mkdirSync(candidateRelease, { recursive: true });
  const currentLink = join(root, 'current');
  symlinkSync(candidateRelease, currentLink);
  const eventLog = join(root, 'events.log');
  const envFile = createEnvFile(root, `OTHER=keep\nSERVORA_RELEASE_SHA=${TEST_SHA}\n`);
  const body = `
EVENT_LOG="$2"
SHA="${TEST_SHA}"
FQDN="fixture.example"
TEST_LINK="${currentLink}"
log_event() { printf '%s\\n' "\$1" >>"\$EVENT_LOG"; }
require_commands() { log_event require; }
# Host admission is exercised by the real R4 host suite; isolate phase-order tests here.
servora_assert_no_pending_attempt() { :; }
validate_sha() { :; }
validate_fqdn() { :; }
read_state() { MIGRATIONS_APPLIED=0; OLD_RELEASE="${oldRelease}"; }
chown() { return 0; }
stat() {
  case "\$*" in
    *servora-med.env*) printf 'root:servora-med:640\\n'; return 0 ;;
    *) command stat "\$@" ;;
  esac
}
curl() { printf '{"status":"ok"}'; return 0; }
systemctl() { log_event "systemctl:\$*"; return 0; }
write_state() { log_event "write_state:\$1"; }
atomic_switch() {
  log_event "switch:\$1"
  rm -f -- "$TEST_LINK"
  ln -s -- "\$1" "\$TEST_LINK"
  CURRENT_SWITCHED=true
}
rollback_phase
`;
  const result = runPatchedHost(
    body,
    {
      APP_ENV_FILE: envFile,
      SERVORA_DEPLOY_TEST_MODE: '1',
      SERVORA_TEST_RELEASE_ROOT: releases,
      SERVORA_TEST_CURRENT_LINK: currentLink,
    },
    [eventLog],
  );
  const events = existsSync(eventLog)
    ? readFileSync(eventLog, 'utf8').trim().split('\n').filter(Boolean)
    : [];
  const envAfter = readFileSync(envFile, 'utf8');
  const pointer = readlinkSync(currentLink);
  return {
    result,
    events,
    envAfter,
    pointer,
    oldRelease,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

describe('deploy phase ENV integration — zero, failure, partial, full', () => {
  it('failure before migration preserves old env (backup failure)', () => {
    const harness = runDeployEnvHarness({
      mode: 'backup-failure',
      initialEnv: 'HEALTH_SCHEMA_VERSION=037_staff_offboarding_audit\nOTHER=keep\n',
    });
    try {
      expect(harness.result.status).not.toBe(0);
      expect(`${harness.result.stdout}${harness.result.stderr}`).toContain('PREDEPLOY_BACKUP_FAILED');
      expect(harness.envAfter).toContain('037_staff_offboarding_audit');
      expect(harness.envAfter).not.toContain('041_user_lifecycle_reconciliation');
      expect(harness.envAfter).not.toContain('SERVORA_RELEASE_SHA');
      expect(harness.events).not.toContain('migrate');
    } finally {
      harness.cleanup();
    }
  });

  it('partial migration 038 committed, 039 fails → no old restart, env not changed, manual recovery required', () => {
    const harness = runDeployEnvHarness({
      mode: 'partial-migration',
      initialEnv: 'HEALTH_SCHEMA_VERSION=037_staff_offboarding_audit\n',
      allowMigrations: true,
    });
    try {
      expect(harness.result.status).not.toBe(0);
      expect(`${harness.result.stdout}${harness.result.stderr}`).toContain('MIGRATION_FAILED');
      expect(harness.envAfter).toContain('037_staff_offboarding_audit');
      expect(harness.envAfter).not.toContain('041_user_lifecycle_reconciliation');
      expect(harness.envAfter).not.toContain('SERVORA_RELEASE_SHA');
      // Must not have restarted old release
      expect(harness.events).not.toContain('systemctl:restart servora-med.service');
      expect(harness.events.some((e) => e === 'switch:/opt/servora-med/releases/old')).toBe(false);
      // Must have attempted stop and migrate
      expect(harness.events).toContain('systemctl:stop servora-med.service');
      expect(harness.events).toContain('migrate');
      // Env unchanged proves atomic guard
      expect((harness.envAfter.match(/^HEALTH_SCHEMA_VERSION=/gm) || []).length).toBe(1);
    } finally {
      harness.cleanup();
    }
  });

  it('full migration success → env 041, schema-check PASS, health PASS', () => {
    const harness = runDeployEnvHarness({
      mode: 'full-success',
      initialEnv: 'HEALTH_SCHEMA_VERSION=037_staff_offboarding_audit\nOTHER=keep\n',
      allowMigrations: true,
    });
    try {
      expect(harness.result.status).toBe(0);
      expect(harness.envAfter).toContain('HEALTH_SCHEMA_VERSION=041_user_lifecycle_reconciliation');
      expect(harness.envAfter).toContain('OTHER=keep');
      expect((harness.envAfter.match(/^HEALTH_SCHEMA_VERSION=/gm) || []).length).toBe(1);
      expect(harness.envAfter).toContain(`SERVORA_RELEASE_SHA=${TEST_SHA}`);
      expect((harness.envAfter.match(/^SERVORA_RELEASE_SHA=/gm) || []).length).toBe(1);
      expect(harness.events).toContain('migrate');
      expect(harness.events).toContain('schema');
      expect(harness.events).toContain('systemctl:stop servora-med.service');
      expect(`${harness.result.stdout}${harness.result.stderr}`).toContain('SCHEMA_CHECK=PASS');
      expect(`${harness.result.stdout}${harness.result.stderr}`).toContain('HEALTH=PASS');
    } finally {
      harness.cleanup();
    }
  });

  it('zero-migration preserves env untouched and still passes', () => {
    const harness = runDeployEnvHarness({
      mode: 'zero-migration',
      initialEnv: 'HEALTH_SCHEMA_VERSION=037_staff_offboarding_audit\n',
    });
    try {
      expect(harness.result.status).toBe(0);
      expect(harness.envAfter).toContain('037_staff_offboarding_audit');
      expect(harness.envAfter).not.toContain('041_user_lifecycle_reconciliation');
      expect(harness.envAfter).toContain(`SERVORA_RELEASE_SHA=${TEST_SHA}`);
      expect(harness.events).toContain('migrate');
    } finally {
      harness.cleanup();
    }
  });
});

describe('release identity failure-state truthfulness — ACCEPT-F1/F2/F3', () => {
  it('schema-check failure restores OLD identity before restarting OLD service', () => {
    const harness = runReleaseIdentityFailureHarness({ mode: 'schema-failure-zero' });
    try {
      const output = `${harness.result.stdout}${harness.result.stderr}`;
      expect(harness.result.status).not.toBe(0);
      expect(output).toContain('reason=SCHEMA_CHECK_FAILED');
      expect(output).not.toContain('IDENTITY_RESTORE');
      // Final env reports the OLD release, never the failed candidate.
      expect(harness.envAfter).toContain(`SERVORA_RELEASE_SHA=${OLD_RELEASE_SHA}`);
      expect(harness.envAfter).not.toContain(TEST_SHA);
      expect((harness.envAfter.match(/^SERVORA_RELEASE_SHA=/gm) || []).length).toBe(1);
      expect(harness.envAfter).toContain('OTHER=keep');
      // Pointer never moved away from the OLD release.
      expect(harness.pointer).toBe(harness.oldRelease);
      expect(harness.events.filter((event) => event.startsWith('switch:'))).toEqual([]);
      // Restoration happened strictly before the OLD service restart.
      const candidateTransition = harness.events.indexOf(`release_transition:${TEST_SHA}`);
      const restoreIndex = harness.events.indexOf(`release_transition:${OLD_RELEASE_SHA}`);
      const startIndex = harness.events.indexOf('systemctl:start servora-med.service');
      expect(candidateTransition).toBeGreaterThan(-1);
      expect(restoreIndex).toBeGreaterThan(candidateTransition);
      expect(startIndex).toBeGreaterThan(restoreIndex);
    } finally {
      harness.cleanup();
    }
  });

  it('schema restore failure stays stopped with an explicit reason', () => {
    const harness = runReleaseIdentityFailureHarness({ mode: 'schema-restore-failure' });
    try {
      const output = `${harness.result.stdout}${harness.result.stderr}`;
      expect(harness.result.status).not.toBe(0);
      expect(output).toContain('reason=SCHEMA_CHECK_IDENTITY_RESTORE_FAILED');
      // OLD service must NOT be restarted while the env still names the
      // failed candidate SHA.
      expect(harness.events).not.toContain('systemctl:start servora-med.service');
      expect(harness.events).not.toContain('systemctl:restart servora-med.service');
      expect(harness.envAfter).toContain(`SERVORA_RELEASE_SHA=${TEST_SHA}`);
      expect(harness.pointer).toBe(harness.oldRelease);
    } finally {
      harness.cleanup();
    }
  });

  it('identity mismatch with zero migrations rolls back before failing', () => {
    const harness = runReleaseIdentityFailureHarness({ mode: 'identity-mismatch-zero' });
    try {
      const output = `${harness.result.stdout}${harness.result.stderr}`;
      expect(harness.result.status).not.toBe(0);
      expect(output).toContain('ROLLBACK=PASS');
      // Capable old target: exact API identity verification proven.
      expect(output).toContain('ROLLBACK_IDENTITY_VERIFICATION=CAPABLE_EXACT_SHA');
      expect(output).not.toContain('LEGACY_PRE_IDENTITY_RELEASE');
      expect(output).toContain('reason=RELEASE_IDENTITY_MISMATCH');
      expect(output).not.toContain('MANUAL_ROLLBACK');
      expect(output).not.toContain('ROLLBACK_IDENTITY_VERIFY_FAILED');
      // Final state is fully OLD: pointer, env, and no candidate residue.
      expect(harness.pointer).toBe(harness.oldRelease);
      expect(harness.envAfter).toContain(`SERVORA_RELEASE_SHA=${OLD_RELEASE_SHA}`);
      expect(harness.envAfter).not.toContain(TEST_SHA);
      // Exactly one rollback cycle: candidate switch, then old switch.
      const candidateRelease = join(harness.releases, TEST_SHA);
      const switchCandidate = harness.events.indexOf(`switch:${candidateRelease}`);
      const switchOld = harness.events.indexOf(`switch:${harness.oldRelease}`);
      expect(switchCandidate).toBeGreaterThan(-1);
      expect(switchOld).toBeGreaterThan(switchCandidate);
      expect(harness.events.filter((event) => event.startsWith('switch:')).length).toBe(2);
      const restoreIndex = harness.events.indexOf(`release_transition:${OLD_RELEASE_SHA}`);
      const restartIndex = harness.events.indexOf('systemctl:restart servora-med.service');
      expect(restoreIndex).toBeGreaterThan(switchOld);
      expect(restartIndex).toBeGreaterThan(restoreIndex);
    } finally {
      harness.cleanup();
    }
  });

  it('identity mismatch after migration refuses rollback with explicit classification', () => {
    const harness = runReleaseIdentityFailureHarness({ mode: 'identity-mismatch-migrated' });
    try {
      const output = `${harness.result.stdout}${harness.result.stderr}`;
      expect(harness.result.status).not.toBe(0);
      expect(output).toContain('reason=RELEASE_IDENTITY_MISMATCH_MANUAL_ROLLBACK_REQUIRED');
      // No automatic old-release switch, no restart, no fake rollback.
      expect(harness.events.some((event) => event === `switch:${harness.oldRelease}`)).toBe(false);
      expect(harness.events).not.toContain('systemctl:restart servora-med.service');
      expect(output).not.toContain('ROLLBACK=PASS');
      // Migrated candidate state is preserved untouched for the operator.
      expect(harness.pointer).toBe(join(harness.releases, TEST_SHA));
      expect(harness.envAfter).toContain(`SERVORA_RELEASE_SHA=${TEST_SHA}`);
    } finally {
      harness.cleanup();
    }
  });

  it('legacy start failure rolls back via pre-identity compatibility path', () => {
    const harness = runReleaseIdentityFailureHarness({ mode: 'legacy-start-failure' });
    try {
      const output = `${harness.result.stdout}${harness.result.stderr}`;
      expect(harness.result.status).not.toBe(0);
      // 6325e44-class target: no exact API verification possible, explicit
      // legacy outcome instead of a misleading verify failure.
      expect(output).toContain('ROLLBACK=PASS');
      expect(output).toContain('ROLLBACK_IDENTITY_VERIFICATION=LEGACY_PRE_IDENTITY_RELEASE');
      expect(output).not.toContain('ROLLBACK_IDENTITY_VERIFY_FAILED');
      expect(output).not.toContain('CAPABLE_EXACT_SHA');
      // Final state is fully OLD: pointer, env, restarted service.
      expect(harness.pointer).toBe(harness.oldRelease);
      expect(harness.envAfter).toContain(`SERVORA_RELEASE_SHA=${OLD_RELEASE_SHA}`);
      expect(harness.envAfter).not.toContain(TEST_SHA);
      expect((harness.envAfter.match(/^SERVORA_RELEASE_SHA=/gm) || []).length).toBe(1);
      const switchOld = harness.events.indexOf(`switch:${harness.oldRelease}`);
      const restartIndex = harness.events.indexOf('systemctl:restart servora-med.service');
      expect(switchOld).toBeGreaterThan(-1);
      expect(restartIndex).toBeGreaterThan(switchOld);
      // Exactly one rollback: candidate switch, then a single old switch.
      // The CURRENT_SWITCHED guard must prevent a second rollback cycle.
      expect(harness.events.filter((event) => event.startsWith('switch:')).length).toBe(2);
      expect(
        harness.events.filter((event) => event === `switch:${harness.oldRelease}`).length,
      ).toBe(1);
    } finally {
      harness.cleanup();
    }
  });

  it('capable target with missing health SHA fails closed, never legacy', () => {
    const harness = runReleaseIdentityFailureHarness({ mode: 'capable-missing-sha' });
    try {
      const output = `${harness.result.stdout}${harness.result.stderr}`;
      expect(harness.result.status).not.toBe(0);
      expect(output).toContain('reason=ROLLBACK_IDENTITY_VERIFY_FAILED');
      expect(output).not.toContain('ROLLBACK=PASS');
      expect(output).not.toContain('LEGACY_PRE_IDENTITY_RELEASE');
    } finally {
      harness.cleanup();
    }
  });

  it('capable target with wrong health SHA fails closed, never legacy', () => {
    const harness = runReleaseIdentityFailureHarness({ mode: 'capable-wrong-sha' });
    try {
      const output = `${harness.result.stdout}${harness.result.stderr}`;
      expect(harness.result.status).not.toBe(0);
      expect(output).toContain('reason=ROLLBACK_IDENTITY_VERIFY_FAILED');
      expect(output).not.toContain('ROLLBACK=PASS');
      expect(output).not.toContain('LEGACY_PRE_IDENTITY_RELEASE');
    } finally {
      harness.cleanup();
    }
  });

  it('legacy target with failing health fails closed via health contract', () => {
    const harness = runReleaseIdentityFailureHarness({ mode: 'legacy-health-failure' });
    try {
      const output = `${harness.result.stdout}${harness.result.stderr}`;
      expect(harness.result.status).not.toBe(0);
      expect(output).toContain('reason=ROLLBACK_HEALTH_FAILED');
      expect(output).not.toContain('ROLLBACK=PASS');
      expect(output).not.toContain('LEGACY_PRE_IDENTITY_RELEASE');
    } finally {
      harness.cleanup();
    }
  });

  it('malformed capability evidence fails closed, never downgrades to legacy', () => {
    for (const mode of ['marker-symlink', 'marker-wrong-content'] as const) {
      const harness = runReleaseIdentityFailureHarness({ mode });
      try {
        const output = `${harness.result.stdout}${harness.result.stderr}`;
        expect(harness.result.status).not.toBe(0);
        expect(output).toContain('reason=ROLLBACK_CAPABILITY_EVIDENCE_INVALID');
        expect(output).not.toContain('ROLLBACK=PASS');
        expect(output).not.toContain('LEGACY_PRE_IDENTITY_RELEASE');
      } finally {
        harness.cleanup();
      }
    }
  });

  it('explicit operator rollback to a pre-identity release completes via legacy path', () => {
    const harness = runExplicitLegacyRollbackHarness();
    try {
      const output = `${harness.result.stdout}${harness.result.stderr}`;
      expect(harness.result.status).toBe(0);
      expect(output).toContain('ROLLBACK=PASS');
      expect(output).toContain('ROLLBACK_IDENTITY_VERIFICATION=LEGACY_PRE_IDENTITY_RELEASE');
      expect(output).not.toContain('ROLLBACK_IDENTITY_VERIFY_FAILED');
      expect(output).not.toContain('CAPABLE_EXACT_SHA');
      expect(output).toContain('ROLLBACK=COMPLETE');
      expect(harness.events).toContain('systemctl:restart servora-med.service');
      // Governed restoration: pointer, env, and no candidate residue.
      expect(harness.pointer).toBe(harness.oldRelease);
      expect(harness.envAfter).toContain(`SERVORA_RELEASE_SHA=${OLD_RELEASE_SHA}`);
      expect(harness.envAfter).not.toContain(TEST_SHA);
      expect((harness.envAfter.match(/^SERVORA_RELEASE_SHA=/gm) || []).length).toBe(1);
    } finally {
      harness.cleanup();
    }
  });
});

describe('release identity capability evidence — artifact binding', () => {
  const markerRepoPath = fileURLToPath(
    new URL('../../ops/release-capabilities/release-identity-v1', import.meta.url),
  );

  it('tracks the exact versioned marker file', () => {
    expect(readFileSync(markerRepoPath, 'utf8')).toBe('RELEASE_IDENTITY_V1\n');
  });

  it('does not forbid the marker path in release archives', () => {
    const allowed = runHostHarness(
      'is_forbidden_artifact_path "ops/release-capabilities/release-identity-v1"',
    );
    expect(allowed.status).not.toBe(0);
    const stillForbidden = runHostHarness('is_forbidden_artifact_path "data/password.txt"');
    expect(stillForbidden.status).toBe(0);
  });

  it('passes archive entry verification with the marker inside', () => {
    const root = temporaryDirectory('marker-archive');
    try {
      const opsDir = join(root, 'ops', 'release-capabilities');
      mkdirSync(opsDir, { recursive: true });
      copyFileSync(markerRepoPath, join(opsDir, 'release-identity-v1'));
      const artifact = join(root, 'release.tar.gz');
      execFileSync('tar', ['-czf', artifact, '-C', root, 'ops']);
      const result = runHostHarness('ARTIFACT="$2"; verify_archive_entries', [artifact]);
      expect(result.status).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  function releaseTreeFixture(withMarker: boolean) {
    const root = realpathSync(temporaryDirectory('release-tree'));
    const dirs = [
      'server/dist',
      'server/dist/db/migrations',
      'server/node_modules',
      'web/dist',
      'ops/scripts',
      'ops/systemd',
      'ops/release-capabilities',
    ];
    for (const dir of dirs) mkdirSync(join(root, dir), { recursive: true });
    const files = [
      'server/package.json',
      'server/package-lock.json',
      'server/dist/db/migrate.js',
      'server/dist/db/schema-check.js',
      'ops/scripts/backup-postgres.sh',
      'ops/scripts/backup-observation.sh',
      'ops/scripts/backup-observation.mjs',
      'ops/scripts/backup-observation-writer.mjs',
      'ops/scripts/trusted-time.mjs',
      'ops/scripts/migration-state.mjs',
      'ops/scripts/migration-reconciliation.mjs',
      'ops/scripts/deploy-production-host.sh',
      'ops/scripts/predeploy-backup-launcher.sh',
      'ops/systemd/servora-med-backup.service',
      'ops/systemd/servora-med-backup.timer',
      'ops/systemd/servora-med-predeploy-backup@.service',
      'ops/systemd/servora-med-postdeploy-backup.service',
      'ops/systemd/servora-med-backup-manual.service',
      'ops/systemd/servora-med-time-evidence.socket',
      'ops/systemd/servora-med-time-evidence@.service',
    ];
    for (const file of files) writeFileSync(join(root, file), 'fixture');
    chmodSync(join(root, 'ops/scripts/backup-postgres.sh'), 0o755);
    chmodSync(join(root, 'ops/scripts/backup-observation.sh'), 0o755);
    if (withMarker) {
      copyFileSync(markerRepoPath, join(root, 'ops/release-capabilities/release-identity-v1'));
    }
    return root;
  }

  it('requires the marker in candidate release trees', () => {
    const withMarker = releaseTreeFixture(true);
    try {
      const ok = runHostHarness('validate_release_tree "$2"', [withMarker]);
      expect(ok.status).toBe(0);
    } finally {
      rmSync(withMarker, { recursive: true, force: true });
    }
    const withoutMarker = releaseTreeFixture(false);
    try {
      const missing = runHostHarness('validate_release_tree "$2"', [withoutMarker]);
      expect(missing.status).not.toBe(0);
      expect(`${missing.stdout}${missing.stderr}`).toContain('RELEASE_TREE_INVALID');
    } finally {
      rmSync(withoutMarker, { recursive: true, force: true });
    }
  });

  it('requires the restricted time evidence units in candidate release trees', () => {
    for (const unit of [
      'ops/systemd/servora-med-time-evidence.socket',
      'ops/systemd/servora-med-time-evidence@.service',
    ]) {
      const root = releaseTreeFixture(true);
      try {
        rmSync(join(root, unit));
        const missing = runHostHarness('validate_release_tree "$2"', [root]);
        expect(missing.status).not.toBe(0);
        expect(`${missing.stdout}${missing.stderr}`).toContain('RELEASE_TREE_INVALID');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });
});

describe('production-recovery helper — contract validation', () => {
  const validSha = 'a'.repeat(40);
  const validVersion = '037_staff_offboarding_audit';

  function runRecovery(args: string[], env: NodeJS.ProcessEnv = {}) {
    return spawnSync('bash', [recoveryHelper, ...args], {
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });
  }

  function createBackupFixture(root: string, valid: boolean) {
    const backup = join(root, 'servora-med-20250831T120000Z.dump');
    const checksum = `${backup}.sha256`;
    const content = valid ? 'valid-dump-content' : 'invalid';
    writeFileSync(backup, content);
    const digest = createHash('sha256').update(content).digest('hex');
    // Write checksum file; if valid, use correct digest, else wrong
    const sidecarDigest = valid ? digest : 'b'.repeat(64);
    writeFileSync(checksum, `${sidecarDigest}  ${backup.split('/').pop()}\n`);
    return { backup, checksum, digest };
  }

  it('keeps recovery helper syntactically valid and fail-closed', () => {
    execFileSync('bash', ['-n', recoveryHelper], { stdio: 'pipe' });
    const content = readFileSync(recoveryHelper, 'utf8');
    expect(content).toContain('PRODUCTION_RECOVERY_REFUSED');
    expect(content).toContain('CHECKSUM_MISMATCH');
    expect(content).toContain('INVALID_TARGET_DB');
    expect(content).toContain('INVALID_EXPECTED_HOST');
    expect(content).toContain('--allow-destructive');
    expect(content).toContain('servora_med');
    expect(content).toContain('127.0.0.1');
    expect(content).toContain('TEST_DATABASE_URL');
  });

  it('refuses without --allow-destructive', () => {
    const root = temporaryDirectory('recovery-no-destructive');
    try {
      const { backup, checksum } = createBackupFixture(root, true);
      const envFile = createEnvFile(root, `HEALTH_SCHEMA_VERSION=${validVersion}\n`);
      const result = runRecovery(
        [
          '--backup',
          backup,
          '--checksum',
          checksum,
          '--target-db',
          'servora_med',
          '--expected-host',
          '127.0.0.1',
          '--old-release',
          validSha,
          '--old-health-schema-version',
          validVersion,
          '--env-file',
          envFile,
        ],
        { TEST_DATABASE_URL: 'postgresql://localhost:5432/servora_med_recovery_test' },
      );
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('DESTRUCTIVE_NOT_AUTHORIZED');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses checksum mismatch', () => {
    const root = temporaryDirectory('recovery-checksum-mismatch');
    try {
      const backup = join(root, 'servora-med-20250831T120000Z.dump');
      writeFileSync(backup, 'content-a');
      const badDigest = 'b'.repeat(64);
      const checksum = `${backup}.sha256`;
      writeFileSync(checksum, `${badDigest}  ${backup.split('/').pop()}\n`);
      const envFile = createEnvFile(root, `HEALTH_SCHEMA_VERSION=${validVersion}\n`);
      const result = runRecovery(
        [
          '--backup',
          backup,
          '--checksum',
          checksum,
          '--target-db',
          'servora_med',
          '--expected-host',
          '127.0.0.1',
          '--allow-destructive',
          '--old-release',
          validSha,
          '--old-health-schema-version',
          validVersion,
          '--env-file',
          envFile,
        ],
        { TEST_DATABASE_URL: 'postgresql://localhost:5432/servora_med_recovery_test' },
      );
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('CHECKSUM_MISMATCH');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses wrong target DB', () => {
    const root = temporaryDirectory('recovery-wrong-db');
    try {
      const { backup, checksum } = createBackupFixture(root, true);
      const envFile = createEnvFile(root, `HEALTH_SCHEMA_VERSION=${validVersion}\n`);
      const result = runRecovery(
        [
          '--backup',
          backup,
          '--checksum',
          checksum,
          '--target-db',
          'other_db',
          '--expected-host',
          '127.0.0.1',
          '--allow-destructive',
          '--old-release',
          validSha,
          '--old-health-schema-version',
          validVersion,
          '--env-file',
          envFile,
        ],
        { TEST_DATABASE_URL: 'postgresql://localhost:5432/servora_med_recovery_test' },
      );
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('INVALID_TARGET_DB');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses wrong expected host (remote)', () => {
    const root = temporaryDirectory('recovery-wrong-host');
    try {
      const { backup, checksum } = createBackupFixture(root, true);
      const envFile = createEnvFile(root, `HEALTH_SCHEMA_VERSION=${validVersion}\n`);
      const result = runRecovery(
        [
          '--backup',
          backup,
          '--checksum',
          checksum,
          '--target-db',
          'servora_med',
          '--expected-host',
          '10.0.0.5',
          '--allow-destructive',
          '--old-release',
          validSha,
          '--old-health-schema-version',
          validVersion,
          '--env-file',
          envFile,
        ],
        { TEST_DATABASE_URL: 'postgresql://localhost:5432/servora_med_recovery_test' },
      );
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('INVALID_EXPECTED_HOST');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses invalid archive (pg_restore --list fails)', () => {
    const root = temporaryDirectory('recovery-invalid-archive');
    try {
      const backup = join(root, 'servora-med-20250831T120000Z.dump');
      writeFileSync(backup, 'not-a-valid-pg-dump');
      const digest = createHash('sha256').update('not-a-valid-pg-dump').digest('hex');
      const checksum = `${backup}.sha256`;
      writeFileSync(checksum, `${digest}  ${backup.split('/').pop()}\n`);
      const envFile = createEnvFile(root, `HEALTH_SCHEMA_VERSION=${validVersion}\n`);
      // Mock pg_restore to fail on -l
      const bin = join(root, 'bin');
      mkdirSync(bin);
      writeFileSync(join(bin, 'pg_restore'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
      writeFileSync(join(bin, 'psql'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      const result = runRecovery(
        [
          '--backup',
          backup,
          '--checksum',
          checksum,
          '--target-db',
          'servora_med',
          '--expected-host',
          '127.0.0.1',
          '--allow-destructive',
          '--old-release',
          validSha,
          '--old-health-schema-version',
          validVersion,
          '--env-file',
          envFile,
        ],
        {
          TEST_DATABASE_URL: 'postgresql://localhost:5432/servora_med_recovery_test',
          PATH: `${bin}:${process.env.PATH}`,
          PG_RESTORE_BIN: join(bin, 'pg_restore'),
          PSQL_BIN: join(bin, 'psql'),
        },
      );
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('BACKUP_ARCHIVE_INVALID');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses missing backup file', () => {
    const root = temporaryDirectory('recovery-missing-backup');
    try {
      const missing = join(root, 'servora-med-20250831T120000Z.dump');
      const checksum = `${missing}.sha256`;
      writeFileSync(checksum, `${'a'.repeat(64)}  ${missing.split('/').pop()}\n`);
      const envFile = createEnvFile(root, `HEALTH_SCHEMA_VERSION=${validVersion}\n`);
      const result = runRecovery(
        [
          '--backup',
          missing,
          '--checksum',
          checksum,
          '--target-db',
          'servora_med',
          '--expected-host',
          '127.0.0.1',
          '--allow-destructive',
          '--old-release',
          validSha,
          '--old-health-schema-version',
          validVersion,
          '--env-file',
          envFile,
        ],
        { TEST_DATABASE_URL: 'postgresql://localhost:5432/servora_med_recovery_test' },
      );
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('BACKUP_MISSING');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses invalid checksum sidecar (control chars)', () => {
    const root = temporaryDirectory('recovery-bad-sidecar');
    try {
      const backup = join(root, 'servora-med-20250831T120000Z.dump');
      writeFileSync(backup, 'valid-content');
      const checksum = `${backup}.sha256`;
      // Inject control char
      writeFileSync(checksum, `${'a'.repeat(64)}  ${backup.split('/').pop()}\x00\n`);
      const envFile = createEnvFile(root, `HEALTH_SCHEMA_VERSION=${validVersion}\n`);
      const result = runRecovery(
        [
          '--backup',
          backup,
          '--checksum',
          checksum,
          '--target-db',
          'servora_med',
          '--expected-host',
          '127.0.0.1',
          '--allow-destructive',
          '--old-release',
          validSha,
          '--old-health-schema-version',
          validVersion,
          '--env-file',
          envFile,
        ],
        { TEST_DATABASE_URL: 'postgresql://localhost:5432/servora_med_recovery_test' },
      );
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('CHECKSUM_SIDECAR_INVALID');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('never logs DATABASE_URL secret', () => {
    const root = temporaryDirectory('recovery-secret');
    try {
      const { backup, checksum } = createBackupFixture(root, true);
      const envFile = createEnvFile(root, `HEALTH_SCHEMA_VERSION=${validVersion}\n`);
      const secretUrl = 'postgresql://servora:s3cr3tP@ss@localhost:5432/servora_med_recovery_test';
      const bin = join(root, 'bin');
      mkdirSync(bin);
      // pg_restore mock that lists successfully
      writeFileSync(join(bin, 'pg_restore'), '#!/bin/sh\nif [ "$1" = "-l" ]; then echo "Dumped by pg_dump version: 16"; exit 0; fi\nexit 0\n', { mode: 0o755 });
      writeFileSync(join(bin, 'psql'), '#!/bin/sh\nif echo "$*" | grep -q "schema_migrations"; then echo "037_staff_offboarding_audit"; exit 0; fi\nexit 0\n', { mode: 0o755 });
      const result = runRecovery(
        [
          '--backup',
          backup,
          '--checksum',
          checksum,
          '--target-db',
          'servora_med',
          '--expected-host',
          '127.0.0.1',
          '--allow-destructive',
          '--old-release',
          validSha,
          '--old-health-schema-version',
          validVersion,
          '--env-file',
          envFile,
        ],
        {
          TEST_DATABASE_URL: secretUrl,
          PATH: `${bin}:${process.env.PATH}`,
          PG_RESTORE_BIN: join(bin, 'pg_restore'),
          PSQL_BIN: join(bin, 'psql'),
        },
      );
      // Even on failure/success, output must not contain secret
      const combined = `${result.stdout}${result.stderr}`;
      expect(combined).not.toContain('s3cr3tP@ss');
      expect(combined).not.toContain('postgresql://servora');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses missing env file in test mode', () => {
    const root = temporaryDirectory('recovery-missing-env');
    try {
      const { backup, checksum } = createBackupFixture(root, true);
      const missingEnv = join(root, 'no-such.env');
      const bin = join(root, 'bin');
      mkdirSync(bin);
      writeFileSync(join(bin, 'pg_restore'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      writeFileSync(join(bin, 'psql'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      const result = runRecovery(
        [
          '--backup',
          backup,
          '--checksum',
          checksum,
          '--target-db',
          'servora_med',
          '--expected-host',
          '127.0.0.1',
          '--allow-destructive',
          '--old-release',
          validSha,
          '--old-health-schema-version',
          validVersion,
          '--env-file',
          missingEnv,
        ],
        {
          TEST_DATABASE_URL: 'postgresql://localhost:5432/servora_med_recovery_test',
          PG_RESTORE_BIN: join(bin, 'pg_restore'),
          PSQL_BIN: join(bin, 'psql'),
        },
      );
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('ENV_FILE_MISSING');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses TEST_DATABASE_URL pointing to protected servora_med', () => {
    const root = temporaryDirectory('recovery-protected-db');
    try {
      const { backup, checksum } = createBackupFixture(root, true);
      const envFile = createEnvFile(root, `HEALTH_SCHEMA_VERSION=${validVersion}\n`);
      const result = runRecovery(
        [
          '--backup',
          backup,
          '--checksum',
          checksum,
          '--target-db',
          'servora_med',
          '--expected-host',
          '127.0.0.1',
          '--allow-destructive',
          '--old-release',
          validSha,
          '--old-health-schema-version',
          validVersion,
          '--env-file',
          envFile,
        ],
        { TEST_DATABASE_URL: 'postgresql://localhost:5432/servora_med' },
      );
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('TEST_DATABASE_URL_PRODUCTION_COLLISION');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('validates timestamp binding mismatch', () => {
    const root = temporaryDirectory('recovery-timestamp');
    try {
      const { backup, checksum } = createBackupFixture(root, true);
      const envFile = createEnvFile(root, `HEALTH_SCHEMA_VERSION=${validVersion}\n`);
      const result = runRecovery(
        [
          '--backup',
          backup,
          '--checksum',
          checksum,
          '--target-db',
          'servora_med',
          '--expected-host',
          '127.0.0.1',
          '--allow-destructive',
          '--old-release',
          validSha,
          '--old-health-schema-version',
          validVersion,
          '--expected-backup-timestamp',
          '20990101T000000Z',
          '--env-file',
          envFile,
        ],
        { TEST_DATABASE_URL: 'postgresql://localhost:5432/servora_med_recovery_test' },
      );
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('BACKUP_TIMESTAMP_MISMATCH');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)('first-deploy bootstrap ordering', () => {
  it('legacy env runs real migrate before persistent SHA transition', async () => {
    // Mirrors Production Deploy run 33940068964: legacy production env has no
    // SERVORA_RELEASE_SHA while candidate maintenance tooling must run, and
    // the persistent SHA transition happens afterwards at the safe point.
    const adminUrl = process.env.TEST_DATABASE_URL as string;
    const admin = new Pool({ connectionString: adminUrl });
    const schema = `sc_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    await admin.query(`CREATE SCHEMA ${schema}`);
    const urlObj = new URL(adminUrl);
    urlObj.searchParams.set('options', `-c search_path=${schema}`);
    const dbUrl = urlObj.toString();
    const root = temporaryDirectory('bootstrap-ordering');
    try {
      const migrateDist = fileURLToPath(new URL('../dist/db/migrate.js', import.meta.url));
      const { SERVORA_RELEASE_SHA: _absent, ...rest } = process.env;
      void _absent;
      // 1. Maintenance runs first, with SHA absent (would previously throw).
      execFileSync(process.execPath, [migrateDist], {
        env: { ...rest, NODE_ENV: 'production', DATABASE_URL: dbUrl },
        stdio: 'pipe',
        timeout: 60_000,
      });
      // 2. Persistent SHA transition still occurs afterwards.
      const envFile = createEnvFile(root, 'OTHER=keep\n');
      const transitioned = runPatchedHost(
        `
chown() { return 0; }
stat() {
  case "$*" in
    *servora-med.env*) printf 'root:servora-med:640\\n'; return 0 ;;
    *) command stat "$@" ;;
  esac
}
transition_release_sha "$2"
`,
        { APP_ENV_FILE: envFile },
        [TEST_SHA],
      );
      expect(transitioned.status).toBe(0);
      const envAfter = readFileSync(envFile, 'utf8');
      expect(envAfter).toContain(`SERVORA_RELEASE_SHA=${TEST_SHA}`);
      expect((envAfter.match(/^SERVORA_RELEASE_SHA=/gm) || []).length).toBe(1);
      expect(envAfter).toContain('OTHER=keep');
    } finally {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
