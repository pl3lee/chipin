#!/usr/bin/env bash
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

MAILPIT_IMAGE="axllent/mailpit:v1.27.0"
POSTGRES_IMAGE="postgres:17"
REDIS_IMAGE="redis:7"

require_command() {
	if ! command -v "$1" >/dev/null 2>&1; then
		log "missing required command: $1"
		exit 1
	fi
}

fail_with_log() {
	log "$1"
	if [ -n "${2:-}" ] && [ -f "$2" ]; then
		tail -n 30 "$2" >&2 || true
	fi
	exit 1
}

detect_platform() {
	case "$(uname -s)" in
		Linux) printf 'Linux' ;;
		Darwin) printf 'Darwin' ;;
		*)
			log "unsupported platform: $(uname -s)"
			exit 1
			;;
	esac
}

pull_image() {
	local image="$1" attempt
	if docker image inspect "$image" >/dev/null 2>&1; then
		return 0
	fi
	for attempt in 1 2 3 4; do
		if docker pull --quiet "$image" >> "$LOG_DIR/docker-pull.log" 2>&1; then
			return 0
		fi
		log "pulling $image failed (attempt ${attempt} of 4)"
		if [ "$attempt" -lt 4 ]; then
			sleep $(( attempt * 5 ))
		fi
	done
	fail_with_log "could not pull $image" "$LOG_DIR/docker-pull.log"
}

start_docker_datastores() {
	local image
	for image in "$MAILPIT_IMAGE" "$POSTGRES_IMAGE" "$REDIS_IMAGE"; do
		pull_image "$image"
	done
	docker rm -fv "$E2E_MAILPIT_CONTAINER" >/dev/null 2>&1 || true
	docker run -d --name "$E2E_MAILPIT_CONTAINER" -p "127.0.0.1:${E2E_MAILPIT_SMTP_PORT}:1025" -p "127.0.0.1:${E2E_MAILPIT_HTTP_PORT}:8025" "$MAILPIT_IMAGE" >/dev/null
	docker rm -fv "$E2E_POSTGRES_CONTAINER" "$E2E_REDIS_CONTAINER" >/dev/null 2>&1 || true
	log "starting postgres and redis in docker"
	docker run -d --name "$E2E_POSTGRES_CONTAINER" \
		-e "POSTGRES_DB=${E2E_POSTGRES_DB}" \
		-e "POSTGRES_USER=${E2E_POSTGRES_USER}" \
		-e "POSTGRES_PASSWORD=${E2E_POSTGRES_PASSWORD}" \
		-p "127.0.0.1:${E2E_POSTGRES_PORT}:5432" \
		--tmpfs /var/lib/postgresql/data \
		"$POSTGRES_IMAGE" >/dev/null
	docker run -d --name "$E2E_REDIS_CONTAINER" \
		-p "127.0.0.1:${E2E_REDIS_PORT}:6379" \
		--tmpfs /data \
		"$REDIS_IMAGE" redis-server --save '' --appendonly no >/dev/null

	local deadline=$(( $(date +%s) + 60 ))
	until docker exec "$E2E_POSTGRES_CONTAINER" pg_isready -h 127.0.0.1 -U "$E2E_POSTGRES_USER" -d "$E2E_POSTGRES_DB" >/dev/null 2>&1; do
		if [ "$(date +%s)" -ge "$deadline" ]; then
			docker logs --tail 30 "$E2E_POSTGRES_CONTAINER" >&2 || true
			fail_with_log "postgres did not become ready"
		fi
		sleep 1
	done

	deadline=$(( $(date +%s) + 30 ))
	until [ "$(docker exec "$E2E_REDIS_CONTAINER" redis-cli ping 2>/dev/null)" = "PONG" ]; do
		if [ "$(date +%s)" -ge "$deadline" ]; then
			docker logs --tail 30 "$E2E_REDIS_CONTAINER" >&2 || true
			fail_with_log "redis did not become ready"
		fi
		sleep 1
	done
}

