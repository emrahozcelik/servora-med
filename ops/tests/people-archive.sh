#!/usr/bin/env bash
# Three disposable PostgreSQL 17 clusters. Run after the server build.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../server"
[[ $(pg_ctl --version) == *" 17."* ]]
unset PGOPTIONS PGSERVICE PGHOSTADDR PGPASSFILE PGDATABASE
root=$(mktemp -d /tmp/people-witness.XXXXXXXX)
cleanup() {
  for db in physical witness source; do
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
# Use the application transactions against the disposable source. No writer
# runs between either acknowledged commit and the immediate primary shutdown.
staff_action() {
  node --input-type=module - "$1" <<'NODE'
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PostgresStaffOffboardingService } from './dist/modules/people/offboarding.js';
import { PeopleService } from './dist/modules/people/service.js';
import { PostgresPeopleRepository } from './dist/modules/people/repository.js';
import { PostgresSessionRevocationPort } from './dist/modules/auth/admin-ports.js';

const pool = new Pool({ connectionString: process.env.PEOPLE_RECOVERY_SOURCE_URL });
try {
  const admin = (await pool.query(`SELECT id, organization_id AS "organizationId", role,
    email, name, version, is_active AS "isActive", must_change_password AS "mustChangePassword"
    FROM users WHERE role='ADMIN'`)).rows[0];
  const credentials = { validateNewPassword() {}, async hashPassword() { return 'fixture'; } };
  const people = new PeopleService(
    new PostgresPeopleRepository(pool, credentials, new PostgresSessionRevocationPort()), credentials, {},
  );
  const input = {
    role: 'STAFF', email: 'fixture@example.invalid', temporaryPassword: randomUUID(),
    staffProfile: { phone: null, title: null, region: null, managerUserId: null },
  };
  const action = process.argv[2];
  if (action === 'create') {
    await people.createUser(admin, { ...input, name: 'Original' });
  } else {
    const { id } = (await pool.query("SELECT id FROM users WHERE role='STAFF'")).rows[0];
    if (action === 'exit') {
      const service = new PostgresStaffOffboardingService(pool);
      const { planHash } = await service.preview(admin, id);
      await service.execute(admin, id, {
        clientActionId: randomUUID(), planHash, reasonCode: 'ACCESS_ENDED',
        jobDecisions: [], calendarDecisions: [], followUpDecisions: [], customerDecisions: [], reminderDecisions: [],
      });
    } else if (action === 'allocate') {
      await people.createUser(admin, { ...input, name: 'Replacement', reassignEmailFromUserId: id });
    } else throw new Error('Unknown fixture action');
  }
} finally { await pool.end(); }
NODE
}
sql "INSERT INTO users(organization_id,name,email,password_hash,role)
  SELECT id,'Synthetic','admin@example.invalid','fixture','ADMIN' FROM organizations"
staff_action create
sql "INSERT INTO sessions(user_id,token_hash,expires_at)
  SELECT id,repeat('a',64),now()+interval '1 day' FROM users WHERE role='STAFF'"
