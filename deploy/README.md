# Self-hosting ChipIn

One Compose project runs everything ChipIn needs: Postgres, Redis, the Go API,
the web app, and Caddy in front. An optional Cloudflare Tunnel container
publishes it to the internet without opening a port.

Only Caddy publishes a host port. The API, the web app, Postgres and Redis are
reachable only on the Compose network.

## Prerequisites

- Docker Engine 24+ with the Compose plugin (`docker compose version`), or
  Docker Desktop.
- About 2 GB of disk for images and build cache.
- A Google OAuth client (see below).
- A domain name and a Cloudflare account if you want HTTPS through a tunnel.
  Caddy serves plain HTTP on `proxy:80`; TLS is terminated in front of it.

## 1. Google OAuth client

In the Google Cloud console: **APIs & Services → Credentials → Create
credentials → OAuth client ID → Web application**.

- Authorized redirect URI: `https://<host>/api/auth/google/callback`
  exactly — for example `https://chipin.example.com/api/auth/google/callback`.
  Caddy rewrites that path to the API handler at `/v1/auth/google/callback`;
  the OAuth client only needs the one URI.
- Copy the client ID and client secret into `deploy/.env.api`
  (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).
- Set `GOOGLE_REDIRECT_URL`, `GOOGLE_AUTH_SUCCESS_REDIRECT` and
  `GOOGLE_AUTH_FAILURE_REDIRECT` to the same host.

Google is the default sign-in. People added before they sign in are placeholders and claim
their account later. Sign in with Apple (below) is optional and needs its own Apple setup.

### Email sign-in

Email sign-in works with any SMTP provider or operator-managed relay. Set `SMTP_HOST`, sender
`EMAIL_FROM`, and the matching port and TLS mode in `.env.api`; optional SMTP credentials must
be supplied as a pair. Configure SPF, DKIM and DMARC for the sender domain using the records
published by your mail provider. To check delivery and alignment, sign in with an email address
and inspect the received message headers for SPF, DKIM and DMARC results.

### Sign in with Apple (optional)

The iOS app offers Sign in with Apple (App Store review rule 4.8), and the web app shows the
same button. It stays off until every value below is set, so leave all of them empty to keep
Google as the only way in. Each server needs its own Services ID, key and return URL.

1. In the Apple Developer portal, open the App ID `app.chipin.mobile` and enable
   **Sign In with Apple**. The app's entitlement comes from `mobile/app.config.ts`.
2. Create a **Services ID** under Identifiers → Services IDs, for example
   `app.chipin.web.example`, enable **Sign In with Apple** for it, and configure:
   - Domains and Subdomains: `chipin.example.com`
   - Return URLs: `https://chipin.example.com/api/auth/apple/callback` exactly. Caddy
     rewrites that path to the API handler at `/v1/auth/apple/callback`.
3. Create a **key** under Keys → + with **Sign In with Apple** enabled and download the
   `.p8` file once. Note the key ID, and the team ID from your account.
4. Fill in `deploy/.env.api`:

   | Variable | Value |
   | --- | --- |
   | `APPLE_TEAM_ID` | Your Apple Developer team ID |
   | `APPLE_KEY_ID` | The key ID of the `.p8` file |
   | `APPLE_PRIVATE_KEY` | The `.p8` file on one line, newlines written as `\n` (see below) |
   | `APPLE_SERVICES_ID` | The Services ID from step 2 |
   | `APPLE_REDIRECT_URL` | `https://chipin.example.com/api/auth/apple/callback` |
   | `APPLE_BUNDLE_ID` | `app.chipin.mobile` (the default) |

   Compose reads `.env.api` line by line and cannot carry a multi-line value, so the
   key goes on one line with `\n` escapes; the API turns them back into newlines
   at startup. `awk` writes the value out of the file Apple gave you:

   ```sh
   awk 'NR > 1 { printf "\\n" } { printf "%s", $0 }' AuthKey_KEYID.p8
   ```

   Paste the result after `APPLE_PRIVATE_KEY=`. A key exported with real newlines,
   as a shell variable or a secret manager does, works too.

Apple posts the authorization response to the return URL, so it must be a reachable
`https://` URL. The app's sign-in goes straight to the API and needs no return URL.
getchipin.app runs with the Services ID `app.chipin.web` and the return URL
`https://getchipin.app/api/auth/apple/callback`; its template is
[`production/.env.api.example`](production/.env.api.example).

`SIGNUP_MODE=invited` makes the server invite-only: a sign-in only creates an
account for someone who was already added by that email, someone who followed a
group invite link, or an email (or `@domain`) in `SIGNUP_ALLOWED_EMAILS`.
Existing accounts always sign in. Use it for a private server; the default
`open` keeps today's behaviour, where any Google account can sign up.

## 2. The three environment files

```sh
cd deploy
cp .env.example .env
cp .env.api.example .env.api
cp .env.web.example .env.web
```

`.env` (read by Compose):

| Variable | Meaning |
| --- | --- |
| `POSTGRES_PASSWORD` | Password for the `chipin` Postgres user. Must match the password in `DATABASE_URL`, and must be URL-safe (no `@ : / ? #`) because it is embedded in that URL. |
| `HTTP_PORT` | Host port Caddy publishes. Default `8090`. |
| `CLOUDFLARE_TUNNEL_TOKEN` | Only for the `public` profile. Leave empty to serve on the host only. |

`.env.api` (read by the API and by the one-shot `migrate` service):

