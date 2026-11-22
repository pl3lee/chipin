import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { setPlan } from "@chipin/core/identity";
import { fail, parseBody, readJson, requireWrite, respond } from "../../auth/_lib/http";
import { setPlanSchema } from "../../auth/_lib/schemas";

export const dynamic = "force-dynamic";

/**
 * Development plan toggle. A real product would put this behind a billing webhook; here the
 * Upgrade button is what turns the Pro entitlements on.
 */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireWrite(request);
    const { plan } = parseBody(setPlanSchema, await readJson(request));
    return respond(json(200, await setPlan(actor.userId, plan)));
  } catch (error) {
    return fail(error);
  }
}
