#!/usr/bin/env bash
# Nightly off-host backup of the production stack.
#
#   ./backup.sh
#
# Dumps the database in custom format and archives the uploads, uploads both to
# S3 with the AWS CLI, then removes the temporary files. Reads .env.backup; the
# cron line is in ../README.md under "Production (getchipin.app)".
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

readonly backup_env=.env.backup
readonly log_file=logs/backup.log

mkdir -p logs

log() {
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$log_file"
}

die() {
  log "ERROR: $*"
  exit 1
}

require() {
  local name="$1"
  [[ -n "${!name:-}" ]] || die "$name is empty in $backup_env"
}

[[ -f "$backup_env" ]] || die "$backup_env is missing; copy .env.backup.example to .env.backup"

set -a
# .env.backup only exists on the server, so shellcheck cannot follow it.
# shellcheck disable=SC1091
. ./.env.backup
set +a

require AWS_ACCESS_KEY_ID
require AWS_SECRET_ACCESS_KEY
require AWS_DEFAULT_REGION
require BACKUP_S3_BUCKET

[[ -d data/uploads ]] || die "data/uploads is missing; start the stack before backing it up"

tmp_dir="$(mktemp -d)"
api_paused=0

unpause_api() {
  if (( api_paused == 0 )); then
    return 0
  fi
  docker compose unpause api
  api_paused=0
}

cleanup() {
  local status=$?
  unpause_api || log "WARN: api is still paused; run: docker compose unpause api"
  rm -rf "$tmp_dir"
  if (( status != 0 )); then
    log "FAILED: backup exited with status $status"
  fi
}
trap cleanup EXIT

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
dump_name="chipin-$stamp.dump"
uploads_name="chipin-uploads-$stamp.tar.gz"
prefix="${BACKUP_S3_PREFIX:+${BACKUP_S3_PREFIX%/}/}"

s3_uri() {
  printf 's3://%s/%s%s\n' "$BACKUP_S3_BUCKET" "$prefix" "$1"
}

# Pause the API so the database dump and the uploads archive agree.
log "pausing api"
docker compose pause api
api_paused=1

log "dumping the database to $dump_name"
docker compose exec -T db pg_dump -U chipin -d chipin --format=custom > "$tmp_dir/$dump_name"

# The API container runs as root and writes receipts with mode 0640, so the
# deploy user cannot read data/uploads. Archive through a one-off api
# container, which sees the same bind mount as root; tar stores the owner and
# mode, and restore.sh puts them back the same way.
log "archiving the uploads to $uploads_name"
docker compose run --rm --no-deps -T --entrypoint tar api -C /data/uploads -czf - . > "$tmp_dir/$uploads_name"

log "resuming api"
unpause_api

log "uploading $(s3_uri "$dump_name")"
aws s3 cp "$tmp_dir/$dump_name" "$(s3_uri "$dump_name")" --only-show-errors

log "uploading $(s3_uri "$uploads_name")"
aws s3 cp "$tmp_dir/$uploads_name" "$(s3_uri "$uploads_name")" --only-show-errors

log "backup finished"
