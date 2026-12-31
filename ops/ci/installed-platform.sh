#!/usr/bin/env bash
# Only inside a disposable node:22-bookworm container. The checkout stays read-only.
set -euo pipefail
[[ -f /.dockerenv && $EUID == 0 && -d /input/dist && ! -e /opt/servora-med ]] || exit 2
umask 022
sha=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
release="/opt/servora-med/releases/$sha"
server="$release/server"
db="$server/dist/db"
marker="$db/platform-db-access.version"
mkdir -p "$server" "$release/ops"
cp -R /ops/scripts "$release/ops/"
cp -R /input/{package.json,dist,node_modules} "$server/"
chmod -R go-w "$release"
cd "$server"

reject() {
  local expected=$1
  shift
  if "$@" >/tmp/result 2>&1; then
    echo "Expected rejection $expected" >&2
    exit 1
  fi
  if ! grep -Fq "Error: $expected" /tmp/result && ! grep -Fxq "Schema check failed: $expected" /tmp/result; then
    tail -25 /tmp/result >&2
    exit 1
  fi
}

if [[ $1 == unsupported ]]; then
  printf 'servora-platform-db-access-v3\n' > "$marker"
  chmod 0644 "$marker"
  for command in db/migrate db/schema-check index backup-worker; do
    reject ENG_RELEASE_INVALID env NODE_ENV=production BACKUP_WORKER_ENABLED=true node "dist/$command.js"
  done
  chmod g+w "$db"
  reject ENG_DIRECTORY_UNTRUSTED node dist/db/migrate.js
  exit 0
fi
[[ $1 == migration ]] || exit 2
contract=${2:-v13}
case "$contract" in
  v12) # Preserve the 087 -> 089 rehearsal in its own disposable copy.
    mv "$db/migrations/090_eng_visit_ledger.sql" /tmp/090_eng_visit_ledger.sql ;;
  v13) test -f "$db/migrations/090_eng_visit_ledger.sql" ;;
  *) exit 2 ;;
esac

# Release access must not imply membership in either credential group.
groupadd --system servora-release
for user in servora-med servora-med-migrate; do
  useradd --system --user-group --groups servora-release --no-create-home "$user"
done
printf 'servora-platform-db-access-%s\n' "$contract" > "$marker"
# Reproduce the legacy restriction before installing the candidate read group.
chgrp -R servora-med "$release"
chmod -R g+rX,o-rwx "$release"
runuser -u servora-med-migrate -- test ! -r "$db/migrate.js"
chgrp -R servora-release "$release"
chgrp servora-med "$marker"
chmod 0644 "$marker"
runuser -u servora-med -- test -r "$db/migrate.js"
install -d -m 0755 /etc/servora-med /var/lib/servora-med-platform
install -d -m 0700 /var/lib/servora-med-platform/evidence
runtime=/etc/servora-med/servora-med.env
migration=/etc/servora-med/servora-med-migration.env
install -m 0640 -g servora-med /dev/null "$runtime"
install -m 0640 -g servora-med-migrate /dev/null "$migration"
echo 'DATABASE_URL=runtime_fixture_only' > "$runtime"

runuser -u servora-med -- test -r "$runtime"
runuser -u servora-med -- test ! -r "$migration"
runuser -u servora-med-migrate -- test ! -r "$runtime"
runuser -u servora-med-migrate -- test -r "$migration"
runuser -u servora-med-migrate -- test -r "$db/migrate.js"
runuser -u servora-med-migrate -- test ! -w "$db"
runuser -u servora-med-migrate -- test ! -w "$db/migrate.js"
node /ops/ci/installed-migration.mjs "$contract"
