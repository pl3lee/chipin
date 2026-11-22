# ChipIn — design

Status: foundation complete. Backend, UI, and the agent surface are built in parallel by
workers against this document and `@chipin/contracts`.

## Shape

```
apps/web     Next.js App Router — UI + REST API (the only place humans talk to)
apps/mcp     MCP Streamable HTTP + auth.md authorization server
packages/domain     pure math, no I/O: money, splits, balances, simplify, recurrence
packages/db         Drizzle schema, migrations, client
packages/contracts  zod input schemas + DTO types shared by web/mcp/UI
packages/core       use-cases + repositories (server only, no Next imports)
```

Dependency direction: `web → core → db/domain`; `mcp → core + web HTTP`; `contracts` imported by
everyone; `domain` imported by web/core/mcp.

```
apps/web/app/api/**  route handler (thin): parse → resolveActor → call core → json()
packages/core/src/<module>/index.ts  use-cases (throws AppError)
packages/core/src/<module>/repo.ts   drizzle queries for that module only
```

## Non-negotiables

- **Money is integer minor units.** Never floats for stored amounts. Use `@chipin/domain`
  (`allocate`, `resolveSplits`, `resolvePayers`, `simplifyDebts`, `convertMinor`). Convert at
  the edge with `parseMoney`.
- **Every expense is balanced**: Σpayers === Σshares === amountMinor. Validate with
  `resolvePayers` + `resolveSplits` before insert.
- **Authorization lives in `core/auth/context.ts`** (`resolveActor`). Route handlers never
  hand-roll session reads. Agents use bearer tokens and must hold `chipin.write` to mutate.
- **Errors are `AppError`** (`code`, `status`); handlers return `errorResponse(error)`.
- **Pro gating** goes through `requirePro(user, feature)`; it throws `pro_required` (402).
- **Soft delete** expenses/settlements where the schema has `deletedAt`; balances and lists must
  filter them.
- **No cross-module writes.** Touch only your module's tables; read others through their repo.

## Database conventions

- ids: uuid v4 (`defaultRandom()`). Timestamps: `timestamptz`.
- members are `group_members` rows. Every expense payer/share stores a **member id**, so guests
  (no user) work exactly like registered people.
- `expenses.baseAmountMinor`/`baseCurrency` hold the group-currency value for roll-ups.
- `activity_events` is append-only; write one per mutation with a human summary string.
- Migrations: `pnpm --filter @chipin/db generate`. **Never edit the generated SQL**; add a new
  uniquely-named migration instead (drizzle-kit writes it under `packages/db/drizzle`).

## API surface

All under `/api`. Responses are DTOs from `@chipin/contracts`; errors are `{ error: { code,
message } }`. Pagination is `{ items, nextCursor }`.

