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
mkdir -p "$server"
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
exit 2
