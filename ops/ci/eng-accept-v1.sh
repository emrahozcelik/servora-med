#!/usr/bin/env bash
# Run from the repository root after building server and web. No remote DB,
# credentials, previous artifacts or desktop session may enter these fixtures.
set -euo pipefail
umask 077
lane=${1:-}
case "$lane" in chrome|webkit|orca) ;; *) echo 'Usage: bash ops/ci/eng-accept-v1.sh chrome|webkit|orca' >&2; exit 2;; esac
# Every first attempt gets its own X display, bus, speech process, browser
# profile, synthetic logins and PG17 cluster. Continue the independent cases
# after a failure, but never re-run a failed case or turn it into a pass.
if [[ "$lane" == orca && $# -eq 1 ]]; then
  exec node ops/ci/eng-accept-orca-cases.mjs
fi
case "$lane:${2:-}:$#" in chrome::1|webkit::1|orca:staff:2|orca:manager:2|orca:pair:2) ;; *) exit 2;; esac
test "$(id -u)" != 0
test -f server/dist/index.js && test -f web/dist/index.html
for name in .env .env.local .env.production .env.production.local .env.test .env.test.local; do
  for dir in . server web; do
    if [[ -e "$dir/$name" || -L "$dir/$name" ]]; then echo 'Refusing a checkout with dotenv configuration' >&2; exit 1; fi
  done
done
scratch=$(mktemp -d "${TMPDIR:-/tmp}/eng-v1.XXXXXXXX")
trap 'rm -rf -- "${scratch:?}"' EXIT
mkdir -m 700 "$scratch"/{home,config,cache,data,run,tmp,evidence}
engine="$lane"
[[ "$lane" != orca ]] || engine=chrome
chrome=''
if [[ "$engine" == chrome ]]; then chrome=$(command -v google-chrome); test -x "$chrome"; fi
browser_cache="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
safe=(env -i "PATH=$PATH" "HOME=$scratch/home" "TMPDIR=$scratch/tmp" "ENG_EVIDENCE_PARENT=$scratch/evidence"
  "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}" "PLAYWRIGHT_BROWSERS_PATH=$browser_cache" "JCID_BROWSER_EXECUTABLE=$chrome"
  "XDG_CONFIG_HOME=$scratch/config" "XDG_CACHE_HOME=$scratch/cache" "XDG_DATA_HOME=$scratch/data"
  "XDG_RUNTIME_DIR=$scratch/run" "LANG=C.UTF-8" "TZ=UTC" "ENG_ACCEPT_BROWSER=$engine")
run_suite() {
  local suite="$1" mode="${2:-}" log="$scratch/$1-${2:-none}.log"
  local -a extra=("ENG_ACCEPT_SUITE=$suite" "ENG_ACCEPT_MODE=$mode") command=(bash web/scripts/eng-accept-pg17.sh)
  if [[ "$lane" == orca ]]; then
    if [[ "$suite" == orca-move ]]; then extra+=("ENG_ORCA_ROLE=$mode"); fi
    extra+=("ENG_PRIVATE=$scratch" "ENG_ORCA_MARKERS=$scratch/markers-$suite" LANG=tr_TR.UTF-8 LC_ALL=tr_TR.UTF-8
      XDG_SESSION_TYPE=x11 GDK_BACKEND=x11 GSETTINGS_BACKEND=memory GTK_A11Y=atspi)
    touch "$scratch/xauth"
    command=(xvfb-run -a -f "$scratch/xauth" -s '-screen 0 1600x1000x24 -nolisten tcp' dbus-run-session -- bash ops/ci/eng-accept-orca-session.sh)
  fi
  echo "Starting $lane/$suite${mode:+/$mode}"
  # A busy loopback port stops the run instead of calling another local service.
  "${safe[@]}" node --input-type=module <<'JS'
import {createServer} from 'node:net';
for (const port of [55411,55412,55419]) {
  const server = createServer();
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', ok); });
  await new Promise(ok => server.close(ok));
}
JS
  # Reserve time for all three Orca attempts even if one hangs. Setup can
  # consume 34 of 55 minutes. Three 5m limits plus kill grace take 16m30s.
  local limit=24m
  if [[ "$lane" == orca ]]; then limit=5m; fi
  if ! timeout --kill-after=30s "$limit" "${safe[@]}" "${extra[@]}" "${command[@]}" >"$log" 2>&1; then
    echo "FAIL $lane/$suite${mode:+/$mode}; no raw log, screenshots or transcripts exported." >&2
    # Publish only source locations and allowlisted checkpoints, never browser/API errors or input values.
    grep -E '^(Chrome|WebKit) [0-9]+(\.[0-9]+)*$|^ORCA environment version=[0-9a-zA-Z.+:~-]+ locale=tr_TR.UTF-8$|^ORCA diagnostic (STAFF|MANAGER) (choice|heading|field|submit|conflict|receipt|open|link|delivery|confirm)( [a-z]+=[0-9]+){13}$' "$log" >&2 || :
    grep -oE 'eng-accept-[a-z0-9-]+\.mjs:[0-9]+:[0-9]+|FP-16 (STAFF|MANAGER|ROUTINE_ROOT|ACTIVE_MEMBER|NON_ROUTINE|UNKNOWN_LEGACY)|ORCA verified (STAFF|MANAGER) [a-z-]+' "$log" | tail -7 >&2 || :
    return 1
  fi
  node ops/ci/eng-accept-coverage.mjs "$lane" "$suite" "$mode" "$log"
}
if [[ "$lane" == orca ]]; then
  case "$2" in
    staff) run_suite orca-move STAFF ;;
    manager) run_suite orca-move MANAGER ;;
    pair) run_suite orca-pair desktop ;;
  esac
else
  run_suite core
  run_suite history
  modes=(small phone tablet text reflow reduced desktop)
  [[ "$engine" != chrome ]] || modes+=(native400)
  for mode in "${modes[@]}"; do run_suite pair "$mode"; done
fi
