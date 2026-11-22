import type { Express, Request, Response } from "express";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { McpEnv } from "../env";
import { authorizationServerMetadata, protectedResourceMetadata } from "./metadata";
import { mountIdentityRoutes } from "./register";
import { mountClaimRoutes } from "./claim";
import { mountTokenRoutes } from "./token";
import { noStore, route } from "../http/respond";

function readSkill(): string | null {
  const candidates = [
    process.env.AGENT_SKILL_PATH,
    path.resolve(process.cwd(), "docs/AGENT-AUTH.md"),
    path.resolve(process.cwd(), "../../docs/AGENT-AUTH.md"),
  ].filter((candidate): candidate is string => Boolean(candidate));
  for (const candidate of candidates) {
    try {
      return readFileSync(candidate, "utf8");
    } catch {
      // try the next candidate
    }
  }
  return null;
}

function skillHeader(env: McpEnv): string {
  const base = env.publicBaseUrl;
  return [
    "# ChipIn — agent instructions",
    "",
    `ChipIn is a shared-expenses service (groups, expenses, balances, settlements). This document is the`,
    `live agent skill for ${base}. It follows the auth.md agent-registration profile:`,
    "discover → register → claim → exchange → call → revoke.",
    "",
    "## Live endpoints",
    "",
    "| Endpoint | Method | Purpose |",
    "| --- | --- | --- |",
    `| ${base}/.well-known/oauth-protected-resource | GET | Protected resource metadata (PRM) |`,
    `| ${base}/.well-known/oauth-authorization-server | GET | Authorization server metadata + \`agent_auth\` block |`,
    `| ${base}/agent/identity | POST | Register: \`anonymous\`, \`service_auth\`, \`identity_assertion\` |`,
    `| ${base}/agent/identity/claim | POST | Refresh the 6-digit user code |`,
    `| ${base}/agent/identity/claim/view?claim_attempt_token=… | GET | Claim page data (no secrets) |`,
    `| ${base}/oauth2/token | POST | Grants: \`urn:ietf:params:oauth:grant-type:jwt-bearer\`, \`urn:workos:agent-auth:grant-type:claim\` |`,
    `| ${base}/oauth2/revoke | POST | RFC 7009 revocation |`,
    `| ${base}/mcp | POST | MCP Streamable HTTP (JSON responses, stateless) |`,
    "",
    "Scopes: `chipin.read` (read tools), `chipin.write` (mutations), `chipin.profile`.",
    "A fresh registration is pre-claim: it can exchange its identity assertion for a read-only token,",
    "but tool calls only work once a human claims it (tokens without a bound user are rejected).",
    "",
    "## MCP client configuration",
    "",
    "After the claim ceremony returns an `access_token`, point an MCP client at `/mcp`:",
    "",
    "```json",
    JSON.stringify(
      {
        mcpServers: {
          chipin: {
            type: "http",
            url: `${base}/mcp`,
            headers: { Authorization: "Bearer <access_token>" },
          },
        },
      },
      null,
      2,
    ),
    "```",
    "",
    "Tokens last one hour. When `expires_in` elapses, POST your `identity_assertion` to",
    "`/oauth2/token` with `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer` to mint a new one.",
    "If that returns `invalid_grant`, re-register.",
    "",
    "---",
    "",
  ].join("\n");
}

/** Discovery + skill routes for auth.md, plus the registration/claim/token handlers. */
export function mountDiscoveryRoutes(app: Express, env: McpEnv): void {
  app.get("/.well-known/oauth-protected-resource", (_req: Request, res: Response) => {
    noStore(res);
    res.json(protectedResourceMetadata(env));
  });

  app.get("/.well-known/oauth-authorization-server", (_req: Request, res: Response) => {
    noStore(res);
    res.json(authorizationServerMetadata(env));
  });

  app.get(
    "/auth.md",
    route(async (_req: Request, res: Response) => {
      const body = readSkill();
      res.type("text/markdown; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=60");
      res.send(
        skillHeader(env) +
          (body ??
            "## Registration\n\nPOST /agent/identity with {\"type\":\"anonymous\"} to start. Show the user the claim URI and code, then poll /oauth2/token.\n"),
      );
    }),
  );

  app.get("/agent/event/notify", (_req: Request, res: Response) => {
    res.status(405).json({ error: { code: "bad_request", message: "Agent event ingestion is not open" } });
  });

  mountIdentityRoutes(app, env);
  mountClaimRoutes(app, env);
  mountTokenRoutes(app, env);
}
