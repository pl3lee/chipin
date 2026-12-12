#!/usr/bin/env bash
# Deploy one published commit to the production stack.
#
#   ./deploy.sh <git-sha>
#
# The images are built by .github/workflows/publish-images.yml and pulled from
# GHCR, so nothing is built here. migrate runs before api through depends_on,
# and `up --wait` returns only once every service is healthy.
#
# rollback/current-sha records the SHA that is actually running; it is written
# only after the health checks pass. rollback/previous-sha is the SHA that
# rollback.sh returns to, and only changes when the target differs from the
# running commit. A failed deploy puts the old .env back, so a retry starts
# from the state that was running before it.
#
# CHIPIN_SKIP_PULL=1 skips the registry pull and uses the images already on the
# host; it exists for local smoke tests of this script, not for deploys.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

readonly env_file=.env
readonly deploy_log=logs/deploys.log
readonly current_file=rollback/current-sha
readonly previous_file=rollback/previous-sha
readonly api_health_url=http://127.0.0.1:8082/healthz
readonly web_url=http://127.0.0.1:3020/

usage() {
  echo "usage: $0 <git-sha>" >&2
  exit 2
}

utc_now() {
  date -u +%Y-%m-%dT%H:%M:%SZ
}

sha_is_valid() {
  [[ "$1" =~ ^[0-9a-f]{7,40}$ ]]
}

[[ $# -eq 1 ]] || usage
sha="$1"
sha_is_valid "$sha" || usage

[[ -f "$env_file" ]] || {
  echo "$env_file is missing; copy .env.example to .env and fill it in" >&2
  exit 1
}

public_app_origin="$(sed -n 's/^PUBLIC_APP_ORIGIN=//p' .env.api 2>/dev/null | tail -n 1 || true)"
public_app_origin="${public_app_origin%$'\r'}"
if (( ${#public_app_origin} >= 2 )); then
  case "$public_app_origin" in
    \"*\") public_app_origin="${public_app_origin:1:-1}" ;;
    \'*\') public_app_origin="${public_app_origin:1:-1}" ;;
  esac
fi
if ! [[ "$public_app_origin" =~ ^https?://[^/]+/?$ ]]; then
  echo "failed: PUBLIC_APP_ORIGIN in .env.api is missing or not an origin: [$public_app_origin]" >&2
  exit 1
fi

mkdir -p logs rollback

current_sha="$(cat "$current_file" 2>/dev/null || true)"
if ! sha_is_valid "$current_sha"; then
  # Installs from before current-sha existed only recorded the running commit
  # in .env; adopt it so the first rollback still has somewhere to go.
  current_sha="$(sed -n 's/^CHIPIN_SHA=//p' "$env_file" | tail -n 1)"
  sha_is_valid "$current_sha" || current_sha=""
fi

if [[ -n "$current_sha" && "$sha" != "$current_sha" ]]; then
  printf '%s\n' "$current_sha" > "$previous_file"
fi

# Keep the .env this deploy started from; a failure puts it back untouched.
env_backup="$(mktemp)"
cp -p "$env_file" "$env_backup"
failure_reason=
cleanup() {
  local status=$?
  if (( status != 0 )); then
    mv -f "$env_backup" "$env_file"
    printf '%s deploy %s %s; restored %s\n' \
      "$(utc_now)" "$sha" "${failure_reason:-failed}" "$env_file" >> "$deploy_log"
  else
    rm -f "$env_backup"
  fi
}
trap cleanup EXIT

# Rewrite CHIPIN_SHA in place, appending it when .env does not have it yet.
tmp_env="$(mktemp)"
awk -v sha="$sha" '
  /^CHIPIN_SHA=/ { print "CHIPIN_SHA=" sha; found = 1; next }
  { print }
  END { if (!found) print "CHIPIN_SHA=" sha }
' "$env_file" > "$tmp_env"
mv "$tmp_env" "$env_file"

printf '%s deploy %s started (current %s)\n' "$(utc_now)" "$sha" "${current_sha:-none}" >> "$deploy_log"

# Create the bind mounts as the deploy user. The Postgres and Redis entrypoints
# chown their own data directories; the receipts inside data/uploads stay
# root-owned, and backup.sh and restore.sh handle those through a container.
mkdir -p data/postgres data/redis data/uploads

if [[ "${CHIPIN_SKIP_PULL:-0}" == "1" ]]; then
  echo "CHIPIN_SKIP_PULL=1: using the images already on this host"
else
  docker compose pull
fi

if ! docker compose up -d --wait; then
  failure_reason="failed to start"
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

check_origin_action() {
  local label="$1" url="$2" origin="$3"
  local host="${origin#*://}"
  host="${host%/}"
  local scheme="${origin%%://*}"
  local body_file status body
  body_file="$(mktemp)"
  status="$(curl --silent --show-error --max-time 10 \
    --retry 5 --retry-delay 2 --retry-connrefused \
    --write-out '%{http_code}' --output "$body_file" \
    -X POST "${url%/}/welcome.data" \
    -H "Host: $host" \
    -H "Origin: $origin" \
    -H "X-Forwarded-Proto: $scheme" \
    -H "X-Forwarded-Host: $host" \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data 'intent=deploy-check' || true)"
  body="$(cat "$body_file")"
  rm -f "$body_file"
  if [[ "$body" == *"Unknown form"* ]]; then
    echo "ok: $label $origin ${url%/}/welcome.data"
    return 0
  fi
  echo "failed: $label $origin ${url%/}/welcome.data status=$status ${body%%$'\n'*}" >&2
  return 1
}

if ! check_url api "$api_health_url" || ! check_url web "$web_url"; then
  failure_reason="failed the health check"
elif ! check_origin_action web "$web_url" "$public_app_origin"; then
  failure_reason="failed the form-post origin check"
fi

if [[ -n "$failure_reason" ]]; then
  docker compose ps >&2 || true
  docker compose logs --tail 200 >&2 || true
  exit 1
fi

printf '%s\n' "$sha" > "$current_file"
printf '%s deploy %s healthy (current %s)\n' "$(utc_now)" "$sha" "$sha" >> "$deploy_log"
echo "deployed $sha"
