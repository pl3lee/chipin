#!/usr/bin/env bash
# Prints the spec files of one shard of the web suite: every web/e2e/*.spec.ts
# is weighed and packed longest first into the emptiest shard, so a spec added
# later still runs somewhere.
set -euo pipefail

usage() {
	printf 'usage: shard.sh <index> <total>\n' >&2
	exit 2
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

SUITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UNKNOWN_WEIGHT=20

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

packed=""
for spec in "$SUITE_DIR"/*.spec.ts; do
	name="$(basename "$spec")"
	packed+="$(weight_for "$name") e2e/$name"$'\n'
done

loads=()
for _ in $(seq 1 "$total"); do
	loads+=(0)
done

files=()
seconds=0
while IFS=' ' read -r weight file; do
	if [ -z "${file:-}" ]; then
		continue
	fi
	best=1
	for slot in $(seq 2 "$total"); do
		if [ "${loads[slot - 1]}" -lt "${loads[best - 1]}" ]; then
			best=$slot
		fi
	done
	loads[best - 1]=$(( ${loads[best - 1]} + weight ))
	if [ "$best" -eq "$index" ]; then
		files+=("$file")
		seconds=$(( seconds + weight ))
	fi
done < <(printf '%s' "$packed" | sort -rn -k1,1 -k2,2)

if [ "${#files[@]}" -eq 0 ]; then
	printf 'shard %s of %s took no spec files\n' "$index" "$total" >&2
	exit 1
fi
printf '[shard] %s of %s: %s files, about %ss\n' "$index" "$total" "${#files[@]}" "$seconds" >&2
printf '%s\n' "${files[@]}" | sort
