# ChipIn

ChipIn records who paid for shared costs and who owes whom, for friends, households and trips.
It is self-hostable, and agents operate it through MCP as well as people through the web app.

ChipIn is a Go API, a server-rendered React Router web app,
PostgreSQL, Redis, and an MCP server that exposes the same ledger to agents. Money is stored as
integer minor units plus an ISO 4217 currency code, never as a float.

## Features

- Groups for a home, a trip, a couple or anything else, each with a default currency, a default
  split, an invite link and a simplify-debts switch.
- Placeholders for people who have not signed in yet, and claiming so every expense and balance
  follows the person when they do.
- Friends, with a balance with each friend explained by the groups and entries behind it.
- Six split methods: equal, exact amounts, percent, shares, adjustment, and itemized.
- Multiple payers on one expense.
- Itemized receipts with tax, tip and fees in extras spread proportionally.
- Receipt images and PDFs attached to an expense.
- Comments on expenses, with comment counts and history.
- Recurring expenses (weekly, biweekly, monthly, yearly) created by a background loop.
- Multi-currency expenses with FX rates from Frankfurter, plus the fawazahmed0 currency-api for
  the currencies Frankfurter does not publish (TWD and friends): a converted total in your default
  currency, a converted figure next to every multi-currency friend, group and member balance, and a
  recorded, undoable "convert balances to currency" action.
- Simplified group debts, or pairwise debts when simplification is off.
- Settle up, one-click payment suggestions, and reminders.
- Activity feed with unread counts and per-expense history.
- Search and filters over expenses by group, person, category, kind, text and date.
- Insights: your share by category and month, top expenses, and per-group totals.
- Splitwise CSV import and export, including the trailing "Total balance" row quirk.
- Agent authorization through ChipIn's own OAuth 2.1 server: dynamic registration, client
  metadata documents, PKCE, rotating refresh tokens and a device flow, documented for agents in
  `auth.md`.
- MCP tools for people, groups, expenses, payments, balances and activity.

## Stack

| Layer | Technology |
| --- | --- |
| API | Go 1.26, Huma + Chi, sqlc, goose, mockery v3 |
| API data | PostgreSQL 17, Redis 7 |
| Web | React Router 7 + React 19, TanStack Query, Orval, Base UI + shadcn-style components, Tailwind CSS v4 |
| Mobile | Expo SDK 58 (React Native 0.88) + Expo Router, TanStack Query, Orval |
| Agents | Model Context Protocol over Streamable HTTP (`github.com/modelcontextprotocol/go-sdk`) |
| Local tools | Air, Biome, Vitest, Playwright, Bombadil, rapid, golangci-lint |
| Deployment | Docker Compose, Caddy, optional Cloudflare Tunnel |

## Repository layout

| Path | Contents |
| --- | --- |
| `api/cmd/api` | API entrypoint: config, observability, repositories, services, HTTP routes |
| `api/cmd/seed` | Local development seed |
| `api/cmd/openapi` | OpenAPI generation |
| `api/internal/domain` | Domain objects and pure math (`money`, `split`, `ledger`, `category`, `splitwisecsv`) |
| `api/internal/service` | Application behavior |
| `api/internal/repository` | PostgreSQL and Redis persistence, sqlc queries |
| `api/internal/gateway` | FX, rate limiting and receipt storage |
| `api/internal/transport/httpapi` | Huma/Chi handlers, the MCP mount and the OAuth routes |
| `api/internal/transport/mcp` | MCP tools, reference resolution and decimal amount conversion |
| `api/migrations` | goose migrations; `00001_init.sql` is the schema |
| `api/openapi` | Generated OpenAPI JSON and YAML used to generate the clients |
| `web/app` | React Router routes, features and UI components |
| `packages/core` | Shared plain-TypeScript domain rules (`@chipin/core`): money, amount expressions, rate hints, currencies, the expense editor, activity sentences, home figures, friend balances, person names, the default split, agent connection display rules and the generated API types, with no React or platform code |
| `mobile/src` | Expo Router screens, session and server-URL handling, generated API client |
| `deploy` | Self-hosting Compose project, Caddy and environment templates |
| `docs` | Product and UX specification |
| `e2e` | End-to-end harness: one script that starts the API, the web build, PostgreSQL, Redis and a fake FX server |

