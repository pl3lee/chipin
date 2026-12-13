# ChipIn web

Server-rendered React Router 7 app for ChipIn. It talks to the Go API through a
small BFF proxy and, once the API publishes its OpenAPI document, through
generated TanStack Query hooks.

## Stack

- React Router 7 + React 19 (SSR)
- TanStack Query
- Orval (generated API client)
- Base UI + shadcn-style components
- Tailwind CSS v4
- Biome and Vitest

## Getting started

From the repository root:

```bash
pnpm install
cp web/.env.example web/.env
pnpm --filter web dev
```

The dev server proxies `/v1`, `/mcp`, the OAuth routes and the OpenAPI document
to `API_ORIGIN` (default `http://localhost:8080`).

Set `LOCAL_AUTH_BYPASS=true` in both `api/.env` and `web/.env` to sign in as
the local development person without Google credentials.

Set `MOBILE_EXPO_GO_REDIRECTS=true` in `web/.env` to let `/auth/mobile/start`
accept Expo Go's `exp:`/`exps:` redirect URIs against a server that signs in with
Google. It is development only: on a deployed instance any `exp://` host would
receive the handoff code.

## Routes

`app/routes.ts` defines these routes:

| Route | Screen or proxy |
| --- | --- |
| `/` | `routes/home.tsx` — landing page |
| `/app` | `routes/app-layout.tsx` — signed-in shell |
| `/app` (index) | `routes/app.index.tsx` — home: net position and people with balances |
| `/app/activity` | `routes/app.activity.tsx` — activity feed |
| `/app/expenses` | `routes/app.expenses.tsx` — search with a filters popover |
| `/app/friends` | `routes/app.friends.tsx` — friends and balances |
| `/app/friends/:personId` | `routes/app.friend.tsx` — balance explanation and settle up |
| `/app/groups` | `routes/app.groups.tsx` — groups |
| `/app/groups/new` | `routes/app.groups.new.tsx` — create a group |
| `/app/groups/:groupId` | `routes/app.group.tsx` + `app.group.index.tsx` — group position and expenses |
| `/app/groups/:groupId/balances` | `routes/app.group.balances.tsx` — everyone's balances, debts and totals |
| `/app/groups/:groupId/settings` | `routes/app.group.settings.tsx` — group settings and members |
| `/app/settings` | `routes/app.settings.tsx` — profile, currency, connected agents |
| `/join/:token` | `routes/join.$token.tsx` — invite preview, join or claim a placeholder |
| `/auth/google/start` | `routes/auth.google.start.ts` — starts Google sign-in |
| `/auth/callback` | `routes/auth.callback.ts` — stores the session |
| `/auth/logout` | `routes/auth.logout.ts` — clears the session |
| `/auth/mobile/discovery` | `routes/auth.mobile.discovery.ts` — tells the mobile app whether the server signs in with Google, whether it also offers Sign in with Apple, and whether it is invite-only |
| `/auth/mobile/start` | `routes/auth.mobile.start.ts` — starts Google or Apple sign-in for the mobile app (PKCE); `provider` absent means Google, `apple` forwards to Apple's start |
| `/auth/mobile/token` | `routes/auth.mobile.token.ts` — redeems the mobile app's one-time handoff code |
| `/authorize` | `routes/authorize.tsx` — agent consent card for `GET /oauth2/authorize` |
| `/device` | `routes/device.tsx` — approve a device code |
| `/auth.md` | `routes/auth-md.proxy.ts` — proxies the API's agent skill document |
| `/.well-known/*` | `routes/well-known.proxy.ts` — proxies OAuth discovery |
| `/oauth2/*` | `routes/oauth2.proxy.ts` — proxies every OAuth endpoint, including the `/oauth2/authorize` redirect and the form-encoded token requests |
| `/v1/*` | `routes/api.proxy.ts` — proxies the REST API |
| `/docs` | `routes/docs.proxy.ts` — proxies the API docs page |
| `/openapi` | `routes/openapi.proxy.ts` — proxies the OpenAPI viewer |
| `/openapi.json` | `routes/openapi-json.proxy.ts` — proxies the OpenAPI JSON |
| `/openapi.yaml` | `routes/openapi-yaml.proxy.ts` — proxies the OpenAPI YAML |
| `/schemas/*` | `routes/schemas.proxy.ts` — proxies the JSON schemas |
| `/mcp`, `/mcp/*` | `routes/mcp.proxy.ts` / `mcp-splat.proxy.ts` — proxies the MCP endpoint |

## Item claims

