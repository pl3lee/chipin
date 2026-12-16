#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="$ROOT_DIR/.dev-phone"
LOG_DIR="$RUN_DIR/logs"

API_PORT="${DEV_API_PORT:-8080}"
WEB_PORT="${DEV_WEB_PORT:-5173}"
METRO_PORT="${DEV_METRO_PORT:-8081}"
FRIEND_EMAIL="${DEV_FRIEND_EMAIL:-friend@chipin.local}"
FRIEND_CODE="${DEV_FRIEND_CODE:-424242}"
FRIEND_CLAIMS="${DEV_FRIEND_CLAIMS:-Priya Nair}"
MAILPIT_SMTP_PORT="${DEV_MAILPIT_SMTP_PORT:-11125}"
MAILPIT_HTTP_PORT="${DEV_MAILPIT_HTTP_PORT:-18125}"
MAILPIT_CONTAINER="chipin-dev-mailpit-${MAILPIT_SMTP_PORT}"

log() {
	printf '[dev-phone] %s\n' "$*" >&2
}

fail() {
	log "$1"
	if [ -n "${2:-}" ] && [ -f "$2" ]; then
		tail -n 30 "$2" >&2 || true
	fi
	exit 1
}

usage() {
	cat >&2 <<'EOF'
usage:
  scripts/dev-phone.sh             start the dev stack and Metro, and open the app in Expo Go
  scripts/dev-phone.sh --android   build the app and install it on an Android device or emulator
  scripts/dev-phone.sh --ios       build the app and install it on an iOS simulator (macOS only)
  scripts/dev-phone.sh down        stop the API, the web dev server and Metro of an earlier run

environment:
  DEV_HOST             this computer's LAN address, when detection fails
  DEV_DATABASE         database to use; chipin in the main checkout, chipin_<worktree> in a worktree
  DEV_API_PORT         API port, default 8080
  DEV_WEB_PORT         web dev server port, default 5173
  DEV_METRO_PORT       Metro port, default 8081
  DEV_FRIEND_EMAIL     second user's email, default friend@chipin.local
  DEV_FRIEND_CODE      second user's email sign-in code, default 424242
  DEV_FRIEND_CLAIMS    name of the placeholder the second user claims, default Priya Nair
  DEV_MAILPIT_SMTP_PORT Mailpit SMTP port, default 11125
  DEV_MAILPIT_HTTP_PORT Mailpit web UI port, default 18125
EOF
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
	log "stopping the $name"
	kill -TERM -- "-$pid" 2>/dev/null || true
	for _ in $(seq 1 100); do
		if ! kill -0 "$pid" 2>/dev/null; then
			return 0
		fi
		sleep 0.1
	done
	log "killing the $name"
	kill -KILL -- "-$pid" 2>/dev/null || true
}

stop_previous() {
	local pid
	if [ -f "$RUN_DIR/phone.pid" ]; then
		pid="$(cat "$RUN_DIR/phone.pid")"
		if [ "$pid" != "$$" ] && kill -0 "$pid" 2>/dev/null; then
			log "stopping Metro from an earlier run"
			pkill -TERM -P "$pid" 2>/dev/null || true
			for _ in $(seq 1 150); do
				if ! kill -0 "$pid" 2>/dev/null; then
					break
				fi
				sleep 0.1
			done
			if kill -0 "$pid" 2>/dev/null; then
				log "killing the earlier run"
				pkill -KILL -P "$pid" 2>/dev/null || true
				kill -KILL "$pid" 2>/dev/null || true
			fi
		fi
		rm -f "$RUN_DIR/phone.pid"
	fi
	stop_process api
	stop_process web
	stop_mailpit
}

stop_mailpit() {
	case "$(uname -s)" in
		Linux)
			if [ -f "$RUN_DIR/mailpit.container" ]; then
				docker rm -fv "$(cat "$RUN_DIR/mailpit.container")" >/dev/null 2>&1 || true
				rm -f "$RUN_DIR/mailpit.container"
			fi
			;;
		Darwin)
			if [ -f "$RUN_DIR/mailpit.pid" ]; then
				kill -TERM "$(cat "$RUN_DIR/mailpit.pid")" 2>/dev/null || true
				rm -f "$RUN_DIR/mailpit.pid"
			fi
			;;
	esac
}