| Variable | Value for `https://chipin.example.com` |
| --- | --- |
| `APP_ENV` | `production` |
| `APP_ADDR` | `:8080` |
| `PUBLIC_APP_ORIGIN` | `https://chipin.example.com` |
| `DATABASE_URL` | `postgres://chipin:<POSTGRES_PASSWORD>@db:5432/chipin?sslmode=disable` |
| `REDIS_ADDR` | `redis:6379` |
| `REDIS_PASSWORD` | empty (Redis is only on the Compose network) |
| `SESSION_TTL` | `168h` |
| `OAUTH_ACCESS_TOKEN_TTL` | `1h` |
| `OAUTH_REFRESH_TOKEN_TTL` | `2160h` (90 days) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | from the OAuth client |
| `GOOGLE_REDIRECT_URL` | `https://chipin.example.com/api/auth/google/callback` |
| `GOOGLE_AUTH_SUCCESS_REDIRECT` | `https://chipin.example.com/auth/callback` |
| `GOOGLE_AUTH_FAILURE_REDIRECT` | `https://chipin.example.com/auth/callback` |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | empty (Sign in with Apple is off without them); the key is the `.p8` on one line with `\n` escapes, as described above |
| `APPLE_SERVICES_ID` | empty, or the Services ID whose return URL is below |
| `APPLE_REDIRECT_URL` | `https://chipin.example.com/api/auth/apple/callback` |
| `APPLE_BUNDLE_ID` | `app.chipin.mobile` |
| `REVIEW_ACCOUNT_EMAIL`, `REVIEW_ACCOUNT_PASSWORD_HASH` | empty (the App Review account is off without them); see section 9 |
| `UPLOAD_DIR` | `/data/uploads` (the `uploads` volume) |
| `FX_BASE_URL` | `https://api.frankfurter.dev` |
| `FX_FALLBACK_BASE_URL` | comma-separated rate sources tried in order, `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies,https://latest.currency-api.pages.dev/v1/currencies` by default. They supply the currencies Frankfurter does not publish, such as TWD. Empty switches the fallback off |
| `SIGNUP_MODE` | `open`, or `invited` for a private server (recommended) |
| `SIGNUP_ALLOWED_EMAILS` | empty, or comma-separated exact emails and `@domain` entries |
| `REPORT_WEBHOOK_URL` | empty (reports are only stored), or an http or https URL that receives a JSON post for each new report |
| `LOCAL_AUTH_BYPASS` | `false` (must stay false when `APP_ENV=production`) |
| `E2E_AUTH_SECRET` | empty (only for end-to-end tests) |
| `OTEL_ENABLED` | `false` (independent switch for traces and metrics; telemetry does not depend on it) |
| `TELEMETRY_PROVIDER` | empty (defaults to `posthog` only when a project token is set, else `off`), or `off`, `posthog` or `otlp` for events and errors; see below |
| `TELEMETRY_EVENTS`, `TELEMETRY_ERRORS` | `true` (default on with a provider; the two gates are independent) |
| `TELEMETRY_LOGS` | `false` (operational OTLP logs, independent of the provider; needs `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`) |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` | empty, or your collector URL such as `https://otlp.example.com/v1/logs` (required for the `otlp` provider or `TELEMETRY_LOGS=true`) |
| `OTEL_EXPORTER_OTLP_LOGS_HEADERS` | empty, or comma-separated key=value headers; server only, never sent to clients. Logs never inherit `OTEL_EXPORTER_OTLP_HEADERS`; set this explicitly |
| `TELEMETRY_REPLAY_RATE` | `0` (session replay sample fraction 0..1, PostHog only; clients also need explicit consent) |
| `TELEMETRY_ENVIRONMENT` | `production` here; use `staging` on a staging server |
| `TELEMETRY_RELEASE` | `unknown` here; production compose overrides it with `CHIPIN_SHA`, the deployed image SHA |
| `POSTHOG_PROJECT_TOKEN` | empty, or your PostHog project's public client key (`phc_...`). Empty with no provider keeps everything off; see below |
| `POSTHOG_HOST` | `https://us.i.posthog.com` (the US Cloud ingestion host; EU Cloud is `https://eu.i.posthog.com`, a self-hosted PostHog sets its own) |
| `PUSH_NOTIFICATIONS` | `on`; `off` stops the push dispatcher, and the rows it would have sent are skipped as stale once it runs again |
| `EXPO_PUSH_URL` | `https://exp.host/--/api/v2/push/send`, Expo's push endpoint. Every server sends to the same Expo project, which holds the app's APNs key |
| `EXPO_ACCESS_TOKEN` | empty, or the Expo push access token when the project has push security enabled |

`.env.web` (read by the web app):

| Variable | Value |
| --- | --- |
| `API_ORIGIN` | `http://api:8080` — the internal service name, never public |
| `LOCAL_AUTH_BYPASS` | `false` |
| `MOBILE_EXPO_GO_REDIRECTS` | `false` (development only: accept Expo Go `exp:`/`exps:` redirects) |
| `SESSION_COOKIE_SECRET` | `openssl rand -base64 32` |
| `SESSION_COOKIE_MAX_AGE_SECONDS` | `604800` |
| `SESSION_COOKIE_SECURE` | `true` when the site is served over HTTPS |

The Compose project is pinned with `name: chipin-app` in
`docker-compose.yml`, so the volumes (`chipin-app_pgdata`, `chipin-app_redis-data`,
`chipin-app_uploads`) keep their names no matter which directory you clone into.

The API builds `auth.md`, the discovery documents, schema links and every
OAuth redirect from `PUBLIC_APP_ORIGIN`, never from the request `Host` header,
so the proxy can pass whatever host it likes. If you serve plain HTTP on the
host port instead of through a tunnel, set `PUBLIC_APP_ORIGIN`, the three
`GOOGLE_*` URLs to `http://<host>:<HTTP_PORT>` and
`SESSION_COOKIE_SECURE=false`, or the browser will drop the session cookie.

