# ChipIn end-to-end harness

One command starts the whole ChipIn stack for the end-to-end suites: PostgreSQL, Redis, a fake FX
server, the Go API and the production build of the web app. The Playwright, Maestro and other
suites in this directory use it; this file is the contract they rely on.

```bash
e2e/up.sh      # build and start everything, wait until discovery answers, exit 0
e2e/reset.sh   # re-seed the data between tests or files
e2e/down.sh    # stop everything
```

`e2e/up.sh` is idempotent: when a stack from an earlier run is up, it stops that stack first. Both
scripts run in bash on Linux with Docker and on macos-15, which has no Docker and gets PostgreSQL
and Redis from Homebrew instead. `up.sh` also needs `openssl` (preinstalled on ubuntu-latest and
macOS runners) to generate the throwaway Apple key.

## What it starts

| Part | Linux | macOS |
| --- | --- | --- |
| PostgreSQL 17 | `docker run` container `chipin-e2e-postgres-<postgres port>`, data on tmpfs | `brew install postgresql@17`, cluster in `e2e/.run/pgdata` |
| Redis 7 | `docker run` container `chipin-e2e-redis-<redis port>`, data on tmpfs | `brew install redis`, process with data in `e2e/.run/redis-data` |
| Mailpit | `docker run` container `chipin-e2e-mailpit-<smtp port>` | `brew install mailpit`, data in `e2e/.run` |
| fake FX server | `e2e/fx-stub`, built with Go | same |
| API | `go build ./cmd/api`, run with `APP_ENV=test` and `LOCAL_AUTH_BYPASS=true` | same |
| invite-only API | a second process of the same build on `E2E_INVITED_API_PORT`, `SIGNUP_MODE=invited` | same |
| web app | `react-router build` + `node server.js`, bound to `0.0.0.0` | same |
| signed-out pair | a third API process and a second web process without `LOCAL_AUTH_BYPASS` | same |

`up.sh` builds the API, the seed command, the review command, the goose migrations binary and the
FX stub into `e2e/.run/bin` and writes `e2e/.run/go-bin.stamp`, a hash of the Go sources of the
API and the FX stub plus the toolchain. A later run of the same sources reuses those binaries
instead of building them again; CI caches the directory by that hash. The API runs its migrations with that goose binary and then
seeds with the `cmd/seed` binary and `-reset`. It then starts the API with a review account, so
the review account is seeded with `E2E_REVIEW_EMAIL` and the fixed six-digit `E2E_REVIEW_CODE`; email sign-in needs SMTP, which the harness routes to Mailpit. Suites read delivered codes from the Mailpit search API (`GET /api/v1/search?query=to:<address>`); the code is the first six digits of the newest message subject, `<code> is your ChipIn code`. The web app runs its production build with
`API_ORIGIN` pointing at the API, a fixed `SESSION_COOKIE_SECRET`, and `SESSION_COOKIE_SECURE=false`
so the session cookie works over plain http.

PIDs, logs and build output live in `e2e/.run/` (git-ignored):

```
e2e/.run/api.pid, api-invited.pid, web.pid, fx.pid, redis.pid
e2e/.run/bin/           built api, seed, review-account, goose and fx-stub binaries
e2e/.run/apple-private-key  throwaway P-256 key up.sh generates once
e2e/.run/logs/          api.log, api-invited.log, web.log, fx.log, build.log, migrate.log, seed.log,
                        web-build.log, ...
```

The web app's production build is stamped the same way in `web/build/.e2e-stamp`, over `web/**`,
the lockfile, the patches and the Node version, so `up.sh` builds it only when one of those changed.
The stamp lives inside the build it describes, so a run directory that shares `web/build` cannot
reuse a build it did not make.

`e2e/down.sh` stops the processes by PID and removes its two Docker containers on Linux, with their anonymous volumes. The container names end in their port, so two stacks with different ports can run on one machine. It does
not delete the logs or the build output. Nothing else in Docker is touched, and the script never
starts or stops anything on ports 8080, 5180 or 8081, nor the `chipin-app` Compose project.

## Ports and environment

Every value is an environment variable with a default that does not clash with the usual local
development stack. `e2e/lib.sh` holds the defaults and the helpers; source it from a suite that
wants the same names.

