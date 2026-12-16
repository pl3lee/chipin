#!/usr/bin/env bash
set -euo pipefail

STORE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUITE_DIR="$(cd "$STORE_DIR/.." && pwd)"
ROOT_DIR="$(cd "$SUITE_DIR/../.." && pwd)"
# shellcheck source=../../../e2e/lib.sh
source "$ROOT_DIR/e2e/lib.sh"

OUT="${E2E_STORE_OUT:-$SUITE_DIR/.run/store}"
MAESTRO="${MAESTRO_BIN:-maestro}"
rm -rf "$OUT"
mkdir -p "$OUT"

export MAESTRO_CLI_NO_ANALYTICS=1
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true

usage() {
	printf 'usage: run.sh [android|ios]\n' >&2
	exit 2
}

# SystemUI handles demo commands asynchronously, and without the pauses it draws no Wi-Fi icon or two.
# https://android.googlesource.com/platform/frameworks/base/+/master/packages/SystemUI/docs/demo_mode.md
demo() {
	adb shell settings put global sysui_demo_allowed 1 >/dev/null
	demo_command enter
	sleep 2
	demo_command clock -e hhmm 1000
	demo_command battery -e level 100 -e plugged false
	demo_command network -e wifi hide
	sleep 2
	demo_command network -e wifi show -e level 4 -e fully true
	demo_command notifications -e visible false
}

demo_command() {
	adb shell am broadcast -a com.android.systemui.demo -e command "$@" >/dev/null
}

demo_exit() {
	demo_command exit || true
}

PLATFORM="${1:-android}"
case "$PLATFORM" in
	android)
		trap demo_exit EXIT
		SERVER_URL="$E2E_ANDROID_WEB_URL"
		log "seeding the App Review ledger"
		"$ROOT_DIR/e2e/reset.sh" -review

		adb wait-for-device
		adb shell cmd uimode night no >/dev/null
		demo
		FLOW="$STORE_DIR/android-screenshots.yaml"
		;;
	ios)
		SERVER_URL="${E2E_IOS_ORIGIN:-$E2E_WEB_URL}"
		log "seeding the App Review ledger"
		"$ROOT_DIR/e2e/reset.sh" -review
		FLOW="$STORE_DIR/ios-screenshots.yaml"
		;;
	*) usage ;;
esac

DEVICE_ARGS=()
if [ -n "${MAESTRO_UDID:-}" ]; then
	DEVICE_ARGS=(--udid "$MAESTRO_UDID")
fi

log "taking the screenshots"
"$MAESTRO" test "$FLOW" \
	${DEVICE_ARGS[@]+"${DEVICE_ARGS[@]}"} \
	-e "PLATFORM=$PLATFORM" \
	-e "SERVER_URL=$SERVER_URL" \
	--test-output-dir "$OUT"

shots="$(find "$OUT" -type d -name screenshots -print -quit)"
if [ -z "$shots" ]; then
	log "Maestro wrote no screenshots"
	exit 1
fi
log "screenshots in $shots"
ls -1 "$shots"
