import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { joinGroupWithToken } from "@chipin/core/groups";
import { loadUser } from "@chipin/core/identity";
import { fail, parseBody, readJson, requireWrite, respond } from "../../auth/_lib/http";
import { joinGroupSchema } from "../../auth/_lib/schemas";

export const dynamic = "force-dynamic";

/** Accepts a group invite link token or a per-email invite token. */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireWrite(request);
    const { token } = parseBody(joinGroupSchema, await readJson(request));
    const result = await joinGroupWithToken({ user: await loadUser(actor.userId), token });
    return respond(json(200, { group: result.group }));
  } catch (error) {
    return fail(error);
  }
}