| Variable | Default | Meaning |
| --- | --- | --- |
| `E2E_API_PORT` | `18080` | API listen port (`127.0.0.1`) |
| `E2E_WEB_PORT` | `15173` | web app port, bound to `0.0.0.0` |
| `E2E_FX_PORT` | `18090` | fake FX server (`127.0.0.1`) |
| `E2E_POSTGRES_PORT` | `15442` | PostgreSQL port (`127.0.0.1`) |
| `E2E_REDIS_PORT` | `16399` | Redis port (`127.0.0.1`) |
| `E2E_RUN_DIR` | `e2e/.run` | PIDs, logs and build output |
| `E2E_DATABASE_URL` | `postgres://chipin:chipin@127.0.0.1:<postgres port>/chipin?sslmode=disable` | database the API and the seed use |
| `E2E_POSTGRES_CONTAINER` | `chipin-e2e-postgres-<postgres port>` | Docker container name on Linux |
| `E2E_REDIS_CONTAINER` | `chipin-e2e-redis-<redis port>` | Docker container name on Linux |
| `E2E_SESSION_SECRET` | `chipin-e2e-session-secret` | fixed web cookie secret |
| `E2E_AUTH_SECRET` | `chipin-e2e-auth-secret` | fixed API `E2E_AUTH_SECRET` for the test sign-in path |
| `E2E_INVITED_API_PORT` | `18081` | invite-only API listen port (`127.0.0.1`) |
| `E2E_SIGNED_OUT_API_PORT` | `18082` | signed-out API listen port (`127.0.0.1`) |
| `E2E_SIGNED_OUT_WEB_PORT` | `15174` | signed-out web app port, bound to `0.0.0.0` |
| `E2E_INVITED_EMAIL` | `invited@example.com` | the one email `SIGNUP_ALLOWED_EMAILS` lets through on that API |
| `E2E_REVIEW_EMAIL` | `review@example.com` | the App Review account's address (`REVIEW_ACCOUNT_EMAIL`) |
| `E2E_REVIEW_CODE` | `424242` | fixed six-digit App Review code |
| `E2E_MAILPIT_SMTP_PORT` | `11025` | Mailpit SMTP port |
| `E2E_MAILPIT_HTTP_PORT` | `18025` | Mailpit HTTP API port |
| `E2E_MAILPIT_URL` | `http://127.0.0.1:18025` | Mailpit HTTP API base |
| `E2E_APPLE_PRIVATE_KEY` | a throwaway P-256 key `up.sh` generates into `e2e/.run/apple-private-key` | the Apple .p8 key, so the server lists Apple |

`e2e/lib.sh` also exports the URLs a suite needs: `E2E_WEB_URL`, `E2E_API_URL`,
`E2E_INVITED_API_URL`, `E2E_SIGNED_OUT_WEB_URL`, `E2E_SIGNED_OUT_API_URL`, `E2E_FX_URL`, `E2E_ANDROID_WEB_URL` and `E2E_MAILPIT_URL`.

The API runs with `APP_ENV=test` and `LOCAL_AUTH_BYPASS=true`, so a request without
credentials is `dev@chipin.local` ("Dev User", default currency USD) and the web app signs that
person in without Google. The flag is refused when `APP_ENV=production`, so it cannot leak into a
deployed API. `APP_ENV=test` turns on the test-only sign-in below; nothing else reads it.

## Test sign-in and the invite-only API

`POST /test/auth/session` with the `X-Test-Auth-Secret: $E2E_AUTH_SECRET` header and
`{"email","name"}` creates or reuses an account for that email and returns
`{user_id, email, name, session_token}`. It exists only when `APP_ENV=test` and
`E2E_AUTH_SECRET` is set, and a test suite uses it for multi-user flows: a second member's activity,
another person joining an invite, or someone leaving a group. An optional
`"needs_onboarding": true` leaves the person unfinished, but only when this call creates them: a
person who already exists keeps the state they have, so a suite that needs a first run asks for an
address no earlier run made.

The invite-only API is a second process of the same build on `E2E_INVITED_API_PORT`. It shares
the database and Redis, runs with `SIGNUP_MODE=invited`, and sets
`SIGNUP_ALLOWED_EMAILS=$E2E_INVITED_EMAIL`, so a suite can check both "this server is invite-only"
and the allow-list without a second PostgreSQL. Add `E2E_INVITED_API_URL` to a suite that needs it;
it answers the same routes as the main API, including the test sign-in.

