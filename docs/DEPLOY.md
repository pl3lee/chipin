# Deploy (Docker Compose + Cloudflare Tunnel)

Live: **https://chipin.billylee.me** → Cloudflare tunnel `chipin`
(`6ccd3cb7-d4da-4eec-bc5c-24ed68272ae6`) → `http://proxy:80` → Caddy → `web` / `mcp`.

## Services

| Service | Role |
| --- | --- |
| `db` | Postgres 17 (volume `chipin_pgdata`) |
| `migrate` | one-shot drizzle migration; web/mcp wait for it |
| `web` | Next.js standalone (UI + REST API) |
| `mcp` | MCP Streamable HTTP + auth.md authorization server |
| `proxy` | Caddy: `/mcp`, `/.well-known/*`, `/agent/*`, `/oauth2/*`, `/auth.md` → mcp; `/agent/claim` → web (the human claim page); rest → web |
| `cloudflared` | connector for the named tunnel (profile `public`) |
| `seed` | demo data (profile `tools`) |

## Run

```bash
cp .env.example .env          # set SESSION_SECRET, PUBLIC_BASE_URL, CLOUDFLARE_TUNNEL_TOKEN
docker compose up -d --build
docker compose --profile public up -d cloudflared
docker compose run --rm seed  # optional demo data
```

## Tunnel (remotely managed, set up over the API)

```bash
TOK=$(cat ~/.config/cloudflare/chipin-token)   # scoped token, never commit or print
ACCT=e2b282fb0ebee5e4965bf3369e681a4c
ZONE=86632922be5a4fc339d8ca03faaa112f

# 1. tunnel
curl -s -X POST -H "Authorization: Bearer $TOK" -H 'content-type: application/json' \
  -d '{"name":"chipin","config_src":"cloudflare"}' \
  "https://api.cloudflare.com/client/v4/accounts/$ACCT/cfd_tunnel"

# 2. ingress (private compose network: the connector reaches Caddy by service name)
curl -s -X PUT -H "Authorization: Bearer $TOK" -H 'content-type: application/json' \
  -d '{"config":{"ingress":[{"hostname":"chipin.billylee.me","service":"http://proxy:80"},{"service":"http_status:404"}]}}' \
  "https://api.cloudflare.com/client/v4/accounts/$ACCT/cfd_tunnel/$TID/configurations"

# 3. DNS: CNAME chipin.billylee.me -> $TID.cfargotunnel.com (proxied)
# 4. connector token -> CLOUDFLARE_TUNNEL_TOKEN in .env
```

The token lives in `.env` only (gitignored). `infra/cloudflare/setup.sh` and
`infra/cloudflared/config.yml` are kept for the cert-based (`cloudflared tunnel login`) path.

## 3. Auth mode

`AUTH_MODE` picks how people sign in. The web app reads it on every request.

| `AUTH_MODE` | Behaviour |
| --- | --- |
| `google` (this deployment) | Google sign-in only. `/api/auth/simple` and the password endpoints are closed; `/login` and `/signup` render just "Continue with Google". |
| `simple` (default when unset) | Username-only sign-in: `POST /api/auth/simple {username}` finds or creates the account and sets the session cookie. No passwords, no email. Google sign-in still works when configured. |
| `password` | Email + password accounts, email verification, password reset and Google sign-in, exactly as before. `POST /api/auth/simple` answers `404`. |

```bash
AUTH_MODE=password        # .env — set this for anything real
```

**Set `AUTH_MODE=password` for a real deployment.** Simple mode is an unauthenticated demo
mode: whoever types an existing username *is* that account, so never expose it on the public
internet. It is only the default so the testing deployment works without a login form. The
compose stack must also forward the variable to the `web` service
(`AUTH_MODE: ${AUTH_MODE:-simple}`).

In simple mode these endpoints answer `400 bad_request` with
`"Password auth is disabled in simple mode. Use POST /api/auth/simple."`:
`POST /auth/register`, `/auth/login`, `/auth/forgot-password`, `/auth/reset-password`,
`/auth/change-password`, `GET /auth/google/start`, `GET /auth/google/callback`.
Logout, `GET /auth/me`, `PATCH /me` and `POST /me/plan` keep working in both modes.

## 4. Health

```bash
curl -s https://chipin.billylee.me/api/health
curl -s https://chipin.billylee.me/.well-known/oauth-protected-resource | jq
curl -s -o /dev/null -w "%{http_code}\n" https://chipin.billylee.me/mcp    # 401
```

## Notes

- Cloudflare terminates TLS; Caddy only speaks HTTP inside the compose network.
- `PUBLIC_BASE_URL` must be `https://chipin.billylee.me` so session cookies are `Secure` and the
  auth.md metadata advertises the right issuer.
- Google sign-in: set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env` and run
  `docker compose up -d web`. Until then `/api/auth/google/start` returns a readable 503. See below.


## Google sign-in

Live client (project `chipin-515810`, "ChipIn" branding, Google Auth Platform):

| Field | Value |
| --- | --- |
| Client name | ChipIn web |
| Client ID | `675692445922-n7ktsnph54ohm0dapjhmuicv2q01ihd7.apps.googleusercontent.com` |
| Secret | in `.env` as `GOOGLE_CLIENT_SECRET` (never committed) |
| Authorized redirect URI | `https://chipin.billylee.me/api/auth/google/callback` |
| Local redirect URI | `http://localhost:8080/api/auth/google/callback` |
| Audience | External, publishing status **Testing** |

Console path: Google Auth Platform → Clients. The redirect host must match `PUBLIC_BASE_URL`
exactly; `/api/auth/google/start` builds the callback from that value.

Publishing status "Testing" means **only the test users listed under Audience can sign in**
(currently `billy.pl.lee@gmail.com`). Add people with Audience → Add users, or press "Publish app"
to open it to any Google account (Google then shows an unverified-app warning until the consent
screen is verified).

Google accounts created this way get a username derived from the email local part
(`billy.pl.lee@gmail.com` → `billypllee`), so they can be added as friends and found by the
username box.

Redirects are built from `PUBLIC_BASE_URL`, not from the request host: behind Caddy the Next server
sees itself as `http://0.0.0.0:3000`, and a redirect on that origin strands the browser.