start_mailpit() {
	case "$(uname -s)" in
		Linux)
			docker rm -fv "$MAILPIT_CONTAINER" >/dev/null 2>&1 || true
			docker run -d --name "$MAILPIT_CONTAINER" \
				-p "127.0.0.1:${MAILPIT_SMTP_PORT}:1025" \
				-p "127.0.0.1:${MAILPIT_HTTP_PORT}:8025" \
				axllent/mailpit:v1.27.0 >>"$LOG_DIR/mailpit.log" 2>&1 ||
				fail "could not start Mailpit" "$LOG_DIR/mailpit.log"
			printf '%s\n' "$MAILPIT_CONTAINER" > "$RUN_DIR/mailpit.container"
			;;
		Darwin)
			if ! command -v mailpit >/dev/null 2>&1; then
				HOMEBREW_NO_AUTO_UPDATE=1 brew install mailpit >"$LOG_DIR/mailpit-install.log" 2>&1 ||
					fail "brew install mailpit failed" "$LOG_DIR/mailpit-install.log"
			fi
			mailpit --smtp "127.0.0.1:${MAILPIT_SMTP_PORT}" \
				--listen "127.0.0.1:${MAILPIT_HTTP_PORT}" \
				--database "$RUN_DIR/mailpit.db" >>"$LOG_DIR/mailpit.log" 2>&1 &
			printf '%s\n' "$!" > "$RUN_DIR/mailpit.pid"
			;;
		*) fail "unsupported platform: $(uname -s)" ;;
	esac
}

cleanup() {
	pkill -TERM -P $$ 2>/dev/null || true
	if [ -f "$RUN_DIR/phone.pid" ] && [ "$(cat "$RUN_DIR/phone.pid")" != "$$" ]; then
		return 0
	fi
	stop_previous
}

require_command() {
	local fix
	case "$1" in
		go | node | pnpm) fix="run mise install (see mise.toml)" ;;
		docker) fix="install Docker with Compose" ;;
		curl) fix="install curl" ;;
		*) fix="install it" ;;
	esac
	command -v "$1" >/dev/null 2>&1 || fail "missing required command: $1; $fix"
}

version_at_least() {
	local have="$1" want="$2" index have_part want_part
	local -a have_parts want_parts
	IFS='.' read -r -a have_parts <<<"$have"
	IFS='.' read -r -a want_parts <<<"$want"
	for index in 0 1 2; do
		have_part="${have_parts[index]:-0}"
		want_part="${want_parts[index]:-0}"
		have_part="${have_part%%[!0-9]*}"
		want_part="${want_part%%[!0-9]*}"
		have_part="${have_part:-0}"
		want_part="${want_part:-0}"
		if [ "$have_part" -gt "$want_part" ]; then
			return 0
		fi
		if [ "$have_part" -lt "$want_part" ]; then
			return 1
		fi
	done
	return 0
}

check_versions() {
	local required_go required_pnpm found
	required_go="$(sed -n 's/^go \([0-9][0-9.]*\).*$/\1/p' "$ROOT_DIR/api/go.mod" | head -n 1)"
	[ -n "$required_go" ] || fail "could not read the Go version from api/go.mod"
	found="$(go env GOVERSION)"
	if ! version_at_least "${found#go}" "$required_go"; then
		fail "Go ${found#go} is older than $required_go from api/go.mod; run mise install to get the versions in mise.toml"
	fi
	found="$(node --version)"
	if ! version_at_least "${found#v}" "22.18.0"; then
		fail "Node ${found#v} is older than 22.18; run mise install to get the versions in mise.toml"
	fi
	required_pnpm="$(sed -n 's/.*"packageManager": *"pnpm@\([^"]*\)".*/\1/p' "$ROOT_DIR/package.json")"
	[ -n "$required_pnpm" ] || fail "could not read the pnpm version from package.json"
	found="$(pnpm --version)"
	if [ "${found%%.*}" != "${required_pnpm%%.*}" ]; then
		fail "pnpm $found is not major version ${required_pnpm%%.*}; package.json pins pnpm $required_pnpm, so run mise install to get the versions in mise.toml"
	fi
}

resolve_dir() {
	(cd "$ROOT_DIR" && cd "$1" && pwd) 2>/dev/null
}

detect_database() {
	if [ -n "${DEV_DATABASE:-}" ]; then
		printf '%s' "$DEV_DATABASE"
		return 0
	fi
	local git_dir common_dir name
	git_dir="$(git -C "$ROOT_DIR" rev-parse --git-dir 2>/dev/null || true)"
	common_dir="$(git -C "$ROOT_DIR" rev-parse --git-common-dir 2>/dev/null || true)"
	if [ -z "$git_dir" ] || [ -z "$common_dir" ]; then
		printf 'chipin'
		return 0
	fi
	git_dir="$(resolve_dir "$git_dir")" || git_dir=""
	common_dir="$(resolve_dir "$common_dir")" || common_dir=""
	if [ -z "$git_dir" ] || [ -z "$common_dir" ] || [ "$git_dir" = "$common_dir" ]; then
		printf 'chipin'
		return 0
	fi
	name="$(printf '%s' "${ROOT_DIR##*/}" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9]/_/g')"
	# PostgreSQL stops reading an identifier at 63 bytes, so the name stops there.
	printf 'chipin_%s' "$name" | cut -b1-63
}

detect_host() {
	if [ -n "${DEV_HOST:-}" ]; then
		printf '%s' "$DEV_HOST"
		return
	fi
	case "$(uname -s)" in
		Darwin)
			ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true
			;;
		*)
			ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n 1 || true
			;;
	esac
}

require_free_port() {
	if curl -s -o /dev/null --max-time 1 "http://127.0.0.1:$1/"; then
		fail "port $1 is in use; run pnpm dev:phone:down, stop what listens there, or set $2"
	fi
}

wait_for_url() {
	local url="$1" label="$2" log_file="$3" pid="$4"
	local deadline=$(( $(date +%s) + 180 ))
	until curl -sf -o /dev/null --max-time 2 "$url"; do
		kill -0 "$pid" 2>/dev/null || fail "the $label stopped" "$log_file"
		[ "$(date +%s)" -lt "$deadline" ] || fail "the $label did not answer at $url" "$log_file"
		sleep 1
	done
}

PLATFORM=""
for argument in "$@"; do
	case "$argument" in
		--android | --ios)
			PLATFORM="${argument#--}"
			;;
		down)
			stop_previous
			log "stopped; PostgreSQL and Redis keep running (cd api && make down)"
			exit 0
			;;
		*)
			usage
			exit 1
			;;
	esac