### Error tracking, analytics, logs and replay (telemetry)

A fresh install sends nothing. Your server picks the destination and
the apps learn it from /v1/server discovery (fail closed when it
fails). Contract: docs/TELEMETRY.md. Operator guide:
docs/OBSERVABILITY.md.

- TELEMETRY_PROVIDER: off / posthog / otlp for events and errors.
  Empty defaults to posthog only when POSTHOG_PROJECT_TOKEN is set.
  TELEMETRY_EVENTS and TELEMETRY_ERRORS gate independently.
- TELEMETRY_LOGS (false): operational OTLP logs, independent of the
  provider. Needs OTEL_EXPORTER_OTLP_LOGS_ENDPOINT. Client
  diagnostics (api_failed, slow_request and friends) and server
  request logs are logs, not PostHog events. Product events,
  including expense_submission_failed and receipt_upload_failed,
  are PostHog events. $exception comes from error tracking.
- PostHog logs destination (US): endpoint
  https://us.i.posthog.com/i/v1/logs, header
  Authorization=Bearer phc_... (public project token). Set
  `OTEL_EXPORTER_OTLP_LOGS_HEADERS` explicitly; the generic
  `OTEL_EXPORTER_OTLP_HEADERS` is never inherited for logs.
- TELEMETRY_REPLAY_RATE (0): sampled masked replay for web, PostHog
  only, client consent still required. Native mobile replay is
  separate: only verified builds (`EXPO_PUBLIC_CHIPIN_VERIFIED_NATIVE_REPLAY=true`,
  after masking verification) have it; standard builds keep it off.
  Production compose sets TELEMETRY_RELEASE from CHIPIN_SHA automatically.
- Full kill switch: provider off, TELEMETRY_LOGS=false, replay 0,
  OTEL_ENABLED=false, clear the token, logs headers and OTLP
  endpoint, restart api. See
  docs/OBSERVABILITY.md.

Opt-in PostHog provisioning (personal key in your shell only, scopes
dashboard:write, insight:write, alert:write, logs:write; $0 billing
cap first, see docs/OBSERVABILITY.md). Dry run, then apply:

    python3 scripts/telemetry/provision_posthog.py --dry-run --project-id 12345
    POSTHOG_PERSONAL_API_KEY=phx_... POSTHOG_ALERT_USER_IDS=7 python3 scripts/telemetry/provision_posthog.py --apply --project-id 12345

It converges Health ($exception), Growth (sign-ups, active people,
signup-to-first-expense funnel, retention, groups, expenses) and UX
dashboards, the $exception spike alert, and Logs alerts for API 5xx,
latency over 2s and repeated worker errors on service chipin-api.
All insights are scoped to application=chipin and the logs alerts
filter chipin-api logs from the production environment.
New-issue ($error_tracking_issue_created) alerts are created in the
PostHog UI when the feature is available on the project; it returned
403 on ours, so the script does not fake one. Mock tests:
python3 -m unittest discover -s scripts/telemetry

## 3. Start it

From `deploy/`:

```sh
docker compose up -d --build
docker compose ps
```

Compose starts `db` and `redis` and waits for their health checks, then runs
`migrate` once (`goose ... up`, exit 0 required), then `api`, then `web`, then
`proxy`. Watch the schema step with:

```sh
docker compose logs migrate
```

The app is on `http://localhost:${HTTP_PORT:-8090}`. Check it:

```sh
curl -s http://localhost:8090/v1/me          # 401 until you sign in
docker compose exec api wget -qO- http://127.0.0.1:8080/healthz
```

`/healthz` is the API's own health endpoint and is not routed publicly; use the
container health checks (`docker compose ps`) or the command above.

## 4. Cloudflare Tunnel (optional, for HTTPS)

1. In the Cloudflare Zero Trust dashboard: **Networks → Tunnels → Create a
   tunnel** (remotely managed). Add a public hostname, for example
   `chipin.example.com`, with service `http://proxy:80`. The service name
   `proxy` is the Caddy container in this project.
2. Put the tunnel token in `deploy/.env` as `CLOUDFLARE_TUNNEL_TOKEN`.
3. Start the tunnel container:

```sh
docker compose --profile public up -d
```

The tunnel terminates TLS, so `PUBLIC_APP_ORIGIN` is the `https://` origin and
`SESSION_COOKIE_SECURE=true`. Caddy trusts `X-Forwarded-Proto` from private
addresses so cloudflared's `https` scheme reaches the web app and form posts
pass its same-origin check. This also trusts clients on your LAN, and on
rootless Docker or Docker Desktop every client of the published port, because
those reach Caddy from the gateway address. When the tunnel is the only way
in, bind the port to loopback (`127.0.0.1:${HTTP_PORT:-8090}:80`); nothing
else needs a published port.

## 5. Backups

Two things hold state: the `pgdata` volume and the `uploads` volume (receipts).
Redis holds sessions and rate-limit counters, which are disposable.

Database dump (custom format, restorable with `pg_restore`):

```sh
cd deploy
docker compose exec -T db pg_dump -U chipin -d chipin -Fc > "chipin-$(date +%F).dump"
```

Receipts:

```sh
docker run --rm -v chipin-app_uploads:/data -v "$PWD":/backup alpine \
  tar czf "/backup/chipin-uploads-$(date +%F).tar.gz" -C /data .
```

Volume names are `<compose project>_<volume>`; the project is `chipin-app`
unless you pass `-p`.

Restore:

