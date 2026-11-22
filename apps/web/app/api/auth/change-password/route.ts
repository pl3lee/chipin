import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { changePassword } from "@chipin/core/identity";
import { changePasswordSchema } from "@chipin/contracts";
import { fail, parseBody, readJson, requireActor, requirePasswordAuth, respond } from "../_lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    requirePasswordAuth();
    const actor = await requireActor(request, { allow: ["user"] });
    const body = parseBody(changePasswordSchema, await readJson(request));
    const result = await changePassword({
      userId: actor.userId,
      sessionId: actor.sessionId,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
    });
    return respond(json(200, result));
  } catch (error) {
    return fail(error);
  }
}
