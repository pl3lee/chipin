# Deploy (Docker Compose + Cloudflare Tunnel)

## 1. Cloudflare login and tunnel

```bash
cloudflared tunnel login                      # browser: pick the zone
PUBLIC_HOSTNAME=chipin.example.com \
CLOUDFLARE_TUNNEL_NAME=chipin \
  ./infra/cloudflare/setup.sh
```

`setup.sh` creates the tunnel, writes `infra/cloudflared/config.yml` + credentials, and routes
`PUBLIC_HOSTNAME` (CNAME) to it.

## 2. Run the stack

```bash
cp .env.example .env      # set PUBLIC_BASE_URL=https://$PUBLIC_HOSTNAME, SESSION_SECRET
docker compose --profile public up -d --build
```

Services: `db` (Postgres 17), `web` (Next.js), `mcp` (MCP + auth.md AS), `proxy` (Caddy path
routing), `cloudflared` (public ingress).

## 3. Auth mode

`AUTH_MODE` picks how people sign in. The web app reads it on every request.

| `AUTH_MODE` | Behaviour |
| --- | --- |
| `simple` (default when unset) | Username-only sign-in: `POST /api/auth/simple {username}` finds or creates the account and sets the session cookie. No passwords, no email, no Google. |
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
curl -s localhost:8080/api/health
curl -s localhost:8080/.well-known/oauth-protected-resource | jq
curl -s -o /dev/null -w "%{http_code}\n" localhost:8080/mcp   # 401 when unauthenticated
```

## Notes

- Postgres and uploads live in named volumes (`chipin_pgdata`, `chipin_uploads`).
- Migrations run automatically on web/mcp start (advisory-locked, idempotent).
- Cloudflare's tunnel terminates TLS; Caddy only speaks HTTP on the private network.
