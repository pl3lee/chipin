#!/usr/bin/env bash
# Opens the app from this checkout in Expo Go on a running Android emulator,
# connected to the e2e stack and signed in as Dev User.
set -euo pipefail

EXPO_GO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$EXPO_GO_DIR/../../.." && pwd)"
# shellcheck source=../../../e2e/lib.sh
source "$ROOT_DIR/e2e/lib.sh"

ROUTE="${1:-}"
ROUTE="${ROUTE#/}"
METRO_URL="http://127.0.0.1:${E2E_METRO_PORT}"
EXPO_URL="exp://127.0.0.1:${E2E_METRO_PORT}"
MAESTRO="${MAESTRO_BIN:-maestro}"

for tool in adb "$MAESTRO"; do
	if ! command -v "$tool" >/dev/null 2>&1; then
		log "missing required command: $tool"
		exit 1
	fi
done

export MAESTRO_CLI_NO_ANALYTICS=1
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true

if ! adb shell pm path host.exp.exponent >/dev/null 2>&1; then
	log "no running emulator with Expo Go; start one and install Expo Go with: pnpm --filter mobile exec expo start --go --android"
	exit 1
fi
wait_for_http "$E2E_WEB_URL/auth/mobile/discovery" "the e2e stack" 5 || {
	log "run e2e/up.sh first"
	exit 1
}

mkdir -p "$LOG_DIR"
if metro_headers="$(curl -fsS --max-time 5 --dump-header - --output /dev/null "$METRO_URL/status" 2>/dev/null)"; then
	metro_root="$(printf '%s' "$metro_headers" | tr -d '\r' | awk 'tolower($1) == "x-react-native-project-root:" { print $2 }')"
	if [ "$metro_root" != "$(node -p 'encodeURI(process.argv[1])' "$ROOT_DIR/mobile")" ]; then
		log "port ${E2E_METRO_PORT} serves ${metro_root:-something else}, not $ROOT_DIR/mobile; stop it or set E2E_METRO_PORT"
		exit 1
	fi
else
	log "starting Metro on port ${E2E_METRO_PORT}"
	(
		cd "$ROOT_DIR/mobile"
		exec nohup ./node_modules/.bin/expo start --go --localhost --port "$E2E_METRO_PORT"
	) > "$LOG_DIR/metro.log" 2>&1 < /dev/null &
	write_pid metro "$!"
	wait_for_http "$METRO_URL/status" Metro 60 || {
		tail -n 30 "$LOG_DIR/metro.log" >&2
		exit 1
	}
fi
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null
adb reverse "tcp:${E2E_METRO_PORT}" "tcp:${E2E_METRO_PORT}" >/dev/null

"$MAESTRO" test "$EXPO_GO_DIR/open.yaml" \
	-e "EXPO_URL=$EXPO_URL" \
	-e "SERVER_URL=$E2E_ANDROID_WEB_URL" \
	-e "SERVER_HOST=${E2E_ANDROID_WEB_URL#http://}"

if [ -n "$ROUTE" ]; then
	adb shell "am start -a android.intent.action.VIEW -d '$EXPO_URL/--/$ROUTE' host.exp.exponent" >/dev/null
fi
log "connected to $E2E_ANDROID_WEB_URL as Dev User"
log "open another screen: adb shell \"am start -a android.intent.action.VIEW -d '$EXPO_URL/--/<route>' host.exp.exponent\""
log "stop Metro and the stack: $E2E_DIR/down.sh"
