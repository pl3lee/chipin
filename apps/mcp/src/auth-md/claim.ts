import type { Express, Request, Response } from "express";
import { getClaimView, notFound, startClaim, startClaimSchema, validationError } from "@chipin/core/agent-auth";
import type { McpEnv } from "../env";
import { noStore, route, sendError } from "../http/respond";
import { rateLimit } from "../http/rate-limit";

/** `POST /agent/identity/claim` and `GET /agent/identity/claim/view`. */
export function mountClaimRoutes(app: Express, _env: McpEnv): void {
  app.post(
    "/agent/identity/claim",
    rateLimit({ max: 10, windowMs: 60_000, message: "Too many claim attempts. Try again in a minute." }),
    route(async (req: Request, res: Response) => {
      noStore(res);
      const parsed = startClaimSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        const fields: Record<string, string> = {};
        for (const issue of parsed.error.issues) fields[issue.path.join(".") || "body"] = issue.message;
        throw validationError("Invalid claim request", fields);
      }
      try {
        const body = await startClaim(parsed.data);
        res.status(200).json(body);
      } catch (error) {
        sendError(res, error);
      }
    }),
  );

  app.get(
    "/agent/identity/claim/view",
    route(async (req: Request, res: Response) => {
      noStore(res);
      const token = typeof req.query.claim_attempt_token === "string" ? req.query.claim_attempt_token : "";
      if (!token) {
        throw validationError("claim_attempt_token is required", { claim_attempt_token: "required" });
      }
      const view = await getClaimView(token);
      if (!view) {
        sendError(res, notFound("Claim attempt"));
        return;
      }
      res.status(200).json(view);
    }),
  );
}
