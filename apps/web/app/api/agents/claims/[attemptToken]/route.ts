import { AppError, getClaimView } from "@chipin/core/agent-auth";
import { dataJson, errorJson } from "../../_lib/http";

export const dynamic = "force-dynamic";

const unavailable = () =>
  new AppError("not_found", "This claim is no longer available. Ask the agent to start a new claim.", 404);

/**
 * GET /api/agents/claims/[attemptToken] — data for the claim page. Public: the page renders before
 * the human signs in, and the DTO never contains the user code or any token.
 */
export async function GET(_req: Request, context: { params: Promise<{ attemptToken: string }> }) {
  try {
    const { attemptToken } = await context.params;
    if (!attemptToken || attemptToken.length < 10) throw unavailable();
    const view = await getClaimView(attemptToken);
    if (!view) throw unavailable();
    // Unknown, expired, cancelled: 404 so a stale link cannot be distinguished from a wrong one.
    if (view.status !== "pending" && view.status !== "completed") throw unavailable();
    return dataJson(view);
  } catch (error) {
    return errorJson(error);
  }
}
