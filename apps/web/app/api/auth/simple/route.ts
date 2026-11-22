import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { simpleLogin } from "@chipin/core/identity";
import { simpleLoginSchema } from "@chipin/contracts";
import { clientMeta, fail, parseBody, readJson, requireSimpleAuth, respond, setSessionCookie } from "../_lib/http";

export const dynamic = "force-dynamic";

/**
 * Username-only sign-in for AUTH_MODE=simple (the demo/testing default).
 * Find-or-create by lower(username), then a normal session cookie:
 * 201 when the account was created, 200 when it already existed.
 * Answers 404 in password mode.
 */
export async function POST(request: NextRequest) {
  try {
    requireSimpleAuth();
    const body = parseBody(simpleLoginSchema, await readJson(request));
    const result = await simpleLogin(body, clientMeta(request));
    return setSessionCookie(respond(json(result.created ? 201 : 200, result.session)), result.token);
  } catch (error) {
    return fail(error);
  }
}