An itemized group expense may hold lines nobody has claimed; its payers carry them until someone
does. `app/features/expenses/item-claims.ts` is the one reading of that: whether an expense is a
claim checklist, which lines are open, the "2 of 3 lines unclaimed · they count toward Sam Rivera
until claimed" sentence, and my share. The expense row turns the count into its "3 to claim" pill.
`app/features/expense-detail/claim-lines.tsx` renders the checklist in the detail sheet: a
checkbox per line that claims or unclaims it for me through
`POST /v1/expenses/{id}/items/{item_id}/claims`, a `⋯` "Claim for…" menu that does the same for
another member, the open-line sentence, and "Your share so far" from the expense's `shares`.
`use-item-claim.ts` writes the new people optimistically, rolls back with a toast on failure, then
replaces the sheet's expense with the response and invalidates the lists and balances. A direct
expense keeps the plain line list. The editor sends every line's `id` and `person_ids` back, so
saving never drops a claim, and refuses an unclaimed line in a direct or repeating expense with the
API's sentence.

## The signed-in person

`app/lib/current-person.ts` is the one model of the person using the app: the generated
`MeResponseBody`, re-exported as `CurrentPerson`. The shell reads them on the server through
`app/lib/current-person.server.ts` (`readCurrentPerson`, which forwards the session cookie and
turns a 401 into "signed out") and projects them into its camelCase `ShellMe` view with
`toShellMe`. There is one path to write the person's name or default currency: `PATCH /v1/me`,
sent by the browser through `useUpdateCurrentPerson` in `app/lib/current-person.ts` and by a
server action through `writeCurrentPerson` in `app/lib/current-person.server.ts`. The browser one
cancels any `me` GET already in flight, stores the saved person under the React Query `me` query
the expense editor takes its default currency from, then revalidates the router loaders that feed
the shell and Settings.

## Analytics and crash reports

Telemetry is announced by the connected API in `GET /v1/server` (`telemetry`,
validated with `parseTelemetry` from `@chipin/core/telemetry`); there is no
embedded project key and no fallback destination. Updated clients use that
object exclusively and fail closed when discovery fails or is absent. The
legacy `analytics` destination is retained only so `/auth/mobile/discovery`
can forward it verbatim to older mobile clients, alongside the validated
`telemetry` object.

`app/lib/analytics-browser.ts` starts `posthog-js/full/no-external` in the
browser only for a PostHog provider with events, errors or replay on, with the
recorder bundled locally and no external scripts loaded. Autocapture,
pageviews, dead clicks, performance, console recording, surveys, tours and
chat are off; recording starts disabled and only the masked replay gate in
`app/components/analytics.tsx` can start it. Events and errors are gated
independently. Product events and operational diagnostics go through the
same-origin, session-authenticated `POST /v1/telemetry` relay (never through
`customFetch`, so it cannot recurse); `app/lib/orval-fetch.ts` reports failed,
slow and network-failing calls from `diagnosticEvents`, preserving
`X-Request-ID` and dropping reports when the server changed mid-flight.
Transport failures are swallowed.

Exceptions are sanitized before they leave: a fixed allowlist of stable error
classes, stack frames reduced to a safe bundle filename with line and column,
and a deep property scrub that removes URLs, pathnames, referrers and
credentials, including nested SDK fields. The scrub restores only the trusted
configured project token and sets `application: "chipin"` on every PostHog
exception. Compressed `$snapshot_data` is passed through untouched; non-string
snapshot data drops the event. SSR faults in `app/entry.server.tsx` go through
`app/lib/analytics.server.ts`: sanitized PostHog exceptions with
`application: "chipin"` for PostHog, or an authenticated `web_server` relay
report for OTLP. Nothing sent carries a name, an email address, an amount or
a note; `docs/TELEMETRY.md` is the contract.

### Masked session replays

Settings shows the **Share masked session replays** switch only when the
server advertises a non-zero PostHog `replay_rate`. Turning it on explains the
destination host, the sampling rate and how to revoke, and stores consent
scoped to the web origin, destination host, project token and person on this
device. Recording additionally requires a signed-in person, a once-per-session
sample inside the rate, and a demonstrably safe surface: `/app` or the basic
(profile) `/app/settings` tab only, with no query or hash beyond that tab, no
open dialog and no modal. Text, inputs and media are masked or blocked, network
payloads, console capture and canvas are off, and the expense editor, settle-up
dialog and expense detail sheet carry `ph-no-capture`. Turning the switch off,
signing out or switching server stops recording at once.
