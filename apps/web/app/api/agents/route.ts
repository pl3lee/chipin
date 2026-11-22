import { listAgentConnections } from "@chipin/core/agent-auth";
import { dataJson, errorJson, humanActor } from "./_lib/http";

export const dynamic = "force-dynamic";

/**
 * GET /api/agents — the signed-in human's agent connections, with scopes, usage and recent actions.
 * Returns `AgentConnectionDTO[]`: not paginated, so it follows the array convention used by
 * `GET /api/groups` and `GET /api/categories` rather than the `Page<T>` envelope.
 */
export async function GET(req: Request) {
  try {
    const actor = await humanActor(req);
    return dataJson(await listAgentConnections(actor.userId));
  } catch (error) {
    return errorJson(error);
  }
}
