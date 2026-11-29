#!/usr/bin/env bash
# Deploy the commit that ran before the last deploy.
#
#   ./rollback.sh
#
# deploy.sh saves the running SHA to rollback/previous-sha before it switches
# images, so this redeploys that one the same way a forward deploy works.
# Migrations are forward-only: undoing a schema change needs the backup taken
# before the bad release (see backup.sh and restore.sh).
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

readonly rollback_file=rollback/previous-sha

if [[ ! -s "$rollback_file" ]]; then
  echo "$rollback_file is empty; there is no previous deploy to roll back to" >&2
  exit 1
fi

previous_sha="$(tr -d '[:space:]' < "$rollback_file")"
echo "rolling back to $previous_sha"
exec ./deploy.sh "$previous_sha"