# macos-15 runners have no Docker, so postgres and redis come from Homebrew and
# run out of e2e/.run.
start_brew_datastores() {
	export HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_CLEANUP=1

	if ! brew list --versions postgresql@17 >/dev/null 2>&1; then
		log "installing postgresql@17 with Homebrew"
		brew install postgresql@17 > "$LOG_DIR/brew-install.log" 2>&1 ||
			fail_with_log "brew install postgresql@17 failed" "$LOG_DIR/brew-install.log"
	fi
	if ! brew list --versions redis >/dev/null 2>&1; then
		log "installing redis with Homebrew"
		brew install redis >> "$LOG_DIR/brew-install.log" 2>&1 ||
			fail_with_log "brew install redis failed" "$LOG_DIR/brew-install.log"
	fi
	if ! command -v mailpit >/dev/null 2>&1; then
		brew install mailpit >> "$LOG_DIR/brew-install.log" 2>&1 ||
			fail_with_log "brew install mailpit failed" "$LOG_DIR/brew-install.log"
	fi
	mailpit --smtp "127.0.0.1:${E2E_MAILPIT_SMTP_PORT}" --listen "127.0.0.1:${E2E_MAILPIT_HTTP_PORT}" --database "$RUN_DIR/mailpit.db" >> "$LOG_DIR/mailpit.log" 2>&1 &
	write_pid mailpit "$!"

	rm -rf "$RUN_DIR/pgdata" "$RUN_DIR/redis-data"
	mkdir -p "$RUN_DIR/pgdata" "$RUN_DIR/redis-data"

	log "starting postgres on port ${E2E_POSTGRES_PORT}"
	"$(postgres_bin)/initdb" -D "$RUN_DIR/pgdata" -U "$E2E_POSTGRES_USER" --auth=trust \
		--encoding=UTF8 --locale=C > "$LOG_DIR/initdb.log" 2>&1 ||
		fail_with_log "initdb failed" "$LOG_DIR/initdb.log"
	"$(postgres_bin)/pg_ctl" -D "$RUN_DIR/pgdata" -l "$LOG_DIR/postgres.log" \
		-o "-p ${E2E_POSTGRES_PORT} -h 127.0.0.1 -k ${RUN_DIR}" -w -t 60 start \
		>> "$LOG_DIR/initdb.log" 2>&1 ||
		fail_with_log "postgres did not start" "$LOG_DIR/postgres.log"
	"$(postgres_bin)/createdb" -h 127.0.0.1 -p "$E2E_POSTGRES_PORT" -U "$E2E_POSTGRES_USER" \
		"$E2E_POSTGRES_DB" || fail_with_log "createdb failed" "$LOG_DIR/postgres.log"

	log "starting redis on port ${E2E_REDIS_PORT}"
	"$(redis_bin)/redis-server" --port "$E2E_REDIS_PORT" --bind 127.0.0.1 \
		--dir "$RUN_DIR/redis-data" --save '' --appendonly no \
		>> "$LOG_DIR/redis.log" 2>&1 &
	write_pid redis "$!"

	local deadline=$(( $(date +%s) + 30 ))
	until [ "$("$(redis_bin)/redis-cli" -h 127.0.0.1 -p "$E2E_REDIS_PORT" ping 2>/dev/null)" = "PONG" ]; do
		if [ "$(date +%s)" -ge "$deadline" ]; then
			fail_with_log "redis did not become ready" "$LOG_DIR/redis.log"
		fi
		sleep 1
	done
}

# The inputs of the Go builds: a binary is reused only for the same sources,
# module and toolchain.
go_sources_hash() {
	local files
	files="$(
		{
			find "$E2E_DIR/fx-stub" -type f \( -name '*.go' -o -name 'go.mod' -o -name 'go.sum' \) -print
			find "$ROOT_DIR/api" -type f \
				\( -name '*.go' -o -name 'go.mod' -o -name 'go.sum' -o -path '*/migrations/*' \) -print
		} | sort | xargs shasum -a 256
	)" || return 1
	printf '%s\n%s\n' "$(go env GOVERSION)" "$files" | shasum -a 256 | cut -d' ' -f1
}

