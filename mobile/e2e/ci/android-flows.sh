#!/usr/bin/env bash
set -euo pipefail

SUITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT_DIR="$(cd "$SUITE_DIR/../.." && pwd)"
# shellcheck source=../../../e2e/lib.sh
source "$ROOT_DIR/e2e/lib.sh"

SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-/usr/local/lib/android/sdk}}"

tool() {
	if [ -x "$SDK_ROOT/$1" ]; then
		printf '%s' "$SDK_ROOT/$1"
	else
		command -v "${1##*/}" || true
	fi
}

EMULATOR="$SDK_ROOT/emulator/emulator"
ADB="$(tool platform-tools/adb)"
SDKMANAGER="$(tool cmdline-tools/latest/bin/sdkmanager)"
AVDMANAGER="$(tool cmdline-tools/latest/bin/avdmanager)"

AVD_NAME="${E2E_ANDROID_AVD:-chipin-e2e}"
SYSTEM_IMAGE="${E2E_ANDROID_SYSTEM_IMAGE:-system-images;android-36;google_apis;x86_64}"
DEVICE_PROFILE="${E2E_ANDROID_PROFILE:-pixel_7_pro}"
EMULATOR_PORT="${E2E_ANDROID_PORT:-5554}"
APK="${E2E_ANDROID_APK:-${RUNNER_TEMP:-/tmp}/apk/app-release.apk}"
BOOT_TIMEOUT="${E2E_ANDROID_BOOT_TIMEOUT:-600}"

RUN_DIR="${E2E_MOBILE_RUN_DIR:-$SUITE_DIR/.run}"
mkdir -p "$RUN_DIR"
BOOT_LOG="$LOG_DIR/android-boot.log"
EMULATOR_LOG="$LOG_DIR/android-emulator.log"

export ANDROID_SERIAL="emulator-$EMULATOR_PORT"
export PATH="$SDK_ROOT/platform-tools:$SDK_ROOT/emulator:$PATH"
# The SDK tools write the AVD under ANDROID_USER_HOME, which the emulator does
# not search, so create_avd points ANDROID_AVD_HOME at wherever it landed.
ANDROID_AVD_HOME="${E2E_ANDROID_AVD_HOME:-${ANDROID_AVD_HOME:-${HOME}/.android/avd}}"
export ANDROID_AVD_HOME

emulator_pid=""
booting=""

fail_with_log() {
	log "$1"
	if [ -n "${2:-}" ] && [ -f "$2" ]; then
		tail -n 30 "$2" >&2 || true
	fi
	exit 1
}

# The runner image ships no emulator, so this runs before anything reads
# $EMULATOR or $ADB.
install_sdk() {
	local relative="${SYSTEM_IMAGE#system-images;}"
	relative="${relative//;/\/}"
	if [ -d "$SDK_ROOT/system-images/$relative" ] && [ -x "$EMULATOR" ] && [ -n "$ADB" ]; then
		return 0
	fi
	log "installing the emulator and $SYSTEM_IMAGE"
	yes | "$SDKMANAGER" --licenses >/dev/null 2>&1 || true
	"$SDKMANAGER" --install "$SYSTEM_IMAGE" "platform-tools" "emulator" >"$BOOT_LOG" 2>&1 ||
		fail_with_log "installing the emulator and the system image failed" "$BOOT_LOG"
}

create_avd() {
	local dir
	log "creating the $AVD_NAME AVD"
	mkdir -p "$ANDROID_AVD_HOME"
	echo no | "$AVDMANAGER" create avd --force --name "$AVD_NAME" \
		--package "$SYSTEM_IMAGE" --device "$DEVICE_PROFILE" >>"$BOOT_LOG" 2>&1 ||
		fail_with_log "creating the AVD failed" "$BOOT_LOG"
	for dir in "$ANDROID_AVD_HOME" "${ANDROID_USER_HOME:-$HOME/.android}/avd" \
		"${ANDROID_SDK_HOME:-$HOME/.android}/avd" "$HOME/.android/avd"; do
		if [ -f "$dir/$AVD_NAME.ini" ]; then
			export ANDROID_AVD_HOME="$dir"
			# The device profile sizes the data partition below what the app and
			# the fixtures Maestro pushes need.
			printf 'disk.dataPartition.size=6G\n' >>"$dir/$AVD_NAME.avd/config.ini"
			return 0
		fi
	done
	fail_with_log "the AVD is not in a directory the emulator searches" "$BOOT_LOG"
}

start_emulator() {
	log "booting the $AVD_NAME emulator on port $EMULATOR_PORT"
	"$EMULATOR" -avd "$AVD_NAME" -port "$EMULATOR_PORT" -cores 2 -memory 4096 \
		-no-snapshot -no-window -gpu swiftshader_indirect -noaudio -no-boot-anim \
		-camera-back none -camera-front none -no-metrics \
		>"$EMULATOR_LOG" 2>&1 &
	emulator_pid=$!
	printf '%s\n' "$emulator_pid" > "$RUN_DIR/emulator.pid"
}

boot_emulator() {
	install_sdk
	create_avd
	start_emulator
}