done

if [ "$PLATFORM" = "ios" ] && [ "$(uname -s)" != "Darwin" ]; then
	fail "--ios builds the app with Xcode, so it needs macOS; use --android, or run pnpm dev:phone for Expo Go"
fi
if [ "$PLATFORM" = "android" ] && [ -z "${ANDROID_HOME:-}" ] && [ -z "${ANDROID_SDK_ROOT:-}" ]; then
	fail "--android needs the Android SDK; install Android Studio with its SDK and set ANDROID_HOME to the SDK path, or run pnpm dev:phone for Expo Go"
fi

for command in docker go pnpm node curl; do
	require_command "$command"
done
check_versions

DATABASE_NAME="$(detect_database)"
if ! [[ "$DATABASE_NAME" =~ ^[a-z_][a-z0-9_]{0,62}$ ]]; then
	fail "database name '$DATABASE_NAME' is not a PostgreSQL name; set DEV_DATABASE to match ^[a-z_][a-z0-9_]{0,62}$"
fi

HOST="$(detect_host)"
[ -n "$HOST" ] || fail "could not find this computer's LAN address; set DEV_HOST"
WEB_URL="http://$HOST:$WEB_PORT"
API_URL="http://127.0.0.1:$API_PORT"

mkdir -p "$LOG_DIR"
stop_previous
trap cleanup EXIT
trap 'exit 130' INT TERM
printf '%s\n' "$$" > "$RUN_DIR/phone.pid"
require_free_port "$API_PORT" DEV_API_PORT
require_free_port "$WEB_PORT" DEV_WEB_PORT
require_free_port "$METRO_PORT" DEV_METRO_PORT

log "installing JavaScript dependencies"
(cd "$ROOT_DIR" && pnpm install --frozen-lockfile) > "$LOG_DIR/install.log" 2>&1 ||
	fail "pnpm install failed" "$LOG_DIR/install.log"

log "starting PostgreSQL and Redis"
(cd "$ROOT_DIR/api" && docker compose up -d --wait) > "$LOG_DIR/datastores.log" 2>&1 ||
	fail "docker compose could not start PostgreSQL and Redis" "$LOG_DIR/datastores.log"

MAILPIT_READY=""
if [ -z "${SMTP_HOST:-}" ]; then
	start_mailpit
	export SMTP_HOST=localhost SMTP_PORT="$MAILPIT_SMTP_PORT" SMTP_TLS=none SMTP_USERNAME= SMTP_PASSWORD= EMAIL_FROM='ChipIn <signin@chipin.local>'
	MAILPIT_READY="  Mailpit              http://localhost:$MAILPIT_HTTP_PORT"
fi

log "using the database $DATABASE_NAME"
if [ -z "$(cd "$ROOT_DIR/api" && docker compose exec -T postgres psql -U chipin -d chipin -tAc \
	"SELECT 1 FROM pg_database WHERE datname = '$DATABASE_NAME'" 2>>"$LOG_DIR/database.log")" ]; then
	log "creating the database $DATABASE_NAME"
	(cd "$ROOT_DIR/api" && docker compose exec -T postgres psql -U chipin -d chipin \
		-c "CREATE DATABASE \"$DATABASE_NAME\"") \
		>>"$LOG_DIR/database.log" 2>&1 ||
		fail "could not create the database $DATABASE_NAME" "$LOG_DIR/database.log"