# CI and local runs keep $BIN_DIR, so the stamp records which sources its
# binaries came from.
build_binaries() {
	local stamp="$RUN_DIR/go-bin.stamp" hash
	hash="$(go_sources_hash)"
	if { [ -f "$stamp" ] && [ "$(cat "$stamp")" = "$hash" ] &&
			[ -x "$BIN_DIR/api" ] && [ -x "$BIN_DIR/seed" ] && [ -x "$BIN_DIR/review-account" ] &&
			[ -x "$BIN_DIR/goose" ] && [ -x "$BIN_DIR/fx-stub" ]; }; then
		log "reusing the binaries built from these sources"
		return 0
	fi

	log "building the API, the seed, the review command, goose and the fake FX server"
	rm -f "$stamp"
	(
		cd "$ROOT_DIR/api"
		go build -o "$BIN_DIR/api" ./cmd/api &&
			go build -o "$BIN_DIR/seed" ./cmd/seed &&
			go build -o "$BIN_DIR/review-account" ./cmd/review-account &&
			go build -o "$BIN_DIR/goose" github.com/pressly/goose/v3/cmd/goose
	) > "$LOG_DIR/build.log" 2>&1 || fail_with_log "building the Go binaries failed" "$LOG_DIR/build.log"
	( cd "$E2E_DIR/fx-stub" && go build -o "$BIN_DIR/fx-stub" . ) >> "$LOG_DIR/build.log" 2>&1 ||
		fail_with_log "building the fake FX server failed" "$LOG_DIR/build.log"
	printf '%s\n' "$hash" > "$stamp"
}

start_fx_stub() {
	"$BIN_DIR/fx-stub" -addr "127.0.0.1:${E2E_FX_PORT}" >> "$LOG_DIR/fx.log" 2>&1 &
	write_pid fx "$!"
	wait_for_http "${E2E_FX_URL}/v1/latest?base=USD" "fake FX server" 30 ||
		fail_with_log "the fake FX server did not answer" "$LOG_DIR/fx.log"
}

run_migrations() {
	log "running migrations"
	( cd "$ROOT_DIR/api" && "$BIN_DIR/goose" -dir migrations postgres "$E2E_DATABASE_URL" up ) \
		> "$LOG_DIR/migrate.log" 2>&1 || fail_with_log "migrations failed" "$LOG_DIR/migrate.log"
}

seed_data() {
	log "seeding data"
	(
		cd "$ROOT_DIR/api"
		env \
			LOCAL_AUTH_BYPASS=true \
			DATABASE_URL="$E2E_DATABASE_URL" \
			SMTP_HOST=127.0.0.1 SMTP_PORT="$E2E_MAILPIT_SMTP_PORT" SMTP_TLS=none SMTP_USERNAME= SMTP_PASSWORD= EMAIL_FROM='ChipIn <no-reply@chipin.test>' \
			REVIEW_ACCOUNT_EMAIL="$E2E_REVIEW_EMAIL" REVIEW_ACCOUNT_CODE="$E2E_REVIEW_CODE" \
			"$BIN_DIR/seed" -reset
	) > "$LOG_DIR/seed.log" 2>&1 || fail_with_log "seeding failed" "$LOG_DIR/seed.log"
}

seed_review_account() {
	log "seeding the App Review account"

	(
		cd "$ROOT_DIR/api"
		env APP_ENV=test \
			DATABASE_URL="$E2E_DATABASE_URL" \
			REDIS_ADDR="127.0.0.1:${E2E_REDIS_PORT}" \
			REVIEW_ACCOUNT_EMAIL="$E2E_REVIEW_EMAIL" \
			REVIEW_ACCOUNT_CODE="$E2E_REVIEW_CODE" SMTP_HOST=127.0.0.1 SMTP_PORT="$E2E_MAILPIT_SMTP_PORT" SMTP_TLS=none SMTP_USERNAME= SMTP_PASSWORD= EMAIL_FROM='ChipIn <no-reply@chipin.test>' \
			GOOGLE_CLIENT_ID=e2e-google-client GOOGLE_CLIENT_SECRET=e2e-google-secret \
			FX_BASE_URL="$E2E_FX_URL" \
			FX_FALLBACK_BASE_URL="$E2E_FX_URL/v1/currencies" \
			"$BIN_DIR/review-account" seed
	) >> "$LOG_DIR/review-seed.log" 2>&1 ||
		fail_with_log "seeding the App Review account failed" "$LOG_DIR/review-seed.log"
}