```sh
docker compose exec -T db pg_restore -U chipin -d chipin --clean --if-exists < chipin-2026-11-26.dump
docker run --rm -v chipin-app_uploads:/data -v "$PWD":/backup alpine \
  tar xzf /backup/chipin-uploads-2026-11-26.tar.gz -C /data
```

Run `docker compose down` (without `-v`) to stop everything and keep the
data. `docker compose down -v` deletes the database, receipts and Redis data.

## 6. Upgrading

```sh
git pull
cd deploy
docker compose up -d --build
```

The images are rebuilt from source, and the one-shot `migrate` service applies
any new goose migration before `api` starts. No manual migration step and no
downtime beyond the restart.

Migrations are forward-only. To roll back a release, check out the previous
commit and rebuild; a rollback that must undo a schema change needs the backup
from before the upgrade.

## 7. Agents: MCP and auth.md

- MCP endpoint: `https://<host>/mcp` over Streamable HTTP, authenticated with an
  OAuth access token (`Authorization: Bearer cia_...`). Caddy proxies it straight
  to the API with response buffering disabled, so server-sent events stream as
  they are produced.
- `https://<host>/auth.md` is the skill document an agent reads before it
  connects: discovery, registration or a client metadata document, the consent
  and device flows, and using the token against REST and MCP. It is served by
  the API and proxied by Caddy through the web app.
- Discovery documents live under `https://<host>/.well-known/`, including the
  `/mcp` protected-resource variant that the 401 on `/mcp` points at.
- The API is its own authorization server. Clients register at
  `POST /oauth2/register`, the person approves at `/authorize` or `/device`, tokens
  come from `POST /oauth2/token`, and a connection ends at `POST /oauth2/revoke`
  or in the app under Settings, Agents. `PUBLIC_APP_ORIGIN` is the issuer, so it
  must be the host people and agents reach.

## 8. Mobile app sign-in

Caddy sends everything except `/mcp` and `/api/auth/google/callback` to the web
app, so a native app that knows only the server origin signs in through it:

| Route | Purpose |
| --- | --- |
| `GET /auth/mobile/discovery` | `{"service":"chipin","signIn":"google","signup":"open"}`, with `local-bypass` when `LOCAL_AUTH_BYPASS` is on and `invited` when `SIGNUP_MODE=invited` |
| `GET /auth/mobile/start?redirect_uri=<uri>&state=<appState>&code_challenge=<challenge>&code_challenge_method=S256&invite=<token>` | starts Google sign-in; `redirect_uri` must use the `chipin:` scheme, or `exp:`/`exps:` when `MOBILE_EXPO_GO_REDIRECTS=true`; `invite` is optional and lets an invite the app holds carry through |
| `GET /auth/callback` | with a mobile handoff in the state cookie, redirects to `redirect_uri` with a one-time `code` and the app's `state`, or with `error=google_auth_failed` (or `error=signup_closed` on an invite-only server), and never touches the web session cookie |
| `POST /auth/mobile/token` | `{"code","code_verifier"}` → `{"sessionToken"}`; the code is sealed with AES-256-GCM, expires after 120 s and is bound to the PKCE challenge |

The app then calls `<origin>/v1/...` with `Authorization: Bearer <sessionToken>`.
The web proxy forwards that header, and in local bypass mode it also returns the
API's session in an `Authorization` response header for the app to store.

The Google OAuth client needs no change: the browser still uses
`https://<host>/api/auth/google/callback` and `GOOGLE_AUTH_SUCCESS_REDIRECT`.
The handoff code is sealed with a key derived from `SESSION_COOKIE_SECRET`, so
no extra secret is needed. `LOCAL_AUTH_BYPASS` refuses mobile sign-in, because
there is no Google round trip for the app to complete.

`MOBILE_EXPO_GO_REDIRECTS=true` is a development-only setting. It lets
`/auth/mobile/start` accept Expo Go's `exp:` and `exps:` redirect URIs against a
server that signs in with Google. Leave it off on a deployed instance: any
`exp://` host would otherwise receive the handoff code after a person signs in.

## 9. The App Review account (optional)

Apple has to open the app during App Review. The review account is one person on the server who
signs in with an email and a password instead of Google or Apple, and whose data belongs to them
alone, so a reviewer never sees another person's expenses.

Turn it on with two settings in `.env.api`:

| Variable | Value |
| --- | --- |
| `REVIEW_ACCOUNT_EMAIL` | the address App Review signs in with, for example `review@example.com` |
| `REVIEW_ACCOUNT_PASSWORD_HASH` | a bcrypt hash at cost 12 or more, in single quotes, made by the command below |

Make the hash without the password in the shell history and without Compose eating the hash's `$`:

```sh
read -rs -p 'Review password: ' PASSWORD && echo
printf '%s' "$PASSWORD" | docker compose run -T --rm api review-account hash
unset PASSWORD
```

`hash` reads the password from the standard input up to the first newline and prints the one line
that goes into `.env.api`, single quotes included:

```sh
REVIEW_ACCOUNT_PASSWORD_HASH='$2a$12$...'
```

Keep the single quotes: `.env.api` is read as a shell file, so an unquoted hash loses everything
from its first `$` and the API then refuses to start. `-T` is needed because the password
arrives on a pipe rather than a terminal; `hash` reads nothing else and logs nothing.

Set both variables or neither: with one of them set, with an address that is not an email, or with
a hash that is not bcrypt at cost 12 or more, the API refuses to start and says which setting is
wrong. With both set, `GET /v1/server` lists `review` last in `auth_providers`, and the web app and
the mobile app show a quiet **App Review sign-in** link under the Google and Apple buttons.

Fill the account:

