#!/usr/bin/env bash
# Isolated installed-release rehearsal for the PM release (synthetic data).
# Runs as root inside a disposable linux/amd64 container. Never touches
# production; no production data, passwords or connection details.
#
#   /artifacts  (ro)  CI release packages + .sha256 sidecars (R1 and candidate)
#   /rehearsal  (ro)  this script, rehearsal-api.mjs, rehearsal-sbk.mjs
#   /out        (rw)  evidence (no secrets)
#
# Env: R1_SHA, CANDIDATE_SHA.
set -Eeuo pipefail
umask 077
: "${R1_SHA:?}" "${CANDIDATE_SHA:?}"
OUT=/out
WORK=/work
RESULTS="$OUT/results.jsonl"
mkdir -p "$WORK" "$OUT"
: > "$RESULTS"
PGBIN=/usr/lib/postgresql/17/bin
RELEASES=/opt/servora-med/releases

log() { printf '%s %s\n' "$(date -u +%H:%M:%SZ)" "$*" | tee -a "$OUT/rehearsal.log"; }
FAILED=0
result() { # id status detail
  [[ "$2" == PASS ]] || FAILED=1
  printf '{"id":"%s","status":"%s","detail":%s}\n' "$1" "$2" "$(node -e 'console.log(JSON.stringify(process.argv[1]))' "$3")" >> "$RESULTS"
  log "RESULT $1 $2 — $3"
}
trap 'result ABORT FAIL "line $LINENO: $BASH_COMMAND"' ERR
# Cleanup always runs; any FAIL/ABORT makes the exit code non-zero.
cleanup() {
  local code=$?
  trap - ERR
  cp /var/lib/postgresql/server.log "$OUT/postgres.log" 2>/dev/null || true
  [[ -n "${SERVER_PID:-}" ]] && kill "$SERVER_PID" 2>/dev/null || true
  [[ -f /var/lib/postgresql/data/postmaster.pid ]] && runuser -u postgres -- "$PGBIN/pg_ctl" -D /var/lib/postgresql/data -m fast stop >/dev/null 2>&1 || true
  if [[ "$code" -eq 0 && "$FAILED" -ne 0 ]]; then code=1; fi
  log "exit=$code failed=$FAILED"
  exit "$code"
}
trap cleanup EXIT
if env | grep -q '^BR7_DIAG'; then echo "diagnostic switches are not accepted here" >&2; exit 2; fi

# --- host bootstrap -----------------------------------------------------------
log "host: $(uname -m) node $(node --version) $($PGBIN/postgres --version)"
groupadd -f servora-med
id servora-med >/dev/null 2>&1 || useradd -r -g servora-med -d /var/lib/servora-med -s /usr/sbin/nologin servora-med
install -d -o servora-med -g servora-med -m 0750 /var/lib/servora-med /var/lib/servora-med/backups /var/log/servora-med
install -d -o root -g root -m 0755 /opt /opt/servora-med "$RELEASES"

# --- 1. package checksums -----------------------------------------------------
( cd /artifacts && sha256sum -c "servora-med-$R1_SHA.tar.gz.sha256" "servora-med-$CANDIDATE_SHA.tar.gz.sha256" ) | tee -a "$OUT/rehearsal.log"
result PKG_CHECKSUM PASS "R1 and candidate sidecars verify (sha256sum -c); artifact names carry the exact source SHAs"

# --- 2. PostgreSQL 17 cluster (legacy single-role, like production) -----------
DBPW="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
LOADERPW="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
install -d -o postgres -g postgres -m 0700 /var/lib/postgresql/data
install -d -o postgres -g postgres -m 2775 /var/run/postgresql
runuser -u postgres -- "$PGBIN/initdb" -D /var/lib/postgresql/data --auth-local=peer --auth-host=scram-sha-256 -E UTF8 --locale=C.UTF-8 >/dev/null
runuser -u postgres -- "$PGBIN/pg_ctl" -D /var/lib/postgresql/data -o "-c listen_addresses=127.0.0.1 -p 5432" -l /var/lib/postgresql/server.log -w start >/dev/null
psql_admin() { runuser -u postgres -- psql -v ON_ERROR_STOP=1 -qAt "$@"; }
psql_admin -c "CREATE ROLE servora_med_app LOGIN PASSWORD '$DBPW'" -c "CREATE DATABASE servora_med OWNER servora_med_app"
psql_admin -c "CREATE ROLE servora_restore LOGIN CREATEDB PASSWORD '$LOADERPW'"
APP_URL="postgresql://servora_med_app:$DBPW@127.0.0.1:5432/servora_med"
LOADER_ADMIN_URL="postgresql://servora_restore:$LOADERPW@127.0.0.1:5432/postgres"
printf '127.0.0.1:5432:*:servora_med_app:%s\n127.0.0.1:5432:*:servora_restore:%s\n' "$DBPW" "$LOADERPW" > /var/lib/servora-med/.pgpass
chown servora-med:servora-med /var/lib/servora-med/.pgpass; chmod 0600 /var/lib/servora-med/.pgpass
cp /var/lib/servora-med/.pgpass /root/.pgpass; chmod 0600 /root/.pgpass
result PG_CLUSTER PASS "PostgreSQL 17 cluster, legacy single-role owner servora_med_app"

