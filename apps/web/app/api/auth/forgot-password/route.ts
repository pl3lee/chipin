import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { assertLoginAllowed, requestPasswordReset } from "@chipin/core/identity";
import { forgotPasswordSchema } from "@chipin/contracts";
import { clientMeta, fail, parseBody, readJson, requirePasswordAuth, respond } from "../_lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    requirePasswordAuth();
    const body = parseBody(forgotPasswordSchema, await readJson(request));
    const meta = clientMeta(request);
    // Same limiter as sign-in: reset mail must not become a spam cannon.
    assertLoginAllowed(meta.ip, body.email);
    return respond(json(200, await requestPasswordReset(body.email)));
  } catch (error) {
    return fail(error);
  }
}