```sh
docker compose run --rm api review-account seed
```

It creates the person ("App Review") if it is missing, then fills the data every screen draws: a
home group, a supper club and a trip, expenses across every split method (one of them monthly), a
payment, a couple of direct expenses, and two conversions, one inside the trip's group and one
direct with a friend. Every other person in that data is a placeholder with no email and no
password, so no real account is touched. `seed` refuses when the account already has data
and says to reset first.

Empty it again before the next review, keeping the person and the password:

```sh
docker compose run --rm api review-account reset        # prints the plan, deletes nothing
docker compose run --rm api review-account reset --yes  # deletes what the plan named
```

`reset` prints what it would delete first: the groups, the direct expenses, the direct
conversions, the placeholder people it owns, how many activities it clears, agent connections and
their tokens, and receipt files. It deletes only groups where the review person is the only
person who has ever signed in and is or was on a record, and only direct rows whose other people
are all their own placeholders. A group or a direct row shared with a real person, a placeholder
another person is friends with, or any row the command cannot reach leaves the reset refusing
before it deletes anything: it names what blocked it, exits non-zero and leaves the database
untouched. Rows that were already soft deleted, archived or stopped count too: the review person's
undone conversions, deleted expenses and comments, archived groups and stopped schedules go with
the rest. It deletes the row references in the transaction and the receipt files once it commits,
as deleting a person does. Sessions are kept, so the reviewer stays signed in if they are looking
at the app. If a row changes under it while it works, it rolls back and exits non-zero rather than
delete half. The command has no flag for an email or a user ID; it finds the person through the
review identity only, and it does its work in one transaction. Both commands are in the production
API image, so `docker compose run` needs no extra tooling, and the reviewer's password stays
in `.env.api` as a hash.

Sign-in attempts are counted for the server, not for the address: ten wrong passwords in fifteen
minutes answer 429 for the review sign-in to everyone until the window clears. With a single
review account there is nobody else to lock out. To clear the counter before the window ends:

```sh
docker compose exec -T redis redis-cli DEL review_sign_in:failures
```

To turn the account off, remove both settings and restart the API:

```sh
docker compose up -d api
```

The route then answers 404 and `auth_providers` drops `review`, so both clients stop offering it.
Turning it off does **not** end the sessions the account already has: the reviewer keeps reading
until their session expires (`SESSION_TTL`, seven days by default). To end them now, delete the
person's sessions in Redis (a session is a `session:` key listed in the person's
`user-sessions:` set):

```sh
id="$(docker compose exec -T db psql -U chipin -d chipin -tAc "SELECT user_id FROM sign_in_identities WHERE provider = 'review' AND subject = 'app-review'")"
docker compose exec -T redis redis-cli DEL $(docker compose exec -T redis redis-cli SMEMBERS "user-sessions:$id") "user-sessions:$id"
```

Deleting the account in the app (Settings → Delete account) revokes its sessions once the
transaction commits and leaves the person deleted; `seed` creates a new one with a new ID
when the next review needs it.

## Reports

Each report is stored in `content_reports`. When `REPORT_WEBHOOK_URL` is set, the API also posts
each new report to that URL. The hosted service reviews reports within 24 hours: the operator runs
the query below at least once a day, because a webhook post can fail and is not retried.

List open reports, oldest first:

```sh
docker compose exec -T db psql -U chipin -d chipin -c \
  "SELECT id, created_at, kind, target_id, reported_person_id, reason, snapshot, details
   FROM content_reports
   WHERE resolved_at IS NULL
   ORDER BY created_at ASC;"
```

When the content breaks the terms, remove it with the commands below, then mark the report
resolved. A person report's snapshot holds the person's email address if you need to contact them.

For a reported comment, use its `target_id` from the report. This soft-deletes the comment, removes
`comment_body` from its `comment_added` activity, and skips any pending push rows for that activity,
matching the API's delete behavior:

```sh
docker compose exec -T db psql -U chipin -d chipin \
  -v comment_id=REPORT_TARGET_ID <<'SQL'
WITH deleted_comment AS (
    UPDATE expense_comments
    SET deleted_at = NOW()
    WHERE id = :'comment_id'::uuid AND deleted_at IS NULL
    RETURNING id, expense_id
), redacted AS (
    UPDATE activities a
    SET payload = a.payload - 'comment_body'
    FROM deleted_comment c
    WHERE a.kind = 'comment_added'
      AND a.expense_id = c.expense_id
      AND a.payload ->> 'comment_id' = c.id::text
    RETURNING a.id
)
UPDATE activity_recipients ar
SET push_state = 'skipped'
FROM redacted r
WHERE ar.activity_id = r.id AND ar.push_state = 'pending';
SQL
```

For a reported expense or payment, use its `target_id`. This replaces the description and every
item name with `[removed]`, blanks the note, detaches the receipt and redacts the copies in its
activity. Amounts, payers and splits stay, so balances do not change:

```sh
docker compose exec -T db psql -U chipin -d chipin \
  -v expense_id=REPORT_TARGET_ID <<'SQL'
UPDATE expenses SET description = '[removed]', notes = '', receipt_path = NULL
WHERE id = :'expense_id'::uuid;
UPDATE expense_items SET name = '[removed]' WHERE expense_id = :'expense_id'::uuid;
UPDATE activities
SET payload = payload || jsonb_build_object('expense_description', '[removed]')
WHERE expense_id = :'expense_id'::uuid AND payload ? 'expense_description';
UPDATE activities
SET payload = payload || jsonb_build_object('item_name', '[removed]')
WHERE expense_id = :'expense_id'::uuid AND payload ? 'item_name';
SQL
```

