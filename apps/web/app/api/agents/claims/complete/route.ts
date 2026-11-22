import { completeClaimSchema } from "@chipin/contracts";
import { completeClaim, validationError } from "@chipin/core/agent-auth";
import { dataJson, errorJson, humanActor, zodFields } from "../../_lib/http";

export const dynamic = "force-dynamic";

/**
 * POST /api/agents/claims/complete — the human side of the claim ceremony. Requires a signed-in
 * session; the client never supplies a user id.
 */
export async function POST(req: Request) {
  try {
    const actor = await humanActor(req);
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw validationError("Expected a JSON body", { body: "invalid json" });
    }
    const parsed = completeClaimSchema.safeParse(body);
    if (!parsed.success) throw validationError("Invalid claim", zodFields(parsed.error));
    const result = await completeClaim({
      attemptToken: parsed.data.attemptToken,
      userCode: parsed.data.userCode,
      userId: actor.userId,
    });
    return dataJson({
      ok: true,
      registrationId: result.registrationId,
      clientName: result.clientName,
      registrationType: result.registrationType,
    });
  } catch (error) {
    return errorJson(error);
  }
}
