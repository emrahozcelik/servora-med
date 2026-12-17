#!/usr/bin/env bash
# Two disposable PostgreSQL 17 clusters. Run after the server build.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../server"
[[ $(pg_ctl --version) == *" 17."* ]]
unset PGOPTIONS PGSERVICE PGHOSTADDR PGPASSFILE PGDATABASE
root=$(mktemp -d /tmp/people-witness.XXXXXXXX)
cleanup() {
  for db in witness source; do
    pg_ctl -D "$root/$db" stop -m immediate >/dev/null 2>&1 || true
  done
  rm -rf -- "$root"
}
trap cleanup EXIT
export PGHOST=127.0.0.1 PGPORT=57247 PGUSER=people_fixture
openssl rand -hex 24 > "$root/secret"
PGPASSWORD=$(cat "$root/secret")
export PGPASSWORD
initdb -D "$root/source" -A scram-sha-256 --pwfile="$root/secret" -U "$PGUSER" --locale=C.UTF-8 >/dev/null
pg_ctl -D "$root/source" -l "$root/source.log" -o "-h 127.0.0.1 -k $root -p 57247" start
createdb servora_med_test_people_witness
export PGDATABASE=servora_med_test_people_witness
export PEOPLE_RECOVERY_SOURCE_URL="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:57247/$PGDATABASE"
export PEOPLE_RECOVERY_WITNESS_URL="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:57248/$PGDATABASE"
DATABASE_URL="$PEOPLE_RECOVERY_SOURCE_URL" node dist/db/migrate.js >"$root/migrations"
pg_basebackup -D "$root/witness" -d "host=127.0.0.1 port=57247 user=$PGUSER application_name=people_witness" -R -X stream -c fast
pg_ctl -D "$root/witness" -l "$root/witness.log" -o "-h 127.0.0.1 -k $root -p 57248" start
export PEOPLE_ARCHIVE_DIR="$root/archive"
export PEOPLE_PIN_DIR="$root/pins"
mkdir "$PEOPLE_ARCHIVE_DIR" "$PEOPLE_PIN_DIR"
age-keygen -pq -o "$root/key" 2>"$root/key.log"
PEOPLE_ARCHIVE_RECIPIENT=$(age-keygen -y "$root/key")
export PEOPLE_ARCHIVE_RECIPIENT
run() { node dist/cli/people-recovery.js "$@"; }
reject() { if "$@" 2>"$root/rejection"; then echo "Expected failure" >&2; exit 1; fi; }
reject run archive
printf "%s\n" "synchronous_standby_names='people_witness'" "synchronous_commit='remote_apply'" >> "$root/source/postgresql.conf"
pg_ctl -D "$root/source" reload
sql() { psql -X -v ON_ERROR_STOP=1 -Atqc "$1"; }
wait_for_sync() {
  for _ in {1..160}; do
    if [[ $(sql "SELECT sync_state FROM pg_stat_replication WHERE application_name='people_witness'") == sync ]]; then break; fi
    sleep .1
  done
  [[ $(sql "SHOW synchronous_commit") == remote_apply ]]
  [[ $(sql "SELECT sync_state FROM pg_stat_replication WHERE application_name='people_witness'") == sync ]]
}
wait_for_sync
sql "INSERT INTO organizations(name,timezone) VALUES ('Synthetic','Europe/Istanbul')"
run archive
first=$(cat "$PEOPLE_PIN_DIR"/*.pin)
[[ ${first##*:} == $(run checkpoint) ]]
export PEOPLE_ARCHIVE_IDENTITY="$root/key" PEOPLE_ARCHIVE_PIN="$first"
run verify
# No archive writer during the commit or its acknowledgement.
sql "INSERT INTO users(organization_id,name,email,password_hash,role)
  SELECT id,'Synthetic','fixture@example.invalid','synthetic','STAFF' FROM organizations"
pg_ctl -D "$root/source" stop -m immediate
reject run verify
[[ $(PGPORT=57248 sql 'SELECT count(*) FROM users') == 1 ]]
pg_ctl -D "$root/source" -l "$root/source.log" -o "-h 127.0.0.1 -k $root -p 57247" start
wait_for_sync
PEOPLE_ARCHIVE_PIN=$(run pin)
reject run verify
reject env PEOPLE_PIN_DIR="$PEOPLE_ARCHIVE_DIR" node dist/cli/people-recovery.js archive
run archive
run archive
run verify
[[ $(find "$PEOPLE_PIN_DIR" -name '*.pin' | wc -l) -ge 2 ]]
[[ $(find "$PEOPLE_ARCHIVE_DIR" -name '*.age' | wc -l) == 2 ]]
reject env PEOPLE_RECOVERY_WITNESS_URL="$PEOPLE_RECOVERY_SOURCE_URL" node dist/cli/people-recovery.js verify
reject env PEOPLE_ARCHIVE_PIN="$first" node dist/cli/people-recovery.js verify
PGPORT=57248 sql 'SELECT pg_wal_replay_pause()'
reject run verify
PGPORT=57248 sql 'SELECT pg_wal_replay_resume()'
reject env PEOPLE_ARCHIVE_PIN="${first%%:*}:0:1:0/0:${PEOPLE_ARCHIVE_PIN##*:}" node dist/cli/people-recovery.js verify
chmod 755 "$PEOPLE_ARCHIVE_DIR"
reject run archive
chmod 700 "$PEOPLE_ARCHIVE_DIR"
receipt="$PEOPLE_ARCHIVE_DIR/${PEOPLE_ARCHIVE_PIN##*:}.receipt"
cipher="$PEOPLE_ARCHIVE_DIR/$(cat "$receipt").age"
if grep -aEq 'identities|allocations|example.invalid' "$cipher"; then exit 1; fi
pg_ctl -D "$root/source" stop -m immediate
run verify
printf x >> "$cipher"
reject run verify
echo 'PASS sync witness, missed publication, stale pair, repeat, isolation, source loss, corruption'