fi

export DATABASE_URL="postgres://chipin:chipin@localhost:54329/$DATABASE_NAME?sslmode=disable"
export POSTGRES_DSN="$DATABASE_URL"
export REDIS_ADDR="localhost:63799"

log "running migrations and the seed"
(cd "$ROOT_DIR/api" && make migrate-up && make seed) > "$LOG_DIR/seed.log" 2>&1 ||
	fail "migrations or the seed failed" "$LOG_DIR/seed.log"

export LOCAL_AUTH_BYPASS=true
export REVIEW_ACCOUNT_EMAIL="$FRIEND_EMAIL"
export REVIEW_ACCOUNT_CODE="$FRIEND_CODE"

# Job control gives each background job its own process group, so stopping a
# job also stops air's API child and the Vite workers.
set -m

log "starting the API with live reload on port $API_PORT"
(cd "$ROOT_DIR/api" && exec env APP_ADDR=":$API_PORT" PUBLIC_APP_ORIGIN="$WEB_URL" go tool air -c .air.toml) \
	> "$LOG_DIR/api.log" 2>&1 &
API_PID=$!
printf '%s\n' "$API_PID" > "$RUN_DIR/api.pid"

log "starting the web dev server on 0.0.0.0:$WEB_PORT"
(cd "$ROOT_DIR/web" && exec env API_ORIGIN="$API_URL" MOBILE_EXPO_GO_REDIRECTS=true \
	pnpm exec react-router dev --host 0.0.0.0 --port "$WEB_PORT" --strictPort) \
	> "$LOG_DIR/web.log" 2>&1 &
WEB_PID=$!
printf '%s\n' "$WEB_PID" > "$RUN_DIR/web.pid"

set +m

wait_for_url "$API_URL/v1/server" API "$LOG_DIR/api.log" "$API_PID"
wait_for_url "http://127.0.0.1:$WEB_PORT/v1/server" "web dev server" "$LOG_DIR/web.log" "$WEB_PID"

log "signing in the second user and joining them to a group with you"
FRIEND_READY="  Second user          $FRIEND_EMAIL, code $FRIEND_CODE   (Continue with email)"
if ! REVIEW_ACCOUNT_CODE="$FRIEND_CODE" node "$ROOT_DIR/scripts/dev-friend.mjs" "$API_URL" "$FRIEND_EMAIL" "$FRIEND_CLAIMS" \
	"$ROOT_DIR/api" > "$LOG_DIR/friend.log" 2>&1; then
	FRIEND_READY="  Second user          unavailable, see $LOG_DIR/friend.log"
	log "warning: the second user is unavailable; read $LOG_DIR/friend.log, check DEV_FRIEND_CLAIMS, and run DATABASE_URL='$DATABASE_URL' make -C api seed-reset to rebuild Dev User's groups"
fi

if [ -n "$PLATFORM" ]; then
	APP_READY="  App build            expo run builds the development app and installs it on the connected device or emulator"
else
	APP_READY="  Expo Go              scan the QR code below, or open exp://$HOST:$METRO_PORT"
fi

cat >&2 <<EOF

[dev-phone] ready
  Server for the app   $WEB_URL   (the connect screen is filled in)
  Web on this computer http://localhost:$WEB_PORT   (signed in as Dev User)
  You                  Dev User, no sign-in
$FRIEND_READY
$MAILPIT_READY
  Database             $DATABASE_NAME
  Logs                 $LOG_DIR
$APP_READY
  Warning              the local auth bypass is open to anyone on this network, so use a trusted network

EOF
if command -v tailscale >/dev/null 2>&1; then
	log "phone on another network: DEV_HOST=\$(tailscale ip -4) pnpm dev:phone"
fi

cd "$ROOT_DIR/mobile"
case "$PLATFORM" in
	android)
		env REACT_NATIVE_PACKAGER_HOSTNAME="$HOST" EXPO_PUBLIC_DEFAULT_SERVER_URL="$WEB_URL" \
			./node_modules/.bin/expo run:android --port "$METRO_PORT"
		;;
	ios)
		env REACT_NATIVE_PACKAGER_HOSTNAME="$HOST" EXPO_PUBLIC_DEFAULT_SERVER_URL="$WEB_URL" \
			./node_modules/.bin/expo run:ios --port "$METRO_PORT"
		;;
	*)
		env REACT_NATIVE_PACKAGER_HOSTNAME="$HOST" EXPO_PUBLIC_DEFAULT_SERVER_URL="$WEB_URL" \
			./node_modules/.bin/expo start --lan --go --port "$METRO_PORT"
		;;
esac
