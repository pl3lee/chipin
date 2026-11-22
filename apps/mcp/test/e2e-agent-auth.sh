#!/usr/bin/env bash
# Manual end-to-end transcript for the ChipIn agent surface.
# Requires: Postgres on 55432, the mcp server on BASE, the web dev server on WEB, and the fixture
# user from test/fixtures/seed-session.ts (SESSION=<chipin_session cookie value>).
#
#   BASE=http://localhost:8788 WEB=http://localhost:3000 SESSION=... ./test/e2e-agent-auth.sh
set -euo pipefail

BASE="${BASE:-http://localhost:8788}"
WEB="${WEB:-http://localhost:3000}"
SESSION="${SESSION:?set SESSION to the chipin_session cookie value}"
JAR="$(mktemp)"
MCP_DIR="${MCP_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
PUBLIC_BASE="${PUBLIC_BASE:-http://localhost:8080}"
ID_JAG_SECRET="${ID_JAG_SECRET:-e2e-id-jag-secret-please-change-32-chars}"
JSON="content-type: application/json"
MCP_ACCEPT="accept: application/json, text/event-stream"
say() { printf '\n\033[1m## %s\033[0m\n' "$*"; }
post() { curl -sS -X POST "$@"; }

say "1. Discovery (PRM)"
curl -sS "$BASE/.well-known/oauth-protected-resource" | jq -c '{resource,authorization_servers,scopes_supported}'

say "2. Authorization server metadata (agent_auth block)"
curl -sS "$BASE/.well-known/oauth-authorization-server" |
  jq -c '{issuer,token_endpoint,revocation_endpoint,grant_types_supported,agent_auth:{identity_endpoint:.agent_auth.identity_endpoint,identity_types_supported:.agent_auth.identity_types_supported,claim:.agent_auth.claim,scopes:.agent_auth.scopes}}'

say "3. Register an anonymous agent"
REG="$(post -H "$JSON" -d '{"type":"anonymous","client_name":"e2e-agent"}' "$BASE/agent/identity")"
echo "$REG" | jq -c '{registration_id,registration_type,pre_claim_scopes,post_claim_scopes,claim:{user_code:.claim.user_code,interval:.claim.interval,expires_in:.claim.expires_in,verification_uri:.claim.verification_uri},claim_token_expires}'
REG_ID="$(echo "$REG" | jq -r .registration_id)"
CLAIM_TOKEN="$(echo "$REG" | jq -r .claim_token)"
USER_CODE="$(echo "$REG" | jq -r .claim.user_code)"
VERIFY_URI="$(echo "$REG" | jq -r .claim.verification_uri)"
ATTEMPT="$(printf '%s' "$VERIFY_URI" | sed -n 's/.*claim_attempt_token=\([^&]*\).*/\1/p')"
ASSERTION="$(echo "$REG" | jq -r .identity_assertion)"
echo "attempt_token=${ATTEMPT:0:12}… assertion=${ASSERTION:0:24}…"

say "3b. Register a service_auth agent (claim block only, no assertion)"
post -H "$JSON" -d '{"type":"service_auth","login_hint":"agent-e2e@example.com","client_name":"e2e-agent"}' "$BASE/agent/identity" |
  jq -c '{registration_type,post_claim_scopes,claim:{user_code:.claim.user_code,verification_uri:.claim.verification_uri,interval:.claim.interval},claim_token_expires}'

say "3c. identity_assertion: unknown delegation → 401 interaction_required + WWW-Authenticate"
ID_JAG="$(cd "$MCP_DIR" && PUBLIC_BASE_URL="$PUBLIC_BASE" AGENT_ID_JAG_HS256_SECRET="$ID_JAG_SECRET" pnpm --silent exec tsx test/fixtures/mint-id-jag.ts)"
curl -sS -o /tmp/e2e-ia.json -D /tmp/e2e-ia-headers -X POST -H "$JSON" \
  -d "{\"type\":\"identity_assertion\",\"assertion\":\"$ID_JAG\",\"client_name\":\"e2e-agent\"}" "$BASE/agent/identity"
grep -i '^www-authenticate' /tmp/e2e-ia-headers
jq -c '{error,error_description,registration_type,post_claim_scopes,claim:{user_code:.claim.user_code,interval:.claim.interval}}' /tmp/e2e-ia.json

