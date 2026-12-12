# shellcheck shell=bash disable=SC2034
# Shared environment for the end-to-end harness. Source this file from the
# scripts, or from a test suite that needs the same URLs and ports.

E2E_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$E2E_DIR/.." && pwd)"
RUN_DIR="${E2E_RUN_DIR:-$E2E_DIR/.run}"
LOG_DIR="$RUN_DIR/logs"
BIN_DIR="$RUN_DIR/bin"

E2E_API_PORT="${E2E_API_PORT:-18080}"
E2E_INVITED_API_PORT="${E2E_INVITED_API_PORT:-18081}"
E2E_WEB_PORT="${E2E_WEB_PORT:-15173}"
E2E_FX_PORT="${E2E_FX_PORT:-18090}"
E2E_POSTGRES_PORT="${E2E_POSTGRES_PORT:-15442}"
E2E_REDIS_PORT="${E2E_REDIS_PORT:-16399}"
E2E_POSTGRES_USER="${E2E_POSTGRES_USER:-chipin}"
E2E_POSTGRES_PASSWORD="${E2E_POSTGRES_PASSWORD:-chipin}"
E2E_POSTGRES_DB="${E2E_POSTGRES_DB:-chipin}"
E2E_DATABASE_URL="${E2E_DATABASE_URL:-postgres://${E2E_POSTGRES_USER}:${E2E_POSTGRES_PASSWORD}@127.0.0.1:${E2E_POSTGRES_PORT}/${E2E_POSTGRES_DB}?sslmode=disable}"

E2E_POSTGRES_CONTAINER="${E2E_POSTGRES_CONTAINER:-chipin-e2e-postgres-${E2E_POSTGRES_PORT}}"
E2E_REDIS_CONTAINER="${E2E_REDIS_CONTAINER:-chipin-e2e-redis-${E2E_REDIS_PORT}}"

E2E_SESSION_SECRET="${E2E_SESSION_SECRET:-chipin-e2e-session-secret}"
E2E_AUTH_SECRET="${E2E_AUTH_SECRET:-chipin-e2e-auth-secret}"
# The only email the invite-only API lets through without an existing account.
E2E_INVITED_EMAIL="${E2E_INVITED_EMAIL:-invited@example.com}"
# The App Review account. The password is a fixture, not a secret: up.sh hashes
# it at start-up and keeps the hash, so no hash sits in the repository.
E2E_REVIEW_EMAIL="${E2E_REVIEW_EMAIL:-review@example.com}"
E2E_REVIEW_PASSWORD="${E2E_REVIEW_PASSWORD:-app-review-password}"
E2E_REVIEW_PASSWORD_HASH_FILE="$RUN_DIR/review-password-hash"

E2E_API_URL="http://127.0.0.1:${E2E_API_PORT}"
E2E_INVITED_API_URL="http://127.0.0.1:${E2E_INVITED_API_PORT}"
E2E_WEB_URL="http://127.0.0.1:${E2E_WEB_PORT}"
E2E_FX_URL="http://127.0.0.1:${E2E_FX_PORT}"
E2E_ANDROID_WEB_URL="http://10.0.2.2:${E2E_WEB_PORT}"

# The harness offers Sign in with Apple so a client can list, connect and disconnect it:
# the provider list uses the sign-in gateway, which stays off when its key will not parse.
# With no key set, a throwaway P-256 key is generated once per run under $RUN_DIR.
E2E_APPLE_KEY_ID="${E2E_APPLE_KEY_ID:-e2e-apple-key}"
E2E_APPLE_TEAM_ID="${E2E_APPLE_TEAM_ID:-e2e-apple-team}"
E2E_APPLE_SERVICES_ID="${E2E_APPLE_SERVICES_ID:-app.chipin.e2e}"
E2E_APPLE_PRIVATE_KEY_FILE="$RUN_DIR/apple-private-key"
if [ -z "${E2E_APPLE_PRIVATE_KEY:-}" ]; then
	if [ ! -s "$E2E_APPLE_PRIVATE_KEY_FILE" ]; then
		if ! command -v openssl >/dev/null 2>&1; then
			printf '[e2e] missing required command: openssl (install OpenSSL to generate the throwaway Apple key)\n' >&2
			exit 1
		fi
		mkdir -p "$RUN_DIR"
		_e2e_apple_tmp="$E2E_APPLE_PRIVATE_KEY_FILE.tmp.$$"
		if ! openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$_e2e_apple_tmp" >/dev/null 2>&1; then
			printf '[e2e] failed to generate the throwaway Apple key with openssl\n' >&2
			rm -f "$_e2e_apple_tmp"
			exit 1
		fi
		chmod 600 "$_e2e_apple_tmp"
		ln "$_e2e_apple_tmp" "$E2E_APPLE_PRIVATE_KEY_FILE" 2>/dev/null || true
		rm -f "$_e2e_apple_tmp"
	fi
	E2E_APPLE_PRIVATE_KEY="$(cat "$E2E_APPLE_PRIVATE_KEY_FILE")"
fi
E2E_APPLE_REDIRECT_URL="${E2E_APPLE_REDIRECT_URL:-${E2E_WEB_URL}/v1/auth/apple/callback}"

log() {
	printf '[e2e] %s\n' "$*" >&2
}

wait_for_http() {
	local url="$1" name="$2" timeout="${3:-60}" deadline
	deadline=$(( $(date +%s) + timeout ))
	while ! curl -fsS --max-time 2 --output /dev/null "$url" 2>/dev/null; do
		if [ "$(date +%s)" -ge "$deadline" ]; then
			log "$name did not answer $url within ${timeout}s"
			return 1
		fi
		sleep 1
	done
}

write_pid() {
	printf '%s\n' "$2" > "$RUN_DIR/$1.pid"
}

stop_process() {
	local name="$1" file="$RUN_DIR/$1.pid" pid
	if [ ! -f "$file" ]; then
		return 0
	fi
	pid="$(cat "$file")"
	rm -f "$file"
	if [ -z "$pid" ] || ! kill -0 "$pid" 2>/dev/null; then
		return 0
	fi
	log "stopping $name (pid $pid)"
	kill -TERM "$pid" 2>/dev/null || true
	for _ in $(seq 1 100); do
		if ! kill -0 "$pid" 2>/dev/null; then
			return 0
		fi
		sleep 0.1
	done
	kill -KILL "$pid" 2>/dev/null || true
}

postgres_bin() {
	printf '%s/bin' "$(brew --prefix postgresql@17)"
}

redis_bin() {
	printf '%s/bin' "$(brew --prefix redis)"
}

# Packs "<weight> <item>" arguments longest first into the emptiest of <total>
# shards. Leaves this shard's items, longest first, in PACK_ITEMS and their
# total weight, in seconds, in PACK_SECONDS.
pack_shard() {
	local index="$1" total="$2" weight item best slot
	shift 2

	local loads=()
	for slot in $(seq 1 "$total"); do
		loads+=(0)
	done

	PACK_ITEMS=()
	PACK_SECONDS=0
	while IFS=' ' read -r weight item; do
		if [ -z "${item:-}" ]; then
			continue
		fi
		best=1
		for slot in $(seq 2 "$total"); do
			if [ "${loads[slot - 1]}" -lt "${loads[best - 1]}" ]; then
				best=$slot
			fi
		done
		loads[best - 1]=$(( ${loads[best - 1]} + weight ))
		if [ "$best" -eq "$index" ]; then
			PACK_ITEMS+=("$item")
			PACK_SECONDS=$(( PACK_SECONDS + weight ))
		fi
	done < <(printf '%s\n' "$@" | sort -rn -k1,1 -k2,2)
}
