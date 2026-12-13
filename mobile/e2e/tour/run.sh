#!/usr/bin/env bash
# The screen tour: one PNG of every screen of the mobile app at one device
# profile. It runs on the Android emulator in CI, where the status bar, the
# appearance and the font scale are all under the runner's control, and never
# from a developer's own phone.
#
#   E2E_TOUR_PROFILE=large-light mobile/e2e/tour/run.sh
#
# The profile is one of the workflow's screen-tour matrix legs:
# small-light, small-bigfont, large-light, large-dark, tablet-light.
set -euo pipefail

TOUR_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUITE_DIR="$(cd "$TOUR_DIR/.." && pwd)"
# shellcheck source=../../../e2e/lib.sh
source "$SUITE_DIR/../../e2e/lib.sh"

PROFILE="${E2E_TOUR_PROFILE:?set E2E_TOUR_PROFILE, for example large-light}"
AVD="${E2E_TOUR_AVD:-pixel_7_pro}"
THEME="${E2E_TOUR_THEME:-light}"
FONT_SCALE="${E2E_TOUR_FONT_SCALE:-1.0}"
OUT="${E2E_TOUR_OUT:-$SUITE_DIR/.run/tour/$PROFILE}"
FLOW_OUT="$OUT/raw"
MAESTRO="${MAESTRO_BIN:-maestro}"
# A wedged flow would otherwise hold the whole leg open; every flow here takes
# well under two minutes once the app is installed.
FLOW_TIMEOUT="${E2E_TOUR_FLOW_TIMEOUT:-900}"

rm -rf "$OUT"
mkdir -p "$FLOW_OUT"

export MAESTRO_CLI_NO_ANALYTICS=1
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true

# SystemUI handles demo commands asynchronously, and without the pauses it draws no Wi-Fi icon or two.
# https://android.googlesource.com/platform/frameworks/base/+/master/packages/SystemUI/docs/demo_mode.md
demo_command() {
	adb shell am broadcast -a com.android.systemui.demo -e command "$@" >/dev/null
}

