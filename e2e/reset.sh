#!/usr/bin/env bash
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

mkdir -p "$LOG_DIR" "$BIN_DIR"

if [ ! -x "$BIN_DIR/seed" ]; then
	log "building the seed command"
	( cd "$ROOT_DIR/api" && go build -o "$BIN_DIR/seed" ./cmd/seed ) > "$LOG_DIR/seed-build.log" 2>&1 || {
		tail -n 30 "$LOG_DIR/seed-build.log" >&2 || true
		exit 1
	}
fi

log "resetting the seeded data"
if ! ( cd "$ROOT_DIR/api" && env LOCAL_AUTH_BYPASS=true DATABASE_URL="$E2E_DATABASE_URL" "$BIN_DIR/seed" -reset ) > "$LOG_DIR/seed.log" 2>&1; then
	tail -n 30 "$LOG_DIR/seed.log" >&2 || true
	log "seed reset failed; is the stack up? (e2e/up.sh)"
	exit 1
fi
log "seed reset complete"

# The review sign-in refuses a server after ten failures in a quarter of an
# hour. A suite starts with a clear window instead of inheriting one.
clear_review_attempts() {
	local key="review_sign_in:failures"
	if command -v docker >/dev/null 2>&1 && docker inspect "$E2E_REDIS_CONTAINER" >/dev/null 2>&1; then
		docker exec "$E2E_REDIS_CONTAINER" redis-cli DEL "$key" >/dev/null 2>&1 || true
	elif command -v brew >/dev/null 2>&1 && [ -x "$(redis_bin)/redis-cli" ]; then
		"$(redis_bin)/redis-cli" -h 127.0.0.1 -p "$E2E_REDIS_PORT" DEL "$key" >/dev/null 2>&1 || true
	fi
}
clear_review_attempts
