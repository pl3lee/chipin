#!/usr/bin/env bash
# Takes the Google Play screenshots from the seeded ledger and writes them to
# .run/store/<run>/screenshots/. It runs one flow, not the suite: the pictures
# are a release asset, so CI takes them only when someone asks for them.
#
#   mobile/e2e/store/run.sh
#
# The emulator is a Pixel 7 Pro at 1440 x 3120, which Play accepts: its longest
# side is 2.17 times the shortest, under Play's 2.3 limit (see store/README.md).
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

# A picture of a phone nobody owns: a full battery, full signal and no
# notifications. Android's demo mode is the system's own way to fake these;
# sysui_demo_allowed is what lets the broadcast through. The clock takes the
# device's own time, so the status bar agrees with the times in the feed the
# seed writes a minute earlier. fully is what removes the "no internet" mark
# from the wifi icon.
demo() {
	clock="$(adb shell date +%H%M | tr -d '\r\n')"
	case "$clock" in
	[0-9][0-9][0-9][0-9]) ;;
	*) clock=1000 ;;
	esac

	adb shell settings put global sysui_demo_allowed 1 >/dev/null
	adb shell am broadcast -a com.android.systemui.demo -e command enter >/dev/null
	adb shell am broadcast -a com.android.systemui.demo -e command clock -e hhmm "$clock" >/dev/null
	adb shell am broadcast -a com.android.systemui.demo -e command battery -e level 100 -e plugged false >/dev/null
	adb shell am broadcast -a com.android.systemui.demo -e command network -e wifi show -e level 4 -e fully true >/dev/null
	adb shell am broadcast -a com.android.systemui.demo -e command notifications -e visible false >/dev/null
}

demo_exit() {
	adb shell am broadcast -a com.android.systemui.demo -e command exit >/dev/null 2>&1 || true
}

trap demo_exit EXIT

log "resetting the seeded ledger"
"$ROOT_DIR/e2e/reset.sh"

adb wait-for-device
# The store shows the app in its light appearance.
adb shell cmd uimode night no >/dev/null
demo

log "taking the screenshots"
"$MAESTRO" test "$STORE_DIR/android-screenshots.yaml" \
	-e "PLATFORM=android" \
	-e "SERVER_URL=$E2E_ANDROID_WEB_URL" \
	--test-output-dir "$OUT"

shots="$(find "$OUT" -type d -name screenshots -print -quit)"
if [ -z "$shots" ]; then
	log "Maestro wrote no screenshots"
	exit 1
fi
log "screenshots in $shots"
ls -1 "$shots"
