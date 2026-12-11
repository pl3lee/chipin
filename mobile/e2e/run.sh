#!/usr/bin/env bash
# Runs the Maestro flows in flows/ against the e2e harness. One file at a time,
# with the database reseeded before each file, so no flow depends on the order
# it ran in or on what an earlier flow left behind.
set -euo pipefail

usage() {
	printf 'usage: run.sh <android|ios> [flow.yaml ...]\n' >&2
	exit 2
}

PLATFORM="${1:-}"
if [ "$#" -gt 0 ]; then
	shift
fi
case "$PLATFORM" in
	android | ios) ;;
	*) usage ;;
esac

SUITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SUITE_DIR/../.." && pwd)"
# shellcheck source=../../e2e/lib.sh
source "$ROOT_DIR/e2e/lib.sh"

RUN_DIR="${E2E_MOBILE_RUN_DIR:-$SUITE_DIR/.run}"
MAESTRO="${MAESTRO_BIN:-maestro}"
mkdir -p "$RUN_DIR"

export MAESTRO_CLI_NO_ANALYTICS=1
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true

# The device reaches the host at a different address on each platform.
case "$PLATFORM" in
	android) SERVER_URL="http://10.0.2.2:${E2E_WEB_PORT}" ;;
	ios) SERVER_URL="http://127.0.0.1:${E2E_WEB_PORT}" ;;
esac

DEVICE_ARGS=()
if [ -n "${MAESTRO_UDID:-}" ]; then
	DEVICE_ARGS=(--udid "$MAESTRO_UDID")
fi

# Maestro finds the driver that an earlier run left only on an explicit port:
# https://github.com/mobile-dev-inc/Maestro/blob/cli-2.10.0/maestro-cli/src/main/java/maestro/cli/command/TestCommand.kt#L534-L545
DRIVER_PORT="${E2E_MOBILE_DRIVER_PORT:-22187}"
DRIVER_ARGS=()
if [ "$PLATFORM" = ios ]; then
	DRIVER_ARGS=(--no-reinstall-driver --driver-host-port "$DRIVER_PORT")
fi

driver_pids() {
	lsof -nP -t -iTCP:"$DRIVER_PORT" -sTCP:LISTEN || true
}

stop_ios_driver() {
	local pids
	for _ in $(seq 1 15); do
		pids="$(driver_pids)"
		[ -z "$pids" ] && return 0
		log "stopping the Maestro driver: $(printf '%s' "$pids" | tr '\n' ' ')"
		printf '%s\n' "$pids" | xargs kill -KILL 2>/dev/null || true
		sleep 1
	done
	log "the Maestro driver still listens on port $DRIVER_PORT"
	return 1
}

# The invite token of a seeded group, so flows can open a real invite link.
invite_token_for() {
	local name="$1" groups
	groups="$(curl -fsS --max-time 5 "$E2E_API_URL/v1/groups" 2>/dev/null)" || return 0
	printf '%s' "$groups" | python3 -c '
import json, re, sys
want = sys.argv[1]
try:
    groups = json.load(sys.stdin).get("groups", [])
except Exception:
    sys.exit(0)
for group in groups:
    if group.get("name") == want:
        match = re.search(r"/join/([A-Za-z0-9_-]+)", group.get("invite_url", ""))
        if match:
            print(match.group(1))
        break
' "$name"
}

run_setup() {
	# A setup script may reseed through e2e/reset.sh, which needs the database
	# the stack is using, not the port defaults lib.sh would pick on its own.
	E2E_API_URL="$E2E_API_URL" E2E_AUTH_SECRET="$E2E_AUTH_SECRET" \
		E2E_DATABASE_URL="$E2E_DATABASE_URL" \
		PYTHONDONTWRITEBYTECODE=1 python3 "$SUITE_DIR/setup/$1.py"
}

appearance=""