Before you detach a receipt, read its path with
`SELECT receipt_path FROM expenses WHERE id = '<id>';` and then delete the file:
`docker compose exec api rm -f /data/uploads/<receipt_path>`.

For a reported group name, use the report's `target_id`:

```sh
docker compose exec -T db psql -U chipin -d chipin \
  -v group_id=REPORT_TARGET_ID <<'SQL'
UPDATE groups SET name = 'Group' WHERE id = :'group_id'::uuid;
UPDATE activities SET payload = payload || jsonb_build_object('group_name', 'Group')
WHERE group_id = :'group_id'::uuid AND payload ? 'group_name';
SQL
```

For a reported person's name, use the report's `reported_person_id`:

```sh
docker compose exec -T db psql -U chipin -d chipin \
  -v person_id=REPORTED_PERSON_ID <<'SQL'
UPDATE users SET name = 'ChipIn user' WHERE id = :'person_id'::uuid;
SQL
```

After handling a report, mark it resolved with its report `id`:

```sh
docker compose exec -T db psql -U chipin -d chipin \
  -v report_id=REPORT_ID \
  <<'SQL'
UPDATE content_reports SET resolved_at = NOW() WHERE id = :'report_id'::uuid AND resolved_at IS NULL;
SQL
```

## Troubleshooting

- `docker compose ps` shows health; `docker compose logs -f api web proxy migrate`.
- Sign-in fails and bounces to `/auth/callback?error=google_auth_failed`: the
  Google client ID/secret are wrong, or the redirect URI registered in Google
  is not exactly `<PUBLIC_APP_ORIGIN>/api/auth/google/callback`.
- `migrate` fails with a connection error: `DATABASE_URL` and
  `POSTGRES_PASSWORD` do not match, or Postgres was not healthy yet (Compose
  waits for it, so check the `db` logs).
- `api` restarts: `docker compose logs api`; a missing `REDIS_ADDR`, an
  invalid `SESSION_TTL`, or `LOCAL_AUTH_BYPASS=true` with
  `APP_ENV=production` stop it at startup.
- The site loads but every API call is 502: `API_ORIGIN` in `.env.web` must be
  `http://api:8080` and the `api` container must be healthy.

## Production (getchipin.app)

The production site on `getchipin.app` runs the bundle in
[`production/`](production/). It is not built on the server: CI builds the two
images and pushes them to GHCR, the droplet only pulls a commit SHA. TLS is
terminated by the host's Caddy (a systemd service, not a container), and the
Compose project keeps its state in `./data` so backups are plain files.

| Service | Image | Host port | Memory limit |
| --- | --- | --- | --- |
| `web` | `ghcr.io/pl3lee/chipin-web:<sha>` | `127.0.0.1:3020` | 192 MB |
| `api` | `ghcr.io/pl3lee/chipin-api:<sha>` | `127.0.0.1:8082` | 160 MB |
| `db` | `postgres:17-alpine` | private | 256 MB |
| `redis` | `redis:7-alpine` | private | 64 MB |
| `migrate` | `ghcr.io/pl3lee/chipin-api:<sha>` | one-shot | 128 MB |

There is no proxy and no Cloudflare Tunnel container here: the host Caddy
proxies `getchipin.app` to the two loopback ports. Every service logs with the
`json-file` driver, capped at 10 MB per file and 3 files per service.

### First-time setup

1. Create the app folder and copy `deploy/production/` into it from a checkout
   of this repository:

   ```sh
   mkdir -p ~/chipin
   cp -r deploy/production/. ~/chipin/
   cd ~/chipin
   ```

2. Create the environment files from the templates and replace every
   `CHANGE_ME`:

   ```sh
   cp .env.example .env
   cp .env.api.example .env.api
   cp .env.web.example .env.web
   cp .env.backup.example .env.backup

   openssl rand -hex 24      # POSTGRES_PASSWORD, also inside DATABASE_URL
   openssl rand -base64 32   # SESSION_COOKIE_SECRET
   ```

   `deploy.sh` rewrites `CHIPIN_SHA` on every deploy, so the template value is
   fine until the first deploy. Keep `LOCAL_AUTH_BYPASS=false`,
   `MOBILE_EXPO_GO_REDIRECTS=false` and `SESSION_COOKIE_SECURE=true`: the API
   refuses to start with the local bypass on in production, and the session
   cookie is `Secure` because the site is HTTPS only.

   Sign in with Apple: the template already carries the Services ID and the
   return URL for `getchipin.app`. Fill in `APPLE_TEAM_ID`, `APPLE_KEY_ID` and the
   `.p8` on one line with `\n` escapes from the "Sign in with Apple" section above;
   until all of them are set, `/v1/server` keeps listing Google only and neither
   client shows the Apple button.

3. Pull the images. The GHCR packages can stay private: log in once on the
   droplet with a token that has `read:packages`, then `deploy.sh` can pull.
   Skip this step while the packages are public.

   ```sh
   echo "$GHCR_TOKEN" | docker login ghcr.io -u pl3lee --password-stdin
   ```

4. Import the site into the host's Caddyfile, which already terminates TLS for
   every name that host serves:

   ```
   import /home/deploy/chipin/Caddyfile.chipin
   ```

   Use the real home directory, and keep the file readable by the user the
   Caddy service runs as. Reload Caddy after adding the line:

   ```sh
   sudo systemctl reload caddy
   ```

   `Caddyfile.chipin` sends `/mcp` to the API with buffering disabled,
   rewrites `/api/auth/google/callback` to `/v1/auth/google/callback` on the
   API, and sends everything else to the web app on `127.0.0.1:3020`. It adds
   HSTS, `X-Content-Type-Options` and `Referrer-Policy` to the web responses,
   and redirects `www.getchipin.app` to `https://getchipin.app`.