run archive
first=$(cat "$PEOPLE_PIN_DIR"/*.pin)
[[ ${first##*:} == $(run checkpoint) ]]
export PEOPLE_ARCHIVE_IDENTITY="$root/key" PEOPLE_ARCHIVE_PIN="$first"
run verify
# Keep a real pre-exit base backup. This target must never stream later WAL
# from the source or wait for its synchronous witness.
pg_basebackup -D "$root/physical" -X stream -c fast
pg_verifybackup "$root/physical"
pg_ctl -D "$root/physical" -l "$root/physical.log" \
  -o "-h '' -k $root -p 57249 -c synchronous_standby_names='' -c synchronous_commit=on" start
physical() {
  PGHOST="$root" PGPORT=57249 node --input-type=module - "$1" <<'NODE'
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { capturePeopleLedger, checkpoint, reconcilePeople } from './dist/modules/backup/restore/people.js';
import { openPeopleArchive } from './dist/modules/backup/restore/people-archive.js';

const client = new Client();
await client.connect();
try {
  const ledger = () => capturePeopleLedger(client);
  const before = await ledger();
  const verified = await openPeopleArchive();
  const replay = () => reconcilePeople(client, undefined, undefined, async () => verified);
  const staff = async () => (await client.query(
    "SELECT is_active, email, password_hash FROM users WHERE role='STAFF'",
  )).rows;
  const activeSessions = async () => (await client.query(
    'SELECT 1 FROM sessions WHERE revoked_at IS NULL AND expires_at > now()',
  )).rowCount;
  if (process.argv[2] === 'exit') {
    assert.equal(await activeSessions(), 1);
    assert.equal((await staff())[0].email, 'fixture@example.invalid');
    assert.equal((await staff())[0].is_active, true);
    assert.notEqual(checkpoint(before), verified.expected);
    await assert.rejects(reconcilePeople(client), { code: 'RESTORE_INTEGRITY_FAILED' });
    assert.equal(await ledger(), before);
    await replay();
    assert.equal(await activeSessions(), 0);
    await replay();
    assert.equal(checkpoint(await ledger()), verified.expected);
    const rows = await staff();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].is_active, false);
    assert.equal(rows[0].password_hash, '!offboarded');
    assert.match(rows[0].email, /^retired-.*@staff[.]invalid$/);
  } else {
    // A valid later archive cannot substitute for the missing new account.
    assert.equal(JSON.parse(verified.data).allocations.length, 1);
    await assert.rejects(replay, { code: 'RESTORE_INTEGRITY_FAILED' });
    assert.equal(await ledger(), before);
    assert.equal((await staff()).length, 1);
  }
} finally { await client.end(); }
NODE
}
for action in exit allocate; do
  staff_action "$action"
  pg_ctl -D "$root/source" stop -m immediate
  reject run verify
  [[ $(PGPORT=57248 sql "SELECT count(*) FROM users u JOIN audit_events e ON e.subject_id=u.id
    WHERE e.event_type='USER_OFFBOARDED' AND NOT u.is_active AND u.email=e.metadata->>'alias'
      AND e.metadata ? 'addressDigest'") == 1 ]]
  if [[ $action == allocate ]]; then
    [[ $(PGPORT=57248 sql "SELECT count(*) FROM audit_events e JOIN users holder ON holder.id=e.subject_id
      JOIN users former ON former.id::text=e.metadata->>'reassignEmailFromUserId'
      WHERE e.event_type='USER_CREATED' AND NOT former.is_active AND holder.is_active
        AND holder.email='fixture@example.invalid' AND former.id<>holder.id") == 1 ]]
  else
    [[ $(PGPORT=57248 sql "SELECT count(*) FROM users WHERE email='fixture@example.invalid'") == 0 ]]
  fi
  pg_ctl -D "$root/source" -l "$root/source.log" -o "-h 127.0.0.1 -k $root -p 57247" start
  wait_for_sync
  PEOPLE_ARCHIVE_PIN=$(run pin)
  reject run verify
  reject env PEOPLE_PIN_DIR="$PEOPLE_ARCHIVE_DIR" node dist/cli/people-recovery.js archive
  run archive
  run verify
  physical "$action"
  echo "PASS physical pre-exit restore checked against $action archive"
  echo "PASS $action commit survived primary loss before publication"
done
# A previous writer could have died after linking a receipt or pin and
# before syncing its directory. Reusing visible files must repeat both barriers.
if command -v strace >/dev/null; then
  strace -f -y -e trace=fsync -o "$root/barriers" node dist/cli/people-recovery.js archive
  awk -v archive="<$PEOPLE_ARCHIVE_DIR>" -v pins="<$PEOPLE_PIN_DIR>" '
    /fsync/ && /= 0$/ && index($0, archive) { durable=1 }
    /fsync/ && /= 0$/ && index($0, pins) && durable { confirmed=1 }
    END { exit !confirmed }
  ' "$root/barriers"
  echo 'PASS repeated archive syncs receipt directory before pin directory'
else
  echo 'SKIP directory sync tracing (strace unavailable)'
  run archive
fi
run verify
[[ $(find "$PEOPLE_PIN_DIR" -name '*.pin' | wc -l) -ge 3 ]]
[[ $(find "$PEOPLE_ARCHIVE_DIR" -name '*.age' | wc -l) == 3 ]]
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
# Exercise the actual encrypted BR7 reconciliation callback on an isolated
# restored target. Keep the primary and witness out of the write path.
pg_dump -Fc --no-owner --no-acl -f "$root/target.dump"
createdb servora_med_test_people_target
pg_restore --exit-on-error --no-owner --no-acl -d servora_med_test_people_target "$root/target.dump"
mkdir "$root/recovery-copy"
cp "$receipt" "$cipher" "$root/recovery-copy/"
PEOPLE_ARCHIVE_DIR="$root/recovery-copy" PGDATABASE=servora_med_test_people_target node --input-type=module <<'NODE'
import { Pool } from 'pg';
import { reconcilePeople } from './dist/modules/backup/restore/people.js';
import { openPeopleArchive } from './dist/modules/backup/restore/people-archive.js';
const pool = new Pool();
const client = await pool.connect();
try {
  await reconcilePeople(client, undefined, undefined, openPeopleArchive);
} finally {
  client.release();
  await pool.end();
}
NODE
echo 'PASS encrypted archive reconciled on a separate restore target'
if grep -aEq 'identities|allocations|example.invalid' "$cipher"; then exit 1; fi
pg_ctl -D "$root/source" stop -m immediate
run verify
printf x >> "$cipher"
reject run verify
echo 'PASS sync witness, missed publication, stale pair, repeat, isolation, source loss, corruption'