# --- release install (production stage_release layout) ------------------------
release_content_manifest() { # verbatim from ops/scripts/deploy-production-host.sh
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
install_release() {
  local sha="$1" tarball="/artifacts/servora-med-$1.tar.gz" staging
  staging="$(mktemp -d "$RELEASES/.staging-$sha.XXXXXX")"
  tar --extract --gzip --file "$tarball" --directory "$staging" --no-same-owner --no-same-permissions --no-overwrite-dir
  cut -d' ' -f1 "$tarball.sha256" > "$staging/.servora-release-artifact.sha256"
  chown -R root:servora-med "$staging"; chmod -R o-rwx "$staging"; chmod -R g-w "$staging"; chmod -R g+rX "$staging"
  find "$staging/ops/scripts" -type f -exec chmod g+rx {} +
  release_content_manifest "$staging" > "$staging/.servora-release-content.sha256"
  chown root:root "$staging"/.servora-release-*.sha256; chmod 600 "$staging"/.servora-release-*.sha256
  chmod 0755 "$staging"
  # The web build embeds its source SHA (production-dist smoke); bind it.
  grep -rqF "$sha" "$staging/web/dist" || { echo "web/dist does not carry $sha"; return 1; }
  mv "$staging" "$RELEASES/$sha"
  test ! -e "$RELEASES/$sha/server/dist/db/platform-db-access.version" || { echo "unexpected platform marker"; return 1; }
}

ENV_FILE=/etc/servora-med/servora-med.env
# Production runs WEB_PUSH_ENABLED=true; the rehearsal uses a throwaway VAPID
# pair generated here (no subscriptions exist in the synthetic data).
read -r VAPID_PUBLIC VAPID_PRIVATE < <(node -e 'const c=require("crypto").createECDH("prime256v1");c.generateKeys();console.log(c.getPublicKey("base64url"),c.getPrivateKey("base64url"))')
write_env() { # sha schema pmFlag
  install -d -o root -g servora-med -m 0750 /etc/servora-med
  cat > "$ENV_FILE" <<EOF
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
LOG_LEVEL=info
CORS_ORIGIN=https://opnex-rehearsal.invalid
DATABASE_URL=$APP_URL
TRUSTED_PROXY=loopback
HEALTH_SCHEMA_VERSION=$2
SERVORA_RELEASE_SHA=$1
OVERDUE_SCANNER_ENABLED=true
OVERDUE_REMINDER_ENABLED=true
JOB_ASSIGNMENT_WINDOW_ENABLED=true
LATENESS_ALERTS_ENABLED=true
CALENDAR_ENABLED=true
MESSAGING_ENABLED=true
OVERVIEW_DASHBOARD_ENABLED=true
ACTION_SCOPED_GEOLOCATION_ENABLED=true
REVERSE_GEOCODER_PROVIDER=google
GOOGLE_GEOCODING_API_KEY=rehearsal-unused-key
DEMO_DATA_CREATION_ENABLED=false
BACKUP_ENABLED=false
BACKUP_WORKER_ENABLED=false
WEB_PUSH_ENABLED=true
WEB_PUSH_VAPID_SUBJECT=mailto:rehearsal@opnex-rehearsal.invalid
WEB_PUSH_VAPID_PUBLIC_KEY=$VAPID_PUBLIC
WEB_PUSH_VAPID_PRIVATE_KEY=$VAPID_PRIVATE
PAST_MEETING_RECOVERY_ENABLED=$3
EOF
  chown root:servora-med "$ENV_FILE"; chmod 0640 "$ENV_FILE"
}
as_app() { runuser -u servora-med -- env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/var/lib/servora-med bash -c "set -a; . $ENV_FILE; set +a; $*"; }
SERVER_PID=""
start_server() {
  local sha="$1"
  runuser -u servora-med -- env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/var/lib/servora-med \
    bash -c "set -a; . $ENV_FILE; set +a; cd $RELEASES/$sha/server && exec node dist/index.js" >> "$OUT/server-$sha.log" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 120); do
    if node -e 'fetch("http://127.0.0.1:3000/api/health").then(r=>r.json()).then(b=>{if(b.status!=="ok")process.exit(1);console.log(b.releaseSha)}).catch(()=>process.exit(1))' > "$WORK/health" 2>/dev/null; then
      return 0
    fi
    sleep 1
  done
  echo "server did not become healthy"; tail -20 "$OUT/server-$sha.log"; return 1
}
stop_server() { kill "$SERVER_PID"; wait "$SERVER_PID" 2>/dev/null || true; SERVER_PID=""; }
api() { REHEARSAL_BASE_URL=http://127.0.0.1:3000 REHEARSAL_ORIGIN=https://opnex-rehearsal.invalid node /rehearsal/rehearsal-api.mjs "$1" "$WORK/state.json"; }
counts() { psql "$1" -qAt -c "SELECT (SELECT count(*) FROM schema_migrations)||'/'||(SELECT max(version) FROM schema_migrations)||' users='||(SELECT count(*) FROM users)||' jobs='||(SELECT count(*) FROM job_cards)||' activities='||(SELECT count(*) FROM job_card_activity_logs)||' requests='||(SELECT count(*) FROM job_card_change_requests)"; }
backup_now() { # sha trigger -> prints dump path
  runuser -u servora-med -- env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/var/lib/servora-med \
    BACKUP_DIR=/var/lib/servora-med/backups OPS_LOG=/var/log/servora-med/backup-ops.log \
    PGHOST=127.0.0.1 PGPORT=5432 PGUSER=servora_med_app PGDATABASE=servora_med PGPASSFILE=/var/lib/servora-med/.pgpass \
    bash "$RELEASES/$1/ops/scripts/backup-postgres.sh" "--trigger=$2" >> "$OUT/backup.log" 2>&1
  ls -t /var/lib/servora-med/backups/*.dump | head -1
}
restore_rehearsal() { # release dump target
  env TARGET_PGHOST=127.0.0.1 TARGET_PGPORT=5432 TARGET_PGUSER=servora_restore TARGET_PGDATABASE="$3" \
    PRODUCTION_PGHOST=production.invalid PRODUCTION_PGDATABASE=servora_med OPS_LOG="$OUT/restore-ops.log" PGPASSFILE=/root/.pgpass \
    bash "$RELEASES/$1/ops/scripts/restore-rehearsal.sh" "$2" --i-accept-destructive-restore --keep >> "$OUT/restore.log" 2>&1
}

# --- 3. R1 install, 081 baseline and synthetic data ----------------------------
install_release "$R1_SHA"
write_env "$R1_SHA" 081_user_avatars false
as_app "cd $RELEASES/$R1_SHA/server && node dist/db/migrate.js" >> "$OUT/migrate-r1.log" 2>&1
as_app "cd $RELEASES/$R1_SHA/server && node dist/db/schema-check.js" >> "$OUT/schema-r1.log" 2>&1
ADMINPW="Adm$(head -c 9 /dev/urandom | od -An -tx1 | tr -d ' \n')!A7"
as_app "cd $RELEASES/$R1_SHA/server && BOOTSTRAP_ORGANIZATION_NAME='Prova Diş Deposu' BOOTSTRAP_ADMIN_NAME='Prova Yönetici Admin' BOOTSTRAP_ADMIN_EMAIL=admin@rehearsal.invalid BOOTSTRAP_ADMIN_PASSWORD='$ADMINPW' node dist/db/bootstrap-admin.js" >> "$OUT/bootstrap.log" 2>&1
printf '{"accounts":{"admin":{"email":"admin@rehearsal.invalid","password":"%s"}}}' "$ADMINPW" > "$WORK/state.json"
start_server "$R1_SHA"
test "$(cat "$WORK/health")" = "$R1_SHA"
api seed | tee -a "$OUT/api.log"
stop_server
result R1_BASELINE PASS "R1 $R1_SHA installed, migrated to 081, schema-check OK, synthetic org/users/meetings/request seeded via API: $(counts "$APP_URL")"

# --- 4. predeploy backup (production producer) + restore rehearsal --------------
PRE_DUMP="$(backup_now "$R1_SHA" predeploy)"
( cd "$(dirname "$PRE_DUMP")" && sha256sum -c "$(basename "$PRE_DUMP").sha256" ) >> "$OUT/rehearsal.log"
restore_rehearsal "$R1_SHA" "$PRE_DUMP" servora_med_restore_081
PRE_SRC="$(counts "$APP_URL")"
PRE_DST="$(counts "postgresql://servora_restore:$LOADERPW@127.0.0.1:5432/servora_med_restore_081")"
test "$PRE_SRC" = "$PRE_DST"
result BACKUP_PREDEPLOY PASS "backup-postgres.sh --trigger=predeploy; sidecar OK; restore-rehearsal.sh into disposable DB; counts equal ($PRE_DST)"

# --- 5. candidate install, 081 -> 082 migration, schema check, platform v5 -----
install_release "$CANDIDATE_SHA"
write_env "$CANDIDATE_SHA" 082_past_meeting_recovery false
as_app "cd $RELEASES/$CANDIDATE_SHA/server && node dist/db/migrate.js" > "$OUT/migrate-candidate.log" 2>&1
grep -q "082_past_meeting_recovery" "$OUT/migrate-candidate.log"
as_app "cd $RELEASES/$CANDIDATE_SHA/server && node dist/db/schema-check.js" > "$OUT/schema-candidate.log" 2>&1
result MIGRATION_081_082 PASS "candidate migrate applied 082 only; schema-check OK; $(counts "$APP_URL")"
as_app "cd $RELEASES/$CANDIDATE_SHA/server && PLATFORM_LEGACY_RUNTIME_ROLE=servora_med_app node dist/db/platform-access-cli.js verify-legacy-rollback" > "$OUT/platform-v5.log" 2>&1
grep -q "LEGACY_ROLLBACK_PASS" "$OUT/platform-v5.log"
result PLATFORM_V5_LEGACY PASS "platform-access-cli verify-legacy-rollback at head 082 (v5): $(grep -o 'PLATFORM_DB_ACCESS=[A-Z_]*' "$OUT/platform-v5.log" | head -1)"

# --- 6. candidate runtime: PM flag off, then on (acceptance only) ---------------
start_server "$CANDIDATE_SHA"
test "$(cat "$WORK/health")" = "$CANDIDATE_SHA"
api check-flag-off | tee -a "$OUT/api.log"
stop_server
result PM_FLAG_OFF PASS "candidate health releaseSha=$CANDIDATE_SHA; PM DTO false; POST 409 PAST_MEETING_RECOVERY_DISABLED"
write_env "$CANDIDATE_SHA" 082_past_meeting_recovery true
start_server "$CANDIDATE_SHA"
api record | tee -a "$OUT/api.log"
stop_server
PM_ROW="$(psql "$APP_URL" -qAt -c "SELECT status||' started='||coalesce(started_at::text,'NULL')||' retro='||(retrospective_recorded_at IS NOT NULL) FROM job_cards WHERE title='Prova geçmiş görüşme'")"
PM_ACT="$(psql "$APP_URL" -qAt -c "SELECT count(*) FILTER (WHERE event_type='JOB_PAST_MEETING_RECORDED')||'/'||count(*) FILTER (WHERE event_type='JOB_STARTED') FROM job_card_activity_logs a JOIN job_cards j ON j.id=a.job_card_id WHERE j.title='Prova geçmiş görüşme'")"
PM_LATE="$(psql "$APP_URL" -qAt -c "SELECT coalesce(string_agg(delay_type||':'||(recovered_at IS NOT NULL),','),'none') FROM job_card_overdue_incidents i JOIN job_cards j ON j.id=i.job_card_id WHERE j.title='Prova geçmiş görüşme'")"
echo "$PM_ROW" | grep -q "^IN_PROGRESS started=NULL retro=true$"
test "$PM_ACT" = "1/0"
result PM_FLAG_ON_RECORD PASS "flag on: staff recorded the seeded past meeting; $PM_ROW; recorded/started activities=$PM_ACT; LATE_START=$PM_LATE"
write_env "$CANDIDATE_SHA" 082_past_meeting_recovery false

# --- 7. postdeploy backup + restore rehearsal on 082 ----------------------------
POST_DUMP="$(backup_now "$CANDIDATE_SHA" postdeploy)"
( cd "$(dirname "$POST_DUMP")" && sha256sum -c "$(basename "$POST_DUMP").sha256" ) >> "$OUT/rehearsal.log"
restore_rehearsal "$CANDIDATE_SHA" "$POST_DUMP" servora_med_restore_082
POST_SRC="$(counts "$APP_URL")"
POST_DST="$(counts "postgresql://servora_restore:$LOADERPW@127.0.0.1:5432/servora_med_restore_082")"
test "$POST_SRC" = "$POST_DST"
runuser -u servora-med -- env -i PATH=/usr/local/bin:/usr/bin:/bin NODE_ENV=production HEALTH_SCHEMA_VERSION=082_past_meeting_recovery \
  DATABASE_URL="postgresql://servora_restore:$LOADERPW@127.0.0.1:5432/servora_med_restore_082" \
  bash -c "cd $RELEASES/$CANDIDATE_SHA/server && node dist/db/schema-check.js" > "$OUT/schema-restored-082.log" 2>&1
result BACKUP_POSTDEPLOY PASS "backup-postgres.sh --trigger=postdeploy; restore-rehearsal.sh; counts equal ($POST_DST); candidate schema-check on restored DB OK"

# --- 8. BR7 exact restore from the installed release catalog --------------------
br7() { # source release target
  # Run from the candidate's server directory, as the BR7 runbook does: the
  # restore workspace must not lie under the current working directory.
  cd "$RELEASES/$CANDIDATE_SHA/server"
  RESTORE_TARGET_DATABASE_URL="$LOADER_ADMIN_URL" RESTORE_EVIDENCE_DIR="$WORK/br7-evidence" RESTORE_WORKSPACE_ROOT="$WORK/br7-ws" \
    PRODUCTION_DATABASE_URL="postgresql://production.invalid:5432/servora_med" \
    node "$RELEASES/$CANDIDATE_SHA/server/dist/cli/servora-backup.js" restore "$1" --target-db "$3" --release "$2" \
    --mode disaster-recovery --i-accept-destructive-restore
}
install -d -m 0700 "$WORK/sbk" "$WORK/br7-evidence" "$WORK/br7-ws"
SBK_082="$(DATABASE_URL="$APP_URL" node /rehearsal/rehearsal-sbk.mjs "$RELEASES/$CANDIDATE_SHA" "$WORK/sbk" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s.trim().split("\n").pop()).packagePath))')"
if br7 "$SBK_082" "$CANDIDATE_SHA" servora_dr_082 > "$OUT/br7-082.log" 2>&1 && grep -q READY_FOR_CUTOVER "$OUT/br7-082.log"; then
  result BR7_EXACT_082 PASS "BR7 restore of a candidate-engine package with --release candidate: READY_FOR_CUTOVER; $(counts "postgresql://servora_restore:$LOADERPW@127.0.0.1:5432/servora_dr_082")"
else
  result BR7_EXACT_082 FAIL "see br7-082.log"
fi
# 081 generation: R1 engine package from the restored 081 copy, exact to R1; refused for the candidate.
SBK_081="$(DATABASE_URL="postgresql://servora_restore:$LOADERPW@127.0.0.1:5432/servora_med_restore_081" node /rehearsal/rehearsal-sbk.mjs "$RELEASES/$R1_SHA" "$WORK/sbk" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s.trim().split("\n").pop()).packagePath))')"
if br7 "$SBK_081" "$R1_SHA" servora_dr_081 > "$OUT/br7-081.log" 2>&1 && grep -q READY_FOR_CUTOVER "$OUT/br7-081.log"; then
  result BR7_EXACT_081 PASS "BR7 restore of an R1-engine 081 package with --release R1: READY_FOR_CUTOVER"
else
  result BR7_EXACT_081 FAIL "see br7-081.log"
fi
if br7 "$SBK_081" "$CANDIDATE_SHA" servora_dr_081_wrong > "$OUT/br7-081-on-candidate.log" 2>&1; then
  result BR7_081_ON_CANDIDATE_REJECTED FAIL "an 081 package restored with --release candidate"
elif grep -q "backup does not match the verified recovery release" "$OUT/br7-081-on-candidate.log"; then
  result BR7_081_ON_CANDIDATE_REJECTED PASS "081 package refused with --release candidate: backup does not match the verified recovery release"
else
  result BR7_081_ON_CANDIDATE_REJECTED FAIL "refused for an unexpected reason; see br7-081-on-candidate.log"
fi

log "done"
