import type { Express, Request, Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { resolveActor } from "@chipin/core";
import { touchAccessToken, touchRegistration } from "@chipin/core/agent-auth";
import type { McpEnv } from "../env";
import { WebApiClient } from "../api/client";
import { buildMcpServer } from "./server";
import { sendError } from "../http/respond";

function bearer(req: Request): string | null {
  const header = req.header("authorization")?.trim();
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1]?.trim() ?? null;
}

/**
 * MCP Streamable HTTP entry point (stateless, JSON responses). Every request is authorized as the
 * agent behind the bearer token; unauthenticated requests get 401 + the PRM pointer.
 */
export function mountMcpRoute(app: Express, env: McpEnv): void {
  const wwwAuthenticate = `Bearer resource_metadata="${env.publicBaseUrl}/.well-known/oauth-protected-resource"`;

  const unauthorized = (res: Response, message: string) => {
    res.setHeader("WWW-Authenticate", wwwAuthenticate);
    res.status(401).json({ error: { code: "unauthorized", message } });
  };

  app.post("/mcp", async (req: Request, res: Response) => {
    const token = bearer(req);
    let actor: Awaited<ReturnType<typeof resolveActor>> = null;
    if (token) {
      try {
        actor = await resolveActor({ authorization: req.header("authorization") }, { allow: ["agent"] });
      } catch {
        actor = null;
      }
    }
    if (!token || !actor || actor.kind !== "agent") {
      unauthorized(
        res,
        "Connect with an auth.md bearer token. See /auth.md, or /agent/identity to register.",
      );
      return;
    }

    const server = buildMcpServer({
      api: new WebApiClient(env.webBaseUrl, token),
      actor: { userId: actor.userId, registrationId: actor.registrationId, scopes: actor.scopes },
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });

    res.on("close", () => {
      void transport.close().catch(() => undefined);
      void server.close().catch(() => undefined);
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req as Request & { auth?: never }, res, req.body);
      if (actor.agentTokenId) await touchAccessToken(actor.agentTokenId).catch(() => undefined);
      if (actor.registrationId) await touchRegistration(actor.registrationId).catch(() => undefined);
    } catch (error) {
      if (!res.headersSent) sendError(res, error);
    }
  });

  app.get("/mcp", (req, res) => {
    if (!bearer(req)) {
      unauthorized(res, "This MCP endpoint is stateless. Use POST with an initialize request.");
      return;
    }
    res.setHeader("Allow", "POST");
    res.status(405).json({
      error: { code: "bad_request", message: "This MCP endpoint is stateless and does not stream. Use POST." },
    });
  });

  app.delete("/mcp", (req, res) => {
    if (!bearer(req)) {
      unauthorized(res, "Connect with an auth.md bearer token.");
      return;
    }
    res.setHeader("Allow", "POST");
    res.status(405).json({ error: { code: "bad_request", message: "There is no MCP session to delete." } });
  });
}
