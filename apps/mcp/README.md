# @chipin/mcp

The ChipIn agent surface: an **auth.md authorization server** plus an **MCP server** over
Streamable HTTP. It shares Postgres with the web app through `@chipin/core`, and its tool handlers
call the web REST API (`WEB_BASE_URL`) with the agent's bearer token — it never imports the ledger or
group use-cases directly.

## Endpoints

| Endpoint | Purpose |
| --- | --- |
| `GET /auth.md` | Live agent instructions: auth.md flow + endpoints + MCP client snippet |
| `GET /.well-known/oauth-protected-resource` | PRM: resource, authorization_servers, scopes |
| `GET /.well-known/oauth-authorization-server` | AS metadata incl. the `agent_auth` block |
| `POST /agent/identity` | Register: `anonymous`, `service_auth`, `identity_assertion` |
| `POST /agent/identity/claim` | Mint a fresh 6-digit user code (410 `claim_expired` when the window closed) |
| `GET /agent/identity/claim/view?claim_attempt_token=` | `AgentClaimViewDTO` for the claim page (no secrets) |
| `POST /oauth2/token` | `urn:ietf:params:oauth:grant-type:jwt-bearer` and `urn:workos:agent-auth:grant-type:claim`; accepts form-encoded and JSON |
| `POST /oauth2/revoke` | RFC 7009 token revocation |
| `POST /mcp` | MCP Streamable HTTP, stateless, JSON responses; 401 + `WWW-Authenticate` when unauthenticated |
| `GET /health` | Liveness (also proves the process booted) |

Tokens: 32 random bytes, SHA-256 at rest, 1h TTL. Claim: 6-digit user code hashed with a 10-minute
window, 32-byte `claim_token`/attempt token hashed, 24h claim window, 5s poll interval. Identity
assertions: HS256 JWT signed with `SESSION_SECRET`, 24h, `sub` = registration id, `aud`/`iss` =
`PUBLIC_BASE_URL`, newest `jti` persisted per registration (minting supersedes older assertions).

## MCP tools (21)

Read tools require `chipin.read`, mutations require `chipin.write`; a missing scope returns a tool
error and never reaches the web API.

`whoami`, `list_groups`, `get_group`, `create_group`, `add_group_member`, `list_expenses`,
`get_expense`, `create_expense`, `update_expense`, `delete_expense`, `add_comment`,
`get_balances`, `simplify_debts`, `list_settlements`, `create_settlement`, `get_insights`,
`search_expenses`, `list_recurring`, `create_recurring`, `get_budget_status`, `list_activity`.

Plus one resource (`chipin://groups/{id}/summary`) and one prompt (`split_a_bill`). Every tool call
appends an `agent_events` row (`mcp.tool.read` / `mcp.tool.write`) with the outcome.

## Environment

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | required | Shared ChipIn Postgres |
| `PUBLIC_BASE_URL` | `http://localhost:8080` | Also the JWT `iss`/`aud`; Caddy routes here |
| `WEB_BASE_URL` | `http://web:3000` | Tool handlers call `${WEB_BASE_URL}/api/*` |
| `SESSION_SECRET` | dev default | HS256 signing key for identity assertions |
| `PORT` | `8788` | |
| `RUN_MIGRATIONS` | `true` | Boot-time migrations (advisory-locked, best effort) |
| `MIGRATIONS_DIR` | auto-detected | `packages/db/drizzle` in the image |
| `AGENT_ID_JAG_JWKS_URL` | unset | Trust upstream ID-JAGs (RS256/ES256) |
| `AGENT_ID_JAG_HS256_SECRET` | falls back to `SESSION_SECRET` | Trust HS256 ID-JAGs (local/dev providers) |
| `AGENT_ID_JAG_ALLOW_UNVERIFIED` | `false` | Local only: accept unverified ID-JAGs (claim checks still run) |
| `AGENT_ID_JAG_MAX_AUTH_AGE_SECONDS` | `3600` | `login_required` threshold for `auth_time` |

## Develop / test

```sh
pnpm --filter @chipin/mcp typecheck
pnpm --filter @chipin/mcp test          # metadata + tool catalogue
pnpm --filter @chipin/mcp build         # dist/server.js (tsup)
pnpm --filter @chipin/core test         # agent-auth against real Postgres

# End-to-end curl transcript (needs Postgres + mcp + web running):
DATABASE_URL=... pnpm --filter @chipin/mcp exec tsx test/fixtures/seed-session.ts
BASE=http://localhost:8788 WEB=http://localhost:3000 SESSION=<chipin_session> \
  DATABASE_URL=... bash test/e2e-agent-auth.sh
DATABASE_URL=... pnpm --filter @chipin/mcp exec tsx test/fixtures/cleanup-e2e.ts --user
```

The checked-in run is `test/e2e-transcript.txt`.

## Decisions the rest of the repo should know

1. **Pre-claim tokens cannot call tools.** Anonymous registrations mint a `chipin.read` token, but
   `resolveActor()` (frozen) rejects agent tokens with no bound user, so `/mcp` answers 401 until the
   claim completes. That is deliberate: every tool scopes data to a user.
2. **Identity-assertion registrations always need one human confirmation.** The workos profile
   JIT-provisions a user when there is no email collision; creating `users` rows is an identity-module
   write, so this module returns `401 interaction_required` with a claim block instead. After the
   human confirms, subsequent ID-JAGs for the same `(iss, sub)` are accepted directly.
3. **The claim token hash survives claim completion** (and revocation) so a poll after completion can
   still hand over a token, and revocation answers `invalid_grant` instead of "unknown token". It
   expires with the 24h claim window and is never returned twice.
4. **Rate limits are per grant type**: 10/min/IP for `/agent/identity` and the jwt-bearer exchange,
   30/min/IP for claim polling (5s polling alone is 12/min). In-memory, single instance.
5. **OAuth error shape**: `/oauth2/token`, `/oauth2/revoke` and the 401 identity-assertion responses
   use RFC 6749/8628 flat bodies (`{error, error_description}`); every other endpoint uses the repo's
   `{error:{code,message}}`. `claim_expired` is not in the frozen `ERROR_CODES` union, so it is raised
   through `AgentAuthError` (410) rather than by editing contracts.
6. **Migrations at boot**: the container runs them (advisory-locked, failure is logged and the server
   still starts so the web container can win the race). No docker-compose change was needed.
7. **`GET /api/agents` returns `AgentConnectionDTO[]`** (array, matching the `GET /api/groups` /
   `GET /api/categories` convention: not paginated, so no `Page<T>` envelope). The settings page
   currently renders a static placeholder, so nothing consumes it yet.
8. **Member ids are never cached**: the tool descriptions tell agents to call `get_group` immediately
   before a write because identity's guest reconciliation can move expenses to a new member row.

## Evidence

- `pnpm --filter @chipin/core typecheck`, `@chipin/web typecheck`, `@chipin/mcp typecheck`, root
  `pnpm -r typecheck`, `pnpm --filter @chipin/web build`, `pnpm --filter @chipin/mcp build` — pass.
- `pnpm --filter @chipin/core test`: 10/10 agent-auth tests (register → claim → token → revoke, wrong
  code, expired code, reused attempt, slow_down, jwt-bearer refresh/supersession, identity_assertion
  interaction + login_required + audience check) against the local Postgres.
- `pnpm --filter @chipin/mcp test`: 4/4 metadata + tool catalogue tests.
- `test/e2e-transcript.txt`: 22-step curl run (discovery, all three registration types, claim with a
  real session cookie, MCP initialize / tools/list / tools/call, scope failure, unauthenticated 401,
  revocation cascade).
