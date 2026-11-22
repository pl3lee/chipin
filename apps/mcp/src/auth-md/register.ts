import type { Express, Request, Response } from "express";
import { registerIdentity, registerIdentitySchema, validationError } from "@chipin/core/agent-auth";
import type { McpEnv } from "../env";
import { clientIp, clientName, noStore, route, userAgent } from "../http/respond";
import { rateLimit } from "../http/rate-limit";

function agentAuthHeader(kind: "interaction_required" | "login_required", message: string, maxAge?: number): string {
  const description = message.replace(/["\\]/g, "'");
  const parts = [`AgentAuth error="${kind}"`, `error_description="${description}"`];
  if (maxAge !== undefined) parts.push(`max_age="${maxAge}"`);
  return parts.join(", ");
}

/** `POST /agent/identity` — auth.md registration for all three identity types. */
export function mountIdentityRoutes(app: Express, _env: McpEnv): void {
  app.post(
    "/agent/identity",
    rateLimit({ max: 10, windowMs: 60_000, message: "Too many registration attempts. Try again in a minute." }),
    route(async (req: Request, res: Response) => {
      noStore(res);
      const parsed = registerIdentitySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        const fields: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          fields[issue.path.join(".") || "body"] = issue.message;
        }
        throw validationError("Invalid registration request", fields);
      }

      const result = await registerIdentity(parsed.data, {
        userAgent: userAgent(req),
        ip: clientIp(req),
        clientName: clientName(req),
      });

      if (result.kind === "registered") {
        res.status(200).json(result.body);
        return;
      }
      if (result.kind === "interaction_required") {
        res.setHeader(
          "WWW-Authenticate",
          agentAuthHeader("interaction_required", result.body.error_description),
        );
        res.status(401).json(result.body);
        return;
      }
      res.setHeader("WWW-Authenticate", agentAuthHeader("login_required", result.body.error_description, result.body.max_age));
      res.status(401).json(result.body);
    }),
  );
}
