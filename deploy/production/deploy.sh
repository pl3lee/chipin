#!/usr/bin/env bash
# Deploy one published commit to the production stack.
#
#   ./deploy.sh <git-sha>
#
# The images are built by .github/workflows/publish-images.yml and pulled from
# GHCR, so nothing is built here. migrate runs before api through depends_on,
# and `up --wait` returns only once every service is healthy.
#
# CHIPIN_SKIP_PULL=1 skips the registry pull and uses the images already on the
# host; it exists for local smoke tests of this script, not for deploys.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

readonly env_file=.env
readonly deploy_log=logs/deploys.log
readonly rollback_file=rollback/previous-sha
readonly api_health_url=http://127.0.0.1:8082/healthz
readonly web_url=http://127.0.0.1:3020/

usage() {
  echo "usage: $0 <git-sha>" >&2
  exit 2
}

utc_now() {
  date -u +%Y-%m-%dT%H:%M:%SZ
}

[[ $# -eq 1 ]] || usage
sha="$1"
[[ "$sha" =~ ^[0-9a-f]{7,40}$ ]] || usage

[[ -f "$env_file" ]] || {
  echo "$env_file is missing; copy .env.example to .env and fill it in" >&2
  exit 1
}

mkdir -p logs rollback

previous_sha="$(sed -n 's/^CHIPIN_SHA=//p' "$env_file" | tail -n 1)"
# Only a real SHA is worth keeping; .env starts with a CHANGE_ME placeholder.
if [[ "$previous_sha" =~ ^[0-9a-f]{7,40}$ ]]; then
  printf '%s\n' "$previous_sha" > "$rollback_file"
fi

# Rewrite CHIPIN_SHA in place, appending it when .env does not have it yet.
tmp_env="$(mktemp)"
awk -v sha="$sha" '
  /^CHIPIN_SHA=/ { print "CHIPIN_SHA=" sha; found = 1; next }
  { print }
  END { if (!found) print "CHIPIN_SHA=" sha }
' "$env_file" > "$tmp_env"
mv "$tmp_env" "$env_file"

printf '%s deploy %s started (previous %s)\n' "$(utc_now)" "$sha" "${previous_sha:-none}" >> "$deploy_log"

# Create the bind mounts as the deploy user. The Postgres and Redis entrypoints
# chown their own data directories, and owning data/uploads lets restore.sh
# replace it without sudo.
mkdir -p data/postgres data/redis data/uploads

if [[ "${CHIPIN_SKIP_PULL:-0}" == "1" ]]; then
  echo "CHIPIN_SKIP_PULL=1: using the images already on this host"
else
  docker compose pull
fi

if ! docker compose up -d --wait; then
  printf '%s deploy %s failed to start\n' "$(utc_now)" "$sha" >> "$deploy_log"
  docker compose ps >&2 || true
  docker compose logs --tail 200 >&2 || true
  exit 1
fi

check_url() {
  local label="$1" url="$2"
  if curl --silent --show-error --fail --output /dev/null --max-time 10 \
    --retry 5 --retry-delay 2 --retry-connrefused "$url"; then
    echo "ok: $label $url"
    return 0
  fi
  echo "failed: $label $url" >&2
  return 1
}

if ! check_url api "$api_health_url" || ! check_url web "$web_url"; then
  printf '%s deploy %s failed the health check\n' "$(utc_now)" "$sha" >> "$deploy_log"
  docker compose ps >&2 || true
  docker compose logs --tail 200 >&2 || true
  exit 1
fi

printf '%s deploy %s healthy\n' "$(utc_now)" "$sha" >> "$deploy_log"
echo "deployed $sha"