`LOCAL_AUTH_BYPASS` signs every browser in, so a spec that starts signed out, such as email
sign-in or the App Review sign-in, uses the signed-out pair instead: an API on
`E2E_SIGNED_OUT_API_PORT` and a web app on `E2E_SIGNED_OUT_WEB_PORT`, both without the flag. They
share the database, Redis and Mailpit with the main stack. Point such a spec at
`E2E_SIGNED_OUT_WEB_URL` with `test.use({ baseURL })`.

A second stack beside this one must move every `*_PORT` variable, the two signed-out ports
included.

## How each suite uses it

| Suite | Origin to use |
| --- | --- |
| web Playwright, Chromium and WebKit | `http://127.0.0.1:15173` |
| web Playwright, specs that start signed out | `http://127.0.0.1:15174` (`E2E_SIGNED_OUT_WEB_URL`) |
| Maestro on an Android emulator | `http://10.0.2.2:15173` |
| Maestro on an iOS simulator | `http://127.0.0.1:15173` |

The web suite lives in [`web/e2e`](../web/e2e/README.md); its README lists every flow it covers,
the browser projects it runs and the flows it leaves out on purpose.

`10.0.2.2` is the Android emulator's name for the host loopback; enter it on the app's connect
screen. Both clients validate the server with `GET <origin>/auth/mobile/discovery`, which answers:

```json
{"authProviders":["google","apple","review"],"service":"chipin","signIn":"local-bypass","signup":"open"}
```

The mobile app then takes its session from an anonymous `/v1/me` and stores it. Suites that need
the API through the web BFF use the same origin: `/v1/me`, `/v1/balances`, `/v1/groups` and the
rest are proxied to the API.

A suite waits for readiness by requesting `/auth/mobile/discovery` on the web origin;
`e2e/up.sh` only exits once that responds with `signIn` `local-bypass`. Call `e2e/reset.sh`
before a test or a file that changes data: it deletes the dev user's groups, direct expenses and
placeholders, then seeds them again, and it clears the review sign-in's attempt window in Redis so
a test that spends the ten failures does not decide what the next one sees. Resetting does not
restart the API or the web app, so a browser needs a reload to drop cached queries.

Arguments go to the seed command. `e2e/reset.sh -needs-onboarding` leaves the dev user
unfinished instead of complete, so the next app sign-in shows the mobile first-run flow; a later
plain `e2e/reset.sh` puts them back, and the order of files does not matter.

## Seeded data

The seed is deterministic: fixed names, amounts and split methods. Dates are relative to today
(UTC), so the data stays recent, and the FX quote date is the fixed `2026-01-15`. Every run
creates the same ledger apart from row identifiers and timestamps. `e2e/reset.sh` reproduces it
exactly.

Signed-in person: **Dev User** (`dev@chipin.local`, default currency USD). Everyone else is a
placeholder who has not signed in: Sam Rivera, Alex Chen, Priya Nair, Jordan Blake and Grandma.

| Group | Kind | Currency | Simplify debts | Members |
| --- | --- | --- | --- | --- |
| Lisbon trip | trip | EUR | on (the create default) | Dev, Sam, Alex, Priya, Jordan |
| Maple Street | home | USD | off, weights 60/40 | Dev, Alex |
| Sunday suppers | other | USD | on (the create default) | Dev, Sam, Priya, Jordan, Grandma |

The 55 expenses cover every split method, multiple payers, itemized receipts, comments, a deleted
expense and a monthly `Rent` schedule (USD 2,400.00 on the first of the month), plus two payments
(Priya to Dev EUR 45.00, Dev to Alex USD 120.00). Five direct friend expenses give the balances
their currencies:

| Direct expense | Currency | Total | With |
| --- | --- | --- | --- |
| Concert tickets | USD | 120.00 | Jordan Blake |
| Ramen in Tokyo | JPY | 4,800 | Priya Nair |
| Cottage deposit | CAD | 400.00 | Alex Chen |
| Bangkok night market | THB | 1,200.00 | Sam Rivera |
| Taipei night market | TWD | 960.00 | Priya Nair |

