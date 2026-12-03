#!/usr/bin/env bash
# shellcheck source-path=SCRIPTDIR
# Root-owned fixed-purpose host helper for the controlled production deploy.
#
# This file is installed once at
# /usr/local/libexec/servora-med/deploy-production-host. It is deliberately
# separate from the runner-side ops/deploy-production.sh entrypoint so the
# only privileged command exposed to servora-deploy is this fixed helper.
set -Eeuo pipefail
umask 077

readonly SAFE_PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export PATH="$SAFE_PATH"
unset NODE_OPTIONS NODE_PATH BASH_ENV ENV

if [[ "${BASH_SOURCE[0]}" != "$0" && "${SERVORA_DEPLOY_TEST_MODE:-}" == 1 ]]; then
  # Source-only fixture hook. Direct production execution can never select a
  # different release root or current link through this branch.
  RELEASE_ROOT="${SERVORA_TEST_RELEASE_ROOT:-/tmp/servora-med-test/releases}"
  CURRENT_LINK="${SERVORA_TEST_CURRENT_LINK:-/tmp/servora-med-test/current}"
else
  RELEASE_ROOT="/opt/servora-med/releases"
  CURRENT_LINK="/opt/servora-med/current"
fi
readonly RELEASE_ROOT CURRENT_LINK
readonly SERVICE="servora-med.service"
readonly APP_ENV_FILE="/etc/servora-med/servora-med.env"
readonly BACKUP_DIR="/var/backups/servora-med"
readonly STATE_DIR="/var/lib/servora-med/deploy"
readonly PREDEPLOY_LAUNCHER="/usr/local/libexec/servora-med/predeploy-backup-launcher"
readonly PREDEPLOY_UNIT="/etc/systemd/system/servora-med-predeploy-backup@.service"
readonly SCHEDULED_BACKUP_UNIT="/etc/systemd/system/servora-med-backup.service"
readonly SCHEDULED_BACKUP_TIMER="/etc/systemd/system/servora-med-backup.timer"
readonly MANUAL_BACKUP_UNIT="/etc/systemd/system/servora-med-backup-manual.service"
# Distinct post-deploy unit: the post-deploy safety backup must never be started
# through the timer's unit, which would record it as `scheduled` and let a deploy
# hide a broken daily timer (DECISIONS.md -> OPS-004 item 7).
# The NAME is what `systemctl start/show` receives (matching the pre-deploy
# path); the file path is only used for the installed-file contract assertions.
readonly POSTDEPLOY_BACKUP_UNIT_NAME="servora-med-postdeploy-backup.service"
readonly POSTDEPLOY_BACKUP_UNIT="/etc/systemd/system/${POSTDEPLOY_BACKUP_UNIT_NAME}"
readonly BACKUP_ENV_FILE="/etc/servora-med/servora-med-backup.env"
# Host-side backup observation state (OPS-BACKUP-OBS-1): the SSOT the public
# backup health projection reads for the active host provider.
readonly OBSERVATION_STATE_DIR="/var/lib/servora-med-backup"
readonly OBSERVATION_STATE_FILE="/var/lib/servora-med-backup/observation-v1.json"
readonly EXPECTED_LAUNCHER_SHA256="0048f0ee65d2b997c5faf9f5d1ce55ae83a91a8fdec91e89d147569b907af4f8"
readonly EXPECTED_PREDEPLOY_UNIT_SHA256="722126db70c5037826a75f9b4149e3ffd825eab89de329aba1f030225ad5c56e"
readonly EXPECTED_SCHEDULED_BACKUP_UNIT_SHA256="685307836028e42536cffb23b26328db4785c256205da448f8bb787d82dfb440"
readonly EXPECTED_SCHEDULED_BACKUP_TIMER_SHA256="98c100ca2490beb09fa13d5f876c1c8d16d4b016bd28e9c8cbc5473ad3cb4089"
readonly EXPECTED_POSTDEPLOY_BACKUP_UNIT_SHA256="0407a0edd60ff3be82e15bf587021c22c23494c41883baf149a2caeebc3b40f3"
readonly EXPECTED_MANUAL_BACKUP_UNIT_SHA256="4d84f77b691fc945197d686286e1233014455fa966ccbc5b175045f0c809f5d0"
readonly NODE_BIN="/usr/bin/node"
readonly SERVICE_USER="servora-med"
readonly MIGRATION_USER="servora-med-migrate"
readonly MIGRATION_ENV_FILE="/etc/servora-med/servora-med-migration.env"
readonly PLATFORM_ACCESS_MARKER="server/dist/db/platform-db-access.version"
readonly PLATFORM_ACCESS_VERSION="servora-platform-db-access-v1"
readonly R4_RESTART_DROPIN_DIR="/etc/systemd/system/servora-med.service.d"
readonly R4_RESTART_DROPIN="${R4_RESTART_DROPIN_DIR}/90-servora-recovery.conf"
# Immutable release-tree evidence for Release Identity V1. The marker file is
# tracked in source, packaged inside the immutable release artifact (ops/ is
# included verbatim), and therefore attributable to the TARGET release — never
# inferred from runtime health and never stamped by the host helper.
readonly RELEASE_IDENTITY_CAPABILITY_MARKER='ops/release-capabilities/release-identity-v1'
readonly RELEASE_IDENTITY_V1_SENTINEL='RELEASE_IDENTITY_V1'

PHASE=""
ATTEMPT_ID=""
SHA=""
ARTIFACT=""
ARTIFACT_SHA=""
FQDN=""
ALLOW_MIGRATIONS=false
OLD_RELEASE=""
MIGRATIONS_APPLIED=0
SERVICE_STOPPED=false
STAGING_DIR=""
STATE_FILE=""
TEMP_FILES=()
CURRENT_SWITCHED=false
# Tracks whether SERVORA_RELEASE_SHA was already transitioned to the
# candidate SHA in this process. Generic recovery paths must restore the OLD
# release identity before (re)starting OLD code whenever this is true.
RELEASE_IDENTITY_TRANSITIONED=false
R4_ACTIVE=false
VERIFIED_BACKUP_PATH=""

usage() {
  cat >&2 <<'EOF'
Usage:
  deploy-production-host.sh --phase deploy --sha SHA --artifact PATH \
    --artifact-sha SHA256 --fqdn HOST [--allow-migrations]
  deploy-production-host.sh --phase postdeploy --sha SHA --fqdn HOST
  deploy-production-host.sh --phase rollback --sha SHA --fqdn HOST
  deploy-production-host.sh --phase forward-recovery --attempt-id UUID
  deploy-production-host.sh --phase pre-migration-abort --attempt-id UUID
EOF
}

