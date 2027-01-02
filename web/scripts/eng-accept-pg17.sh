#!/usr/bin/env bash
# From the repository root after building both packages. PostgreSQL 17 tools
# and Node 22 on PATH. The only cluster used is initialized by this script.
set -euo pipefail
umask 077
if (( $# )); then
  [[ $# == 1 && $1 == --isolated-v2 ]] || exit 2
  if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
    clean=$(mktemp -d /tmp/eng-home.XXXXXXXX)
    trap 'rm -r -- "${clean:?}"' EXIT
    # The child shell expands its own positional argument.
    # shellcheck disable=SC2016
    env -i PATH="$PATH" HOME="$clean" TMPDIR=/tmp LANG=C.UTF-8 LC_ALL=C.UTF-8 TZ=UTC \
      ENG_EVIDENCE_PARENT="${ENG_EVIDENCE_PARENT:-/tmp}" \
      JCID_BROWSER_EXECUTABLE="${JCID_BROWSER_EXECUTABLE:-}" \
      bash -c 'source "$1" --isolated-v2' bash "$0"
    exit
  fi
  command -v lsof >/dev/null
  node --input-type=module <<'JS'
import { createServer } from 'node:net';
for (const port of [55411,55412,55413,55414,55415,55416,55419]) {
  const server = createServer();
  await new Promise((ok,fail) => server.once('error',fail).listen(port,'127.0.0.1',ok));
  await new Promise(ok => server.close(ok));
}
JS
  # Seven synthetic employees, two managers and an admin authenticate from one loopback IP.
  export LOGIN_RATE_LIMIT_MAX=10
  for root in . server web; do
    for file in .env .env.local .env.production .env.production.local .env.test .env.test.local; do
      test ! -e "$root/$file"
    done
  done
fi
test -f server/dist/index.js && test -f web/dist/index.html || exit 1
test ! -e server/.env
test ! -e web/.env
unset PGHOSTADDR PGSERVICE PGOPTIONS PGDATABASE PGHOST PGUSER PGPORT PGPASSWORD
[[ "$(postgres --version)" == *" 17."* ]]
ENG_UI_OUTPUT=$(mktemp -d "${ENG_EVIDENCE_PARENT:-/tmp}/eng-evidence.XXXXXXXX")
export ENG_UI_OUTPUT
echo "Evidence $ENG_UI_OUTPUT"
dir=$(mktemp -d "${TMPDIR:-/tmp}/eng-pg17.XXXXXXXX")
unset apipid activepid pausedpid
stop_eng() {
  local pid
  for pid in "${activepid:-}" "${pausedpid:-}"; do
    if [[ -n "$pid" ]]; then
      kill "$pid" 2>/dev/null || :
      wait "$pid" || :
    fi
  done
  unset activepid pausedpid
}
cleanup() {
  stop_eng
  if test -n "${apipid:-}"; then
    kill "$apipid" 2>/dev/null || :
    wait "$apipid" || :
  fi
  if test -f "$dir/db/postmaster.pid"; then pg_ctl -D "$dir/db" -m fast -w stop; fi
  if test ! -e "$dir/db/postmaster.pid"; then rm -r -- "${dir:?}"; fi
}
trap cleanup EXIT
export LC_ALL="${LC_ALL:-C.UTF-8}"
pass=$(openssl rand -hex 24)
initdb --locale=C.UTF-8 -E UTF8 -U platform_pg_admin --pwfile=<(echo "$pass") -A scram-sha-256 -D "$dir/db" >/dev/null
pg_ctl -D "$dir/db" -l "$dir/pg.log" -o "-h 127.0.0.1 -p 55419 -k $dir" -w start
url="postgresql://platform_pg_admin:$pass@127.0.0.1:55419/postgres"
cd server
# Use the complete numbered catalog shipped with the server.
export ENG_FIXTURE_CATALOG="$PWD/dist/db/migrations"
export TZ=UTC XDG_CONFIG_HOME="$dir/config" TEST_DB_ADMIN_URL="$url"
FAIL_RECEIPT_ID=$(node -p "crypto.randomUUID()")
ROLE_PASSWORD=$(openssl rand -hex 20)
export FAIL_RECEIPT_ID ROLE_PASSWORD
node --input-type=module <<'JS'
import { Client, Pool } from 'pg';
import { runMigrations } from './dist/db/migrate-runner.js';
import { PostgresMigrationStore } from './dist/db/index.js';
import assert from 'node:assert/strict';
import { configurePlatformAccess, platformDatabaseIdentity } from './dist/db/platform-access.js';
import { loadMigrationCatalog } from './dist/db/migration-catalog.js';
const admin = new Client({connectionString:process.env.TEST_DB_ADMIN_URL});
await admin.connect();
await admin.query('CREATE ROLE eng_owner NOLOGIN NOINHERIT');
await admin.query('CREATE DATABASE servora_med_test_eng_accept856 OWNER eng_owner');
await admin.end();
const url = new URL(process.env.TEST_DB_ADMIN_URL);
url.pathname='/servora_med_test_eng_accept856';
const owner = new Pool({connectionString:url.href,options:'-c role=eng_owner'});
await runMigrations({ migrationsDirectory:process.env.ENG_FIXTURE_CATALOG,store:new PostgresMigrationStore(owner),logger:{info(){},error:console.error}});
await owner.end();
const db = new Client({connectionString:url.href});
await db.connect();
try {
 const database='servora_med_test_eng_accept856';
 const roles={owner:'eng_owner',runtime:'eng_runtime',migrator:'eng_migrator'};
 const previousOwner='eng_owner';
 const {rows:[check]}=await db.query('SELECT current_database() AS db,current_user AS role');
 if(check.db!==database||check.role!=='platform_pg_admin') throw Error('Wrong DB');
 await db.query(`CREATE ROLE eng_guard NOLOGIN NOINHERIT;
 CREATE ROLE eng_migrator LOGIN NOINHERIT; GRANT eng_owner TO eng_migrator WITH INHERIT FALSE;
 CREATE ROLE eng_runtime LOGIN NOINHERIT PASSWORD '${process.env.ROLE_PASSWORD}'`);
 const expectedVersions=(await loadMigrationCatalog(process.env.ENG_FIXTURE_CATALOG)).entries.map(e=>e.version);
 assert.equal(expectedVersions.at(-1),'090_eng_visit_ledger');
 await configurePlatformAccess(db,{database,roles,previousOwner,expectedVersions,
   profile:{kind:'v5b',guard:'eng_guard',profileVersion:3},expectedIdentity:await platformDatabaseIdentity(db)});
 console.log('Verified V5b profile 3 before FP-15',expectedVersions.at(-1));
} finally {await db.end()}
JS
export TEST_DATABASE_URL="postgresql://eng_runtime:$ROLE_PASSWORD@127.0.0.1:55419/servora_med_test_eng_accept856"
unset ROLE_PASSWORD TEST_DB_ADMIN_URL

# Keep the expired-open fixture stable during whole-database effect comparisons.
# Leave assignment checks active and move only the background poll beyond this run.
export JOB_ASSIGNMENT_OFFER_EXPIRY_POLL_INTERVAL_MS=3600000
export DATABASE_URL="$TEST_DATABASE_URL" NODE_ENV=test HOST=127.0.0.1 PORT=55411 CORS_ORIGIN=http://127.0.0.1:55412 JOB_ASSIGNMENT_WINDOW_ENABLED=true LATENESS_ALERTS_ENABLED=true LOG_LEVEL=error CALENDAR_ENABLED=false
node --input-type=module <<'JS'
import { Pool } from 'pg';
import { checkLedgerAccess } from '../web/scripts/eng-accept-access.mjs';
import { takeOverInstallationModules } from './dist/modules/installation-modules/takeover.js';
const db=new Pool({connectionString:process.env.DATABASE_URL});
const {rows:[row]}=await db.query("select current_database() as db, current_setting('server_version_num') as ver");
if(row.db!=='servora_med_test_eng_accept856'||!row.ver.startsWith('17'))throw Error('unexpected test DB');
console.log('PG17 isolated database verified');
await checkLedgerAccess(db);
await takeOverInstallationModules(db,{OVERVIEW:false,MESSAGING:false,JOB_OUTCOME_REVIEW:true,PAST_MEETING_RECOVERY:true});
await db.end();
JS
secret=$(openssl rand -hex 14)
export F4_SEED_PASSWORD="Aa9!$secret"
DATABASE_URL="${url%/postgres}/servora_med_test_eng_accept856" node --import tsx scripts/f4-seed.ts > "$dir/seed.json"
fixture_entry=(--experimental-test-module-mocks ../web/scripts/eng-accept-runtime.mjs)
reject_api() {
  # A broken gate must not hang the fixture by leaving a listener running.
  local expected=$1
  shift
  env -u F4_SEED_PASSWORD -u FAIL_RECEIPT_ID -u PGPASSWORD -u PGUSER -u PGHOST -u PGPORT PORT=55416 \
    node --input-type=module - "$expected" "$@" <<'JS'
import { spawnSync } from 'node:child_process';
const [expected,...entry] = process.argv.slice(2);
const result = spawnSync(process.execPath,entry,{encoding:'utf8',timeout:15000});
if (result.status !== 1 || !(result.stderr+result.stdout).includes(expected)) {
  throw Error('Expected startup rejection '+expected);
}
console.log('Startup rejected',expected);
JS
}
start_api() {
  local mode=$1 port=$2 entry=(dist/index.js)
  if [[ "$mode" != off ]]; then
    entry=("${fixture_entry[@]}")
  fi
  env -u F4_SEED_PASSWORD -u FAIL_RECEIPT_ID PORT="$port" \
    node "${entry[@]}" > "$dir/$mode.log" 2>&1 &
  local pid=$!
  case "$mode" in
    off) apipid=$pid ;;
    active) activepid=$pid ;;
    paused) pausedpid=$pid ;;
  esac
  for _ in {1..60}; do
    if ! kill -0 "$pid" 2>/dev/null; then tail -12 "$dir/$mode.log" | cut -c1-160; exit 1; fi
    if [[ "$port" == 55411 && -z "${activepid:-}" ]] || lsof -nP -a -p "$pid" -iTCP:"$port" -sTCP:LISTEN -t | grep -qx "$pid"; then
      if curl --silent --max-time 1 "http://127.0.0.1:$port/api/auth/me" -o /dev/null; then kill -0 "$pid"; return 0; fi
    fi
    sleep 0.4
  done
  echo "Test API did not start" >&2
  exit 1
}
if [[ ${1:-} == --isolated-v2 ]]; then
  ENG_RUNTIME_MODE=active reject_api ENG_RUNTIME_ENV_UNSUPPORTED dist/index.js
  # Complete both real startup checks before injecting the rollback fault.
  start_api active 55414
  start_api paused 55415
fi
# Only the private fixture gets the UUID-specific late failure. Its presence
# must fail the normal inventory check. Drop it before taking a snapshot.
PGPASSWORD="$pass" psql -X -h 127.0.0.1 -p 55419 -U platform_pg_admin -d servora_med_test_eng_accept856 \
  -v ON_ERROR_STOP=1 -v fault="$FAIL_RECEIPT_ID" <<'SQL'
SET ROLE eng_owner;
ALTER TABLE processed_actions ADD CONSTRAINT eng_accept_fault
  CHECK (status <> 'completed' OR client_action_id <> :'fault');
SQL
start_api off 55411
if [[ ${1:-} == --isolated-v2 ]]; then
  reject_api PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH "${fixture_entry[@]}"
fi
cd ../web
unset TEST_DB_ADMIN_URL
export SEED_FILE="$dir/seed.json"
if [[ ${1:-} == --isolated-v2 ]]; then
  node scripts/eng-accept-v2.mjs
  stop_eng
else
  node scripts/eng-accept-v1.mjs
  # Only the V1 core lifecycle creates the source data for its restore checks.
  if [[ "${ENG_ACCEPT_SUITE:-core}" != core ]]; then exit 0; fi
fi
# Stop the API before the dump. No writes to the original after this point.
kill "$apipid"
wait "$apipid" || :
unset apipid
export PGHOST=127.0.0.1 PGPORT=55419 PGUSER=platform_pg_admin PGPASSWORD="$pass"
src=servora_med_test_eng_accept856
dst=servora_med_test_eng_restored856
psql -X -v ON_ERROR_STOP=1 -d "$src" -c "ALTER TABLE processed_actions DROP CONSTRAINT eng_accept_fault"
if [[ ${1:-} == --isolated-v2 ]]; then
  (cd ../server && reject_api 'Invalid module state or audit for unknown key' dist/index.js)
fi
pg_dump -Fc -f "$dir/check.dump" "$src"
# pg_restore without --create does not replace the database ACL. Both
# disposable copies must start with the same restricted access as the source.
create_acceptance_copy() {
  psql -X -v ON_ERROR_STOP=1 -d postgres -v target="$1" <<'SQL'
CREATE DATABASE :"target" OWNER eng_owner;
REVOKE ALL ON DATABASE :"target" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"target" TO eng_runtime, eng_migrator;
SQL
  # pg_restore creates extensions as the loader. Pre-create pgcrypto as
  # the migration owner so both restores retain the source V13 ownership.
  psql -X -v ON_ERROR_STOP=1 -d "$1" <<'SQL'
SET ROLE eng_owner;
CREATE EXTENSION pgcrypto WITH SCHEMA public;
SQL
}
create_acceptance_copy "$dst"
pg_restore --exit-on-error -d "$dst" "$dir/check.dump"
if [[ ${1:-} == --isolated-v2 ]]; then
  unset PGHOST PGPORT PGUSER PGPASSWORD
  node scripts/eng-accept-v2.mjs --verify-restore
  exit 0
fi
# A third, disposable restore tests an inconsistent tip imported with the data.
# Keep the source and the ordinary restore untouched. All constraints and
# triggers are present when the application reads this deliberately bad copy.
bad=servora_med_test_eng_tip856
create_acceptance_copy "$bad"
pg_restore --exit-on-error --section=pre-data --section=data -d "$bad" "$dir/check.dump"
psql -X -v ON_ERROR_STOP=1 -d "$bad" -c "UPDATE visit_cycles c SET current_id=c.root_id FROM job_cards j WHERE c.root_id=j.id AND j.title='İmplant takibi' AND c.state='ACTIVE'"
pg_restore --exit-on-error --section=post-data -d "$bad" "$dir/check.dump"
unset PGHOST PGPORT PGUSER PGPASSWORD
cd ../server
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { JobCardService } from './dist/modules/job-cards/service.js';
import { checkLedgerAccess } from '../web/scripts/eng-accept-access.mjs';
import { createVisitHistoryReader, createFollowUpPlanReader } from './dist/modules/job-cards/follow-up-plans.js';
import { PostgresJobCardRepository } from './dist/modules/job-cards/repository.js';
import { readFileSync } from 'node:fs';
const seed = JSON.parse(readFileSync(process.env.SEED_FILE,'utf8'));
const actor = {id:seed.users.staffA.id, organizationId:seed.organizationId, role:'STAFF'};
const client=seed.customers.customerA;
async function inspect(dbname, brokenPlan) {
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.pathname = '/' + dbname;
  const pool = new Pool({connectionString:url.href});
  try {
    await checkLedgerAccess(pool);
    async function fingerprint() {
      const tables = ['job_cards','processed_actions','job_card_schedule_revisions','visit_cycle_members','visit_cycles',
        'job_card_activity_logs','calendar_reminders','job_card_assignment_offers','job_card_lifecycle_intents','job_card_notes','job_card_change_requests','job_card_delivery_items',
        'job_card_sale_details','job_card_sale_items'];
      return (await pool.query('SELECT '+tables.map(table =>
        '(SELECT md5(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text) FROM '+table+' t) AS '+table).join(','))).rows;
    }
    if (brokenPlan) {
      const before = await fingerprint();
      const repo = new PostgresJobCardRepository(pool, 'ledger');
      const service = new JobCardService(repo);
      const target = [brokenPlan.visitCycle.id, brokenPlan.id];
      const { rows: [proof] } = await pool.query(`SELECT c.current_id=c.root_id AS wrong_tip,
        m.job_card_id<>c.current_id AS mismatch FROM visit_cycles c JOIN visit_cycle_members m
        ON c.id=m.cycle_id AND m.position=c.version WHERE c.id=$1 AND m.job_card_id=$2`, target);
      assert.deepEqual(proof, { wrong_tip: true, mismatch: true });
      const integrity = { code: 'MEETING_SOURCE_INTEGRITY_VIOLATION', statusCode: 500 };
      const command = { clientActionId:randomUUID(), customerId:client, type:'SALES_MEETING', engagementKind:'FOLLOW_UP',
        expectedVisitCycle:brokenPlan.visitCycle, expectedVersion:brokenPlan.version,
        scheduledAt:new Date(new Date(brokenPlan.scheduledAt).getTime()-3600000).toISOString() };
      await assert.rejects(createVisitHistoryReader(pool)(actor,client,{limit:25,offset:0}), integrity);
      await assert.rejects(createFollowUpPlanReader(pool)(actor,client,{limit:25,offset:0},true), integrity);
      await assert.rejects(service.bringForward(actor,brokenPlan.id,command), integrity);
      assert.deepEqual(await fingerprint(), before);
      // The ledger forbids in-place rewrites. Recover from a known-good dump.
      return;
    }
    const history = await createVisitHistoryReader(pool)(actor,client,{limit:25,offset:0});
    const plans = await createFollowUpPlanReader(pool)(actor,client,{limit:25,offset:0},true);
    const active = plans.items.find(item => item.source === 'ACTIVE_MEMBER');
    assert(active && active.version === 2);
    const legacy = await new PostgresJobCardRepository(pool).findJobCard(actor.organizationId,active.id);
    assert.equal(legacy.id, active.id);
    assert.equal(legacy.version,active.version);
    return {history,plans,legacy,hashes:await fingerprint()};
  } finally {await pool.end()}
}
const initial = await inspect('servora_med_test_eng_accept856');
await inspect('servora_med_test_eng_tip856',initial.plans.items.find(i=>i.source==='ACTIVE_MEMBER'));
const restored = await inspect('servora_med_test_eng_restored856');
assert.deepEqual(restored,initial);
console.log('FP-13 inconsistent ACTIVE_MEMBER tip refused by both readers and move, no effects, clean restore recovered');
console.log('PG17 dump/restore: 14 table fingerprints including sale details and items, scoped history, plans, default repository active card equal');
JS

if [[ -n "${ENG_PRIOR_WEB_ROOT:-}" ]]; then
  export TEST_DATABASE_URL="${TEST_DATABASE_URL%/*}/$dst"
  export DATABASE_URL="$TEST_DATABASE_URL"
  start_api off 55411
  cd ../web
  node scripts/eng-accept-restored-client.mjs
else
  echo 'FP-15 published prior client NOT RUN (ENG_PRIOR_WEB_ROOT unset)'
fi
