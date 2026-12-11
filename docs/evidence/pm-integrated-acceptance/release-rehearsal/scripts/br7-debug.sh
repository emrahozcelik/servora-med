#!/usr/bin/env bash
set -Eeuo pipefail
SHA=777147cd14e2176a6c6cda589d448e37825f53b3; RELEASES=/opt/servora-med/releases
groupadd -f servora-med; install -d -o root -g root -m 0755 /opt /opt/servora-med "$RELEASES"
eval "$(sed -n '/^release_content_manifest() {/,/^}/p;/^install_release() {/,/^}/p' /rehearsal/rehearsal.sh)"
install_release "$SHA"
cd "$RELEASES/$SHA/server"
node --input-type=module -e "
const m = await import('$RELEASES/$SHA/server/dist/db/recovery-catalog.js');
try { const r = await m.loadInstalledRecoveryCatalog('$SHA'); console.log('CATALOG OK', r.catalog.head?.version, 'platform', Boolean(r.platformAccess)); }
catch (e) { console.log('CATALOG ERR', e.code, e.message); }
"
stat -c '%U %a %n' /opt /opt/servora-med "$RELEASES" "$RELEASES/$SHA" "$RELEASES/$SHA/server" "$RELEASES/$SHA/server/dist/db" "$RELEASES/$SHA/server/dist/db/migrations" "$RELEASES/$SHA"/.servora-release-*.sha256
echo "--- manifest migration lines"
grep -c './server/dist/db/migrations/' "$RELEASES/$SHA/.servora-release-content.sha256"
grep './server/dist/db/migrations/' "$RELEASES/$SHA/.servora-release-content.sha256" | grep -vE '^f \./server/dist/db/migrations/[^/ ]+\.sql [0-9a-f]{64}$' | head -5
ls "$RELEASES/$SHA/server/dist/db/migrations" | wc -l; ls "$RELEASES/$SHA/server/dist/db/migrations" | grep -v '\.sql$' | head
