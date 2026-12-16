#!/usr/bin/env bash
# Prints the spec files of one shard of the web suite: every file Playwright
# would run is weighed and packed longest first into the emptiest shard, so a
# spec added later still runs somewhere.
set -euo pipefail

SUITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SUITE_DIR/../.." && pwd)"
# shellcheck source=../../e2e/lib.sh
source "$ROOT_DIR/e2e/lib.sh"

UNKNOWN_WEIGHT=20
LIST_TIMEOUT=10

usage() {
	printf 'usage: shard.sh <index> <total>\n' >&2
	exit 2
}

# The files Playwright would run, relative to the web package. Its own --list is
# authoritative; a recursive find over its default testMatch stands in when the
# listing cannot run or takes longer than LIST_TIMEOUT seconds.
spec_files() {
	local listed
	if command -v pnpm >/dev/null 2>&1 && command -v timeout >/dev/null 2>&1; then
		listed="$(cd "$SUITE_DIR/.." &&
			timeout "$LIST_TIMEOUT" pnpm exec playwright test --list --reporter=json 2>/dev/null)" ||
			listed=""
		if [ -n "$listed" ]; then
			printf '%s\n' "$listed" | grep -o '"file": *"[^"]*"' |
				sed -E 's/^"file": *"//; s/"$//; s|^|e2e/|' | sort -u
			return 0
		fi
	fi
	find "$SUITE_DIR" -name node_modules -prune -o -name .output -prune -o -type f -print |
		grep -E '\.(spec|test)\.[cm]?[jt]sx?$' |
		sed -E "s|^${SUITE_DIR}/|e2e/|" | sort
}

# Measured CI seconds per spec, chromium and webkit together.
weight_for() {
	case "$1" in
	expenses.spec.ts) printf '219' ;;
	item-claims.spec.ts) printf '39' ;;
	groups.spec.ts) printf '38' ;;
	conversions.spec.ts) printf '32' ;;
	friends.spec.ts) printf '29' ;;
	shell.spec.ts) printf '29' ;;
	home.spec.ts) printf '26' ;;
	onboarding.spec.ts) printf '25' ;;
	payments.spec.ts) printf '23' ;;
	group-settings.spec.ts) printf '22' ;;
	agents.spec.ts) printf '21' ;;
	delete-account.spec.ts) printf '18' ;;
	sign-in-methods.spec.ts) printf '17' ;;
	item-claim-confirmation.spec.ts) printf '17' ;;
	review-sign-in.spec.ts) printf '14' ;;
	email-sign-in.spec.ts) printf '14' ;;
	settings.spec.ts) printf '13' ;;
	activity.spec.ts) printf '12' ;;
	search.spec.ts) printf '9' ;;
	legal.spec.ts) printf '7' ;;
	join.spec.ts) printf '6' ;;
	rate-hint.spec.ts) printf '4' ;;
	mobile.spec.ts) printf '3' ;;
	invited.spec.ts) printf '1' ;;
	*) printf '%s' "$UNKNOWN_WEIGHT" ;;
	esac
}

if [ "$#" -ne 2 ]; then
	usage
fi
index="$1"
total="$2"
case "$index$total" in
	'' | *[!0-9]*) usage ;;
esac
if [ "$index" -lt 1 ] || [ "$total" -lt 1 ] || [ "$index" -gt "$total" ]; then
	usage
fi

specs="$(spec_files)"
if [ -z "$specs" ]; then
	printf 'no spec files under %s\n' "$SUITE_DIR" >&2
	exit 1
fi

pairs=()
while IFS= read -r spec; do
	if [ -n "$spec" ]; then
		pairs+=("$(weight_for "$(basename "$spec")") $spec")
	fi
done <<<"$specs"

pack_shard "$index" "$total" ${pairs[@]+"${pairs[@]}"}
if [ "${#PACK_ITEMS[@]}" -eq 0 ]; then
	printf 'shard %s of %s took no spec files\n' "$index" "$total" >&2
	exit 1
fi
printf '[shard] %s of %s: %s files, about %ss\n' \
	"$index" "$total" "${#PACK_ITEMS[@]}" "$PACK_SECONDS" >&2
printf '%s\n' "${PACK_ITEMS[@]}" | sort