5. DNS and TLS. In Cloudflare, add proxied A records for `getchipin.app` and
   `www.getchipin.app` pointing at the droplet, and set the SSL/TLS mode to
   **Full (strict)**. `.app` is on the HSTS preload list, so browsers only ever
   connect over HTTPS, and Full (strict) makes Cloudflare validate the
   certificate Caddy issues for the origin. Caddy gets that certificate with
   HTTP-01: TLS-ALPN-01 cannot reach the origin through the Cloudflare proxy, so
   `Caddyfile.chipin` disables it, and Cloudflare forwards
   `/.well-known/acme-challenge/` to Caddy for the challenge to succeed.

6. Schedule the nightly backup (cron, 04:15 UTC):

   ```
   15 4 * * * cd /home/deploy/chipin && ./backup.sh >> logs/backup.cron.log 2>&1
   ```

   Adjust the path to the app folder. `backup.sh` also appends UTC-timestamped
   lines to `logs/backup.log`.

### Deploy

Images are published by `.github/workflows/publish-images.yml` on every push
to `main` (and by a manual `workflow_dispatch`), tagged with the full commit
SHA and `main`. Deploy a commit by its SHA:

```sh
cd ~/chipin
./deploy.sh 4f0c2d9a1b8e7c6d5f4a3b2c1d0e9f8a7b6c5d4e
```

The SHA is the commit on `main`; it is also the image tag in the GHCR package.
`deploy.sh` runs with `set -euo pipefail` from its own folder. It first stops,
with no change and no log entry, when `PUBLIC_APP_ORIGIN` in `.env.api` is
missing or not an origin, and otherwise:

1. reads the running SHA from `rollback/current-sha` and, when the target
   differs from it, saves it to `rollback/previous-sha` (the SHA
   `rollback.sh` deploys),
2. backs up `.env`, writes the new SHA into it, and appends a line to
   `logs/deploys.log`,
3. runs `docker compose pull`, then `docker compose up -d --wait`; `migrate`
   applies the goose migrations and must exit 0 before `api` starts,
4. checks `http://127.0.0.1:8082/healthz` and `http://127.0.0.1:3020/`, then
   posts a form directly to the web container's `/welcome.data` on
   `127.0.0.1:3020` (not through Caddy) with `PUBLIC_APP_ORIGIN` as the Origin
   and the forwarded headers and needs the welcome action's `Unknown form`
   reply (the action fails before sign-in, so it changes nothing), and only
   then records the SHA in `rollback/current-sha`.

If any step fails, it puts the saved `.env` back, leaves `current-sha` on the
SHA that is still running, and exits non-zero; a start or health failure also
prints `docker compose ps` and the last 200 log lines. A retry therefore
starts from the state the failed attempt began in. It never uses `sudo`. After
a deploy, open `https://getchipin.app` and sign in; `/healthz` is private, so
it is not the public health check.

### Deploy from GitHub Actions

`.github/workflows/deploy.yml` runs the same `deploy.sh` from a manual dispatch
on `main`:

```sh
gh workflow run deploy.yml --ref main            # the head of main
gh workflow run deploy.yml --ref main -f "sha=$SHA"
```

The job waits for a reviewer on the `production` environment. It then checks
that the commit is on `main` and that both images for it are in GHCR, joins the
tailnet, runs `deploy.sh <sha>` on the droplet over SSH and checks
`https://getchipin.app/`. One deploy runs at a time: GitHub keeps one pending
run, so a third dispatch replaces the second while the first runs. The
workflow changes only the image SHA; copy changes to other files in
`deploy/production/` to `~/chipin` by hand, as for a manual deploy.

The setup, once:

