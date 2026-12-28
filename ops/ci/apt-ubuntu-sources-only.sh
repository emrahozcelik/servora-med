#!/usr/bin/env bash
# Keep only the apt sources CI installs from before it runs `apt-get update`,
# and bound every apt download with retries/timeouts. `apt-get update`
# refreshes every configured source and exits 100 if any one fails. On
# 2026-12-15 the runner image's preinstalled packages.microsoft.com source
# returned 403 and failed the PostgreSQL client install (PR #705,
# server-shard 1), and on 2026-12-15 it failed the production deploy's
# Playwright `--with-deps` browser install, although CI installs nothing from
# it. The CI apt steps need only the Ubuntu archive (shellcheck, systemd,
# Playwright system dependencies, PGDG dependencies) and the PGDG archive the
# PostgreSQL client step adds itself.
#
# Every file in sources.list.d that names neither an Ubuntu archive URI, a
# `mirror+file:` list nor the PGDG archive is moved into
# sources.list.d.servora-ci-disabled, which apt does not read.
# /etc/apt/sources.list is left untouched (on current runners it holds only a
# comment). Reruns change nothing. APT_ROOT exists for tests; CI runs this with
# sudo and no APT_ROOT.
set -Eeuo pipefail

APT_ROOT="${APT_ROOT:-}"
UBUNTU_URI='https?://([a-z0-9-]+\.)*(security|archive)\.ubuntu\.com/ubuntu'
PGDG_URI='https?://apt\.postgresql\.org/pub/repos/apt'
apt_dir="$APT_ROOT/etc/apt"
parts="$apt_dir/sources.list.d"
disabled_dir="$apt_dir/sources.list.d.servora-ci-disabled"

[[ -d "$parts" ]] || { echo "APT_CONFIG_DIR_MISSING" >&2; exit 1; }

shopt -s nullglob
disabled=0
ubuntu=0
for file in "$parts"/*.sources "$parts"/*.list; do
  [[ -f "$file" ]] || continue
  if grep -Eq "$UBUNTU_URI|mirror\+file:" "$file"; then
    ubuntu=1
    continue
  fi
  grep -Eq "$PGDG_URI" "$file" && continue
  mkdir -p "$disabled_dir"
  mv -- "$file" "$disabled_dir/"
  echo "disabled apt source: ${file#"$APT_ROOT"}"
  disabled=$((disabled + 1))
done
((ubuntu)) || { echo "APT_UBUNTU_SOURCE_MISSING" >&2; exit 1; }

mkdir -p "$apt_dir/apt.conf.d"
cat >"$apt_dir/apt.conf.d/80-servora-ci-retries" <<'CONF'
Acquire::Retries "5";
Acquire::http::Timeout "30";
Acquire::https::Timeout "30";
CONF

echo "APT_UBUNTU_SOURCES_ONLY_READY disabled=$disabled"