say "3d. identity_assertion: stale auth_time → 401 login_required"
STALE_JAG="$(cd "$MCP_DIR" && PUBLIC_BASE_URL="$PUBLIC_BASE" AGENT_ID_JAG_HS256_SECRET="$ID_JAG_SECRET" pnpm --silent exec tsx test/fixtures/mint-id-jag.ts --auth-age 7200)"
curl -sS -X POST -H "$JSON" -d "{\"type\":\"identity_assertion\",\"assertion\":\"$STALE_JAG\"}" "$BASE/agent/identity" | jq -c '{error,max_age}'

say "4. Pre-claim assertion exchanges for a read-only token (jwt-bearer grant)"
PRETOKEN="$(post -H "content-type: application/x-www-form-urlencoded" \
  --data-urlencode "grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer" \
  --data-urlencode "assertion=$ASSERTION" "$BASE/oauth2/token")"
echo "$PRETOKEN" | jq -c '{token_type,expires_in,scope,has_access_token:(.access_token|length>0)}'
PRE_TOKEN="$(echo "$PRETOKEN" | jq -r .access_token)"

say "5. Pre-claim token cannot call MCP (no human bound yet) — fail closed"
curl -sS -o /dev/null -D - -X POST -H "authorization: Bearer $PRE_TOKEN" -H "$JSON" -H "$MCP_ACCEPT" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"e2e","version":"1"}}}' \
  "$BASE/mcp" | grep -Ei '^(HTTP/|www-authenticate)'
curl -sS -X POST -H "authorization: Bearer $PRE_TOKEN" -H "$JSON" -H "$MCP_ACCEPT" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"e2e","version":"1"}}}' \
  "$BASE/mcp" | head -c 200; echo

say "6. Poll before the human approves → authorization_pending"
post -H "content-type: application/x-www-form-urlencoded" \
  --data-urlencode "grant_type=urn:workos:agent-auth:grant-type:claim" --data-urlencode "claim_token=$CLAIM_TOKEN" \
  "$BASE/oauth2/token" | jq -c .

say "7. Claim page data (public, no secrets) — mcp view endpoint"
curl -sS "$BASE/agent/identity/claim/view?claim_attempt_token=$ATTEMPT" |
  jq -c '{registrationId,status,clientName,requestedScopes,userCodeRequired,expiresAt,alreadyClaimedBy}'

say "8. Web claim page data with the user's session cookie"
curl -sS -b "chipin_session=$SESSION" "$WEB/api/agents/claims/$ATTEMPT" | jq -c '{registrationId,status,requestedScopes,userCodeRequired}'

say "9. Wrong code is rejected"
post -b "chipin_session=$SESSION" -H "$JSON" -d "{\"attemptToken\":\"$ATTEMPT\",\"userCode\":\"000000\"}" \
  "$WEB/api/agents/claims/complete" | jq -c .

say "10. Complete the claim as the signed-in human"
post -b "chipin_session=$SESSION" -H "$JSON" -d "{\"attemptToken\":\"$ATTEMPT\",\"userCode\":\"$USER_CODE\"}" \
  "$WEB/api/agents/claims/complete" | jq -c .

say "11. Poll again after the claim (honouring the 5s interval) → token + identity_assertion"
sleep 6
TOKENS="$(post -H "content-type: application/x-www-form-urlencoded" \
  --data-urlencode "grant_type=urn:workos:agent-auth:grant-type:claim" --data-urlencode "claim_token=$CLAIM_TOKEN" \
  "$BASE/oauth2/token")"
echo "$TOKENS" | jq -c '{token_type,expires_in,scope,has_access_token:(.access_token|length>0),has_identity_assertion:(.identity_assertion|length>0)}'
ACCESS="$(echo "$TOKENS" | jq -r .access_token)"
ASSERTION2="$(echo "$TOKENS" | jq -r .identity_assertion)"

say "12. Agent identity through the web API"
curl -sS -H "authorization: Bearer $ACCESS" "$WEB/api/agents/me" | jq -c '{registrationId,registrationType,status,scopes,claimed,user:{name:.user.name,email:.user.email}}'

say "13. MCP initialize"
INIT='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"e2e","version":"1"}}}'
curl -sS -D /tmp/e2e-init-headers -X POST -H "authorization: Bearer $ACCESS" -H "$JSON" -H "$MCP_ACCEPT" -d "$INIT" "$BASE/mcp" |
  jq -c '{jsonrpc,id,result:{protocolVersion:.result.protocolVersion,serverInfo:.result.serverInfo,capabilities:(.result.capabilities|keys)}}'
