import { AppError, agentContext } from "@chipin/core/agent-auth";
import { agentActor, dataJson, errorJson } from "../_lib/http";

export const dynamic = "force-dynamic";

/** GET /api/agents/me — the acting agent's identity: user summary, scopes and registration id. */
export async function GET(req: Request) {
  try {
    const actor = await agentActor(req);
    if (!actor.registrationId) throw new AppError("unauthorized", "Agent token has no registration", 401);
    const context = await agentContext(actor.registrationId, actor.userId);
    if (!context) throw new AppError("not_found", "Agent registration not found", 404);
    return dataJson({ ...context, scopes: actor.scopes });
  } catch (error) {
    return errorJson(error);
  }
}
