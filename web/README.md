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

The web app reports to PostHog only when the API it proxies announces a project in
`GET /v1/server` (`analytics`); a self-hosted server that announces nothing loads nothing.
`app/lib/analytics-browser.ts` starts `posthog-js` in the browser with exception autocapture on,
and everything else off: autocapture, pageviews, session recording, dead clicks, web vitals,
heatmaps, surveys, product tours and chat integrations. It also turns external dependency
loading off, so the SDK never fetches the scripts those features would need (`recorder.js`,
`surveys.js`, `dead-clicks-autocapture.js` and the rest) from PostHog. All text is masked, page
addresses and search terms are removed before sending, and person profiles are kept only for
identified people; `app/components/analytics.tsx` starts it from the root loader's answer,
identifies the signed-in person by their internal id in `/app` and resets before sign-out.
`app/entry.server.tsx` is the custom server entry that also reports a real SSR fault — a thrown
error, not a route error the app answered with a 4xx — through `app/lib/analytics.server.ts`
(`posthog-node`). Nothing sent carries a name, an email address, an amount or a note;
`docs/SPEC.md` lists the events and their properties.

## Commands

```bash
pnpm --filter web dev          # dev server
pnpm --filter web start        # serve the production build
pnpm --filter web typecheck    # route typegen plus tsc
pnpm --filter web lint         # typecheck plus Biome
pnpm --filter web format       # Biome check with fixes
pnpm --filter web test         # Vitest
pnpm --filter web build        # production build
pnpm --filter web api:generate # regenerate the OpenAPI client
```

From the repository root, `pnpm dev:web` runs the dev server and `pnpm build:web` builds it.
`api:generate` reads `../api/openapi/openapi.json`, first regenerates
`packages/core/src/generated/model` (the only model folder), and then writes only
`app/generated/api/client.ts`; app code imports the types from
`@chipin/core/generated/model`.
