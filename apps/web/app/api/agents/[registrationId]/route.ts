import { idSchema } from "@chipin/contracts";
import { revokeAgentRegistration, validationError } from "@chipin/core/agent-auth";
import { dataJson, errorJson, humanActor } from "../_lib/http";

export const dynamic = "force-dynamic";

/** DELETE /api/agents/[registrationId] — revoke a connection and every token it minted. Human only. */
export async function DELETE(req: Request, context: { params: Promise<{ registrationId: string }> }) {
  try {
    const actor = await humanActor(req);
    const { registrationId } = await context.params;
    const parsed = idSchema.safeParse(registrationId);
    if (!parsed.success) throw validationError("Invalid registration id", { registrationId: "must be a uuid" });
    const revoked = await revokeAgentRegistration(parsed.data, actor.userId);
    return dataJson({ ok: true, registrationId: revoked.registrationId });
  } catch (error) {
    return errorJson(error);
  }
}
