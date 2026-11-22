import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { revokeOtherSessions } from "@chipin/core/identity";
import { fail, requireWrite, respond } from "../_lib/http";

export const dynamic = "force-dynamic";

/** POST /api/auth/revoke-sessions — sign out every other browser for this account. */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireWrite(request);
    return respond(json(200, await revokeOtherSessions(actor.userId, actor.sessionId)));
  } catch (error) {
    return fail(error);
  }
}
