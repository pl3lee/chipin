import type { Express, Request, Response } from "express";
import type { McpEnv } from "../env";

/**
 * MCP Streamable HTTP entry point. Unauthenticated requests get a 401 with the
 * WWW-Authenticate header that points agents at the protected resource metadata.
 */
export function mountMcpRoute(app: Express, env: McpEnv): void {
  const wwwAuthenticate = `Bearer resource_metadata="${env.publicBaseUrl}/.well-known/oauth-protected-resource"`;

  const handler = async (req: Request, res: Response) => {
    const authorization = req.header("authorization");
    if (!authorization?.startsWith("Bearer ")) {
      res.setHeader("WWW-Authenticate", wwwAuthenticate);
      res.status(401).json({
        error: { code: "unauthorized", message: "Connect with an auth.md bearer token. See /auth.md." },
      });
      return;
    }
    res.status(501).json({
      error: { code: "server_error", message: "MCP tool routing is not mounted yet" },
    });
  };

  app.get("/mcp", (req, res) => {
    res.setHeader("WWW-Authenticate", wwwAuthenticate);
    res.status(401).json({ error: { code: "unauthorized", message: "Use POST with an MCP initialize request." } });
  });
  app.post("/mcp", handler);
  app.delete("/mcp", handler);
}