r4_controller() {
  local file directory
  directory=/usr/local/libexec/servora-med
  [[ -d "$directory" && ! -L "$directory" && "$(stat -c %u "$directory")" == 0 \
    && $((8#$(stat -c %a "$directory") & 8#022)) -eq 0 ]] || fail RECOVERY_TOOL_UNTRUSTED
  for file in deployment-controller.mjs deployment-attempt.mjs deployment-db-guard.mjs migration-reconciliation.mjs trusted-time.mjs historical-recovery-evidence.mjs; do
    [[ -f "$directory/$file" && ! -L "$directory/$file" \
      && "$(stat -c '%U:%G:%a:%h' "$directory/$file")" == root:root:644:1 ]] || fail RECOVERY_TOOL_UNTRUSTED
  done
  "$NODE_BIN" "$directory/deployment-controller.mjs" "$@"
}

r4_recovery_phase() {
  [[ "$EUID" -eq 0 ]] || fail ROOT_REQUIRED
  require_commands
  assert_env_contract
  assert_host_backup_contract
  r4_controller inspect "$ATTEMPT_ID" >/dev/null
  if [[ "$PHASE" == forward-recovery ]]; then
    r4_controller recover "$ATTEMPT_ID"
  else
    r4_controller abort "$ATTEMPT_ID"
  fi
}

# Stable kernel-lock inode shared by every live host phase. Never unlink,
# rename or recover it: process death releases flock, not attempt ownership.
acquire_host_lock() {
  local library=/usr/local/libexec/servora-med/host-operation-lock.sh
  [[ "$(realpath -e "$library")" == "$library" && "$(stat -c '%U:%G:%a:%h' "$library")" == root:root:644:1 \
    && "$(sha256sum "$library" | awk '{print $1}')" == a5564b6e82256fed8260a86d8c3d582c009c6fac4f2ad4216a61e566bb5f500e ]] || fail HOST_LOCK_BOOTSTRAP_REQUIRED
  # shellcheck source=host-operation-lock.sh
  source "$library"
  servora_acquire_host_lock
}

bootstrap_management_guard() {
  local guard=/usr/local/libexec/servora-med/bootstrap-fence
  [[ "$(realpath -e "$guard")" == "$guard" && -f "$guard" && ! -L "$guard" \
    && "$(stat -c '%U:%G:%a:%h' "$guard")" == root:root:755:1 ]] || fail BOOTSTRAP_FENCE_TOOL_UNTRUSTED
  "$guard" "$PHASE" "$ATTEMPT_ID" >/dev/null || fail BOOTSTRAP_FENCE_DENIED
}

# Internal operation only: phase admission must establish the approved attempt
# before calling this. A start condition alone cannot bound automatic restarts.
r4_suppress_restarts() {
  [[ "$EUID" -eq 0 ]] || fail ROOT_REQUIRED
  [[ ! -L "$R4_RESTART_DROPIN_DIR" ]] || fail RECOVERY_POLICY_PATH_UNTRUSTED
  if [[ ! -e "$R4_RESTART_DROPIN_DIR" ]]; then
    install -d -o root -g root -m 0755 "$R4_RESTART_DROPIN_DIR"
  fi
  [[ -d "$R4_RESTART_DROPIN_DIR" \
    && "$(stat -c %u "$R4_RESTART_DROPIN_DIR")" == 0 \
    && $((8#$(stat -c %a "$R4_RESTART_DROPIN_DIR") & 8#022)) -eq 0 ]] \
    || fail RECOVERY_POLICY_PATH_UNTRUSTED
  if [[ -e "$R4_RESTART_DROPIN" || -L "$R4_RESTART_DROPIN" ]]; then
    [[ -f "$R4_RESTART_DROPIN" && ! -L "$R4_RESTART_DROPIN" \
      && "$(stat -c %u "$R4_RESTART_DROPIN")" == 0 \
      && "$(stat -c %a "$R4_RESTART_DROPIN")" == 600 \
      && "$(cat "$R4_RESTART_DROPIN")" == $'[Service]\nRestart=no' ]] \
      || fail RECOVERY_POLICY_FILE_UNTRUSTED
  else
    local policy_tmp
    policy_tmp="$(mktemp "$R4_RESTART_DROPIN_DIR/.recovery-policy.XXXXXX")"
    TEMP_FILES+=("$policy_tmp")
    printf '[Service]\nRestart=no\n' > "$policy_tmp"
    chown root:root "$policy_tmp"
    chmod 0600 "$policy_tmp"
    env -i PATH="$SAFE_PATH" "$NODE_BIN" -e \
      'const fs=require("node:fs"); const fd=fs.openSync(process.argv[1],"r"); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }' \
      "$policy_tmp" || fail RECOVERY_POLICY_FLUSH_FAILED
    mv -Tf -- "$policy_tmp" "$R4_RESTART_DROPIN"
    env -i PATH="$SAFE_PATH" "$NODE_BIN" -e \
      'const fs=require("node:fs"); const fd=fs.openSync(process.argv[1],"r"); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }' \
      "$R4_RESTART_DROPIN_DIR" || fail RECOVERY_POLICY_FLUSH_FAILED
  fi
  systemctl daemon-reload || fail RECOVERY_POLICY_RELOAD_FAILED
  [[ "$(systemctl show "$SERVICE" -p Restart --value)" == no ]] \
    || fail RECOVERY_AUTOMATIC_RESTART_NOT_DISABLED
}

fail() {
  local reason="$1"
  echo "PRODUCTION_DEPLOYMENT_FAILED phase=${PHASE:-UNKNOWN} sha=${SHA:-UNKNOWN} reason=${reason}" >&2
  exit 1
}

cleanup() {
  local file
  if [[ "${#TEMP_FILES[@]}" -gt 0 ]]; then
    for file in "${TEMP_FILES[@]}"; do
      rm -f -- "$file" 2>/dev/null || true
    done
  fi
  if [[ -n "$STAGING_DIR" && -d "$STAGING_DIR" ]]; then
    rm -rf -- "$STAGING_DIR" 2>/dev/null || true
  fi
}
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  trap cleanup EXIT
fi

on_error() {
  local code=$?
  set +e
  if [[ "$R4_ACTIVE" == false && "$SERVICE_STOPPED" == true && "$MIGRATIONS_APPLIED" -eq 0 && -n "$OLD_RELEASE" ]]; then
    if ! verify_platform_access "$RELEASE_ROOT/$SHA"; then
      echo "PRODUCTION_DEPLOYMENT_FAILED phase=${PHASE:-UNKNOWN} sha=${SHA:-UNKNOWN} reason=PLATFORM_DB_ACCESS_UNVERIFIED_SERVICE_STOPPED" >&2
      exit "$code"
    fi
    if [[ "$CURRENT_SWITCHED" == true ]]; then
      atomic_switch "$OLD_RELEASE" >/dev/null 2>&1 || true
      CURRENT_SWITCHED=false
    fi
    if [[ "$RELEASE_IDENTITY_TRANSITIONED" == true ]]; then
      # The OLD service must never be (re)started while the env still
      # reports the failed candidate SHA. Restore OLD identity first;
      # on restoration failure stay stopped with an explicit reason.
      if ! transition_release_sha "$(basename -- "$OLD_RELEASE")" >/dev/null 2>&1; then
        echo "PRODUCTION_DEPLOYMENT_FAILED phase=${PHASE:-UNKNOWN} sha=${SHA:-UNKNOWN} reason=old_release_identity_restore_failed" >&2
        exit "$code"
      fi
      RELEASE_IDENTITY_TRANSITIONED=false
    fi
    systemctl start "$SERVICE" >/dev/null 2>&1 || true
  fi
  echo "PRODUCTION_DEPLOYMENT_FAILED phase=${PHASE:-UNKNOWN} sha=${SHA:-UNKNOWN} reason=unexpected_error_${code}" >&2
  exit "$code"
}
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  trap on_error ERR
fi

require_commands() {
  [[ "$(id -u)" -eq 0 ]] || fail ROOT_REQUIRED
  local command_name
  for command_name in sha256sum stat readlink tar find mv mkdir chmod chown systemctl curl setfacl getfacl sudo date sleep awk sort cut mktemp id basename dirname tr rm cmp sed grep od sync uname cp ln realpath flock; do
    command -v "$command_name" >/dev/null 2>&1 || fail "HOST_BOOTSTRAP_REQUIRED_${command_name}"
  done
  [[ -x "$NODE_BIN" ]] || fail HOST_BOOTSTRAP_REQUIRED_node
  id "$SERVICE_USER" >/dev/null 2>&1 || fail HOST_BOOTSTRAP_REQUIRED_servora_med
}

validate_sha() {
  [[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || fail INVALID_SHA
}

validate_fqdn() {
  [[ "$FQDN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || fail INVALID_FQDN
}

validate_artifact() {
  [[ "$ARTIFACT" == /* && -f "$ARTIFACT" && ! -L "$ARTIFACT" ]] || fail INVALID_ARTIFACT
  [[ "$(basename -- "$ARTIFACT")" == *"${SHA}"*.tar.gz ]] || fail ARTIFACT_SHA_NAME_MISMATCH
  [[ "$ARTIFACT_SHA" =~ ^[0-9a-f]{64}$ ]] || fail INVALID_ARTIFACT_SHA256
}

assert_env_contract() {
  [[ -f "$APP_ENV_FILE" && ! -L "$APP_ENV_FILE" ]] || fail HOST_ENV_CONTRACT_MISSING
  [[ "$(stat -c '%U:%G:%a' "$APP_ENV_FILE")" == 'root:servora-med:640' ]] \
    || fail HOST_ENV_CONTRACT_DRIFT
}

assert_host_backup_contract() {
  assert_reviewed_host_file "$SCHEDULED_BACKUP_UNIT" 644 \
    "$EXPECTED_SCHEDULED_BACKUP_UNIT_SHA256" SCHEDULED_BACKUP_HOST_CONTRACT_DRIFT
  assert_reviewed_host_file "$SCHEDULED_BACKUP_TIMER" 644 \
    "$EXPECTED_SCHEDULED_BACKUP_TIMER_SHA256" SCHEDULED_BACKUP_TIMER_HOST_CONTRACT_DRIFT
  assert_reviewed_host_file "$POSTDEPLOY_BACKUP_UNIT" 644 \
    "$EXPECTED_POSTDEPLOY_BACKUP_UNIT_SHA256" POSTDEPLOY_BACKUP_HOST_CONTRACT_DRIFT
  assert_reviewed_host_file "$PREDEPLOY_UNIT" 644 \
    "$EXPECTED_PREDEPLOY_UNIT_SHA256" PREDEPLOY_HOST_CONTRACT_DRIFT
  assert_reviewed_host_file "$PREDEPLOY_LAUNCHER" 755 \
    "$EXPECTED_LAUNCHER_SHA256" PREDEPLOY_HOST_CONTRACT_DRIFT
  assert_reviewed_host_file "$MANUAL_BACKUP_UNIT" 644 \
    "$EXPECTED_MANUAL_BACKUP_UNIT_SHA256" MANUAL_BACKUP_HOST_CONTRACT_DRIFT
  # Observation state publishing is mandatory once this release is active: a
  # deployment that silently skipped it would leave the public backup health
  # projection permanently `unavailable` for a healthy host backup path.
  [[ -f "$BACKUP_ENV_FILE" && ! -L "$BACKUP_ENV_FILE" ]] || fail BACKUP_ENV_CONTRACT_MISSING
  grep -Fxq "BACKUP_OBSERVATION_PATH=${OBSERVATION_STATE_FILE}" "$BACKUP_ENV_FILE" \
    || fail BACKUP_OBSERVATION_PATH_MISSING
}

assert_reviewed_host_file() {
  local path="$1" expected_mode="$2" expected_sha256="$3" failure_reason="$4"
  [[ -f "$path" && ! -L "$path" ]] || fail "$failure_reason"
  [[ "$(stat -c '%U:%G:%a' "$path")" == "root:root:${expected_mode}" ]] \
    || fail "$failure_reason"
  [[ "$(sha256sum "$path" | awk '{print $1}')" == "$expected_sha256" ]] \
    || fail "$failure_reason"
}

# Proves the postdeploy backup that just completed published its own successful,
# verified evidence and that the artifact kept its restrictive contract. Paths
# and filenames stay operator-internal: only the contract result is reported.
assert_observation_state_contract() {
  local postdeploy_started_at="$1" postdeploy_completed_at="$2"
  [[ -d "$OBSERVATION_STATE_DIR" && ! -L "$OBSERVATION_STATE_DIR" ]] \
    || fail OBSERVATION_STATE_DIR_CONTRACT_INVALID
  [[ "$(stat -c '%U:%G:%a' "$OBSERVATION_STATE_DIR")" == 'servora-med:servora-med:700' ]] \
    || fail OBSERVATION_STATE_DIR_CONTRACT_INVALID
  [[ -f "$OBSERVATION_STATE_FILE" && ! -L "$OBSERVATION_STATE_FILE" ]] \
    || fail OBSERVATION_STATE_FILE_MISSING
  [[ "$(stat -c '%U:%G:%a' "$OBSERVATION_STATE_FILE")" == 'servora-med:servora-med:600' ]] \
    || fail OBSERVATION_STATE_FILE_CONTRACT_INVALID
  # A canonical document is a single JSON object, never a partial write.
  node -e '
    const fs = require("node:fs");
    const document = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const canonicalInstant = (value) => {
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)) return null;
      const millis = Date.parse(value);
      if (!Number.isFinite(millis)) return null;
      return new Date(millis).toISOString().replace(".000Z", "Z") === value ? millis : null;
    };
    const executionStarted = canonicalInstant(process.argv[2]);
    const executionCompleted = canonicalInstant(process.argv[3]);
    const attemptCompleted = canonicalInstant(document.latestAttemptCompletedAt);
    const verifiedAt = canonicalInstant(document.latestVerifiedAt);
    const proof = document.latestVerifiedProof;
    if (document.schemaVersion !== 2
      || !proof || proof.formatVersion !== 1 || proof.trigger !== "postdeploy"
      || proof.attemptId !== document.latestAttemptId
      || typeof proof.artifactSha256 !== "string" || !/^[0-9a-f]{64}$/.test(proof.artifactSha256)
      || typeof proof.after?.wallAtUTC !== "string"
      || proof.after.wallAtUTC.slice(0,19)+"Z" !== document.latestVerifiedAt
      || document.latestAttemptTrigger !== "postdeploy"
      || document.latestAttemptResult !== "success"
      || document.latestVerifiedTrigger !== "postdeploy"
      || executionStarted === null
      || executionCompleted === null
      || attemptCompleted === null
      || verifiedAt === null
      || executionStarted > executionCompleted
      || attemptCompleted < executionStarted
      || attemptCompleted > executionCompleted
      || verifiedAt !== attemptCompleted) process.exit(1);
  ' "$OBSERVATION_STATE_FILE" "$postdeploy_started_at" "$postdeploy_completed_at" \
    || fail OBSERVATION_STATE_FILE_CONTRACT_INVALID
  echo "OBSERVATION_STATE_CONTRACT=PASS"
}

assert_release_dir() {
  local path="$1"
  local canonical
  [[ -d "$path" && ! -L "$path" ]] || return 1
  canonical="$(cd -- "$path" && pwd -P)" || return 1
  [[ "$canonical" == "$path" ]]
}

assert_release_file() {
  local path="$1"
  local parent canonical
  [[ -f "$path" && ! -L "$path" ]] || return 1
  parent="$(cd -- "$(dirname -- "$path")" && pwd -P)" || return 1
  canonical="${parent}/$(basename -- "$path")"
  [[ "$canonical" == "$path" ]]
}

current_release() {
  [[ -L "$CURRENT_LINK" ]] || fail CURRENT_RELEASE_POINTER_INVALID
  local resolved
  resolved="$(readlink -f -- "$CURRENT_LINK")" || fail CURRENT_RELEASE_POINTER_INVALID
  [[ "$resolved" == "$RELEASE_ROOT"/* ]] || fail CURRENT_RELEASE_POINTER_INVALID
  assert_release_dir "$resolved" || fail CURRENT_RELEASE_POINTER_INVALID
  printf '%s\n' "$resolved"
}

health_url_check() {
  local url="$1"
  curl --fail --silent --show-error --max-time 5 --output /dev/null "$url"
}

health_gate() {
  local attempt
  for ((attempt = 1; attempt <= 12; attempt += 1)); do
    if health_url_check 'http://127.0.0.1:3000/api/health' \
      && health_url_check "https://${FQDN}/api/health"; then
      return 0
    fi
    sleep 1
  done
  return 1
}

assert_service_and_health() {
  systemctl is-active --quiet "$SERVICE" || fail CURRENT_SERVICE_NOT_ACTIVE
  health_gate || fail CURRENT_HEALTH_FAILED
}

enable_service_for_boot() {
  # Boot persistence is intentionally separate from runtime activation. The
  # deployment flow starts the service only after backup, migration, schema,
  # and release activation gates have passed.
  if ! systemctl enable "$SERVICE"; then
    fail SERVICE_BOOT_ENABLEMENT_FAILED
  fi
}

is_forbidden_artifact_path() {
  local clean="$1"
  case "$clean" in
    ..|../*|*/../*|*/..|.git|.git/*|*/.git|*/.git/*|.worktrees|.worktrees/*|*/.worktrees|*/.worktrees/*|host.md|*/host.md|.env|.env.*|*/.env|*/.env.*|credentials|*/credentials|credentials/*|*/credentials/*|password|*/password|passwords|*/passwords|passwords/*|*/passwords/*|customer-manifest*|*/customer-manifest*|personnel-manifest*|*/personnel-manifest*|*/db-dumps/*|*/private/tmp/*|*.pem|*.key|id_rsa|*/id_rsa|id_ed25519|*/id_ed25519|._*|*/._*)
      return 0
      ;;
    servora-med-shared-temporary-password|*/servora-med-shared-temporary-password|servora-med-shared-temporary-password.*|*/servora-med-shared-temporary-password.*|temporary-password|*/temporary-password|temporary-password.*|*/temporary-password.*|*temporary-password|*temporary-password.*)
      return 0
      ;;
    *password.*|*passwords.*)
      case "$clean" in
        *.json|*.csv|*.txt|*.yaml|*.yml|*.xlsx|*.xls|*.ods|*.tsv|*.toml|*.ini|*.conf|*.xml) return 0 ;;
      esac
      ;;
    servora-med-personnel-onboarding-credentials|*/servora-med-personnel-onboarding-credentials|servora-med-personnel-onboarding-credentials.*|*/servora-med-personnel-onboarding-credentials.*|personnel-onboarding-credentials|*/personnel-onboarding-credentials|personnel-onboarding-credentials.*|*/personnel-onboarding-credentials.*)
      return 0
      ;;
    servora-med-personnel-onboarding-manifest|*/servora-med-personnel-onboarding-manifest|servora-med-personnel-onboarding-manifest.*|*/servora-med-personnel-onboarding-manifest.*|personnel-onboarding-manifest|*/personnel-onboarding-manifest|personnel-onboarding-manifest.*|*/personnel-onboarding-manifest.*)
      return 0
      ;;
    servora-med-customer-onboarding-manifest|*/servora-med-customer-onboarding-manifest|servora-med-customer-onboarding-manifest.*|*/servora-med-customer-onboarding-manifest.*|customer-onboarding-manifest|*/customer-onboarding-manifest|customer-onboarding-manifest.*|*/customer-onboarding-manifest.*)
      return 0
      ;;
    *customer-onboarding.json|*customer-onboarding.csv|*customer-onboarding.xlsx|*customer-onboarding.yaml|*customer-onboarding.yml)
      return 0
      ;;
    *customer-onboarding-manifest*)
      return 0
      ;;
    *credential|*credentials)
      return 0
      ;;
    *credential.*|*credentials.*)
      case "$clean" in
        *.json|*.csv|*.txt|*.yaml|*.yml|*.xlsx|*.xls|*.ods|*.tsv|*.toml|*.ini|*.conf|*.xml) return 0 ;;
      esac
      ;;
    *production-mapping|*production-mapping.json|*production-mapping.csv|*production-mapping.xlsx|*production-mapping.yaml|*production-mapping.yml)
      return 0
      ;;
  esac
  return 1
}

verify_archive_entries() {
  local entry clean
  tar -tzf "$ARTIFACT" >/dev/null || fail ARTIFACT_INVALID_ARCHIVE
  tar -tvzf "$ARTIFACT" >/dev/null || fail ARTIFACT_INVALID_ARCHIVE
  while IFS= read -r entry; do
    clean="${entry#./}"
    [[ "$clean" != /* ]] || fail ARTIFACT_PATH_TRAVERSAL
    [[ "$clean" != *$'\n'* && "$clean" != *$'\r'* ]] || fail ARTIFACT_PATH_INVALID
    is_forbidden_artifact_path "$clean" && fail ARTIFACT_FORBIDDEN_CONTENT
  done < <(tar -tzf "$ARTIFACT")

  # The helper extracts as root. Reject device nodes, FIFOs, and hard links so
  # an untrusted transferred archive can only create ordinary release files,
  # directories, and in-root symlinks.
  local mode
  while IFS= read -r mode; do
    case "${mode:0:1}" in
      -|d|l) ;;
      *) fail ARTIFACT_FORBIDDEN_FILE_TYPE ;;
    esac
  done < <(tar -tvzf "$ARTIFACT" | awk '{print $1}')
}

verify_checksum_sidecar() {
  local target="$1"
  local sidecar="$2"
  local invalid_reason="$3"
  local mismatch_reason="$4"
  local line expected filename actual checksum_pattern line_count byte
  [[ -f "$sidecar" && ! -L "$sidecar" ]] || fail "$invalid_reason"
  while IFS= read -r byte; do
    case "$byte" in
      0a|2[0-9a-f]|[3-6][0-9a-f]|7[0-9a-e]) ;;
      *) fail "$invalid_reason" ;;
    esac
  done < <(od -An -v -t x1 "$sidecar" | tr -s '[:space:]' '\n' | sed '/^$/d')
  line_count="$(awk 'END { print NR }' "$sidecar")" || fail "$invalid_reason"
  [[ "$line_count" == 1 ]] || fail "$invalid_reason"
  line="$(sed -n '1p' "$sidecar")" || fail "$invalid_reason"
  checksum_pattern='^([0-9a-f]{64})[ ][ ]([^[:space:]]+)$'
  [[ "$line" =~ $checksum_pattern ]] || fail "$invalid_reason"
  expected="${BASH_REMATCH[1]}"
  filename="${BASH_REMATCH[2]}"
  [[ "$filename" != */* && "$filename" == "$(basename -- "$target")" ]] \
    || fail "$invalid_reason"
  actual="$(sha256sum -- "$target" | awk '{print $1}')"
  [[ "$actual" == "$expected" ]] || fail "$mismatch_reason"
}

verify_artifact_checksum() {
  local actual
  actual="$(sha256sum -- "$ARTIFACT" | awk '{print $1}')"
  [[ "$actual" == "$ARTIFACT_SHA" ]] || fail ARTIFACT_CHECKSUM_MISMATCH
  verify_checksum_sidecar \
    "$ARTIFACT" \
    "${ARTIFACT}.sha256" \
    ARTIFACT_CHECKSUM_SIDECAR_INVALID \
    ARTIFACT_CHECKSUM_SIDECAR_MISMATCH
}

validate_extracted_links() {
  local root="$1"
  local link resolved
  while IFS= read -r -d '' link; do
    resolved="$(readlink -f -- "$link")" || fail ARTIFACT_BROKEN_LINK
    [[ "$resolved" == "$root"/* ]] || fail ARTIFACT_LINK_ESCAPES_RELEASE
  done < <(find "$root" -type l -print0)
}

validate_release_tree() {
  local root="$1"
  local required
  for required in \
    "$root/server/dist" \
    "$root/server/dist/db/migrations" \
    "$root/server/node_modules" \
    "$root/web/dist" \
    "$root/ops/scripts" \
    "$root/ops/systemd"; do
    assert_release_dir "$required" || fail RELEASE_TREE_INVALID
  done
  for required in \
    "$root/server/package.json" \
    "$root/server/package-lock.json" \
    "$root/server/dist/db/migrate.js" \
    "$root/server/dist/db/schema-check.js" \
    "$root/ops/scripts/backup-postgres.sh" \
    "$root/ops/scripts/backup-observation.sh" \
    "$root/ops/scripts/backup-observation.mjs" \
    "$root/ops/scripts/backup-observation-writer.mjs" \
    "$root/ops/scripts/trusted-time.mjs" \
    "$root/ops/scripts/migration-state.mjs" \
    "$root/ops/scripts/migration-reconciliation.mjs" \
    "$root/ops/scripts/deploy-production-host.sh" \
    "$root/ops/scripts/predeploy-backup-launcher.sh" \
    "$root/ops/release-capabilities/release-identity-v1" \
    "$root/ops/systemd/servora-med-backup.service" \
    "$root/ops/systemd/servora-med-backup.timer" \
    "$root/ops/systemd/servora-med-predeploy-backup@.service" \
    "$root/ops/systemd/servora-med-postdeploy-backup.service" \
    "$root/ops/systemd/servora-med-backup-manual.service" \
    "$root/ops/systemd/servora-med-time-evidence.socket" \
    "$root/ops/systemd/servora-med-time-evidence@.service"; do
    assert_release_file "$required" || fail RELEASE_TREE_INVALID
  done
  if [[ -n "$ATTEMPT_ID" ]]; then
    assert_release_file "$root/ops/scripts/trusted-time.mjs" || fail RELEASE_TREE_INVALID
  fi
  [[ -x "$root/ops/scripts/backup-postgres.sh" ]] || fail RELEASE_TREE_INVALID
  [[ -x "$root/ops/scripts/backup-observation.sh" ]] || fail RELEASE_TREE_INVALID
  validate_extracted_links "$root"
}

assert_candidate_backup_contract() {
  local release="$1"
  [[ "$(sha256sum "$release/ops/scripts/predeploy-backup-launcher.sh" | awk '{print $1}')" == "$EXPECTED_LAUNCHER_SHA256" ]] \
    || fail PREDEPLOY_HOST_CONTRACT_DRIFT
  [[ "$(sha256sum "$release/ops/systemd/servora-med-predeploy-backup@.service" | awk '{print $1}')" == "$EXPECTED_PREDEPLOY_UNIT_SHA256" ]] \
    || fail PREDEPLOY_HOST_CONTRACT_DRIFT
  [[ "$(sha256sum "$release/ops/systemd/servora-med-backup.service" | awk '{print $1}')" == "$EXPECTED_SCHEDULED_BACKUP_UNIT_SHA256" ]] \
    || fail SCHEDULED_BACKUP_HOST_CONTRACT_DRIFT
  [[ "$(sha256sum "$release/ops/systemd/servora-med-backup.timer" | awk '{print $1}')" == "$EXPECTED_SCHEDULED_BACKUP_TIMER_SHA256" ]] \
    || fail SCHEDULED_BACKUP_TIMER_HOST_CONTRACT_DRIFT
  [[ "$(sha256sum "$release/ops/systemd/servora-med-postdeploy-backup.service" | awk '{print $1}')" == "$EXPECTED_POSTDEPLOY_BACKUP_UNIT_SHA256" ]] \
    || fail POSTDEPLOY_BACKUP_HOST_CONTRACT_DRIFT
  [[ "$(sha256sum "$release/ops/systemd/servora-med-backup-manual.service" | awk '{print $1}')" == "$EXPECTED_MANUAL_BACKUP_UNIT_SHA256" ]] \
    || fail MANUAL_BACKUP_HOST_CONTRACT_DRIFT
}

assert_candidate_host_helper_contract() {
  local release="$1"
  local installed_sha candidate_sha
  installed_sha="$(sha256sum -- "$0" | awk '{print $1}')"
  candidate_sha="$(sha256sum -- "$release/ops/scripts/deploy-production-host.sh" | awk '{print $1}')"
  [[ "$installed_sha" == "$candidate_sha" ]] || fail HOST_HELPER_SOURCE_DRIFT
}

set_release_permissions() {
  local release="$1"
  chown -R root:servora-med "$release" || fail HOST_BOOTSTRAP_REQUIRED_servora_med_group
  chmod -R o-rwx "$release"
  chmod -R g-w "$release"
  chmod -R g+rX "$release"
  find "$release/ops/scripts" -type f -exec chmod g+rx {} +
}

release_content_manifest() {
  local root="$1"
  local type path
  (
    cd -- "$root"
    find . -mindepth 1 \
      ! -name '.servora-release-artifact.sha256' \
      ! -name '.servora-release-content.sha256' \
      -printf '%y %p\n' |
      LC_ALL=C sort |
      while IFS=' ' read -r type path; do
        case "$type" in
          f) printf 'f %s %s\n' "$path" "$(sha256sum -- "$path" | awk '{print $1}')" ;;
          l) printf 'l %s %s\n' "$path" "$(readlink -- "$path")" ;;
          d) printf 'd %s\n' "$path" ;;
          *) return 1 ;;
        esac
      done
  )
}

apply_caddy_acl() {
  local release="$1"
  id caddy >/dev/null 2>&1 || fail HOST_BOOTSTRAP_REQUIRED_caddy
  setfacl -m u:caddy:--x /opt/servora-med
  setfacl -m u:caddy:--x "$RELEASE_ROOT"
  setfacl -m u:caddy:--x "$release"
  setfacl -m u:caddy:--x "$release/web"
  find "$release/web/dist" -type d -exec setfacl -m u:caddy:r-x {} +
  find "$release/web/dist" -type f -exec setfacl -m u:caddy:r-- {} +
  sudo -u caddy test -x /opt/servora-med
  sudo -u caddy test -x "$RELEASE_ROOT"
  sudo -u caddy test -r "$release/web/dist/index.html"
  sudo -u caddy test ! -r "$APP_ENV_FILE"
  sudo -u caddy test ! -r "$release/server/dist/index.js"
  sudo -u caddy test ! -w "$release/web/dist/index.html"
  sudo -u caddy test ! -w "$release/web/dist"
  getfacl -p "$release/web/dist/index.html" >/dev/null 2>&1 || fail CADDY_ACL_VERIFICATION_FAILED
}

stage_release() {
  local release="$RELEASE_ROOT/$SHA"
  if [[ -e "$release" || -L "$release" ]]; then
    assert_release_dir "$release" || fail IMMUTABLE_RELEASE_COLLISION
    local marker="${release}/.servora-release-artifact.sha256"
    local content_marker="${release}/.servora-release-content.sha256"
    [[ -f "$marker" && ! -L "$marker" ]] || fail IMMUTABLE_RELEASE_COLLISION
    [[ "$(stat -c '%U:%G:%a' "$marker")" == 'root:root:600' ]] || fail IMMUTABLE_RELEASE_COLLISION
    [[ "$(tr -d '[:space:]' <"$marker")" == "$ARTIFACT_SHA" ]] || fail IMMUTABLE_RELEASE_COLLISION
    [[ -f "$content_marker" && ! -L "$content_marker" ]] || fail IMMUTABLE_RELEASE_COLLISION
    [[ "$(stat -c '%U:%G:%a' "$content_marker")" == 'root:root:600' ]] || fail IMMUTABLE_RELEASE_COLLISION
    validate_release_tree "$release"
    assert_candidate_backup_contract "$release"
    assert_candidate_host_helper_contract "$release"

    local verification_dir expected_manifest existing_manifest
    verification_dir="$(mktemp -d "${RELEASE_ROOT}/.verify-${SHA}.XXXXXX")"
    STAGING_DIR="$verification_dir"
    tar --extract --gzip --file "$ARTIFACT" --directory "$verification_dir" \
      --no-same-owner --no-same-permissions --no-overwrite-dir
    validate_release_tree "$verification_dir"
    set_release_permissions "$verification_dir"
    expected_manifest="$(mktemp)"
    existing_manifest="$(mktemp)"
    TEMP_FILES+=("$expected_manifest" "$existing_manifest")
    release_content_manifest "$verification_dir" >"$expected_manifest" \
      || fail IMMUTABLE_RELEASE_COLLISION
    release_content_manifest "$release" >"$existing_manifest" \
      || fail IMMUTABLE_RELEASE_COLLISION
    cmp -s "$expected_manifest" "$existing_manifest" || fail IMMUTABLE_RELEASE_COLLISION
    cmp -s <(sed '/^[[:space:]]*$/d' "$content_marker") "$existing_manifest" \
      || fail IMMUTABLE_RELEASE_COLLISION
    apply_caddy_acl "$release"
    echo "RELEASE_STAGE=EXISTING_BYTE_IDENTICAL"
    return 0
  fi

  STAGING_DIR="$(mktemp -d "${RELEASE_ROOT}/.staging-${SHA}.XXXXXX")"
  tar --extract --gzip --file "$ARTIFACT" --directory "$STAGING_DIR" \
    --no-same-owner --no-same-permissions --no-overwrite-dir
  validate_release_tree "$STAGING_DIR"
  assert_candidate_backup_contract "$STAGING_DIR"
  assert_candidate_host_helper_contract "$STAGING_DIR"
  printf '%s\n' "$ARTIFACT_SHA" >"${STAGING_DIR}/.servora-release-artifact.sha256"
  set_release_permissions "$STAGING_DIR"
  release_content_manifest "$STAGING_DIR" >"${STAGING_DIR}/.servora-release-content.sha256" \
    || fail RELEASE_CONTENT_MANIFEST_FAILED
  chown root:root "${STAGING_DIR}/.servora-release-artifact.sha256" "${STAGING_DIR}/.servora-release-content.sha256"
  chmod 600 "${STAGING_DIR}/.servora-release-artifact.sha256" "${STAGING_DIR}/.servora-release-content.sha256"
  mv -- "$STAGING_DIR" "$release"
  STAGING_DIR=""
  apply_caddy_acl "$release"
  echo "RELEASE_STAGE=NEW"
}

run_release_node() {
  shift
  # Run release code with the same unprivileged identity as the application.
  # The protected environment is read by that identity, so an operator-supplied
  # archive can never turn the root helper into a root Node execution primitive.
  sudo -u "$SERVICE_USER" -- /bin/bash -c '
    set -Eeuo pipefail
    set -a
    # shellcheck disable=SC1090
    source "$1"
    set +a
    export NODE_ENV=production
    export PATH="$2"
    shift 2
    exec "$@"
  ' -- "$APP_ENV_FILE" "$SAFE_PATH" "$NODE_BIN" "$@" 9>&-
}

verify_platform_access() {
  local release="$1" marker="$1/$PLATFORM_ACCESS_MARKER"
  [[ -e "$marker" || -L "$marker" ]] || return 0
  [[ -f "$marker" && ! -L "$marker" && "$(cat -- "$marker")" == "$PLATFORM_ACCESS_VERSION" ]] || return 1
  run_release_node "$release" "$release/server/dist/db/platform-access-cli.js" verify >/dev/null
}

require_platform_migration_config() {
  local release="$1"
  [[ -e "$release/$PLATFORM_ACCESS_MARKER" || -L "$release/$PLATFORM_ACCESS_MARKER" ]] || return 0
  [[ -f "$MIGRATION_ENV_FILE" && ! -L "$MIGRATION_ENV_FILE" && \
    "$(stat -c '%U:%G:%a:%h' "$MIGRATION_ENV_FILE")" == "root:$MIGRATION_USER:640:1" ]] || return 1
  id "$MIGRATION_USER" >/dev/null 2>&1 || return 1
  [[ "$(id -u "$MIGRATION_USER")" != 0 && "$(id -u "$MIGRATION_USER")" != "$(id -u "$SERVICE_USER")" ]] || return 1
  if sudo -u "$SERVICE_USER" -- test -r "$MIGRATION_ENV_FILE"; then return 1; fi
  sudo -u "$MIGRATION_USER" -- test -r "$MIGRATION_ENV_FILE"
}

run_release_migrations() {
  local release="$1"
  if [[ ! -e "$release/$PLATFORM_ACCESS_MARKER" && ! -L "$release/$PLATFORM_ACCESS_MARKER" ]]; then
    run_release_node "$release" "$release/server/dist/db/migrate.js"
    return
  fi
  require_platform_migration_config "$release" || return 1
  local identity
  identity="$(run_release_node "$release" "$release/server/dist/db/platform-access-cli.js" connection-id)" || return 1
  [[ "$identity" =~ ^[0-9]{1,20}:[0-9]{1,10}$ ]] || return 1
  sudo -u "$MIGRATION_USER" -- /usr/bin/env -i PATH="$SAFE_PATH" NODE_ENV=production \
    SERVORA_CONTROLLED_MIGRATION=1 MIGRATION_EXPECTED_IDENTITY="$identity" \
    "$NODE_BIN" --env-file="$MIGRATION_ENV_FILE" "$release/server/dist/db/migrate.js" 9>&-
}

STATE_CATALOG_COUNT=""
STATE_CATALOG_HEAD=""
STATE_APPLIED_HEAD=""
STATE_APPLIED_COUNT=""
STATE_PENDING_VERSIONS=""
STATE_PENDING_COUNT=""
STATE_UNEXPECTED_VERSIONS=""
STATE_UNEXPECTED_COUNT=""
STATE_MIGRATION_STATUS=""
STATE_MIGRATION_REASON=""
STATE_DUPLICATE_VERSIONS=""
STATE_EXACT_CATALOG=""
STATE_ORGANIZATIONS=""
STATE_ADMINS=""
STATE_STAFF=""
STATE_CUSTOMERS=""
STATE_PRODUCTS=""
STATE_JOBS=""
STATE_DEMO_DATA=""

BEFORE_ORGANIZATIONS=""
BEFORE_ADMINS=""
BEFORE_STAFF=""
BEFORE_CUSTOMERS=""
BEFORE_PRODUCTS=""
BEFORE_JOBS=""
BEFORE_DEMO_DATA=""
BEFORE_MIGRATION_HEAD=""
BEFORE_PENDING_VERSIONS=""
BEFORE_PENDING_COUNT=""

read_migration_state() {
  local release="$1"
  local output key value
  output="$(run_release_node "$release" "$release/ops/scripts/migration-state.mjs" "$release")" \
    || fail MIGRATION_STATE_READ_FAILED
  STATE_CATALOG_COUNT=""
  STATE_CATALOG_HEAD=""
  STATE_APPLIED_HEAD=""
  STATE_APPLIED_COUNT=""
  STATE_PENDING_VERSIONS=""
  STATE_PENDING_COUNT=""
  STATE_UNEXPECTED_VERSIONS=""
  STATE_UNEXPECTED_COUNT=""
  STATE_MIGRATION_STATUS=""
  STATE_MIGRATION_REASON=""
  STATE_DUPLICATE_VERSIONS=""
  STATE_EXACT_CATALOG=""
  STATE_ORGANIZATIONS=""
  STATE_ADMINS=""
  STATE_STAFF=""
  STATE_CUSTOMERS=""
  STATE_PRODUCTS=""
  STATE_JOBS=""
  STATE_DEMO_DATA=""
  while IFS='=' read -r key value; do
    case "$key" in
      catalog_count) STATE_CATALOG_COUNT="$value" ;;
      catalog_head) STATE_CATALOG_HEAD="$value" ;;
      applied_head) STATE_APPLIED_HEAD="$value" ;;
      applied_count) STATE_APPLIED_COUNT="$value" ;;
      pending_versions) STATE_PENDING_VERSIONS="$value" ;;
      pending_count) STATE_PENDING_COUNT="$value" ;;
      unexpected_versions) STATE_UNEXPECTED_VERSIONS="$value" ;;
      unexpected_count) STATE_UNEXPECTED_COUNT="$value" ;;
      migration_status) STATE_MIGRATION_STATUS="$value" ;;
      migration_reason) STATE_MIGRATION_REASON="$value" ;;
      duplicate_versions) STATE_DUPLICATE_VERSIONS="$value" ;;
      exact_catalog) STATE_EXACT_CATALOG="$value" ;;
      organizations) STATE_ORGANIZATIONS="$value" ;;
      admins) STATE_ADMINS="$value" ;;
      staff) STATE_STAFF="$value" ;;
      customers) STATE_CUSTOMERS="$value" ;;
      products) STATE_PRODUCTS="$value" ;;
      jobs) STATE_JOBS="$value" ;;
      demo_data) STATE_DEMO_DATA="$value" ;;
    esac
  done <<<"$output"
  [[ "$STATE_CATALOG_COUNT" =~ ^[0-9]+$ && "$STATE_APPLIED_COUNT" =~ ^[0-9]+$ ]] \
    || fail MIGRATION_STATE_INVALID
  [[ "$STATE_PENDING_COUNT" =~ ^[0-9]+$ && "$STATE_UNEXPECTED_COUNT" =~ ^[0-9]+$ ]] \
    || fail MIGRATION_STATE_INVALID
  [[ -n "$STATE_CATALOG_HEAD" && -n "$STATE_EXACT_CATALOG" ]] || fail MIGRATION_STATE_INVALID
  [[ "$STATE_MIGRATION_STATUS" =~ ^(EXACT|PREFIX_WITH_PENDING|DIVERGENT|DATABASE_AHEAD|DUPLICATE_HISTORY|INVALID_CATALOG)$ ]] \
    || fail MIGRATION_STATE_INVALID
  for value in "$STATE_ORGANIZATIONS" "$STATE_ADMINS" "$STATE_STAFF" "$STATE_CUSTOMERS" \
    "$STATE_PRODUCTS" "$STATE_JOBS" "$STATE_DEMO_DATA"; do
    [[ "$value" =~ ^[0-9]+$ ]] || fail MIGRATION_STATE_INVALID
  done
}

capture_data_invariants() {
  BEFORE_ORGANIZATIONS="$STATE_ORGANIZATIONS"
  BEFORE_ADMINS="$STATE_ADMINS"
  BEFORE_STAFF="$STATE_STAFF"
  BEFORE_CUSTOMERS="$STATE_CUSTOMERS"
  BEFORE_PRODUCTS="$STATE_PRODUCTS"
  BEFORE_JOBS="$STATE_JOBS"
  BEFORE_DEMO_DATA="$STATE_DEMO_DATA"
  BEFORE_MIGRATION_HEAD="$STATE_APPLIED_HEAD"
  BEFORE_PENDING_VERSIONS="$STATE_PENDING_VERSIONS"
  BEFORE_PENDING_COUNT="$STATE_PENDING_COUNT"
}

assert_data_invariants_unchanged() {
  [[ "$STATE_ORGANIZATIONS" == "$BEFORE_ORGANIZATIONS" \
    && "$STATE_ADMINS" == "$BEFORE_ADMINS" \
    && "$STATE_STAFF" == "$BEFORE_STAFF" \
    && "$STATE_CUSTOMERS" == "$BEFORE_CUSTOMERS" \
    && "$STATE_PRODUCTS" == "$BEFORE_PRODUCTS" \
    && "$STATE_JOBS" == "$BEFORE_JOBS" \
    && "$STATE_DEMO_DATA" == "$BEFORE_DEMO_DATA" ]] \
    || fail BUSINESS_DATA_INVARIANT_CHANGED
}

derive_health_schema_target() {
  local target="$STATE_CATALOG_HEAD"
  [[ -n "$target" ]] || return 1
  [[ "$target" =~ ^[0-9]{3}_[a-z0-9_]+$ ]] || return 1
  printf '%s\n' "$target"
}

transition_release_sha() {
  local target="${1:-$SHA}"
  [[ "$target" =~ ^[0-9a-f]{40}$ ]] || {
    echo "SERVORA_RELEASE_SHA_TRANSITION_FAILED reason=invalid_target target=${target}" >&2
    return 1
  }

  [[ -f "$APP_ENV_FILE" && ! -L "$APP_ENV_FILE" ]] || {
    echo "SERVORA_RELEASE_SHA_TRANSITION_FAILED reason=env_contract_missing target=${target}" >&2
    return 1
  }

  local current=""
  local current_count=0
  current_count="$(grep -c '^SERVORA_RELEASE_SHA=' "$APP_ENV_FILE" 2>/dev/null || true)"
  if [[ "$current_count" -gt 0 ]]; then
    current="$(grep -E '^SERVORA_RELEASE_SHA=' "$APP_ENV_FILE" | tail -n 1 | cut -d= -f2-)"
  fi

  # Already current and exactly one line — no mutation needed.
  if [[ "$current" == "$target" && "$current_count" -eq 1 ]]; then
    echo "SERVORA_RELEASE_SHA_TRANSITION skipped target=${target} reason=already_current"
    return 0
  fi

  local tmp
  tmp="$(mktemp "$(dirname -- "$APP_ENV_FILE")/.servora-med.env.XXXXXX")" || {
    echo "SERVORA_RELEASE_SHA_TRANSITION_FAILED reason=mktemp_failed target=${target}" >&2
    return 1
  }
  TEMP_FILES+=("$tmp")

  # Preserve all keys except SERVORA_RELEASE_SHA, then append exactly one
  # canonical entry. grep -v exits 1 when no lines remain — treat as success
  # when the file only contained the old SERVORA_RELEASE_SHA line.
  local grep_status=0
  grep -v '^SERVORA_RELEASE_SHA=' "$APP_ENV_FILE" >"$tmp" 2>/dev/null || grep_status=$?
  if [[ "$grep_status" -ne 0 && "$grep_status" -ne 1 ]]; then
    echo "SERVORA_RELEASE_SHA_TRANSITION_FAILED reason=filter_failed target=${target}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  fi
  if [[ "$grep_status" -eq 1 ]]; then
    # Every line was SERVORA_RELEASE_SHA — truncate is intentional
    : >"$tmp"
  fi
  printf 'SERVORA_RELEASE_SHA=%s\n' "$target" >>"$tmp" || {
    echo "SERVORA_RELEASE_SHA_TRANSITION_FAILED reason=write_failed target=${target}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  }

  local new_count
  new_count="$(grep -c '^SERVORA_RELEASE_SHA=' "$tmp" 2>/dev/null || true)"
  if [[ "$new_count" -ne 1 ]]; then
    echo "SERVORA_RELEASE_SHA_TRANSITION_FAILED reason=duplicate_validation target=${target} count=${new_count}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  fi
  if ! grep -F -x "SERVORA_RELEASE_SHA=${target}" "$tmp" >/dev/null 2>&1; then
    echo "SERVORA_RELEASE_SHA_TRANSITION_FAILED reason=target_not_found target=${target}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  fi

  chown root:servora-med "$tmp" 2>/dev/null || {
    echo "SERVORA_RELEASE_SHA_TRANSITION_FAILED reason=chown_failed target=${target}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  }
  chmod 640 "$tmp" 2>/dev/null || {
    echo "SERVORA_RELEASE_SHA_TRANSITION_FAILED reason=chmod_failed target=${target}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  }

  mv -- "$tmp" "$APP_ENV_FILE" 2>/dev/null || {
    echo "SERVORA_RELEASE_SHA_TRANSITION_FAILED reason=rename_failed target=${target}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  }

  # Post-move contract validation
  if [[ "$(stat -c '%U:%G:%a' "$APP_ENV_FILE" 2>/dev/null)" != 'root:servora-med:640' ]]; then
    echo "SERVORA_RELEASE_SHA_TRANSITION_FAILED reason=contract_drift_after_move target=${target}" >&2
    return 1
  fi
  if [[ "$(grep -c '^SERVORA_RELEASE_SHA=' "$APP_ENV_FILE" 2>/dev/null || true)" -ne 1 ]]; then
    echo "SERVORA_RELEASE_SHA_TRANSITION_FAILED reason=duplicate_after_move target=${target}" >&2
    return 1
  fi

  # Secret-safe: log only key and old/new identifiers, never secret values.
  echo "SERVORA_RELEASE_SHA_TRANSITION old=${current:-unset} new=${target}"
  return 0
}

verify_release_identity() {
  local expected="${1:-$SHA}"
  [[ "$expected" =~ ^[0-9a-f]{40}$ ]] || return 1
  local health_body
  health_body="$(curl --fail --silent --show-error --max-time 5 'http://127.0.0.1:3000/api/health' 2>/dev/null)" || return 1
  printf '%s' "$health_body" | grep -F -q "\"releaseSha\":\"${expected}\"" || return 1
  return 0
}

transition_health_schema_version() {
  local target
  target="$(derive_health_schema_target)" || {
    echo "HEALTH_SCHEMA_VERSION_TRANSITION_FAILED reason=invalid_target target=${STATE_CATALOG_HEAD:-unset}" >&2
    return 1
  }

  # Zero-migration: no mutation, preserve old value. This also covers the
  # "failure before migration" path which never reaches this function.
  if [[ "$MIGRATIONS_APPLIED" -eq 0 ]]; then
    echo "HEALTH_SCHEMA_VERSION_TRANSITION skipped target=${target} reason=zero_migrations"
    return 0
  fi

  [[ -f "$APP_ENV_FILE" && ! -L "$APP_ENV_FILE" ]] || {
    echo "HEALTH_SCHEMA_VERSION_TRANSITION_FAILED reason=env_contract_missing target=${target}" >&2
    return 1
  }

  local current=""
  local current_count=0
  current_count="$(grep -c '^HEALTH_SCHEMA_VERSION=' "$APP_ENV_FILE" 2>/dev/null || true)"
  if [[ "$current_count" -gt 0 ]]; then
    current="$(grep -E '^HEALTH_SCHEMA_VERSION=' "$APP_ENV_FILE" | tail -n 1 | cut -d= -f2-)"
  fi

  # Already current and exactly one line — no mutation needed.
  if [[ "$current" == "$target" && "$current_count" -eq 1 ]]; then
    echo "HEALTH_SCHEMA_VERSION_TRANSITION skipped target=${target} reason=already_current"
    return 0
  fi

  local tmp
  tmp="$(mktemp "$(dirname -- "$APP_ENV_FILE")/.servora-med.env.XXXXXX")" || {
    echo "HEALTH_SCHEMA_VERSION_TRANSITION_FAILED reason=mktemp_failed target=${target}" >&2
    return 1
  }
  TEMP_FILES+=("$tmp")

  # Preserve all keys except HEALTH_SCHEMA_VERSION, then append exactly one
  # canonical entry. grep -v exits 1 when no lines remain — treat as success
  # when the file only contained the old HEALTH_SCHEMA_VERSION line.
  local grep_status=0
  grep -v '^HEALTH_SCHEMA_VERSION=' "$APP_ENV_FILE" >"$tmp" 2>/dev/null || grep_status=$?
  if [[ "$grep_status" -ne 0 && "$grep_status" -ne 1 ]]; then
    echo "HEALTH_SCHEMA_VERSION_TRANSITION_FAILED reason=filter_failed target=${target}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  fi
  if [[ "$grep_status" -eq 1 ]]; then
    # Every line was HEALTH_SCHEMA_VERSION — truncate is intentional
    : >"$tmp"
  fi
  printf 'HEALTH_SCHEMA_VERSION=%s\n' "$target" >>"$tmp" || {
    echo "HEALTH_SCHEMA_VERSION_TRANSITION_FAILED reason=write_failed target=${target}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  }

  local new_count
  new_count="$(grep -c '^HEALTH_SCHEMA_VERSION=' "$tmp" 2>/dev/null || true)"
  if [[ "$new_count" -ne 1 ]]; then
    echo "HEALTH_SCHEMA_VERSION_TRANSITION_FAILED reason=duplicate_validation target=${target} count=${new_count}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  fi
  if ! grep -F -x "HEALTH_SCHEMA_VERSION=${target}" "$tmp" >/dev/null 2>&1; then
    echo "HEALTH_SCHEMA_VERSION_TRANSITION_FAILED reason=target_not_found target=${target}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  fi

  chown root:servora-med "$tmp" 2>/dev/null || {
    echo "HEALTH_SCHEMA_VERSION_TRANSITION_FAILED reason=chown_failed target=${target}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  }
  chmod 640 "$tmp" 2>/dev/null || {
    echo "HEALTH_SCHEMA_VERSION_TRANSITION_FAILED reason=chmod_failed target=${target}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  }

  mv -- "$tmp" "$APP_ENV_FILE" 2>/dev/null || {
    echo "HEALTH_SCHEMA_VERSION_TRANSITION_FAILED reason=rename_failed target=${target}" >&2
    rm -f -- "$tmp" 2>/dev/null || true
    return 1
  }

  # Post-move contract validation
  if [[ "$(stat -c '%U:%G:%a' "$APP_ENV_FILE" 2>/dev/null)" != 'root:servora-med:640' ]]; then
    echo "HEALTH_SCHEMA_VERSION_TRANSITION_FAILED reason=contract_drift_after_move target=${target}" >&2
    return 1
  fi
  if [[ "$(grep -c '^HEALTH_SCHEMA_VERSION=' "$APP_ENV_FILE" 2>/dev/null || true)" -ne 1 ]]; then
    echo "HEALTH_SCHEMA_VERSION_TRANSITION_FAILED reason=duplicate_after_move target=${target}" >&2
    return 1
  fi

  # Secret-safe: log only key and old/new identifiers, never secret values.
  echo "HEALTH_SCHEMA_VERSION_TRANSITION old=${current:-unset} new=${target}"
  return 0
}

run_schema_check() {
  local release="$1"
  local error_file
  error_file="$(mktemp)"
  TEMP_FILES+=("$error_file")
  if ! run_release_node "$release" "$release/server/dist/db/schema-check.js" \
    >"$error_file" 2>&1; then
    return 1
  fi
}

verify_backup_artifact() {
  local before_epoch="$1"
  local before_names="${2:-}"
  local candidate candidate_name checksum mode owner_group timestamp backup_dir_mode backup_dir_owner_group
  backup_dir_mode="$(stat -c '%a' "$BACKUP_DIR")"
  backup_dir_owner_group="$(stat -c '%U:%G' "$BACKUP_DIR")"
  [[ "$backup_dir_mode" == 700 && "$backup_dir_owner_group" == 'servora-med:servora-med' ]] \
    || fail BACKUP_DIRECTORY_CONTRACT_INVALID
  candidate="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'servora-med-*.dump' -printf '%T@ %p\n' \
    | sort -n | tail -n 1 | cut -d' ' -f2- || true)"
  [[ -n "$candidate" && -f "$candidate" ]] || fail BACKUP_ARTIFACT_MISSING
  candidate_name="$(basename -- "$candidate")"
  if [[ -n "$before_names" ]] && grep -Fqx -- "$candidate_name" <<<"$before_names"; then
    fail BACKUP_ARTIFACT_NOT_NEW
  fi
  [[ "$(stat -c '%Y' "$candidate")" -ge "$before_epoch" ]] || fail BACKUP_ARTIFACT_NOT_NEW
  checksum="${candidate}.sha256"
  [[ -f "$checksum" && ! -L "$checksum" ]] || fail BACKUP_CHECKSUM_MISSING
  verify_checksum_sidecar "$candidate" "$checksum" BACKUP_CHECKSUM_INVALID BACKUP_CHECKSUM_FAILED
  command -v pg_restore >/dev/null 2>&1 || fail HOST_BOOTSTRAP_REQUIRED_pg_restore
  pg_restore -l "$candidate" >/dev/null 2>&1 || fail BACKUP_ARCHIVE_INVALID
  mode="$(stat -c '%a' "$candidate")"
  owner_group="$(stat -c '%U:%G' "$candidate")"
  timestamp="$(stat -c '%y' "$candidate")"
  [[ "$mode" == 600 && "$owner_group" == 'servora-med:servora-med' ]] \
    || fail BACKUP_ARTIFACT_CONTRACT_INVALID
  VERIFIED_BACKUP_PATH="$candidate"
  echo "BACKUP_ARTIFACT=$candidate_name"
  echo "BACKUP_ARTIFACT_TIMESTAMP=$timestamp"
  echo "BACKUP_ARTIFACT_OWNER_GROUP=$owner_group"
  echo "BACKUP_ARTIFACT_MODE=$mode"
}

run_predeploy_backup() {
  local backup_unit="servora-med-predeploy-backup@${SHA}.service"
  local backup_start backup_started_at backup_completed_at backup_result backup_exit before_names
  before_names="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'servora-med-*.dump' -printf '%f\n' | sort || true)"
  backup_start="$(date +%s)"
  backup_started_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if ! systemctl start "$backup_unit" >/dev/null 2>&1; then
    fail PREDEPLOY_BACKUP_FAILED
  fi
  backup_completed_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  backup_result="$(systemctl show "$backup_unit" -p Result --value)"
  backup_exit="$(systemctl show "$backup_unit" -p ExecMainStatus --value)"
  [[ "$backup_result" == success && "$backup_exit" == 0 ]] || fail PREDEPLOY_BACKUP_FAILED
  verify_backup_artifact "$backup_start" "$before_names"
  echo "PREDEPLOY_BACKUP_UNIT=$backup_unit"
  echo "PREDEPLOY_BACKUP_STARTED_AT=$backup_started_at"
  echo "PREDEPLOY_BACKUP_COMPLETED_AT=$backup_completed_at"
  echo "PREDEPLOY_BACKUP_RESULT=$backup_result"
  echo "PREDEPLOY_BACKUP_EXIT=$backup_exit"
  echo "PREDEPLOY_BACKUP=PASS"
}

write_state() {
  local release="$1"
  local postdeploy_status="$2"
  mkdir -p "$STATE_DIR"
  chown root:root "$STATE_DIR"
  chmod 750 "$STATE_DIR"
  STATE_FILE="${STATE_DIR}/${SHA}.state"
  local temporary
  temporary="$(mktemp "${STATE_DIR}/.${SHA}.state.XXXXXX")"
  TEMP_FILES+=("$temporary")
  cat >"$temporary" <<EOF
sha=${SHA}
old_release=${OLD_RELEASE}
new_release=${release}
migrations_applied=${MIGRATIONS_APPLIED}
postdeploy=${postdeploy_status}
EOF
  chown root:root "$temporary"
  chmod 600 "$temporary"
  sync -f "$temporary"
  mv -- "$temporary" "$STATE_FILE"
  sync -f "$STATE_DIR"
}

r4_read_state() {
  local projection key value missing="" seen=" "
  projection="$(r4_controller deployment-state "$ATTEMPT_ID" "$SHA" "$FQDN")" || fail DEPLOYMENT_STATE_INVALID
  while IFS='=' read -r key value; do
    [[ "$seen" != *" $key "* ]] || fail DEPLOYMENT_STATE_INVALID
    seen+="$key "
    case "$key" in
      OLD_RELEASE) [[ "$value" =~ ^/opt/servora-med/releases/[0-9a-f]{40}$ ]] || fail DEPLOYMENT_STATE_INVALID; OLD_RELEASE="$value" ;;
      MIGRATIONS_APPLIED) [[ "$value" =~ ^[0-9]+$ ]] || fail DEPLOYMENT_STATE_INVALID; MIGRATIONS_APPLIED="$value" ;;
      STATE_MISSING) [[ "$value" == true || "$value" == false ]] || fail DEPLOYMENT_STATE_INVALID; missing="$value" ;;
      *) fail DEPLOYMENT_STATE_INVALID ;;
    esac
  done <<<"$projection"
  [[ "$seen" == ' OLD_RELEASE MIGRATIONS_APPLIED STATE_MISSING ' ]] || fail DEPLOYMENT_STATE_INVALID
  if [[ "$missing" == true ]]; then write_state "$RELEASE_ROOT/$SHA" not_run; fi
}

read_state() {
  STATE_FILE="${STATE_DIR}/${SHA}.state"
  [[ -f "$STATE_FILE" && ! -L "$STATE_FILE" ]] || fail DEPLOYMENT_STATE_MISSING
  [[ "$(stat -c '%U:%G:%a' "$STATE_FILE")" == 'root:root:600' ]] || fail DEPLOYMENT_STATE_INVALID
  # State is written by this root-owned helper and contains no secrets.
  # shellcheck disable=SC1090
  source "$STATE_FILE"
  [[ "${sha:-}" == "$SHA" ]] || fail DEPLOYMENT_STATE_INVALID
  [[ "${new_release:-}" == "$RELEASE_ROOT/$SHA" ]] || fail DEPLOYMENT_STATE_INVALID
  [[ "${migrations_applied:-}" =~ ^[0-9]+$ ]] || fail DEPLOYMENT_STATE_INVALID
  MIGRATIONS_APPLIED="$migrations_applied"
  OLD_RELEASE="${old_release:-}"
}

atomic_switch() {
  local release="$1"
  local temporary="${CURRENT_LINK}.new.$$"
  rm -f -- "$temporary"
  ln -s -- "$release" "$temporary"
  mv -Tf -- "$temporary" "$CURRENT_LINK"
  CURRENT_SWITCHED=true
}

restart_candidate_or_fail() {
  systemctl start "$SERVICE" >/dev/null 2>&1 || return 1
  SERVICE_STOPPED=false
}

rollback_internal() {
  [[ -n "$OLD_RELEASE" ]] || fail ROLLBACK_TARGET_MISSING
  assert_release_dir "$OLD_RELEASE" || fail ROLLBACK_TARGET_INVALID
  verify_platform_access "$RELEASE_ROOT/$SHA" || fail ROLLBACK_PLATFORM_DB_ACCESS_UNVERIFIED
  atomic_switch "$OLD_RELEASE"
  # A rolled-back service must report the restored release, not the failed
  # candidate. Release directories are SHA-named by construction.
  local rollback_sha
  rollback_sha="$(basename -- "$OLD_RELEASE")"
  transition_release_sha "$rollback_sha" || fail ROLLBACK_RELEASE_IDENTITY_FAILED
  systemctl restart "$SERVICE" >/dev/null 2>&1 || fail ROLLBACK_SERVICE_RESTART_FAILED
  SERVICE_STOPPED=false
  CURRENT_SWITCHED=false
  health_gate || fail ROLLBACK_HEALTH_FAILED
  [[ "$(current_release)" == "$OLD_RELEASE" ]] || fail ROLLBACK_POINTER_MISMATCH
  local capability
  capability="$(release_identity_capability "$OLD_RELEASE")"
  case "$capability" in
    CAPABLE)
      verify_release_identity "$rollback_sha" || fail ROLLBACK_IDENTITY_VERIFY_FAILED
      echo "ROLLBACK_IDENTITY_VERIFICATION=CAPABLE_EXACT_SHA"
      ;;
    LEGACY)
      # Pre-identity target: exact pointer, exact env identity, and health
      # availability are verified above. The health releaseSha API does not
      # exist on this target, so exact API verification is explicitly
      # unsupported — never failed, never faked.
      echo "ROLLBACK_IDENTITY_VERIFICATION=LEGACY_PRE_IDENTITY_RELEASE"
      ;;
    *)
      fail ROLLBACK_CAPABILITY_EVIDENCE_INVALID
      ;;
  esac
  echo "ROLLBACK=PASS"
}

# Classifies a rollback target release from immutable artifact evidence:
# CAPABLE (exact health verification mandatory), LEGACY (pre-identity target;
# API verification unsupported), or INVALID (untrustworthy evidence).
# Pure predicate: deterministic, side-effect free, target-release scoped —
# no network, no env override, no git, no mutable host registry, and never
# inferred from the runtime health response.
release_identity_capability() {
  local release="$1"
  local canonical
  canonical="$(cd -- "$release" 2>/dev/null && pwd -P)" || {
    printf 'INVALID\n'
    return 0
  }
  [[ "$canonical" == "$RELEASE_ROOT"/* ]] || {
    printf 'INVALID\n'
    return 0
  }
  local marker="${canonical}/${RELEASE_IDENTITY_CAPABILITY_MARKER}"
  if [[ ! -e "$marker" && ! -L "$marker" ]]; then
    printf 'LEGACY\n'
    return 0
  fi
  [[ -f "$marker" && ! -L "$marker" ]] || {
    printf 'INVALID\n'
    return 0
  }
  local content
  content="$(cat -- "$marker" 2>/dev/null)" || {
    printf 'INVALID\n'
    return 0
  }
  if [[ "$content" == "$RELEASE_IDENTITY_V1_SENTINEL" ]]; then
    printf 'CAPABLE\n'
  else
    printf 'INVALID\n'
  fi
  return 0
}

deploy_phase() {
  PHASE=SOURCE
  require_commands
  validate_sha
  validate_fqdn
  validate_artifact
  assert_env_contract
  assert_host_backup_contract
  local fenced_resume=false binding
  if [[ -n "$ATTEMPT_ID" ]]; then
    [[ "$ALLOW_MIGRATIONS" == true ]] || fail ATTEMPT_REQUIRES_EXPLICIT_MIGRATION_SCOPE
    binding="$(r4_controller match-deploy "$ATTEMPT_ID" "$SHA" "$ARTIFACT_SHA" "$FQDN")" || fail ATTEMPT_DEPLOYMENT_IDENTITY_MISMATCH
    case "$binding" in
      ATTEMPT_DEPLOYMENT_BINDING_PASS) ;;
      $'ATTEMPT_FENCED_RESUME=YES\nATTEMPT_DEPLOYMENT_BINDING_PASS') fenced_resume=true ;;
      *) fail ATTEMPT_DEPLOYMENT_IDENTITY_MISMATCH ;;
    esac
    printf '%s\n' "$binding"
  else
    servora_assert_no_pending_attempt
  fi
  assert_release_dir "$RELEASE_ROOT" || fail RELEASE_ROOT_INVALID
  if [[ "$fenced_resume" == false ]]; then enable_service_for_boot; fi

  PHASE=PREFLIGHT
  OLD_RELEASE="$(current_release)"
  if [[ "$fenced_resume" == false ]]; then assert_service_and_health; fi

  PHASE=PACKAGE
  verify_archive_entries
  verify_artifact_checksum
  if [[ -n "$ATTEMPT_ID" ]]; then
    r4_retain_artifact
    verify_archive_entries
  fi
  stage_release
  local release="$RELEASE_ROOT/$SHA"
  validate_release_tree "$release"
  assert_candidate_backup_contract "$release"
  require_platform_migration_config "$release" || fail PLATFORM_MIGRATION_CREDENTIAL_UNAVAILABLE
  verify_platform_access "$release" || fail PLATFORM_DB_ACCESS_UNVERIFIED

  if [[ -n "$ATTEMPT_ID" ]]; then
    r4_deploy_attempt "$release"
    return
  fi

  PHASE=BACKUP
  run_predeploy_backup

  PHASE=MIGRATION
  read_migration_state "$release"
  local before_applied="$STATE_APPLIED_COUNT"
  capture_data_invariants
  case "$STATE_MIGRATION_STATUS" in
    EXACT)
      ;;
    PREFIX_WITH_PENDING)
      [[ "$ALLOW_MIGRATIONS" == true ]] || fail PENDING_MIGRATIONS_REQUIRE_EXPLICIT_AUTHORIZATION
      ;;
    DIVERGENT|DATABASE_AHEAD|DUPLICATE_HISTORY|INVALID_CATALOG)
      fail MIGRATION_HISTORY_DIVERGED
      ;;
    *)
      fail MIGRATION_STATE_INVALID
      ;;
  esac
  systemctl stop "$SERVICE" >/dev/null 2>&1
  SERVICE_STOPPED=true
  local migration_log
  migration_log="$(mktemp)"
  TEMP_FILES+=("$migration_log")
  if ! run_release_migrations "$release" \
    >"$migration_log" 2>&1; then
    if read_migration_state "$release"; then
      MIGRATIONS_APPLIED=$((STATE_APPLIED_COUNT - before_applied))
    else
      MIGRATIONS_APPLIED=1
    fi
    if [[ "$MIGRATIONS_APPLIED" -eq 0 ]]; then
      verify_platform_access "$release" || fail PLATFORM_DB_ACCESS_UNVERIFIED_SERVICE_STOPPED
      systemctl start "$SERVICE" >/dev/null 2>&1 || true
      SERVICE_STOPPED=false
    fi
    fail MIGRATION_FAILED
  fi
  # A failed post-run state read leaves migration outcome unknown. Keep the
  # service stopped in that case instead of pretending a zero-migration
  # rollback is safe; the successful read below replaces this sentinel.
  MIGRATIONS_APPLIED=1
  read_migration_state "$release"
  MIGRATIONS_APPLIED=$((STATE_APPLIED_COUNT - before_applied))
  assert_data_invariants_unchanged
  [[ "$MIGRATIONS_APPLIED" -ge 0 ]] || fail MIGRATION_STATE_REGRESSED
  [[ "$STATE_PENDING_COUNT" == 0 && "$STATE_UNEXPECTED_COUNT" == 0 \
    && -z "$STATE_PENDING_VERSIONS" && -z "$STATE_UNEXPECTED_VERSIONS" ]] \
    || fail MIGRATION_RESULT_INCOMPATIBLE
  [[ "$STATE_EXACT_CATALOG" == true && "$STATE_MIGRATION_STATUS" == EXACT ]] \
    || fail MIGRATION_HISTORY_DIVERGED
  verify_platform_access "$release" || fail PLATFORM_DB_ACCESS_UNVERIFIED_SERVICE_STOPPED
  # Atomically transition HEALTH_SCHEMA_VERSION to the candidate catalog head
  # (STATE_CATALOG_HEAD, e.g. 041_user_lifecycle_reconciliation) so the
  # subsequent schema-check validates against the post-migration database.
  # Zero-migration preserves the env untouched; failures before this point
  # never reach the transition and therefore preserve the old value.
  transition_health_schema_version || fail HEALTH_SCHEMA_VERSION_TRANSITION_FAILED
  # Every deployment pins the exact candidate SHA as the server release
  # identity (read by /api/health), including zero-migration deploys, so the
  # restarted service can never report a stale release.
  transition_release_sha || fail SERVORA_RELEASE_SHA_TRANSITION_FAILED
  RELEASE_IDENTITY_TRANSITIONED=true
  if ! run_schema_check "$release"; then
    if [[ "$MIGRATIONS_APPLIED" -eq 0 ]]; then
      verify_platform_access "$release" || fail PLATFORM_DB_ACCESS_UNVERIFIED_SERVICE_STOPPED
      # The OLD release is about to be restarted while the pointer still
      # addresses it. Restore OLD release identity FIRST so the running
      # release can never report the failed candidate SHA. If restoration
      # itself fails, stay stopped with an explicit reason instead of
      # starting OLD code under a NEW identity.
      transition_release_sha "$(basename -- "$OLD_RELEASE")" \
        || fail SCHEMA_CHECK_IDENTITY_RESTORE_FAILED
      RELEASE_IDENTITY_TRANSITIONED=false
      systemctl start "$SERVICE" >/dev/null 2>&1 || true
      SERVICE_STOPPED=false
    fi
    fail SCHEMA_CHECK_FAILED
  fi
  echo "SCHEMA_CHECK=PASS"
  echo "MIGRATION_CATALOG_COUNT=$STATE_CATALOG_COUNT"
  echo "MIGRATION_CATALOG_HEAD=$STATE_CATALOG_HEAD"
  echo "MIGRATION_BEFORE_COUNT=$before_applied"
  echo "MIGRATION_BEFORE_HEAD=$BEFORE_MIGRATION_HEAD"
  echo "MIGRATION_PENDING_BEFORE=$BEFORE_PENDING_VERSIONS"
  echo "MIGRATION_PENDING_BEFORE_COUNT=$BEFORE_PENDING_COUNT"
  echo "MIGRATION_AFTER_COUNT=$STATE_APPLIED_COUNT"
  echo "MIGRATION_AFTER_HEAD=$STATE_APPLIED_HEAD"
  echo "MIGRATION_PENDING_AFTER=$STATE_PENDING_VERSIONS"
  echo "MIGRATION_PENDING_AFTER_COUNT=$STATE_PENDING_COUNT"
  echo "MIGRATION_STATUS=$STATE_MIGRATION_STATUS"
  echo "MIGRATION_REASON=$STATE_MIGRATION_REASON"
  echo "MIGRATION_DUPLICATE_VERSIONS=$STATE_DUPLICATE_VERSIONS"
  echo "MIGRATIONS_APPLIED=${MIGRATIONS_APPLIED}"
  echo "PRE_MIGRATION_ORGANIZATIONS=$BEFORE_ORGANIZATIONS"
  echo "PRE_MIGRATION_ADMINS=$BEFORE_ADMINS"
  echo "PRE_MIGRATION_STAFF=$BEFORE_STAFF"
  echo "PRE_MIGRATION_CUSTOMERS=$BEFORE_CUSTOMERS"
  echo "PRE_MIGRATION_PRODUCTS=$BEFORE_PRODUCTS"
  echo "PRE_MIGRATION_JOBS=$BEFORE_JOBS"
  echo "PRE_MIGRATION_DEMO_DATA=$BEFORE_DEMO_DATA"
  echo "POST_MIGRATION_ORGANIZATIONS=$STATE_ORGANIZATIONS"
  echo "POST_MIGRATION_ADMINS=$STATE_ADMINS"
  echo "POST_MIGRATION_STAFF=$STATE_STAFF"
  echo "POST_MIGRATION_CUSTOMERS=$STATE_CUSTOMERS"
  echo "POST_MIGRATION_PRODUCTS=$STATE_PRODUCTS"
  echo "POST_MIGRATION_JOBS=$STATE_JOBS"
  echo "POST_MIGRATION_DEMO_DATA=$STATE_DEMO_DATA"

  PHASE=ACTIVATION
  write_state "$release" not_run
  atomic_switch "$release"
  if ! restart_candidate_or_fail; then
    if [[ "$MIGRATIONS_APPLIED" -eq 0 ]]; then
      rollback_internal
    else
      fail ACTIVATION_SERVICE_START_FAILED_MANUAL_ROLLBACK_REQUIRED
    fi
  fi
  if ! health_gate; then
    if [[ "$MIGRATIONS_APPLIED" -eq 0 ]]; then
      rollback_internal
    else
      fail HEALTH_FAILED_MANUAL_ROLLBACK_REQUIRED
    fi
    fail HEALTH_FAILED
  fi
  if ! verify_release_identity; then
    if [[ "$MIGRATIONS_APPLIED" -eq 0 ]]; then
      # Safe to roll back: no migration was applied. Restore OLD pointer,
      # OLD identity, and OLD service, then still fail the deployment —
      # a rolled-back deploy is a failed deploy, never a success.
      # Roll back only while the candidate is still current: the
      # start/health failure branches above already rolled back and fall
      # through here, and rolling back twice would restart OLD code
      # needlessly.
      if [[ "$CURRENT_SWITCHED" == true ]]; then
        rollback_internal
      fi
    else
      # Migrations were applied: automatic rollback is prohibited by the
      # migration safety contract. Classify explicitly so the operator can
      # distinguish a live/migrated/identity-unverified release from an
      # ordinary failure. Do not touch any other release.
      fail RELEASE_IDENTITY_MISMATCH_MANUAL_ROLLBACK_REQUIRED
    fi
    fail RELEASE_IDENTITY_MISMATCH
  fi
  echo "HEALTH=PASS"
  echo "ACTIVATION=PASS"
  echo "OLD_RELEASE=${OLD_RELEASE}"
  echo "NEW_RELEASE=${release}"
  echo "READY_FOR_BROWSER_SMOKE=YES"
}

r4_retain_artifact() {
  local archive_dir="$STATE_DIR/artifacts" retained="$STATE_DIR/artifacts/$SHA.tar.gz"
  [[ -d "$archive_dir" && ! -L "$archive_dir" \
    && "$(stat -c '%U:%G:%a' "$archive_dir")" == root:root:700 ]] || fail ATTEMPT_ARCHIVE_BOOTSTRAP_REQUIRED
  if [[ -e "$retained" || -L "$retained" ]]; then
    [[ -f "$retained" && ! -L "$retained" && "$(stat -c '%U:%G:%a:%h' "$retained")" == root:root:600:1 \
      && "$(sha256sum "$retained" | cut -d' ' -f1)" == "$ARTIFACT_SHA" ]] || fail ATTEMPT_ARCHIVE_MISMATCH
  else
    local temporary
    temporary="$(mktemp "$archive_dir/.archive.XXXXXX")"
    TEMP_FILES+=("$temporary")
    cp -- "$ARTIFACT" "$temporary"
    chown root:root "$temporary"; chmod 0600 "$temporary"
    [[ "$(sha256sum "$temporary" | cut -d' ' -f1)" == "$ARTIFACT_SHA" ]] || fail ATTEMPT_ARCHIVE_MISMATCH
    sync -f "$temporary"
    ln -- "$temporary" "$retained" || fail ATTEMPT_ARCHIVE_COLLISION
    rm -- "$temporary"; sync -f "$archive_dir"
  fi
  ARTIFACT="$retained"
}

r4_deploy_attempt() {
  local release="$1"
  local admit_output admit_phase=""
  r4_controller probe-old "$ATTEMPT_ID"
  admit_output="$(r4_controller admit "$ATTEMPT_ID")"
  case "$admit_output" in
    ATTEMPT_ADMITTED) ;;
    'ATTEMPT_RESUMED phase=ADMITTED') admit_phase=ADMITTED ;;
    'ATTEMPT_RESUMED phase=BACKED_UP') admit_phase=BACKED_UP ;;
    'ATTEMPT_RESUMED phase=FENCED') admit_phase=FENCED ;;
    *) fail ATTEMPT_ADMISSION_STATE_INVALID ;;
  esac
  R4_ACTIVE=true
  PHASE=BACKUP
  if [[ "$admit_phase" == BACKED_UP || "$admit_phase" == FENCED ]]; then
    # Same-owner resume after the backup was already sealed and verified;
    # the retained receipt was re-checked by the controller before resume.
    echo "PREDEPLOY_BACKUP=PASS"
    echo "PREDEPLOY_BACKUP_RESUMED=RETAINED_RECEIPT_VERIFIED"
  elif [[ "$admit_phase" == ADMITTED && -e "$STATE_DIR/backups/$ATTEMPT_ID-pre.dump" ]]; then
    # An interruption published the sealed dump before its checkpoint write.
    # Adopt the already-sealed bytes after fresh archive validation; a second
    # predeploy backup is never forced by the resume.
    r4_controller adopt-backup "$ATTEMPT_ID" pre
    echo "PREDEPLOY_BACKUP=PASS"
    echo "PREDEPLOY_BACKUP_RESUMED=SEALED_ARTIFACT_ADOPTED"
  else
    run_predeploy_backup
    r4_controller backup-receipt "$ATTEMPT_ID" pre "$VERIFIED_BACKUP_PATH"
  fi
  PHASE=MIGRATION
  if [[ "$admit_phase" != FENCED ]]; then
    r4_controller barrier "$ATTEMPT_ID"
    r4_suppress_restarts
    systemctl stop "$SERVICE"
    SERVICE_STOPPED=true
    r4_controller event "$ATTEMPT_ID" FENCED
  fi
  # The running application may legitimately write after the live preflight.
  # Read SQL again after fencing/stopping; never reuse its cached counts.
  read_migration_state "$release"
  local before_applied="$STATE_APPLIED_COUNT"
  capture_data_invariants
  [[ "$STATE_MIGRATION_STATUS" == PREFIX_WITH_PENDING || "$STATE_MIGRATION_STATUS" == EXACT ]] \
    || fail MIGRATION_HISTORY_DIVERGED
  r4_controller migration-intent "$ATTEMPT_ID" \
    "$BEFORE_ORGANIZATIONS" "$BEFORE_ADMINS" "$BEFORE_STAFF" "$BEFORE_CUSTOMERS" \
    "$BEFORE_PRODUCTS" "$BEFORE_JOBS" "$BEFORE_DEMO_DATA"
  local migration_log
  migration_log="$(r4_controller migration-log-path "$ATTEMPT_ID")"
  (set -o noclobber; : >"$migration_log") || fail MIGRATION_LOG_ALREADY_EXISTS
  # Unknown outcomes remain fenced. A fresh exact OLD/TARGET probe chooses
  # abort versus forward-recovery; never infer rollback from a zero delta.
  local migration_exit=0
  printf 'START_UTC=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >>"$migration_log"
  run_release_migrations "$release" >>"$migration_log" 2>&1 || migration_exit=$?
  printf 'END_UTC=%s\nEXIT_CODE=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$migration_exit" >>"$migration_log"
  sync -f "$migration_log"
  sync -f "$STATE_DIR/logs/$ATTEMPT_ID"
  if [[ "$migration_exit" -ne 0 ]]; then
    fail MIGRATION_FAILED_FENCED_OPERATOR_REVIEW_REQUIRED
  fi
  read_migration_state "$release"
  [[ "$STATE_EXACT_CATALOG" == true && "$STATE_MIGRATION_STATUS" == EXACT ]] || fail MIGRATION_RESULT_INCOMPATIBLE
  MIGRATIONS_APPLIED=$((STATE_APPLIED_COUNT - before_applied))
  [[ "$MIGRATIONS_APPLIED" -ge 0 ]] || fail MIGRATION_STATE_REGRESSED
  assert_data_invariants_unchanged
  verify_platform_access "$release" || fail PLATFORM_DB_ACCESS_UNVERIFIED_FENCED
  PHASE=ACTIVATION
  r4_controller recover "$ATTEMPT_ID"
  # The schema gate must be recorded durably in the journal: recovery re-runs
  # its own fresh check on every re-entry, and smoke/postdeploy/observation
  # cannot proceed from a health checkpoint alone.
  run_schema_check "$release" || fail SCHEMA_CHECK_FAILED_FENCED_OPERATOR_REVIEW_REQUIRED
  r4_controller event "$ATTEMPT_ID" SCHEMA_CHECKED
  write_state "$release" not_run
  echo "SCHEMA_CHECK=PASS"
  echo "MIGRATIONS_APPLIED=$MIGRATIONS_APPLIED"
  echo "MIGRATION_STATUS=$STATE_MIGRATION_STATUS"
  echo "MIGRATION_AFTER_COUNT=$STATE_APPLIED_COUNT"
  echo "MIGRATION_AFTER_HEAD=$STATE_APPLIED_HEAD"
  echo "OLD_RELEASE=$OLD_RELEASE"
  echo "NEW_RELEASE=$release"
  echo "HEALTH=PASS"
  echo "ACTIVATION=PASS"
  echo "READY_FOR_BROWSER_SMOKE=YES"
}

postdeploy_phase() {
  PHASE=POSTDEPLOY_BACKUP
  require_commands
  validate_sha
  validate_fqdn
  assert_env_contract
  if [[ -n "$ATTEMPT_ID" ]]; then
    assert_host_backup_contract
    r4_read_state
    local decision
    decision="$(r4_controller prepare-postdeploy "$ATTEMPT_ID" "$SHA" "$FQDN")"
    if [[ "$decision" == BACKUP_ALREADY_VERIFIED ]]; then
      write_state "$RELEASE_ROOT/$SHA" success
      r4_controller observe "$ATTEMPT_ID"
      echo "POSTDEPLOY_BACKUP=PASS"
      echo "DEPLOYMENT=COMPLETE"
      return
    fi
    [[ "$decision" == BACKUP_REQUIRED ]] || fail POSTDEPLOY_ATTEMPT_INVALID
    R4_ACTIVE=true
  else
    servora_assert_no_pending_attempt
  fi
  if [[ -z "$ATTEMPT_ID" ]]; then read_state; fi
  local release="$RELEASE_ROOT/$SHA"
  [[ "$(current_release)" == "$release" ]] || fail CURRENT_RELEASE_NOT_CANDIDATE
  systemctl is-active --quiet "$SERVICE" || fail CURRENT_SERVICE_NOT_ACTIVE
  health_gate || fail HEALTH_FAILED
  local backup_unit="$POSTDEPLOY_BACKUP_UNIT_NAME"
  local backup_start backup_started_at backup_completed_at backup_result backup_exit before_names
  before_names="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'servora-med-*.dump' -printf '%f\n' | sort || true)"
  backup_start="$(date +%s)"
  backup_started_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if ! systemctl start "$backup_unit" >/dev/null 2>&1; then
    echo "LIVE_BUT_POSTDEPLOY_BACKUP_FAILED sha=${SHA}" >&2
    exit 2
  fi
  backup_completed_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  backup_result="$(systemctl show "$backup_unit" -p Result --value)"
  backup_exit="$(systemctl show "$backup_unit" -p ExecMainStatus --value)"
  [[ "$backup_result" == success && "$backup_exit" == 0 ]] \
    || { echo "LIVE_BUT_POSTDEPLOY_BACKUP_FAILED sha=${SHA}" >&2; exit 2; }
  local verification_output
  if ! verification_output="$(verify_backup_artifact "$backup_start" "$before_names" 2>&1)"; then
    echo "LIVE_BUT_POSTDEPLOY_BACKUP_FAILED sha=${SHA}" >&2
    printf '%s\n' "$verification_output" >&2
    exit 2
  fi
  printf '%s\n' "$verification_output"
  local backup_name
  backup_name="$(awk -F= '$1 == "BACKUP_ARTIFACT" {print $2}' <<<"$verification_output")"
  # The live release must also have published host observation evidence: without
  # it the public backup health projection cannot describe this host's backups.
  if ! verification_output="$(assert_observation_state_contract \
    "$backup_started_at" "$backup_completed_at" 2>&1)"; then
    echo "LIVE_BUT_OBSERVATION_STATE_FAILED sha=${SHA}" >&2
    printf '%s\n' "$verification_output" >&2
    exit 2
  fi
  printf '%s\n' "$verification_output"
  if [[ -n "$ATTEMPT_ID" ]]; then
    r4_controller backup-receipt "$ATTEMPT_ID" post "$BACKUP_DIR/$backup_name"
  fi
  write_state "$release" success
  echo "POSTDEPLOY_BACKUP_UNIT=$backup_unit"
  echo "POSTDEPLOY_BACKUP_STARTED_AT=$backup_started_at"
  echo "POSTDEPLOY_BACKUP_COMPLETED_AT=$backup_completed_at"
  echo "POSTDEPLOY_BACKUP_RESULT=$backup_result"
  echo "POSTDEPLOY_BACKUP_EXIT=$backup_exit"
  echo "POSTDEPLOY_BACKUP=PASS"
  if [[ -n "$ATTEMPT_ID" ]]; then r4_controller observe "$ATTEMPT_ID"; fi
  echo "DEPLOYMENT=COMPLETE"
}

rollback_phase() {
  PHASE=ROLLBACK
  require_commands
  validate_sha
  validate_fqdn
  [[ -z "$ATTEMPT_ID" ]] || fail RECOVERY_ATTEMPT_PENDING
  servora_assert_no_pending_attempt
  read_state
  if [[ "$MIGRATIONS_APPLIED" -ne 0 ]]; then
    fail MIGRATION_APPLIED_MANUAL_ROLLBACK_REQUIRED
  fi
  local release="$RELEASE_ROOT/$SHA"
  [[ "$(current_release)" == "$release" ]] || {
    echo "ROLLBACK=NOT_REQUIRED"
    exit 0
  }
  rollback_internal
  write_state "$release" rolled_back
  echo "ROLLBACK=COMPLETE"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
seen_arguments=" "
while [[ "$#" -gt 0 ]]; do
  [[ "$seen_arguments" != *" $1 "* ]] || fail DUPLICATE_ARGUMENT
  seen_arguments+="$1 "
  case "$1" in
    --phase) PHASE="${2:-}"; shift 2 ;;
    --attempt-id) ATTEMPT_ID="${2:-}"; shift 2 ;;
    --sha) SHA="${2:-}"; shift 2 ;;
    --artifact) ARTIFACT="${2:-}"; shift 2 ;;
    --artifact-sha) ARTIFACT_SHA="${2:-}"; shift 2 ;;
    --fqdn) FQDN="${2:-}"; shift 2 ;;
    --allow-migrations) ALLOW_MIGRATIONS=true; shift ;;
    --help|-h) usage; exit 0 ;;
    *) usage; fail UNKNOWN_ARGUMENT ;;
  esac
done

if [[ -n "$ATTEMPT_ID" ]]; then
  [[ "$ATTEMPT_ID" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$ ]] || fail ATTEMPT_ID_INVALID
fi
[[ "$PHASE" == deploy || "$ALLOW_MIGRATIONS" == false ]] || fail INVALID_MIGRATION_PHASE
# OPS-DEPLOY-002: --allow-migrations without an attempt selects the ordinary
# guarded path (predeploy backup, ordered PREFIX check, invariant capture,
# schema check). It authorizes only pending migrations already in the release.

# The persistent guard precedes lock creation, staging, backup and service work.
# Holding the stable lock below serializes later mutations with bootstrap. The
# second read closes the race with a root-authorized fence closure.
case "$PHASE" in
  deploy|postdeploy|rollback|forward-recovery|pre-migration-abort|attempt-preflight) bootstrap_management_guard ;;
  *) usage; fail INVALID_PHASE ;;
esac
case "$PHASE" in
  deploy|postdeploy|rollback|forward-recovery|pre-migration-abort|attempt-preflight) acquire_host_lock ;;
  *) usage; fail INVALID_PHASE ;;
esac
bootstrap_management_guard

case "$PHASE" in
  attempt-preflight)
    [[ -n "$ATTEMPT_ID" && -z "$SHA$ARTIFACT$ARTIFACT_SHA$FQDN" && "$ALLOW_MIGRATIONS" == false ]] || fail RECOVERY_ARGUMENTS_INVALID
    require_commands
    assert_env_contract
    assert_host_backup_contract
    r4_controller preflight "$ATTEMPT_ID"
    ;;
  forward-recovery|pre-migration-abort)
    [[ "$ATTEMPT_ID" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$ \
      && -z "$SHA$ARTIFACT$ARTIFACT_SHA$FQDN" && "$ALLOW_MIGRATIONS" == false ]] \
      || fail RECOVERY_ARGUMENTS_INVALID
    r4_recovery_phase
    ;;
  deploy)
    [[ -n "$SHA" && -n "$ARTIFACT" && -n "$ARTIFACT_SHA" && -n "$FQDN" ]] || { usage; fail MISSING_ARGUMENT; }
    deploy_phase
    ;;
  postdeploy)
    [[ -n "$SHA" && -n "$FQDN" ]] || { usage; fail MISSING_ARGUMENT; }
    postdeploy_phase
    ;;
  rollback)
    [[ -n "$SHA" && -n "$FQDN" ]] || { usage; fail MISSING_ARGUMENT; }
    rollback_phase
    ;;
  *) usage; fail INVALID_PHASE ;;
esac
fi
