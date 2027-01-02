---
name: chipin-dev-stack
description: Start or stop a local ChipIn stack. Use when a task needs a running ChipIn API, web app or Expo app; to test the app on a phone or as a second signed-in person; to make test data through the REST API; to reset test data, including a worktree's own database; or when a local stack will not start. Covers pnpm dev:phone and e2e/up.sh.
---

# ChipIn dev stack

Two stacks exist. Choose one before you start anything.

| Stack | Command | Use it for |
| --- | --- | --- |
| dev | `pnpm dev:phone` | Daily work. Live reload on the API and the web app, Metro for a phone, a database per worktree. API 8080, web 5173, Metro 8081. |
| e2e | `e2e/up.sh` | A fully isolated run: own containers and a fresh tmpfs database reseeded each run. Production web build. API 18080, web 15173. No hot reload. |

See [`README.md`](../../../README.md) and the [phone setup guide](../../../mobile/README.md#test-on-your-phone)
for development. See [`e2e/lib.sh`](../../../e2e/lib.sh) for harness ports and variables and
[`e2e/README.md`](../../../e2e/README.md) for usage.
`scripts/dev-phone.sh` is the source of truth for the dev stack: read it rather than trusting a
summary.
Email sign-in codes from the dev stack arrive in Mailpit at <http://localhost:18125>.

## Start it detached

A stack must outlive one tool call:

```bash
setsid nohup pnpm dev:phone > /tmp/dev-phone.log 2>&1 < /dev/null &   # Linux
nohup pnpm dev:phone > /tmp/dev-phone.log 2>&1 &                     # macOS
```

An Orca terminal works too. A harness background task is stopped after its time limit, and that
stop takes Metro with it. Leave `CI` unset: `CI=1` turns off Metro reloads.

`pnpm dev:phone` stops an earlier run first, so a second start is safe. It refuses a port that
something else holds, and names `pnpm dev:phone:down` and the variable that moves it:
`DEV_API_PORT`, `DEV_WEB_PORT`, `DEV_METRO_PORT`. Two runs at once still collide on ports, so move
them for the second run.

Each checkout gets its own database in the one `chipin-api-postgres` container on port 54329. The
main checkout uses `chipin`; a linked git worktree, an Orca worktree included, uses
`chipin_<worktree directory>` lowercased with every other character as `_`, created and seeded on
the first run. So two worktrees keep their data apart with nothing to set. `DEV_DATABASE` overrides
the name, and `DEV_DATABASE=chipin` reads the main checkout's data from a worktree. Worktree names
that differ only in punctuation, or past 63 bytes, map to the same database, so set `DEV_DATABASE`
to keep them apart. Redis is shared. `e2e/up.sh` is still the fully isolated stack, with its own
containers.

The script needs `docker`, `go`, `pnpm`, `node` and `curl`, and it checks the versions: Go at
least the one in `api/go.mod`, Node 22.18 or newer, and the pnpm major version `package.json`
pins. It stops with the fix when one is missing or does not match. `mise install` installs the
versions in `mise.toml`, but not on your PATH: activate mise with `mise activate` or prefix
commands with `mise exec --`, as in `mise exec -- pnpm dev:phone` (see the
[mise docs](https://mise.jdx.dev/getting-started.html)).

## Wait until it is ready

```bash
grep -m1 "Logs for your project" /tmp/dev-phone.log   # Metro is up
curl -s http://127.0.0.1:5173/v1/server               # {"service":"chipin",...}
curl -s http://127.0.0.1:8081/status                  # packager-status:running
```

The `[dev-phone] ready` block in the log names the server for the app (`http://<host>:5173`), the
second user, the database (`Database <name>`) and the log directory, and it warns that the local
auth bypass is open to this network. Without a TTY Metro prints no QR code, so give a human the
`exp://<host>:8081` address from that block.

## Users and sign-in

- **Dev User** (`dev@chipin.local`). Every request with no credential acts as this person, and
  <http://localhost:5173> is already signed in as them. The stack serves that bypass on the LAN
  (web on `0.0.0.0:5173`), so anyone on the same network or tailnet can act as Dev User: use a
  trusted network.
- **App Review** (`friend@chipin.local`). Sign in with **Continue with email** and the fixed code
  shown by `DEV_FRIEND_CODE` (default `424242`); Mailpit runs at <http://localhost:18125>.
  To switch users on the phone, sign out in Settings, then use **Continue with email**.

Both are fixtures. `DEV_FRIEND_EMAIL` and `DEV_FRIEND_CODE` override
them.

## Make test data

Use the REST API, with the routes in [`docs/SPEC.md`](../../../docs/SPEC.md). No credential is Dev
User:

```bash
curl -s -X POST http://127.0.0.1:8080/v1/friends \
  -H 'Content-Type: application/json' \
  -d '{"name":"Test Person"}'
```

The second user is one header away (this sample needs `jq`):

```bash
curl -s -X POST http://127.0.0.1:8080/v1/auth/email/start \
  -H 'Content-Type: application/json' \
  -d '{"email":"friend@chipin.local"}'
token=$(curl -s -X POST http://127.0.0.1:8080/v1/auth/email/verify \
  -H 'Content-Type: application/json' \
  -d '{"email":"friend@chipin.local","code":"424242"}' | jq -r .session_token)

curl -s http://127.0.0.1:8080/v1/me -H "Authorization: Bearer $token"
```

`POST /v1/expenses` needs a group id or a friend's person id, payers and a split. Read the seeded
ledger first with `GET /v1/groups` and `GET /v1/friends` to copy ids.

## Reset and stop

- `make seed-reset` in `api/` deletes Dev User's groups, direct expenses and placeholders, then
  seeds them again. It destroys local test data: ask the human before you run it. `make seed` seeds
  an empty ledger only. For a worktree database, name it with `DATABASE_URL`, the variable
  `cmd/seed` reads for the database:
  `DATABASE_URL='postgres://chipin:chipin@localhost:54329/<db>?sslmode=disable' make -C api seed-reset`.
- `e2e/reset.sh` reseeds the e2e stack.
- `pnpm dev:phone:down` stops the API, the web dev server and Metro of a detached run. Ctrl-C
  stops a foreground one. PostgreSQL and Redis keep running; `cd api && make down` stops them.
- Logs: `.dev-phone/logs/` for the dev stack, `e2e/.run/logs/` for the e2e stack.

## Gotchas

- After a branch switch, stale `node_modules` breaks the Metro bundle with "Unable to resolve
  module". `pnpm dev:phone` reinstalls. Before `e2e/up.sh` run `pnpm install` yourself: that
  script does not.
- A phone on another network needs one address on both sides.
  `DEV_HOST=$(tailscale ip -4) pnpm dev:phone` puts the tailnet address in the bundle and on the
  connect screen. For the e2e stack, start Metro with
  `REACT_NATIVE_PACKAGER_HOSTNAME=<host> pnpm --filter mobile exec expo start --lan --go --port 8082`
  (8081 belongs to `pnpm dev:phone`) and enter `http://<host>:15173` on the connect screen.
- The Android emulator reaches the host as `10.0.2.2`. For the e2e stack,
  `mobile/e2e/expo-go/open.sh <route>` starts Metro, connects, signs in and opens the screen. For
  the dev stack, press `a` in Metro and enter `http://10.0.2.2:5173`.
- `pnpm dev:phone` opens the app in Expo Go, and that is the path for agents. `--android` and
  `--ios` run `expo run:android` or `expo run:ios` instead, a Gradle or Xcode build of the
  development app that needs the SDK and RAM for Gradle: leave those two to a human with a big
  machine. `--ios` targets an iOS simulator and needs macOS.
- A version check failure names the fix. Run `mise install` to get the Go, Node and pnpm versions
  in `mise.toml`.
- `LOCAL_AUTH_BYPASS=true` is what makes a request with no credential Dev User. Both stacks set
  it, and the API refuses the flag when `APP_ENV=production`.
- A feature ships on web and mobile ([`AGENTS.md`](../../../AGENTS.md)), so check both clients
  against the one stack before you call it done.
