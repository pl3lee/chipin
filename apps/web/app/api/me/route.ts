import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { updateProfile } from "@chipin/core/identity";
import { updateProfileSchema } from "@chipin/contracts";
import { fail, parseBody, readJson, requireWrite, respond } from "../auth/_lib/http";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireWrite(request);
    const body = parseBody(updateProfileSchema, await readJson(request));
    return respond(json(200, await updateProfile(actor.userId, body)));
  } catch (error) {
    return fail(error);
  }
}
