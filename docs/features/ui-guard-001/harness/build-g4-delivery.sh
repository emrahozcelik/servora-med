#!/bin/sh
# Assemble web/.ui-guard-g4/guard-g4-delivery.mjs (local, uncommitted) from the
# SALE-003.1C capture script's fixtures, API boundary and drawer helpers plus
# the UI-GUARD-001 phase 4 cases. Run from web/.
set -eu
src=scripts/sale-003-1c-delivery-attempt-capture.mjs
cases=../docs/features/ui-guard-001/harness/guard-g4-delivery.mjs
[ -f "$src" ] && [ -f "$cases" ] || { echo "run from web/" >&2; exit 1; }
mkdir -p .ui-guard-g4
out=.ui-guard-g4/guard-g4-delivery.mjs
{
  awk '/^import assert/{on=1} /^const report = \{/{exit} on' "$src"
  printf "const report = { locale: 'tr-TR', timezone: 'Europe/Istanbul' };\n"
  awk '/^async function installApiRoutes/{on=1} /^\/\*\* Geometry, targets/{exit} on' "$src"
  cat "$cases"
} >"$out"
grep -q '^async function openScenario' "$out" && grep -q '^async function submitDrawer' "$out" \
  || { echo "capture script layout changed; update build-g4-delivery.sh" >&2; exit 1; }
echo "$out"