# A flow that wedges the device or a dialog it cannot see past would otherwise
# hold the whole job open. The slowest flow here takes about seven minutes on iOS.
FLOW_TIMEOUT="${E2E_MOBILE_FLOW_TIMEOUT:-600}"

# Runs the command in its own process group and stops the whole group when it
# runs past the timeout, so a stuck Maestro driver cannot outlive the flow.
run_with_timeout() {
	local seconds="$1"
	shift
	set -m
	"$@" &
	local pid=$!
	set +m
	(
		sleep "$seconds"
		if kill -0 "$pid" 2>/dev/null; then
			log "the run passed ${seconds}s; stopping it"
			kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
			sleep 15
			kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
		fi
	) &
	local watchdog=$!
	local status=0
	wait "$pid" || status=$?
	kill "$watchdog" 2>/dev/null || true
	wait "$watchdog" 2>/dev/null || true
	return "$status"
}

# adb lists a device before Android is ready for input, and a Maestro run that
# starts in that window dies with an adb transport error on its first command.
wait_for_device() {
	local serial_args=()
	if [ -n "${ANDROID_SERIAL:-}" ]; then
		serial_args=(-s "$ANDROID_SERIAL")
	fi
	adb reconnect offline >/dev/null 2>&1 || true
	adb wait-for-device
	for _ in $(seq 1 60); do
		if [ "$(adb "${serial_args[@]}" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; then
			return 0
		fi
		sleep 2
	done
	log "the device never finished booting"
	return 1
}

set_appearance() {
	local want="$1"
	[ "$want" = "$appearance" ] && return 0
	if [ "$PLATFORM" = android ]; then
		local serial_args=() night=no
		[ "$want" = dark ] && night=yes
		if [ -n "${ANDROID_SERIAL:-}" ]; then
			serial_args=(-s "$ANDROID_SERIAL")
		fi
		adb wait-for-device
		adb "${serial_args[@]}" shell cmd uimode night "$night" >/dev/null
		local got
		got="$(adb "${serial_args[@]}" shell cmd uimode night | tr -d '\r')"
		if [ "$got" != "Night mode: $night" ]; then
			log "the device reports '$got' instead of $want appearance"
			return 1
		fi
	else
		xcrun simctl ui "${MAESTRO_UDID:-booted}" appearance "$want" >/dev/null
	fi
	appearance="$want"
	sleep 2
}

# Environment every flow can read. Flows never hard-code a port or a token.
# API_URL is the harness API as this shell sees it, for the flow scripts that
# act the way an agent would.
flow_env=(
	-e "PLATFORM=$PLATFORM"
	-e "SERVER_URL=$SERVER_URL"
	-e "API_URL=$E2E_API_URL"
)

if [ -n "${E2E_MOBILE_FLOWS:-}" ]; then
	# A comma-separated list keeps a CI debugging run short.
	flows=()
	IFS=',' read -r -a wanted <<<"$E2E_MOBILE_FLOWS"
	for name in "${wanted[@]}"; do
		flows+=("$SUITE_DIR/flows/${name%.yaml}.yaml")
	done
elif [ "$#" -gt 0 ]; then
	flows=("$@")
else
	flows=()
	while IFS= read -r flow; do
		flows+=("$flow")
	done < <(find "$SUITE_DIR/flows" -maxdepth 1 -name '*.yaml' | sort)
fi

# A file named "*-android.yaml" runs only on Android and "*-ios.yaml" only on
# iOS, for a screen or a behaviour the other platform does not have.
on_platform=()
for flow in "${flows[@]}"; do
	case "$PLATFORM:$(basename "$flow")" in
	ios:*-android.yaml | android:*-ios.yaml)
		log "skipping $flow on $PLATFORM"
		continue
		;;
	esac
	on_platform+=("$flow")
done
flows=()
if [ "${#on_platform[@]}" -gt 0 ]; then
	flows=("${on_platform[@]}")
fi

