#!/usr/bin/env bash
# Seeds a second person through the API: they share a group with the app's
# person and invite them to a group they are not in yet.
set -euo pipefail

SUITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT_DIR="$(cd "$SUITE_DIR/../.." && pwd)"
# shellcheck source=../../../e2e/lib.sh
source "$ROOT_DIR/e2e/lib.sh"

out="${E2E_MOBILE_FLOW_DIR:?E2E_MOBILE_FLOW_DIR is set by run.sh}"
today="$(date +%F)"
json_field() { python3 -c 'import json,sys; print(json.load(sys.stdin).get(sys.argv[1], ""))' "$1"; }

session="$(curl -fsS -X POST "$E2E_API_URL/test/auth/session" \
	-H 'Content-Type: application/json' \
	-H "X-Test-Auth-Secret: $E2E_AUTH_SECRET" \
	-d '{"email":"sam@example.com","name":"Sam Rivera"}')"
sam_token="$(json_field session_token <<<"$session")"
sam_id="$(json_field user_id <<<"$session")"

shared_group="$(curl -fsS -X POST "$E2E_API_URL/v1/groups" \
	-H "Authorization: Bearer $sam_token" \
	-H 'Content-Type: application/json' \
	-d '{"name":"Second flat","default_currency":"USD","kind":"home","members":[{"email":"dev@chipin.local"}]}')"
shared_id="$(json_field id <<<"$shared_group")"

curl -fsS -X POST "$E2E_API_URL/v1/expenses" \
	-H "Authorization: Bearer $sam_token" \
	-H 'Content-Type: application/json' \
	-d "{\"description\":\"Second flat dinner\",\"currency\":\"USD\",\"total_minor\":5000,\"date\":\"$today\",\"group_id\":\"$shared_id\",\"payers\":[{\"person_id\":\"$sam_id\",\"paid_minor\":5000}],\"split\":{\"method\":\"equal\"}}" >/dev/null

curl -fsS -X POST "$E2E_API_URL/v1/groups" \
	-H "Authorization: Bearer $sam_token" \
	-H 'Content-Type: application/json' \
	-d '{"name":"Invite only flat","default_currency":"USD","kind":"other"}' >/dev/null

invite_token="$(curl -fsS "$E2E_API_URL/v1/groups" -H "Authorization: Bearer $sam_token" | python3 -c '
import json, re, sys
for group in json.load(sys.stdin).get("groups", []):
    if group.get("name") == "Invite only flat":
        print(re.search(r"/join/([A-Za-z0-9_-]+)", group.get("invite_url", "")).group(1))
        break
')"

printf 'INVITE_TOKEN=%s\n' "$invite_token" >"$out/setup.env"
printf 'Sam Rivera is the second person (%s).\n' "$sam_id"
