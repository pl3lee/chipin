# ChipIn

Split shared expenses with friends, roommates, and travel groups. A full Splitwise-style
product, rebuilt as a web app with a first-class agent surface (MCP + auth.md).

## Stack

| Layer | Choice |
| --- | --- |
| Web | Next.js 16 (App Router), React 19, Tailwind v4 |
| Data | PostgreSQL 17 + Drizzle ORM |
| Domain | `@chipin/domain` — pure money/split/balance math, no I/O |
| API | route handlers in `apps/web` delegating to `@chipin/core` |
| Agents | `apps/mcp` — MCP Streamable HTTP + auth.md authorization server |
| Deploy | Docker Compose (web, mcp, postgres, caddy, cloudflared) |

## Local

```bash
cp .env.example .env
pnpm install
docker compose up -d --build
open http://localhost:8080
```

Seed data: `docker compose exec web node scripts/seed.js` or `pnpm db:seed` against a local DB.

## Agent access

`GET /auth.md` is the discovery document agents read. The flow is auth.md
(deviceless claim): register at `/agent/identity`, show the user a 6-digit code, they confirm it
while signed in, and the agent polls `/oauth2/token` with the claim grant.

Docs: [docs/DESIGN.md](docs/DESIGN.md) · [docs/FEATURES.md](docs/FEATURES.md) · [docs/AGENT-AUTH.md](docs/AGENT-AUTH.md)