# Wall time of each flow on the CI emulator, in seconds, counting the reset and
# setup that runs before it. Runs 48606375597 and 48722515778 supply these;
# round-robin over four shards spread them badly (1054s against 802s), so an
# Android shard list is packed longest-first into the least loaded shard. iOS
# has no measured numbers (it runs on request only) and keeps every n-th file.
flow_seconds() {
	case "$1" in
	01-connect) printf '205' ;;
	02-home) printf '102' ;;
	03-groups) printf '197' ;;
	04-group-balances) printf '103' ;;
	05-group-settings) printf '390' ;;
	06-expense-splits) printf '353' ;;
	07-expense-detail) printf '183' ;;
	08-expense-search) printf '275' ;;
	09-currency-group) printf '169' ;;
	10-currency-friend) printf '61' ;;
	11-currency-fallback) printf '52' ;;
	12-people) printf '165' ;;
	13-join) printf '77' ;;
	14-activity) printf '50' ;;
	15-settings) printf '249' ;;
	16-dark) printf '42' ;;
	17-expense-receipt) printf '83' ;;
	18-delete-account) printf '110' ;;
	19-import) printf '126' ;;
	20-activity-unread) printf '73' ;;
	21-join-second-person) printf '108' ;;
	22-expense-payers) printf '137' ;;
	23-currency-no-rate) printf '155' ;;
	24-group-members) printf '171' ;;
	25-onboarding-android) printf '111' ;;
	26-sign-in-methods) printf '50' ;;
	27-approve-device) printf '82' ;;
	28-group-share) printf '51' ;;
	29-rate-hint) printf '66' ;;
	30-item-claims) printf '133' ;;
	*) printf '60' ;;
	esac
}

if [ -n "${E2E_MOBILE_SHARD:-}" ]; then
	shard="${E2E_MOBILE_SHARD%%/*}"
	count="${E2E_MOBILE_SHARD##*/}"
	sharded=()
	if [ "$PLATFORM" = android ]; then
		packed=""
		for flow in "${flows[@]}"; do
			packed+="$(flow_seconds "$(basename "$flow" .yaml)") $flow"$'\n'
		done
		loads=()
		for _ in $(seq 1 "$count"); do
			loads+=(0)
		done
		while IFS=' ' read -r weight flow; do
			[ -n "${flow:-}" ] || continue
			best=1
			for slot in $(seq 2 "$count"); do
				if [ "${loads[$(( slot - 1 ))]}" -lt "${loads[$(( best - 1 ))]}" ]; then
					best=$slot
				fi
			done
			loads[$(( best - 1 ))]=$(( ${loads[$(( best - 1 ))]} + weight ))
			if [ "$best" -eq "$shard" ]; then
				sharded+=("$flow")
			fi
		done < <(printf '%s' "$packed" | sort -rn -k1,1 -k2,2)
		seconds="${loads[$(( shard - 1 ))]}"
	else
		index=0
		for flow in "${flows[@]}"; do
			if [ $(( index % count + 1 )) -eq "$shard" ]; then
				sharded+=("$flow")
			fi
			index=$(( index + 1 ))
		done
		seconds=0
	fi
	flows=()
	if [ "${#sharded[@]}" -gt 0 ]; then
		while IFS= read -r flow; do
			flows+=("$flow")
		done < <(printf '%s\n' "${sharded[@]}" | sort)
	fi
	log "shard ${shard} of ${count}: ${#flows[@]} flows, about ${seconds}s"
fi

# macOS runs bash 3.2, where an empty array trips set -u on expansion.
if [ "${#flows[@]}" -eq 0 ]; then
	log "nothing to run"
	exit 0
fi

failures=()
passed=()