wait_for_boot() {
	local deadline=$(( $(date +%s) + BOOT_TIMEOUT )) booted pid
	pid="$(cat "$RUN_DIR/emulator.pid" 2>/dev/null || true)"
	sleep 5
	if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
		fail_with_log "the emulator exited before it booted" "$EMULATOR_LOG"
	fi
	local remaining=$(( deadline - $(date +%s) ))
	if [ "$remaining" -le 0 ]; then
		fail_with_log "the emulator did not finish booting in ${BOOT_TIMEOUT}s" "$EMULATOR_LOG"
	fi
	# adb fails while its daemon is starting, so the loop below, which has the
	# deadline, decides whether the device came online.
	timeout "$remaining" "$ADB" -s "$ANDROID_SERIAL" wait-for-device >>"$BOOT_LOG" 2>&1 || true
	while :; do
		booted="$("$ADB" -s "$ANDROID_SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)"
		if [ "$booted" = 1 ]; then
			break
		fi
		if [ "$(date +%s)" -ge "$deadline" ]; then
			fail_with_log "the emulator did not finish booting in ${BOOT_TIMEOUT}s" "$EMULATOR_LOG"
		fi
		sleep 2
	done
	log "the emulator finished booting"
}

# sys.boot_completed turns 1 before the activity service exists.
wait_for_system() {
	local deadline=$(( $(date +%s) + 180 )) line
	while :; do
		line="$("$ADB" -s "$ANDROID_SERIAL" shell service check activity 2>/dev/null | tr -d '\r' || true)"
		if [ "$line" = "Service activity: found" ]; then
			log "the activity service is up: $line"
			return 0
		fi
		if [ "$(date +%s)" -ge "$deadline" ]; then
			fail_with_log "the emulator never reported the activity service" "$EMULATOR_LOG"
		fi
		sleep 2
	done
}

prepare_device() {
	local settings=(
		"global window_animation_scale 0"
		"global transition_animation_scale 0"
		"global animator_duration_scale 0"
		"secure immersive_mode_confirmations confirmed"
	)
	local setting
	for setting in "${settings[@]}"; do
		# shellcheck disable=SC2086
		"$ADB" -s "$ANDROID_SERIAL" shell settings put $setting
	done
	"$ADB" -s "$ANDROID_SERIAL" shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null
	"$ADB" -s "$ANDROID_SERIAL" shell input keyevent 82
	"$ADB" -s "$ANDROID_SERIAL" shell input keyevent 3
	"$ADB" -s "$ANDROID_SERIAL" install -r "$APK"
	"$ADB" -s "$ANDROID_SERIAL" push "$SUITE_DIR/fixtures/splitwise.csv" /sdcard/Download/splitwise.csv
	"$ADB" -s "$ANDROID_SERIAL" push "$SUITE_DIR/fixtures/receipt.png" /sdcard/Pictures/receipt.png
	"$ADB" -s "$ANDROID_SERIAL" shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE \
		-d file:///sdcard/Pictures/receipt.png >/dev/null
	"$ADB" -s "$ANDROID_SERIAL" logcat -c
}

# shellcheck disable=SC2317
stop_booting() {
	if [ -z "$booting" ] || ! kill -0 "$booting" 2>/dev/null; then
		return 0
	fi
	log "stopping the emulator boot"
	kill -TERM -- "-$booting" 2>/dev/null || kill -TERM "$booting" 2>/dev/null || true
	wait "$booting" 2>/dev/null || true
}

# shellcheck disable=SC2317
cleanup() {
	stop_booting
	stop_emulator
}

# shellcheck disable=SC2317
stop_emulator() {
	local pid
	pid="${emulator_pid:-$(cat "$RUN_DIR/emulator.pid" 2>/dev/null || true)}"
	[ -n "$pid" ] || return 0
	"$ADB" -s "$ANDROID_SERIAL" emu kill >/dev/null 2>&1 || true
	local deadline=$(( $(date +%s) + 10 ))
	while kill -0 "$pid" 2>/dev/null; do
		if [ "$(date +%s)" -ge "$deadline" ]; then
			kill -KILL "$pid" 2>/dev/null || true
			break
		fi
		sleep 1
	done
	log "the emulator is gone"
}

main() {
	if [ -z "$SDKMANAGER" ] || [ -z "$AVDMANAGER" ]; then
		log "no Android command line tools under $SDK_ROOT"
		exit 1
	fi
	if [ ! -f "$APK" ]; then
		log "no app to install at $APK"
		exit 1
	fi

	mkdir -p "$LOG_DIR"
	rm -f "$RUN_DIR/emulator.pid"
	trap cleanup EXIT
	set -m
	boot_emulator &
	booting=$!
	set +m
	"$ROOT_DIR/e2e/up.sh"
	if ! wait "$booting"; then
		fail_with_log "the emulator did not start" "$EMULATOR_LOG"
	fi
	ADB="${ADB:-$SDK_ROOT/platform-tools/adb}"
	wait_for_boot
	wait_for_system
	prepare_device

	local status=0
	"$SUITE_DIR/run.sh" android || status=$?
	if [ "$status" -ne 0 ]; then
		timeout 120 "$ADB" -s "$ANDROID_SERIAL" logcat -d >"$RUN_DIR/android-logcat.log" 2>&1 ||
			log "no device log"
	fi
	exit "$status"
}

main "$@"