demo_enter() {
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

demo_exit() {
	demo_command exit || true
}

apply_profile() {
	local night=no got
	[ "$THEME" = dark ] && night=yes
	adb shell cmd uimode night "$night" >/dev/null
	adb shell settings put system font_scale "$FONT_SCALE" >/dev/null
	sleep 2
	got="$(adb shell cmd uimode night | tr -d '\r')"
	if [ "$got" != "Night mode: $night" ]; then
		log "the device reports '$got' instead of $THEME appearance"
		return 1
	fi
}

restore_device() {
	demo_exit
	adb shell cmd uimode night no >/dev/null 2>&1 || true
	adb shell settings put system font_scale 1.0 >/dev/null 2>&1 || true
}

trap restore_device EXIT

adb wait-for-device
apply_profile
demo_enter
# A run starts on a phone that has never met this app, which is the only way the
# connect screen and the introduction appear.
adb shell pm clear app.chipin.mobile >/dev/null

log "seeding the App Review ledger for $PROFILE"
"$ROOT_DIR/e2e/reset.sh" -review -needs-onboarding

log "seeding the state the ledger does not carry"
E2E_API_URL="$E2E_API_URL" E2E_TOUR_OUT="$OUT" python3 "$TOUR_DIR/seed.py"
# shellcheck disable=SC1091
source "$OUT/seed.env"

flow_env=(
	-e "PLATFORM=android"
	-e "SERVER_URL=$E2E_ANDROID_WEB_URL"
	-e "INVITE_TOKEN=$INVITE_TOKEN"
	-e "GROUP_SUNSET=$GROUP_SUNSET"
	-e "GROUP_EMPTY=$GROUP_EMPTY"
	-e "GROUP_MIXED=$GROUP_MIXED"
	-e "EXPENSE_DETAIL=$EXPENSE_DETAIL"
	-e "PERSON_AVERY=$PERSON_AVERY"
	-e "CONVERSION_ID=$CONVERSION_ID"
	-e "CONVERSION_EXPENSE_ID=$CONVERSION_EXPENSE_ID"
)

failed=""
for flow in "$TOUR_DIR"/flows/*.yaml; do
	name="$(basename "$flow" .yaml)"
	log "running $name"
	mkdir -p "$FLOW_OUT/$name"
	if timeout "$FLOW_TIMEOUT" "$MAESTRO" test "$flow" "${flow_env[@]}" \
		--test-output-dir "$FLOW_OUT/$name" 2>&1 | tee "$FLOW_OUT/$name/maestro.log"; then
		continue
	fi
	failed="$failed $name"
done

# Maestro names a screenshot after the flow's takeScreenshot argument and keeps
# it in that flow's own output tree. It also writes a screenshot of the screen a
# step failed on; only the tour's own numbered files belong in the artifact.
while IFS= read -r shot; do
	cp "$shot" "$OUT/"
done < <(find "$FLOW_OUT" -type f -name '[0-9][0-9]*-*.png' | sort)

write_index() {
	local missing=0 name route note
	{
		printf '# Screen tour: %s\n\n' "$PROFILE"
		printf 'AVD profile %s, %s appearance, font scale %s.\n\n' "$AVD" "$THEME" "$FONT_SCALE"
		printf 'Take it again with gh workflow run e2e-mobile.yml --ref <branch> -f screen_tour=true.\n\n'
		printf '| File | Route | What it shows |\n'
		printf '| --- | --- | --- |\n'
		while IFS='|' read -r name route note; do
			if [ -f "$OUT/$name.png" ]; then
				printf '| %s.png | %s | %s |\n' "$name" "$route" "$note"
			else
				printf '| %s.png | %s | %s (not captured) |\n' "$name" "$route" "$note"
				missing=$((missing + 1))
			fi
		done <<'ROWS'
01-connect|mobile/src/app/connect.tsx|A fresh install on the connect screen, the harness server offered
02-onboarding-intro-1|mobile/src/app/onboarding/index.tsx|The introduction, page 1 of 3, "Split anything"
03-onboarding-intro-2|mobile/src/app/onboarding/index.tsx|The introduction, page 2 of 3, "Settle up"
04-onboarding-intro-3|mobile/src/app/onboarding/index.tsx|The introduction, page 3 of 3, "Every currency"
05-onboarding-about|mobile/src/app/onboarding/about.tsx|The name and default currency the phone already knows
05b-onboarding-notifications|mobile/src/app/onboarding/notifications.tsx|The first-run offer of notifications, before the system alert
06-onboarding-start|mobile/src/app/onboarding/start.tsx|The three first-run choices
07-home|mobile/src/app/(tabs)/index.tsx|Home: net position, per-currency rows, settle-up
08-groups|mobile/src/app/(tabs)/groups.tsx|The groups list
09-friends|mobile/src/app/(tabs)/friends.tsx|The friends list
10-activity|mobile/src/app/(tabs)/activity.tsx|The activity feed by day
11-settings|mobile/src/app/(tabs)/settings.tsx|The settings list
12-group-new|mobile/src/app/group/new.tsx|A new group: name, kind, members, split
13-group-detail|mobile/src/app/group/[id]/index.tsx|Sunset apartment with its balances and expenses
14-group-balances|mobile/src/app/group/[id]/balances.tsx|Balances, debts and totals
15-group-settings|mobile/src/app/group/[id]/settings.tsx|Group details, invite link, default split, archive
16-group-empty|mobile/src/app/group/[id]/index.tsx|A group with no expenses, the empty state
17-expense-new-keypad|mobile/src/app/expense/new.tsx|A new expense with the amount keypad open
18-expense-new-split|mobile/src/app/expense/new.tsx|The split method panel open
19-expense-new-payer|mobile/src/app/expense/new.tsx|The payer panel open
20-expense-new-date-row|mobile/src/app/expense/new.tsx|The date row: Today, Yesterday, Pick a date, More
21-expense-new-date-picker|mobile/src/app/expense/new.tsx|The date picker open
22-expense-new-currency|mobile/src/app/expense/new.tsx|The currency picker sheet open
23-expense-detail|mobile/src/app/expense/[id]/index.tsx|An itemized expense: payers, lines, items, comments
24-expense-edit|mobile/src/app/expense/[id]/edit.tsx|The same expense in the editor
25-expenses-search|mobile/src/app/expenses.tsx|Search results for "Tasting"
26-settle-up|mobile/src/app/settle-up.tsx|Settle up with Avery Brooks
27-settle-up-form|mobile/src/app/settle-up.tsx|The manual payment form: who paid, amount, one date
28-friend-detail|mobile/src/app/friend/[id].tsx|Avery Brooks: balances and shared expenses
29-join-index|mobile/src/app/join/index.tsx|The paste-an-invite screen
30-join-token|mobile/src/app/join/[token].tsx|An invite link for Sunday suppers
30b-invite-server|mobile/src/app/invite-server.tsx|An invite that belongs to another server, asks before anything is sent
31-convert|mobile/src/app/convert.tsx|Converting a group's balances, the preview
32-conversion-detail|mobile/src/app/conversion/[id].tsx|A recorded conversion and its legs
33-conversion-expense|mobile/src/app/conversion/expense/[expenseId].tsx|The direct conversion, opened from its expense
34-settings-profile|mobile/src/app/settings/profile.tsx|Name and default currency
35-settings-profile-currency|mobile/src/app/settings/profile.tsx|The currency picker sheet, from the profile
36-settings-sign-in-methods|mobile/src/app/settings/sign-in-methods.tsx|The sign-in methods this server offers
37-settings-recurring|mobile/src/app/settings/recurring.tsx|The recurring expenses
38-settings-import-export|mobile/src/app/settings/import-export.tsx|Splitwise import and CSV export
39-settings-agents|mobile/src/app/settings/agents.tsx|The MCP endpoint, device approval and connected agents
40-settings-approve-device|mobile/src/app/settings/agents.tsx|The Approve a device sheet, empty code field
41-settings-delete-account|mobile/src/app/settings/delete-account.tsx|What deleting keeps and removes, never confirmed
42-settings-notifications|mobile/src/app/settings/notifications.tsx|The three notification switches and the rule under each
43-sign-in|mobile/src/app/sign-in.tsx|The sign-in screen after signing out
44-review-sign-in|mobile/src/app/review-sign-in.tsx|The App Review sign-in form
ROWS
	} >"$OUT/index.md"
	printf '%s' "$missing"
}

missing="$(write_index)"
shots="$(find "$OUT" -maxdepth 1 -type f -name '*.png' | wc -l | tr -d ' ')"
log "$PROFILE: $shots screenshots and index.md in $OUT"

if [ -n "$failed" ]; then
	log "flows that failed:$failed"
	exit 1
fi
if [ "$missing" != "0" ]; then
	log "$missing screenshots were not captured"
	exit 1
fi