| Where | What |
| --- | --- |
| GitHub environment `production` | Required reviewer, deployments from `main` only. Secret `DEPLOY_SSH_KEY` (private ed25519 key). Variables `DEPLOY_HOST` (the droplet's MagicDNS name), `DEPLOY_USER`, `DEPLOY_KNOWN_HOSTS` (the `ssh-keyscan -t ed25519 <DEPLOY_HOST>` line, after you compare its fingerprint with `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the droplet), `TS_OIDC_CLIENT_ID`, `TS_OIDC_AUDIENCE`. |
| Tailscale policy file | `tag:chipin-ci-deployer` in `tagOwners`, a grant from it to the droplet's tailnet IP on `tcp:22` only, and a test that accepts port 22 and denies other ports and hosts. |
| Tailscale trust credentials | An OpenID Connect credential, issuer GitHub, subject `repo:pl3lee@64212628/chipin@1467308575:environment:production` (the repository uses immutable OIDC subjects), scope Auth Keys write with tag `tag:chipin-ci-deployer`. Its client ID and audience go into the variables above. |
| Droplet `~/.ssh/authorized_keys` | The public key with a forced command, so the key can run nothing but `deploy.sh`: |

```text
command="cd ~/chipin && ./deploy.sh \"$SSH_ORIGINAL_COMMAND\"",restrict,from="100.64.0.0/10,fd7a:115c:a1e0::/48" ssh-ed25519 AAAA... github-actions deploy pl3lee/chipin
```

The workflow sends the SHA as the SSH command; `deploy.sh` refuses anything
that is not a hex SHA. `from` lists both tailnet ranges because the MagicDNS
name resolves to IPv4 and IPv6. To rotate the key, generate a new pair, replace the line
on the droplet and the `DEPLOY_SSH_KEY` secret.

### Rollback

```sh
cd ~/chipin
./rollback.sh
```

`rollback.sh` deploys the SHA saved in `rollback/previous-sha` through the
same path, so it pulls that image, runs its migrations and waits for health.
A failed deploy never moves `current-sha` or `previous-sha`, so after one,
`./rollback.sh` still returns to the last healthy commit. Migrations are
forward-only: a rollback that has to undo a schema change also needs the backup
from before the release, restored with `restore.sh`.

### Backup and restore

`backup.sh` reads the AWS settings from `.env.backup` and uploads two
objects under `s3://$BACKUP_S3_BUCKET/$BACKUP_S3_PREFIX/`:

| Object | Contents |
| --- | --- |
| `chipin-<UTC timestamp>.dump` | `pg_dump --format=custom` of the database |
| `chipin-uploads-<timestamp>.tar.gz` | `data/uploads` (receipts) |

Temporary files are removed on exit, every line is logged with a UTC timestamp
to `logs/backup.log`, and any failure (`pg_dump`, `tar`, `aws s3 cp`) exits
non-zero. `backup.sh` pauses the `api` container while it dumps the database
and archives the uploads, so the two objects describe the same moment, and
unpauses it before the upload; the site answers 502 for those few seconds, and
a failed backup unpauses it too.

The API container runs as root and writes receipts with mode 0640, so the
deploy user cannot read `data/uploads`. Both scripts stream the tar through a
one-off `api` container instead (`docker compose run --rm --no-deps`): the
archive and the restored files keep the owner and mode the API wrote them
with. Run one by hand after setting up `.env.backup`:

```sh
cd ~/chipin
./backup.sh

# the AWS CLI reads the same file for these one-off commands
set -a; . ./.env.backup; set +a
aws s3 ls "s3://$BACKUP_S3_BUCKET/$BACKUP_S3_PREFIX/"
```

`restore.sh` is destructive: it replaces every row in the database and every
file under `data/uploads`, so anything written after the backup is gone. It
stops `api`, `web` and `migrate`, downloads both objects, drops and
recreates the database, restores the dump with `pg_restore`, replaces
`data/uploads`, and starts the stack again. Recreating the database means
tables added after the backup, for example by a newer migration, do not
survive the restore:

```sh
cd ~/chipin
./restore.sh \
  s3://my-bucket/chipin/chipin-20261129T040015Z.dump \
  s3://my-bucket/chipin/chipin-uploads-20261129T040015Z.tar.gz
```

If it fails partway, `api` and `web` stay stopped: read the error, fix the
cause, and run the same command again.

Test a restore before trusting the backups. Check that the dump lists the
schema and compare row counts without touching production (the AWS CLI needs
the settings from `.env.backup`):

```sh
set -a; . ./.env.backup; set +a
aws s3 cp s3://my-bucket/chipin/chipin-20261129T040015Z.dump /tmp/chipin.dump
docker compose exec -T db pg_restore --list < /tmp/chipin.dump | head

# full rehearsal into a scratch database in the running container
docker compose exec -T db createdb -U chipin chipin_restore_test
docker compose exec -T db pg_restore -U chipin -d chipin_restore_test --no-owner < /tmp/chipin.dump
docker compose exec -T db psql -U chipin -d chipin_restore_test -c 'select count(*) from users;'
docker compose exec -T db dropdb -U chipin chipin_restore_test
```

The count must match the production database at backup time. Repeat the
rehearsal after every schema change.

### Data, logs and ports

- `data/postgres`, `data/redis` and `data/uploads` are bind mounts, so
  `docker compose down -v` does not delete them. `deploy.sh` creates them on
  the first run as the deploy user; the receipts inside are written by the API
  container as root. Back up the database and the uploads (that is what
  `backup.sh` does) before deleting either.
- Redis holds sessions and rate-limit counters only; it can be emptied.
- `logs/` holds `deploys.log` and `backup.log`; `rollback/` holds
  `current-sha` (what is running) and `previous-sha` (what `rollback.sh`
  returns to).
- Only `web` and `api` publish a port, and both are bound to
  `127.0.0.1`, so the host Caddy is the only way in.
- The memory limits add up to 800 MB across the five services, which leaves
  room on a 1 vCPU / 2 GB host for Caddy and the rest of the machine. Raise
  them only with the host's other usage in mind; `docker stats` shows the
  actual numbers.

### Production troubleshooting

- `deploy.sh` fails at `docker compose pull`: that SHA has no published
  image yet. Check `.github/workflows/publish-images.yml` on `main`; if the
  packages are private, run `docker login ghcr.io` on the droplet. The failed
  deploy has already put `.env` back, so fix the cause and deploy again, or
  run `./rollback.sh` to return to `previous-sha`.
- `deploy.sh` fails with `failed the form-post origin check`: the failure
  line shows the status and the first body line. A `SanitizedError` means the
  web app built a request URL that does not match `PUBLIC_APP_ORIGIN`, so
  check the value in `.env.api` and `trust proxy` in `web/server.js`. A
  different body means the welcome action changed and the check in
  `deploy.sh` must follow it.
- `migrate` exits non-zero: read `docker compose logs migrate`. Usually a
  migration needs a fix and a new commit; a wrong `POSTGRES_PASSWORD` (not
  matching `DATABASE_URL`) fails earlier, at `db`.
- The site loads over HTTP but not HTTPS, or Caddy logs a challenge failure:
  the Cloudflare records must be proxied, port 80 must reach the droplet, and
  the SSL mode must be Full (strict). `journalctl -u caddy -n 50` shows the
  ACME attempt.
- Backups fail with `AccessDenied`: the S3 user needs `s3:PutObject` on the
  bucket and prefix in `.env.backup`, and `s3:GetObject` for restore.
