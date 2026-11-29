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

There is no other sign-in method: every member signs in with Google. People
added before they sign in are placeholders and claim their account later.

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
| `AGENT_AUTH_REGISTRATION_TTL` | `24h` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | from the OAuth client |
| `GOOGLE_REDIRECT_URL` | `https://chipin.example.com/api/auth/google/callback` |
| `GOOGLE_AUTH_SUCCESS_REDIRECT` | `https://chipin.example.com/auth/callback` |
| `GOOGLE_AUTH_FAILURE_REDIRECT` | `https://chipin.example.com/auth/callback` |
| `UPLOAD_DIR` | `/data/uploads` (the `uploads` volume) |
| `FX_BASE_URL` | `https://api.frankfurter.dev` |
| `FX_FALLBACK_BASE_URL` | comma-separated rate sources tried in order, `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies,https://latest.currency-api.pages.dev/v1/currencies` by default. They supply the currencies Frankfurter does not publish, such as TWD. Empty switches the fallback off |
| `SIGNUP_MODE` | `open`, or `invited` for a private server (recommended) |
| `SIGNUP_ALLOWED_EMAILS` | empty, or comma-separated exact emails and `@domain` entries |
| `LOCAL_AUTH_BYPASS` | `false` (must stay false when `APP_ENV=production`) |
| `E2E_AUTH_SECRET` | empty (only for end-to-end tests) |
| `OTEL_ENABLED` | `false` |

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
`SESSION_COOKIE_SECURE=true`. Nothing else needs a published port, so you can
restrict `HTTP_PORT` to the loopback interface in your firewall, or edit the
port mapping to `127.0.0.1:${HTTP_PORT:-8090}:80`.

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

- MCP endpoint: `https://<host>/mcp` over Streamable HTTP, authenticated with a
  ChipIn API key (`Authorization: Bearer cik_...` or `X-API-Key: cik_...`).
  Caddy proxies it straight to the API with response buffering disabled, so
  server-sent events stream as they are produced.
- `https://<host>/auth.md` is the skill document an agent reads before it
  registers: it walks through discovery, registration, the six-digit claim
  code, and using the key against REST and MCP. It is served by the API and
  proxied by Caddy through the web app.
- Discovery documents live under `https://<host>/.well-known/`.
- Keys are issued at `POST /agent/identity`, claimed by the person in the web
  app, and revoked at `POST /oauth2/revoke` or in **Agents & API keys**.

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
