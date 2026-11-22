import type { Express, Request, Response } from "express";
import type { McpEnv } from "../env";
import { readFileSync } from "node:fs";
import path from "node:path";
import { authorizationServerMetadata, protectedResourceMetadata } from "./metadata";

/**
 * Discovery endpoints for auth.md. The registration/claim/token handlers live in
 * ./register.ts, ./claim.ts and ./token.ts and are mounted here.
 */
export function mountDiscoveryRoutes(app: Express, env: McpEnv): void {
  app.get("/.well-known/oauth-protected-resource", (_req: Request, res: Response) => {
    res.json(protectedResourceMetadata(env));
  });

  app.get("/.well-known/oauth-authorization-server", (_req: Request, res: Response) => {
    res.json(authorizationServerMetadata(env));
  });

  app.get("/auth.md", (_req: Request, res: Response) => {
    res.type("text/markdown");
    try {
      const file = path.resolve(process.cwd(), "docs/AGENT-AUTH.md");
      const body = readFileSync(file, "utf8");
      const header = [
        "# ChipIn",
        "",
        `This service runs at ${env.publicBaseUrl}. The machine-readable instructions live at`,
        `${env.publicBaseUrl}/auth.md and follow the auth.md agent-registration profile.`,
        "",
        "## Steps",
        "",
        "1. GET /.well-known/oauth-protected-resource",
        "2. GET /.well-known/oauth-authorization-server",
        "3. POST /agent/identity {\"type\":\"anonymous\"} or {\"type\":\"service_auth\",\"login_hint\":\"...\"}",
        "4. Show the user claim.verification_uri and claim.user_code",
        "5. POST /oauth2/token grant_type=urn:workos:agent-auth:grant-type:claim",
        "6. Call POST /mcp with Authorization: Bearer <access_token>",
        "",
        "---",
        "",
      ].join("\n");
      res.send(header + body);
    } catch {
      res.send("# ChipIn\n\nAgent registration is available at /agent/identity.\n");
    }
  });

  app.get("/agent/event/notify", (_req: Request, res: Response) => {
    res.status(405).json({ error: { code: "bad_request", message: "Agent event ingestion is not open" } });
  });
}