A second person, **App Review** (`review@example.com`, no default currency change), is signed in
through the email form with the fixed review code and owns data of its own: a home group, a supper club and a trip,
expenses covering every split method (one of them a monthly schedule), a payment, direct expenses,
and conversions both inside a group and direct with a friend. Everyone else in that data is a
placeholder with no email, so the review person shares nothing with the dev user. `e2e/reset.sh`
leaves it alone; `review-account reset` empties it.

`GET /v1/balances` therefore answers these totals, in minor units:

| Currency | owed_to_me_minor | i_owe_minor | net_minor |
| --- | --- | --- | --- |
| CAD | 20000 | 0 | 20000 |
| EUR | 12773 | 0 | 12773 |
| JPY | 2400 | 0 | 2400 |
| THB | 60000 | 0 | 60000 |
| TWD | 48000 | 0 | 48000 |
| USD | 6000 | 116652 | -110652 |

Friend balances: Alex Chen CAD 20000 + EUR 12773 + USD -78031, Sam Rivera THB 60000 + USD -38621,
Priya Nair JPY 2400 + TWD 48000, Jordan Blake USD 6000, and Grandma nothing (a group placeholder
with no expenses). Group balances: Lisbon trip EUR 12773, Maple Street USD -78031, Sunday suppers
USD -38621.

### Fake FX server

`e2e/fx-stub` is a small Go program in its own module with no dependencies. It serves fixed rates
dated `2026-01-15` and no network is needed:

| 1 USD | EUR | CAD | THB | TWD | JPY |
| --- | --- | --- | --- | --- | --- |
| | 0.8 | 1.25 | 40 | 32 | 160 |

Every pair of these divides into a decimal that terminates, so a converted total is exact and
predictable: at the default currency USD, `converted.rates_date` is `2026-01-15`, Alex Chen's
balance converts to USD -46065 and Sam Rivera's to USD -37121, and the Lisbon trip group balance
EUR 12773 converts to USD 15966.

It answers both provider shapes the API reads:

- `GET /v1/latest?base=USD` — the Frankfurter shape, uppercase codes, no TWD. `base=TWD` answers
  404 `{"message":"not found"}`, which is what Frankfurter does because it does not publish TWD.
- `GET /v1/currencies/twd.min.json` — the fawazahmed0 currency-api shape with lowercase codes,
  TWD present.

`e2e/up.sh` sets `FX_BASE_URL` to the stub and `FX_FALLBACK_BASE_URL` to `$E2E_FX_URL/v1/currencies`:
the gateway appends `/<base>.min.json` to each fallback prefix, so the prefix must include the
provider's path. With both set, TWD converts like every other currency: Priya Nair's JPY and TWD
row converts to USD 3000, and the balances totals to USD 42466 owed, 116652 owed by me and -74186
net. Drop the fallback and TWD stays raw while `converted` is null on the total and on that row.

## Continuous integration

`.github/workflows/e2e.yml` runs on every pull request and after a merge to `main`, and on
any branch by hand with `workflow_dispatch`. It has six jobs:

- `Harness (ubuntu-latest)` and `Harness (macos-15)` install Go from `api/go.mod`, pnpm and Node 22,
  run `e2e/up.sh`, curl discovery, `/v1/me`, `/v1/balances` and the FX rates through the web port,
  and always run `e2e/down.sh`.
- `Web (Playwright 1/4)` to `4/4` split the web suite into four runner jobs, each taking the specs
  `web/e2e/shard.sh` assigns it (see [`../web/e2e/README.md`](../web/e2e/README.md)) and its own
  stack, and upload the traces, the report and the harness logs when their shard fails.

Every one of those jobs restores `e2e/.run/bin`, keyed on `api/**` and `e2e/fx-stub/**`, and
`web/build` with its stamp, keyed on `web/**`, the lockfile and `patches/**`, so a job that finds
them builds nothing.

## Writing a suite

- Start the stack with `e2e/up.sh` (the workflow does it once per job).
- Point the client at the origin for its platform from the table above.
- Reset with `e2e/reset.sh` between tests or files that change data.
- Keep the default ports; they are free on GitHub runners and do not clash with local development.
- Read logs under `e2e/.run/logs/` when a step fails; `e2e/down.sh` leaves them in place.
