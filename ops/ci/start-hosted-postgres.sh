#!/usr/bin/env bash
# Disposable hosted runners only. Job services would pull before checkout,
# leaving no way to switch registries after a quota or authorization error.
set -euo pipefail
[[ ${RUNNER_ENVIRONMENT:-} == github-hosted ]] || { echo "Hosted runner required" >&2; exit 2; }
case "${1:-}" in
  server) ports=(5432); user=postgres; password=postgres; db=servora_med_test ;;
  platform) ports=(55432 55433); user=platform_pg_admin; password=platform_fixture_only; db=postgres ;;
  *) echo "Expected server or platform" >&2; exit 2 ;;
esac

# postgres:17-alpine. Refresh together after verifying both registry digests.
digest=sha256:af0fdbc877fc571fd90e131fc083cd84b6ab35e2123a34192592c016cffb8428
pull_postgres() {
  local attempt registry
  for attempt in 1 2; do
    for registry in public.ecr.aws/docker docker.io; do
      image="$registry/library/postgres@$digest"
      if timeout -k 5s 60s docker pull "$image"; then return 0; fi
      echo "::warning::PostgreSQL pull failed registry=$registry attempt=$attempt"
    done
    if ((attempt == 1)); then sleep 5; fi
  done
  echo "::error::PostgreSQL image unavailable from both registries" >&2
  return 1
}
pull_postgres

# Each job owns its VM. The peer runs from the same local image, with its
# own data volume. TCP avoids accepting the entrypoint's temporary socket.
for port in "${ports[@]}"; do
  docker run --detach --rm --pull=never --name "ci-postgres-$port" \
    -p "127.0.0.1:$port:5432" -e "POSTGRES_USER=$user" \
    -e "POSTGRES_PASSWORD=$password" -e "POSTGRES_DB=$db" \
    --health-cmd "pg_isready -h 127.0.0.1 -U $user -d $db" \
    --health-interval 5s --health-timeout 5s --health-retries 10 "$image"
done

for port in "${ports[@]}"; do
  for ((i=0; i<60; i++)); do
    state=$(docker inspect --format '{{.State.Health.Status}}' "ci-postgres-$port")
    [[ "$state" == starting ]] || break
    sleep 1
  done
  if [[ "$state" != healthy ]]; then
    docker logs "ci-postgres-$port" >&2
    echo "::error::PostgreSQL on $port is $state" >&2
    exit 1
  fi
done