for flow in "${flows[@]}"; do
	name="$(basename "$flow" .yaml)"
	out="$RUN_DIR/$name"
	rm -rf "$out"
	mkdir -p "$out"

	want=light
	if [[ "$name" == *dark* ]]; then
		want=dark
	fi
	set_appearance "$want" || {
		failures+=("$name (appearance not $want)")
		continue
	}

	log "resetting the data for $name"
	"$ROOT_DIR/e2e/reset.sh" >>"$out/reset.log" 2>&1 || {
		tail -n 20 "$out/reset.log" >&2 || true
		failures+=("$name (reset failed)")
		continue
	}

	# A flow can read values discovered by a setup script, such as an invite token.
	INVITE_TOKEN="$(invite_token_for "Sunday suppers")"
	export INVITE_TOKEN
	export E2E_MOBILE_FLOW_DIR="$out"

	# A second person outlives the seed reset as a friend of the first one.
	run_setup forget_second_person >>"$out/setup.log" 2>&1 || {
		tail -n 20 "$out/setup.log" >&2 || true
		failures+=("$name (setup failed)")
		continue
	}

	# A flow that needs extra server state keeps its seeding script in setup/.
	PASTE_TOKEN=""
	if [ -f "$SUITE_DIR/setup/$name.py" ]; then
		log "seeding $name"
		run_setup "$name" >>"$out/setup.log" 2>&1 || {
			tail -n 20 "$out/setup.log" >&2 || true
			failures+=("$name (setup failed)")
			continue
		}
	fi

	if [ -f "$out/setup.env" ]; then
		# shellcheck disable=SC1090
		source "$out/setup.env"
	fi

	extra_env=()
	if [ -n "${INVITE_TOKEN:-}" ]; then
		extra_env+=(-e "INVITE_TOKEN=$INVITE_TOKEN")
	fi
	if [ -n "$PASTE_TOKEN" ]; then
		extra_env+=(-e "PASTE_TOKEN=$PASTE_TOKEN")
	fi
	if [ -n "${USER_CODE:-}" ]; then
		extra_env+=(-e "USER_CODE=$USER_CODE")
	fi
	if [ -n "${DEVICE_CODE:-}" ]; then
		extra_env+=(-e "DEVICE_CODE=$DEVICE_CODE")
	fi
	if [ -n "${CLIENT_ID:-}" ]; then
		extra_env+=(-e "CLIENT_ID=$CLIENT_ID")
	fi

	if [ "$PLATFORM" = android ]; then
		wait_for_device
	fi

	log "running $name"
	if run_with_timeout "$FLOW_TIMEOUT" bash -c \
		'set -o pipefail; "$@" 2>&1 | tee "$0"' \
		"$out/maestro.log" "$MAESTRO" test "$flow" \
		${DEVICE_ARGS[@]+"${DEVICE_ARGS[@]}"} \
		${DRIVER_ARGS[@]+"${DRIVER_ARGS[@]}"} \
		"${flow_env[@]}" \
		${extra_env[@]+"${extra_env[@]}"} \
		--test-output-dir "$out/maestro" \
		--debug-output "$out/debug" \
		--format JUNIT \
		--output "$out/junit.xml"; then
		passed+=("$name")
	else
		failures+=("$name")
		if [ "$PLATFORM" = android ]; then
			adb logcat -d -t 5000 >"$out/logcat.log" 2>&1 || log "no device log for $name"
		fi
		if [ "$PLATFORM" = ios ]; then
			stop_ios_driver
		fi
	fi
done

set_appearance light || failures+=("light appearance was not restored")

printf '\n=== %s: %d passed, %d failed ===\n' "$PLATFORM" "${#passed[@]}" "${#failures[@]}"
for name in ${passed[@]+"${passed[@]}"}; do
	printf '  ok    %s\n' "$name"
done
for name in ${failures[@]+"${failures[@]}"}; do
	printf '  FAIL  %s\n' "$name"
done
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
	printf 'SUITE_SECONDS=%s\n' "$SECONDS" >>"$GITHUB_STEP_SUMMARY"
fi
if [ "${#failures[@]}" -gt 0 ]; then
	exit 1
fi
