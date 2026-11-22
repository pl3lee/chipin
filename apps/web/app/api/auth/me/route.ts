import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { currentSession } from "@chipin/core/identity";
import { fail, requireActor, respond } from "../_lib/http";

export const dynamic = "force-dynamic";

/** The UI's session probe: user + entitlements, or 401. */
export async function GET(request: NextRequest) {
  try {
    const actor = await requireActor(request);
    return respond(json(200, await currentSession(actor.userId)));
  } catch (error) {
    return fail(error);
  }
}
