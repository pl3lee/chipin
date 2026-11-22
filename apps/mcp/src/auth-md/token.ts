import type { Express, Request, Response } from "express";
import {
  AgentAuthError,
  jwtBearerGrant,
  pollClaim,
  revokeAccessToken,
  unsupportedGrant,
} from "@chipin/core/agent-auth";
import type { McpEnv } from "../env";
import { noStore, route, sendOAuthError } from "../http/respond";
import { rateLimit, tokenGrantKey } from "../http/rate-limit";

function stringField(body: unknown, key: string): string {
  if (!body || typeof body !== "object") return "";
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

/**
 * `POST /oauth2/token` accepts both grants and both encodings (express parses JSON and
 * form-encoded bodies before the handler runs). `POST /oauth2/revoke` is RFC 7009.
 */
export function mountTokenRoutes(app: Express, _env: McpEnv): void {
  app.post(
    "/oauth2/token",
    rateLimit({
      max: 10,
      windowMs: 60_000,
      key: (req) => tokenGrantKey(req),
      message: "Too many token requests. Try again in a minute.",
    }),
    route(async (req: Request, res: Response) => {
      noStore(res);
      const grantType = stringField(req.body, "grant_type");
      try {
        if (grantType === "urn:ietf:params:oauth:grant-type:jwt-bearer") {
          const assertion = stringField(req.body, "assertion");
          if (!assertion) throw new AgentAuthError("invalid_request", "assertion is required for the jwt-bearer grant", 400);
          const result = await jwtBearerGrant(assertion);
          res.status(200).json(result.body);
          return;
        }
        if (grantType === "urn:workos:agent-auth:grant-type:claim") {
          const claimToken = stringField(req.body, "claim_token");
          if (!claimToken) throw new AgentAuthError("invalid_request", "claim_token is required for the claim grant", 400);
          const result = await pollClaim(claimToken);
          if (result.kind === "token") {
            res.status(200).json(result.body);
            return;
          }
          if (result.kind === "authorization_pending") {
            res.status(400).json({
              error: "authorization_pending",
              error_description: "The user has not approved this agent yet.",
              interval: result.interval,
            });
            return;
          }
          if (result.kind === "slow_down") {
            res.status(400).json({
              error: "slow_down",
              error_description: "Polling too quickly. Wait for the advertised interval.",
              interval: result.interval,
            });
            return;
          }
          res.status(400).json({ error: "expired_token", error_description: result.message });
          return;
        }
        throw unsupportedGrant(grantType);
      } catch (error) {
        sendOAuthError(res, error);
      }
    }),
  );

  app.post(
    "/oauth2/revoke",
    route(async (req: Request, res: Response) => {
      noStore(res);
      const token = stringField(req.body, "token");
      if (!token) throw new AgentAuthError("invalid_request", "token is required", 400);
      try {
        await revokeAccessToken(token);
      } catch (error) {
        sendOAuthError(res, error);
        return;
      }
      // RFC 7009: 200 even for unknown tokens so callers cannot probe token existence.
      res.status(200).json({});
    }),
  );
}
