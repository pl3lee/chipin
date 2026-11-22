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

## 3. Health

```bash
curl -s localhost:8080/api/health
curl -s localhost:8080/.well-known/oauth-protected-resource | jq
curl -s -o /dev/null -w "%{http_code}\n" localhost:8080/mcp   # 401 when unauthenticated
```

## Notes

- Postgres and uploads live in named volumes (`chipin_pgdata`, `chipin_uploads`).
- Migrations run automatically on web/mcp start (advisory-locked, idempotent).
- Cloudflare's tunnel terminates TLS; Caddy only speaks HTTP on the private network.