ensure_apple_key() {
	[ -n "${E2E_APPLE_PRIVATE_KEY:-}" ] && return
	if [ ! -s "$E2E_APPLE_PRIVATE_KEY_FILE" ]; then
		require_command openssl
		(umask 077 && openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$E2E_APPLE_PRIVATE_KEY_FILE") >/dev/null
	fi
	E2E_APPLE_PRIVATE_KEY="$(cat "$E2E_APPLE_PRIVATE_KEY_FILE")"
}

run_api() {
	local name="$1" port="$2" label="$3"
	shift 3
	log "starting the ${label} on port ${port}"
	(
		cd "$ROOT_DIR/api"
		exec env \
			APP_ENV=test \
			APP_ADDR="127.0.0.1:${port}" \
			DATABASE_URL="$E2E_DATABASE_URL" \
			REDIS_ADDR="127.0.0.1:${E2E_REDIS_PORT}" \
			FX_BASE_URL="$E2E_FX_URL" \
			FX_FALLBACK_BASE_URL="$E2E_FX_URL/v1/currencies" \
			E2E_AUTH_SECRET="$E2E_AUTH_SECRET" \
			REVIEW_ACCOUNT_EMAIL="$E2E_REVIEW_EMAIL" \
			REVIEW_ACCOUNT_CODE="$E2E_REVIEW_CODE" SMTP_HOST=127.0.0.1 SMTP_PORT="$E2E_MAILPIT_SMTP_PORT" SMTP_TLS=none SMTP_USERNAME= SMTP_PASSWORD= EMAIL_FROM='ChipIn <no-reply@chipin.test>' \
			GOOGLE_CLIENT_ID=e2e-google-client GOOGLE_CLIENT_SECRET=e2e-google-secret \
			APPLE_KEY_ID="$E2E_APPLE_KEY_ID" \
			APPLE_TEAM_ID="$E2E_APPLE_TEAM_ID" \
			APPLE_SERVICES_ID="$E2E_APPLE_SERVICES_ID" \
			APPLE_PRIVATE_KEY="$E2E_APPLE_PRIVATE_KEY" \
			APPLE_REDIRECT_URL="$E2E_APPLE_REDIRECT_URL" \
			UPLOAD_DIR="$RUN_DIR/uploads-${name}" \
			"$@" \
			"$BIN_DIR/api"
	) >> "$LOG_DIR/${name}.log" 2>&1 &
	write_pid "$name" "$!"
	wait_for_http "http://127.0.0.1:${port}/healthz" "$label" 60 ||
		fail_with_log "the ${label} did not answer" "$LOG_DIR/${name}.log"
}

# APP_ENV=test enables POST /test/auth/session, the hidden route the suites use
# to sign a second person in; LOCAL_AUTH_BYPASS still applies because only
# APP_ENV=production refuses it.
start_api() {
	run_api api "$E2E_API_PORT" API LOCAL_AUTH_BYPASS=true
}

# The invite-only spec needs a server whose SIGNUP_MODE is invited. A second
# process on the same database and Redis is cheaper than a second stack: it
# shares the seeded people and only answers the sign-up questions.
start_invited_api() {
	run_api api-invited "$E2E_INVITED_API_PORT" "invite-only API" \
		LOCAL_AUTH_BYPASS=true SIGNUP_MODE=invited SIGNUP_ALLOWED_EMAILS="$E2E_INVITED_EMAIL"
}

# The sign-in specs need a browser that starts signed out, which
# LOCAL_AUTH_BYPASS never allows, so a web app and API pair runs without it.
start_signed_out_api() {
	run_api api-signed-out "$E2E_SIGNED_OUT_API_PORT" "signed-out API" \
		LOCAL_AUTH_BYPASS=false SIGNUP_MODE=open
	if [ "$(curl -s -o /dev/null -w '%{http_code}' "${E2E_SIGNED_OUT_API_URL}/v1/me")" != 401 ]; then
		fail_with_log "the signed-out API signed an anonymous request in" "$LOG_DIR/api-signed-out.log"
	fi
}

run_web() {
	local name="$1" port="$2" api_origin="$3"
	shift 3
	log "starting the ${name} app on port ${port}"
	(
		cd "$ROOT_DIR/web"
		exec env \
			NODE_ENV=production \
			HOST=0.0.0.0 \
			PORT="$port" \
			API_ORIGIN="$api_origin" \
			SESSION_COOKIE_SECRET="$E2E_SESSION_SECRET" \
			SESSION_COOKIE_SECURE=false \
			"$@" \
			node server.js
	) >> "$LOG_DIR/${name}.log" 2>&1 &
	write_pid "$name" "$!"
}

start_web() {
	local hash
	if [ ! -d "$ROOT_DIR/node_modules/.pnpm" ]; then
		log "installing JavaScript dependencies"
		( cd "$ROOT_DIR" && pnpm install --frozen-lockfile ) > "$LOG_DIR/pnpm-install.log" 2>&1 ||
			fail_with_log "pnpm install failed" "$LOG_DIR/pnpm-install.log"
	fi

	hash="$(web_sources_hash)"
	if web_build_matches "$hash"; then
		log "reusing the web build from these sources"
	else
		log "building the web app"
		rm -f "$WEB_BUILD_STAMP"
		( cd "$ROOT_DIR" && pnpm --filter web build ) > "$LOG_DIR/web-build.log" 2>&1 ||
			fail_with_log "building the web app failed" "$LOG_DIR/web-build.log"
		printf '%s\n' "$hash" > "$WEB_BUILD_STAMP"
	fi

	printf '%s %s %s\n' "$E2E_WEB_URL" "$E2E_SIGNED_OUT_WEB_URL" "$hash" > "$SERVED_WEB_BUILD"
	run_web web "$E2E_WEB_PORT" "$E2E_API_URL" LOCAL_AUTH_BYPASS=true
	run_web web-signed-out "$E2E_SIGNED_OUT_WEB_PORT" "$E2E_SIGNED_OUT_API_URL" LOCAL_AUTH_BYPASS=false
}

verify_discovery() {
	local url="$1" sign_in="$2" name="$3" deadline=$(( $(date +%s) + 120 )) body
	while :; do
		body="$(curl -fsS --max-time 2 "${url}/auth/mobile/discovery" 2>/dev/null || true)"
		if [[ "$body" == *'"service":"chipin"'* && "$body" == *"\"signIn\":\"${sign_in}\""* ]]; then
			break
		fi
		if [ "$(date +%s)" -ge "$deadline" ]; then
			log "${url} discovery did not answer with signIn=${sign_in}: ${body:-<no response>}"
			tail -n 30 "$LOG_DIR/${name}.log" >&2 || true
			exit 1
		fi
		sleep 1
	done
	printf '%s\n' "$body"
}

main() {
	local platform
	platform="$(detect_platform)"

	require_command curl
	require_command go
	require_command node
	require_command pnpm
	if [ "$platform" = "Linux" ]; then
		require_command docker
	else
		require_command brew
	fi

	mkdir -p "$LOG_DIR" "$BIN_DIR"
	printf '%s\n' "$platform" > "$RUN_DIR/platform"

	if [ -f "$RUN_DIR/api.pid" ] || [ -f "$RUN_DIR/web.pid" ] || [ -f "$RUN_DIR/fx.pid" ]; then
		log "stopping the stack from a previous run"
		"$E2E_DIR/down.sh"
	fi

	if [ "$platform" = "Linux" ]; then
		start_docker_datastores
	else
		start_brew_datastores
	fi

	build_binaries
	start_fx_stub
	run_migrations
	seed_data
	seed_review_account
	ensure_apple_key
	start_api
	start_invited_api
	start_signed_out_api
	start_web

	local discovery
	discovery="$(verify_discovery "$E2E_WEB_URL" local-bypass web)"
	verify_discovery "$E2E_SIGNED_OUT_WEB_URL" google web-signed-out >/dev/null
	log "discovery: $discovery"
	log "stack ready"
	log "web     $E2E_WEB_URL (Android emulator: $E2E_ANDROID_WEB_URL)"
	log "api     $E2E_API_URL"
	log "invited $E2E_INVITED_API_URL"
	log "signed out $E2E_SIGNED_OUT_WEB_URL (API $E2E_SIGNED_OUT_API_URL)"
	log "fx      $E2E_FX_URL"
	log "logs    $LOG_DIR"
	log "stop    $E2E_DIR/down.sh"
}

main "$@"
