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

# SystemUI drops a demo command that arrives before it has entered demo mode.
# https://android.googlesource.com/platform/frameworks/base/+/master/packages/SystemUI/docs/demo_mode.md
demo() {
	adb shell settings put global sysui_demo_allowed 1 >/dev/null
	demo_command enter
	sleep 2
	demo_command clock -e hhmm 1000
	demo_command battery -e level 100 -e plugged false
	demo_command network -e wifi show -e level 4 -e fully true
	demo_command notifications -e visible false
}

demo_command() {
	adb shell am broadcast -a com.android.systemui.demo -e command "$@" >/dev/null
}

demo_exit() {
	demo_command exit || true
}

trap demo_exit EXIT

log "resetting the seeded ledger"
"$ROOT_DIR/e2e/reset.sh"

adb wait-for-device
adb shell cmd uimode night no >/dev/null
demo

log "taking the screenshots"
"$MAESTRO" test "$STORE_DIR/android-screenshots.yaml" \
	-e "PLATFORM=android" \
	-e "SERVER_URL=$E2E_ANDROID_WEB_URL" \
	-e "REVIEW_EMAIL=$E2E_REVIEW_EMAIL" \
	-e "REVIEW_PASSWORD=$E2E_REVIEW_PASSWORD" \
	--test-output-dir "$OUT"

shots="$(find "$OUT" -type d -name screenshots -print -quit)"
if [ -z "$shots" ]; then
	log "Maestro wrote no screenshots"
	exit 1
fi
log "screenshots in $shots"
ls -1 "$shots"
