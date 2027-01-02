#!/usr/bin/env bash
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

stop_datastores() {
	local platform="$1"
	case "$platform" in
		Linux)
			if command -v docker >/dev/null 2>&1; then
				docker rm -fv "$E2E_POSTGRES_CONTAINER" "$E2E_REDIS_CONTAINER" "$E2E_MAILPIT_CONTAINER" >/dev/null 2>&1 || true
			fi
			;;
		Darwin)
			stop_process redis
			if [ -d "$RUN_DIR/pgdata" ] && command -v brew >/dev/null 2>&1; then
				"$(postgres_bin)/pg_ctl" -D "$RUN_DIR/pgdata" -m fast -w -t 30 stop >/dev/null 2>&1 || true
			fi
			;;
	esac
}

stop_process metro
stop_process fx
stop_process mailpit
stop_process web-signed-out
stop_process web
stop_process api-signed-out
stop_process api-invited
stop_process api
stop_datastores "$(cat "$RUN_DIR/platform" 2>/dev/null || uname -s)"
log "stack stopped"