grep -i '^content-type' /tmp/e2e-init-headers

say "14. MCP tools/list (count + names)"
curl -sS -X POST -H "authorization: Bearer $ACCESS" -H "$JSON" -H "$MCP_ACCEPT" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' "$BASE/mcp" |
  jq -c '{count:(.result.tools|length),names:[.result.tools[].name]}'

say "15. MCP tools/call whoami"
curl -sS -X POST -H "authorization: Bearer $ACCESS" -H "$JSON" -H "$MCP_ACCEPT" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"whoami","arguments":{}}}' "$BASE/mcp" |
  jq -c '{isError:.result.isError,user:.result.structuredContent.user.name,scopes:.result.structuredContent.scopes,registrationId:.result.structuredContent.registrationId}'

say "16. MCP resource chipin://groups/{id}/summary and prompt split_a_bill are advertised"
curl -sS -X POST -H "authorization: Bearer $ACCESS" -H "$JSON" -H "$MCP_ACCEPT" \
  -d '{"jsonrpc":"2.0","id":4,"method":"resources/templates/list"}' "$BASE/mcp" | jq -c '.result.resourceTemplates'
curl -sS -X POST -H "authorization: Bearer $ACCESS" -H "$JSON" -H "$MCP_ACCEPT" \
  -d '{"jsonrpc":"2.0","id":5,"method":"prompts/list"}' "$BASE/mcp" | jq -c '.result.prompts'

say "17. A read-only token fails closed on a write tool"
READONLY="$(pnpm --silent --filter @chipin/mcp exec tsx test/fixtures/mint-readonly-token.ts "$REG_ID" | jq -r .token)"
curl -sS -X POST -H "authorization: Bearer $READONLY" -H "$JSON" -H "$MCP_ACCEPT" \
  -d '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"create_group","arguments":{"name":"Nope"}}}' "$BASE/mcp" |
  jq -c '{isError:.result.isError,message:.result.content[0].text,code:.result.structuredContent.error.code}'

say "18. Unauthenticated MCP request gets 401 + WWW-Authenticate"
curl -sS -o /dev/null -D - -X POST -H "$JSON" -H "$MCP_ACCEPT" -d "$INIT" "$BASE/mcp" | grep -Ei '^(HTTP/|www-authenticate)'

say "19. Agent connections for the human (scopes, lastUsedAt, totalCalls, recentActions)"
curl -sS -b "chipin_session=$SESSION" "$WEB/api/agents" |
  jq -c '.[] | {id,type,status,clientName,scopes,lastUsedAt,totalCalls,recentActions:[.recentActions[].action]}'

say "20. The same endpoint rejects agent tokens (human session only)"
curl -sS -o /dev/null -w 'http %{http_code}\n' -H "authorization: Bearer $ACCESS" "$WEB/api/agents"

say "21. Refresh with the identity assertion (jwt-bearer), then revoke the token"
post -H "content-type: application/x-www-form-urlencoded" \
  --data-urlencode "grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer" --data-urlencode "assertion=$ASSERTION2" \
  "$BASE/oauth2/token" | jq -c '{token_type,expires_in,scope}'
post -H "content-type: application/x-www-form-urlencoded" --data-urlencode "token=$ACCESS" "$BASE/oauth2/revoke" | jq -c .
curl -sS -o /dev/null -w 'mcp after token revoke: http %{http_code}\n' -X POST -H "authorization: Bearer $ACCESS" -H "$JSON" -H "$MCP_ACCEPT" -d "$INIT" "$BASE/mcp"

say "22. Revoke the registration from the web API (cascades tokens)"
curl -sS -b "chipin_session=$SESSION" -X DELETE "$WEB/api/agents/$REG_ID" | jq -c .
post -H "content-type: application/x-www-form-urlencoded" \
  --data-urlencode "grant_type=urn:workos:agent-auth:grant-type:claim" --data-urlencode "claim_token=$CLAIM_TOKEN" \
  "$BASE/oauth2/token" | jq -c .
curl -sS -o /dev/null -w 'connections after revoke: http %{http_code} (cookie)\n' -b "chipin_session=$SESSION" "$WEB/api/agents"
curl -sS -o /dev/null -w 'claim view after revoke: http %{http_code}\n' -b "chipin_session=$SESSION" "$WEB/api/agents/claims/$ATTEMPT"

rm -f "$JAR" /tmp/e2e-init-headers /tmp/e2e-ia.json /tmp/e2e-ia-headers