`packages/core` (`@chipin/core`) holds the domain rules both clients share — money formatting and parsing, amount expressions, rate hints, the currency list, the expense editor, activity sentences, home figures, friend balances, person names, the default split and agent connection display rules — as plain TypeScript with no React, DOM or React Native code and no build step; web and mobile import its TypeScript source directly. It also holds the one generated API schema model in `src/generated/model`, regenerated with `pnpm --filter @chipin/core api:generate` (the web and mobile `api:generate` scripts run that first, then regenerate only their own client, which imports its types from the core folder by a relative path), so core modules and both clients use the same API shapes. App code imports the types as `@chipin/core/generated/model`.

## Getting started

Prerequisites: Go 1.26, Node 22.18 or newer with pnpm 10.32.1, and Docker with Compose.
[mise](https://mise.jdx.dev) installs the three tools at the versions `mise.toml` pins:

```bash
mise install
```

`mise install` does not put the tools on your PATH. Activate mise in your shell with
`mise activate`, or prefix commands with `mise exec --`, as in `mise exec -- pnpm dev:phone`; see
the [mise docs](https://mise.jdx.dev/getting-started.html).

One command starts the whole stack with live reload:

```bash
pnpm dev:phone
```

It checks the tools and stops when one is missing or does not match: Go older than `api/go.mod`,
Node older than 22.18, pnpm not major 10. Then it installs the JavaScript dependencies, starts
PostgreSQL and Redis, creates its own database if it is missing (`chipin` in the main checkout,
`chipin_<worktree>` in a linked git worktree), and runs the migrations and the seed on it. Then it
starts the API on port 8080 and the web dev server on `0.0.0.0:5173`, and starts Metro on port 8081
with the phone's server address already filled in. Open <http://localhost:5173>, or scan the QR code
that Metro prints with a phone that runs Expo Go. `pnpm dev:phone --android` builds and installs
the development app on a connected Android device or emulator instead of opening Expo Go;
`pnpm dev:phone --ios` does the same on an iOS simulator and needs macOS. Ctrl-C stops it, and
`pnpm dev:phone:down` stops a run left in the background.
The local API starts Mailpit for email sign-in: sign-in codes arrive at <http://localhost:18025>.
[`mobile/README.md`](mobile/README.md#test-on-your-phone) has the phone steps, the development
builds and the second user.

The steps below start the same stack by hand, one piece at a time.

1. Install JavaScript dependencies:

   ```bash
   pnpm install
   ```

2. Start local PostgreSQL and Redis:

   ```bash
   (cd api && make up)
   ```

3. Create environment files if you want to override defaults:

   ```bash
   cp api/.env.example api/.env
   cp web/.env.example web/.env
   ```

   Google sign-in is optional: set both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in
   `api/.env`, or leave both empty. Without them, Google is omitted and
   `/v1/auth/google/*` answers 404. Without Google, Apple or email sign-in, the API refuses
   to start. For local work without provider credentials, use the local auth bypass described
   below; the bypass lifts the no-provider startup rule.

4. Run the migrations and seed the demo ledger:

   ```bash
   (cd api && make migrate-up)
   (cd api && make seed-reset)
   ```

5. Run the API and the web app in two terminals:

   ```bash
   LOCAL_AUTH_BYPASS=true pnpm dev:api
   LOCAL_AUTH_BYPASS=true pnpm dev:web
   ```

6. Open <http://localhost:5173>.

`make seed-reset` deletes the local dev user's groups, direct expenses and placeholders, then
seeds three groups, 55 expenses (including direct splits in USD, JPY, CAD, THB and TWD), two
payments, comments, a deleted expense and a monthly rent schedule. `make seed` is the same seed
without the reset and does nothing once the dev user has groups.

### Local auth bypass

`LOCAL_AUTH_BYPASS=true` skips Google sign-in for local development. The API creates a stand-in
user (`dev@chipin.local`, "Dev User") and authenticates requests that carry no credential as that
user; the web app asks the API instead of showing the sign-in page. Credentialed requests are left
alone. The flag is refused when `APP_ENV=production`.

See [`api/README.md`](api/README.md) for the full API behavior, environment variables, endpoint
groups, seeding and OpenAPI commands, and [`web/README.md`](web/README.md) for the web routes and
commands.

## Mobile app

The Expo app in [`mobile/`](mobile/README.md) works against any self-hosted ChipIn server. It asks
for the server once, validates it through `/auth/mobile/discovery`, and keeps the origin in the
device's secure storage. Sign-in is Google via PKCE or the local auth bypass; plain `http://`
origins are allowed for self-hosters and show an unencrypted-traffic warning.

```bash
pnpm dev:phone
```

That command starts the API, the web dev server and Metro together, and fills in the address on
the app's connect screen. [`mobile/README.md`](mobile/README.md#test-on-your-phone) covers the
phone, the Android emulator and the second signed-in person; the same file covers the EAS build
profiles and the Expo Go redirect setting. `pnpm lint:mobile` runs the app's typecheck and Biome.

## MCP

The API serves MCP at `/mcp` over Streamable HTTP, authenticated with an OAuth access token the
person approves in ChipIn. Clients that support OAuth discovery register themselves and open the
consent page; there are no API keys to copy. Register the server with an agent such as Claude
Code and approve it in the app:

```bash
claude mcp add --transport http chipin https://<host>/mcp
```

A client that cannot open a browser uses the device flow: `POST /oauth2/device_authorization`,
then the person enters the short code under Settings, Agents, Approve a device. Every client is
public and PKCE is required for the code flow; `https://<host>/auth.md` tells an agent what to do,
and a token without the `api.read` or `api.write` scope a call needs gets 403
`insufficient_scope` naming the scope.

Tools: `whoami`, `list_groups`, `get_group`, `create_group`, `add_group_member`,
`list_friends`, `add_friend`, `get_balances`, `explain_balance`, `get_group_balances`,
`list_expenses`, `get_expense`, `add_expense`, `update_expense`, `delete_expense`,
`restore_expense`, `record_payment`, `settle_up_suggestions`, `convert_balances`, `add_comment`,
`list_activity` and `list_categories`.

People, groups and categories accept an id, an exact case-insensitive name, an email, or `"me"`.
Amounts are decimal strings such as `"84.20"`. Write tools record their activity as coming from an
agent, and `add_expense` / `update_expense` accept `dry_run: true` to preview the computed shares
without saving. A request without a valid key gets a 401 that points at the auth.md protected
resource metadata, so an agent can register itself.

## Self-hosting

The Compose project in [`deploy/`](deploy/README.md) runs Postgres, Redis, the API, the web app and
Caddy, with an optional Cloudflare Tunnel profile. See [`deploy/README.md`](deploy/README.md) for the
Google OAuth client, environment files, backups, upgrades and the MCP endpoint. For a private
server, set `SIGNUP_MODE=invited` so only people you add, invite or allow by email get an account.

## Documentation

- [`CONTEXT.md`](CONTEXT.md) defines the product language: person, placeholder, friend, group,
  expense, payment, split method, net balance, debt, settle-up suggestion, activity and more.
- [`docs/SPEC.md`](docs/SPEC.md) is the contract between the API, the web app and the MCP server:
  access rules, split math, balances, categories, activity payloads, REST and MCP.
- [`docs/UX.md`](docs/UX.md) describes the screens and interaction model.
- [`api/README.md`](api/README.md) covers API development; [`web/README.md`](web/README.md) covers
  the web app; [`mobile/README.md`](mobile/README.md) covers the Expo app, server setup and EAS
  builds.
- [`e2e/README.md`](e2e/README.md) documents the end-to-end harness: `e2e/up.sh` starts the whole
  stack, and the web and mobile suites reach it at the ports and addresses it lists.

## License

[MIT](LICENSE)