| Area | Endpoints | Owner |
| --- | --- | --- |
| auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/verify-email`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/change-password`, `GET /auth/google/start`, `GET /auth/google/callback` | identity |
| profile | `PATCH /me`, `POST /me/plan`, `GET /me/export` | identity |
| friends | `GET /friends`, `POST /friends`, `POST /friends/requests/[id]/accept`, `POST /friends/requests/[id]/decline`, `DELETE /friends/[userId]` | identity |
| groups | `GET /groups`, `POST /groups`, `GET /groups/[id]`, `PATCH /groups/[id]`, `DELETE /groups/[id]`, `POST /groups/[id]/restore`, `POST /groups/[id]/members`, `PATCH /groups/[id]/members/[memberId]`, `DELETE /groups/[id]/members/[memberId]`, `POST /groups/[id]/invite-link`, `POST /groups/join` | identity |
| categories | `GET /categories`, `POST /categories`, `PATCH /categories/[id]`, `DELETE /categories/[id]` | identity |
| expenses | `GET /expenses`, `POST /expenses`, `GET /expenses/[id]`, `PATCH /expenses/[id]`, `DELETE /expenses/[id]`, `POST /expenses/[id]/comments`, `DELETE /expenses/[id]/comments/[commentId]`, `POST /expenses/[id]/attachments`, `GET /groups/[id]/expenses` | ledger |
| files | `GET /attachments/[id]` | ledger |
| settlements | `GET /settlements`, `POST /settlements`, `DELETE /settlements/[id]`, `GET /groups/[id]/settlements` | ledger |
| balances | `GET /balances?groupId=` | ledger |
| insights | `GET /insights`, `GET /budgets`, `POST /budgets`, `PATCH /budgets/[id]`, `DELETE /budgets/[id]` | ledger |
| recurring | `GET /recurring`, `POST /recurring`, `PATCH /recurring/[id]`, `DELETE /recurring/[id]`, `POST /recurring/[id]/run-now`, `POST /cron/run` | ledger |
| activity | `GET /activity`, `GET /groups/[id]/activity` | ledger |
| notifications | `GET /notifications`, `POST /notifications/read` | ledger |
| search/export | `GET /search`, `GET /export/expenses.csv`, `GET /export/account.json`, `GET/POST/DELETE /saved-searches` | ledger |
| agents | `GET /agents`, `DELETE /agents/[registrationId]`, `GET /agents/claims/[attemptToken]`, `POST /agents/claims/complete`, `GET /agents/me` | agent surface |
| mcp + auth.md | `/mcp`, `/auth.md`, `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `POST /agent/identity`, `POST /agent/identity/claim`, `GET /agent/identity/claim/view`, `POST /oauth2/token`, `POST /oauth2/revoke` | agent surface |

Money in JSON is always `amountMinor` + `currency` (3-letter code).

### Response envelopes (implemented — do not invent new ones)

| Endpoint | Body |
| --- | --- |
| `GET /api/groups` | `GroupSummaryDTO[]` (array, not a page; includes archived with `archivedAt`) |
| `POST /api/groups` (201), `PATCH /api/groups/[id]`, `DELETE/restore`, member mutations | `GroupDetailDTO` |
| `POST /api/groups/join` | `{ group: GroupSummaryDTO }` |
| `GET/POST /api/friends`, accept/decline/remove | `FriendsResponse` |
| `POST /api/auth/register` (201), `POST /api/auth/login`, `PATCH /api/me`, `POST /api/me/plan` | `SessionResponse` |
| `POST /api/auth/logout`, verify/forgot/reset, `DELETE /api/categories/[id]` | `{ ok: true }` |
| `GET /api/categories` | `CategoryDTO[]`; POST 201 and PATCH return `CategoryDTO` |
| `POST /api/groups/[id]/invite-link` | `GroupInviteDTO` (url = `PUBLIC_BASE_URL/signup?invite=<token>`) |
| `GET /api/expenses`, `/api/search`, `/api/activity`, `/api/groups/[id]/expenses` | `Page<T>` (`{ items, nextCursor }`) |
| `GET /api/budgets`, `/api/recurring`, `/api/saved-searches` | `{ items: T[] }` (no cursor) |
| `GET /api/notifications` | `{ items: NotificationDTO[], unreadCount: number }` |
| `GET /api/agents` | `AgentConnectionDTO[]` (array) |
| `GET /api/insights` | `InsightsDTO` |
| `GET /api/balances` | `BalancesDTO` (`youAreOwedMinor`, `youOweMinor`, `netMinor`, `netThisMonthMinor`, `members`, `transfers`, `groups`) |
| `DELETE /api/me` | `{ ok: true }` — scrubs the identity, keeps ledger rows |
| `POST /api/auth/revoke-sessions` | `{ ok: true, otherSessionsRevoked: number }` |

Category input schemas already exist in `@chipin/contracts` (`createCategorySchema` in
`insights.ts`, re-exported from the package root). The UI should import them from there.

### Guest reconciliation (important for the ledger)

When an invited guest signs up or joins via an invite token, the identity module moves that guest's
`expense_payers`, `expense_shares`, `expense_item_shares` and `settlements` rows onto the real
user's member row and deletes the guest row. Member ids on existing expenses therefore **can change**.
Never cache member ids across requests, and never treat a member id as permanent in the UI.

## auth.md (agent registration)

Implemented profile: https://github.com/workos/auth.md. Discovery → register → claim → token.

- `POST /agent/identity` with `{type:"anonymous"}` returns a pre-claim assertion
  (`chipin.read`) + `claim` block. With `{type:"service_auth", login_hint}` returns the claim
  block only.
- `POST /agent/identity/claim` refreshes an expired user code (`{claim_token, email?}`).
- `POST /oauth2/token` accepts:
  - `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=...` → access token
  - `grant_type=urn:workos:agent-auth:grant-type:claim&claim_token=...` → `authorization_pending`,
    `slow_down`, or the token response.
- `POST /oauth2/revoke` accepts `token`.
- Tokens: 32 random bytes, SHA-256 at rest, 1 hour TTL. Identity assertions are HS256 JWTs signed
  with `SESSION_SECRET`, 24h TTL (`jose`), bearer of the registration id.
- MCP `/mcp` returns 401 + `WWW-Authenticate: Bearer resource_metadata="..."` when unauthenticated.
- Every agent write appends `agent_events`.

## Modules and ownership

| Worker | Owns |
| --- | --- |
| identity | `packages/core/src/{identity,friends,groups,categories}/**`, `apps/web/app/api/{auth,me,friends,groups,categories}/**`, `packages/core/test/{identity,friends,groups}*.test.ts` |
| ledger | `packages/core/src/{expenses,settlements,balances,insights,recurring,notifications,activity,search,export,fx}/**`, `apps/web/app/api/{expenses,attachments,settlements,balances,insights,budgets,recurring,activity,notifications,search,export,saved-searches,cron}/**` |
| agent | `apps/mcp/**`, `packages/core/src/agent-auth/**`, `packages/core/src/agent/**`, `apps/web/app/api/agents/**` |
| ui-ledger | `apps/web/app/(app)/{dashboard,groups,expenses}/**`, `apps/web/components/{expenses,groups,ledger}/**` |
| ui-analytics | `apps/web/app/(app)/{friends,activity,insights,budgets,recurring,search,settings,pro}/**`, `apps/web/components/{insights,friends,settings}/**` |

Frozen for everyone: `packages/db/src/schema.ts` (add a new migration if you truly need a column),
`packages/domain/**`, `packages/contracts/**` (additive changes only, in your own module's file,
and say so in your report), `apps/web/components/ui/**`, `apps/web/components/app-shell.tsx`,
`apps/web/app/layout.tsx`, `apps/web/app/globals.css`, `docker-compose.yml`, root config.

## Frontend conventions

- Server components read through `lib/api.ts#apiFetch` (forwards the session cookie).
- Client components mutate through `lib/api-client.ts#apiClient`.
- `@chipin/contracts` DTOs are the source of truth for props.
- Money format: `money(amountMinor, currency)` from `lib/format.ts`.
- Style: Tailwind v4 tokens in `globals.css` (`bg-paper`, `text-ink`, `bg-green`, `text-muted`,
  `card-surface`, `numeric`, `display-lg`). Serif display font for headings, tabular numerals for
  money. Empty states use `EmptyState`; page headers use `PageHeader`.
- Every page must render with no data (empty state) and while data loads (skeleton), and must be
  usable at 380px width.

## Testing

- `pnpm --filter @chipin/domain test` — math (already green).
- `pnpm -r typecheck` — must pass before you report.
- `pnpm --filter @chipin/web build` — must pass for UI work.
- Integration tests that need Postgres: start `docker compose up -d db`, use
  `postgres://chipin:chipin@localhost:55432/chipin`, run migrations, then exercise your endpoints
  with `curl` and report the transcript.
