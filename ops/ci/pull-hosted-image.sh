#!/usr/bin/env bash
# Hosted jobs only. Keep the existing docker run and Dockerfile tags local
# to this runner, without changing local CI or the deployment environment.
set -euo pipefail

image=${1:?expected a tagged CI image}
case "$image" in
  node:*|caddy:*) source="public.ecr.aws/docker/library/$image" ;;
  cloudflare/cloudflared:*) source="mirror.gcr.io/$image" ;;
  *) echo "Unsupported hosted CI image: $image" >&2; exit 2 ;;
esac

if docker pull "$source"; then
  docker tag "$source" "$image"
else
  echo "::warning::Unable to pull $source, trying Docker Hub for $image"
  docker pull "$image"
fi
