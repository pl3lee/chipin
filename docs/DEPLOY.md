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
| `proxy` | Caddy: `/mcp`, `/.well-known/*`, `/agent/*`, `/oauth2/*`, `/auth.md` → mcp; rest → web |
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

## Health

```bash
curl -s https://chipin.billylee.me/api/health
curl -s https://chipin.billylee.me/.well-known/oauth-protected-resource | jq
curl -s -o /dev/null -w "%{http_code}\n" https://chipin.billylee.me/mcp    # 401
```

## Notes

- Cloudflare terminates TLS; Caddy only speaks HTTP inside the compose network.
- `PUBLIC_BASE_URL` must be `https://chipin.billylee.me` so session cookies are `Secure` and the
  auth.md metadata advertises the right issuer.
- Google sign-in is wired but disabled until `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` are set;
  `/api/auth/google/start` returns a readable 503 in the meantime.
