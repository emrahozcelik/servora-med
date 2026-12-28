#!/usr/bin/env bash
# DIAGNOSTIC ONLY. Not acceptance evidence: strips migrations/.gitkeep and
# patches the installed copy's restore error mapper to print the cause.
set -Eeuo pipefail
SHA=777147cd14e2176a6c6cda589d448e37825f53b3; RELEASES=/opt/servora-med/releases; PGBIN=/usr/lib/postgresql/17/bin
groupadd -f servora-med; id servora-med >/dev/null 2>&1 || useradd -r -g servora-med -d /var/lib/servora-med servora-med
install -d -o servora-med -g servora-med /var/lib/servora-med; install -d -o root -g root -m 0755 /opt /opt/servora-med "$RELEASES"
eval "$(sed -n '/^release_content_manifest() {/,/^}/p' /rehearsal/rehearsal.sh)"
S=$(mktemp -d "$RELEASES/.staging-$SHA.XXXXXX")
tar --extract --gzip --file "/artifacts/servora-med-$SHA.tar.gz" --directory "$S" --no-same-owner --no-same-permissions --no-overwrite-dir
rm -f "$S/server/dist/db/migrations/.gitkeep"
F="$S/server/dist/modules/backup/restore/service.js"
grep -q "function mapRestoreError(error) {" "$F"
sed -i 's/function mapRestoreError(error) {/function mapRestoreError(error) { console.error("DIAG_CAUSE", error \&\& error.code, error \&\& error.message);/' "$F"
cut -d' ' -f1 "/artifacts/servora-med-$SHA.tar.gz.sha256" > "$S/.servora-release-artifact.sha256"
chown -R root:servora-med "$S"; chmod -R o-rwx,g-w,g+rX "$S"; chmod 0755 "$S"
release_content_manifest "$S" > "$S/.servora-release-content.sha256"
chown root:root "$S"/.servora-release-*.sha256; chmod 600 "$S"/.servora-release-*.sha256; mv "$S" "$RELEASES/$SHA"
install -d -o postgres -g postgres -m 0700 /var/lib/postgresql/data; install -d -o postgres -g postgres -m 2775 /var/run/postgresql
runuser -u postgres -- "$PGBIN/initdb" -D /var/lib/postgresql/data --auth-local=peer --auth-host=scram-sha-256 >/dev/null
runuser -u postgres -- "$PGBIN/pg_ctl" -D /var/lib/postgresql/data -o "-c listen_addresses=127.0.0.1" -l /var/lib/postgresql/server.log -w start >/dev/null
PW=$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')
runuser -u postgres -- psql -qAt -c "CREATE ROLE app LOGIN PASSWORD '$PW'" -c "CREATE DATABASE servora_med OWNER app" -c "CREATE ROLE loader LOGIN CREATEDB PASSWORD '$PW'"
export DATABASE_URL="postgresql://app:$PW@127.0.0.1:5432/servora_med"
cd "$RELEASES/$SHA/server"
NODE_ENV=production node dist/db/migrate.js | tail -1
NODE_ENV=development BOOTSTRAP_ORGANIZATION_NAME=Diag BOOTSTRAP_ADMIN_NAME=Diag BOOTSTRAP_ADMIN_EMAIL=admin@diag.invalid BOOTSTRAP_ADMIN_PASSWORD="Dg$PW!A9" node dist/db/bootstrap-admin.js >/dev/null
install -d -m 0700 /root/sbk /root/ev /root/ws
PKG=$(node /rehearsal/rehearsal-sbk.mjs "$RELEASES/$SHA" /root/sbk | tail -1)
echo "SBK $PKG" | sed -E 's/"packagePath":"([^"]*)".*/packagePath=\1/'
P=$(echo "$PKG" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).packagePath))')
ls -l "$P"
RESTORE_TARGET_DATABASE_URL="postgresql://loader:$PW@127.0.0.1:5432/postgres" RESTORE_EVIDENCE_DIR=/root/ev RESTORE_WORKSPACE_ROOT=/root/ws \
PRODUCTION_DATABASE_URL="postgresql://production.invalid:5432/servora_med" \
node "$RELEASES/$SHA/server/dist/cli/servora-backup.js" restore "$P" --target-db servora_dr_diag --release "$SHA" --mode disaster-recovery --i-accept-destructive-restore 2>&1 | sed -E 's#postgresql://[^ ]*#<url>#g' | tail -8
