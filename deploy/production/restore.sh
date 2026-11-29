#!/usr/bin/env bash
# DESTRUCTIVE: replace the database and the uploads of the production stack
# with objects from S3.
#
#   ./restore.sh <dump-s3-uri> <uploads-s3-uri>
#
# Every row in the database and every file under data/uploads is replaced by
# the given objects; anything written after the backup is lost. api, web and
# migrate are stopped for the restore and started again afterwards. The
# database is dropped and recreated, so schema objects added after the backup
# do not survive either. Reads the AWS settings from .env.backup.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

readonly backup_env=.env.backup

usage() {
  echo "usage: $0 <dump-s3-uri> <uploads-s3-uri>" >&2
  echo "example: $0 s3://bucket/chipin/chipin-20261129T040015Z.dump s3://bucket/chipin/chipin-uploads-20261129T040015Z.tar.gz" >&2
  exit 2
}

log() {
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

die() {
  log "ERROR: $*" >&2
  exit 1
}

require() {
  local name="$1"
  [[ -n "${!name:-}" ]] || die "$name is empty in $backup_env"
}

[[ $# -eq 2 ]] || usage
dump_uri="$1"
uploads_uri="$2"

[[ -f "$backup_env" ]] || die "$backup_env is missing; copy .env.backup.example to .env.backup"

set -a
# .env.backup only exists on the server, so shellcheck cannot follow it.
# shellcheck disable=SC1091
. ./.env.backup
set +a

require AWS_ACCESS_KEY_ID
require AWS_SECRET_ACCESS_KEY
require AWS_DEFAULT_REGION

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

log "downloading $dump_uri"
aws s3 cp "$dump_uri" "$tmp_dir/db.dump" --only-show-errors

log "downloading $uploads_uri"
aws s3 cp "$uploads_uri" "$tmp_dir/uploads.tar.gz" --only-show-errors

log "stopping api, web and migrate"
docker compose stop api web migrate

# --clean only drops objects the dump contains, so recreate the database or a
# table from a later migration would survive and contradict the restored one.
log "recreating the database"
docker compose up -d --wait db
docker compose exec -T db dropdb -U chipin --force --if-exists chipin
docker compose exec -T db createdb -U chipin -O chipin chipin

log "restoring the database"
docker compose exec -T db pg_restore -U chipin -d chipin --no-owner --no-privileges < "$tmp_dir/db.dump"

# Clear and extract in a one-off api container so the receipts keep the
# root:root 0640 owner and mode the API wrote them with; the deploy user
# cannot write those files itself.
log "replacing data/uploads"
docker compose run --rm --no-deps -T --entrypoint sh api -c \
  'mkdir -p /data/uploads && find /data/uploads -mindepth 1 -delete && tar -xzf - -C /data/uploads' \
  < "$tmp_dir/uploads.tar.gz"

log "starting the stack"
docker compose up -d --wait

log "restore finished"
