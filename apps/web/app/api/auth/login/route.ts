import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { login } from "@chipin/core/identity";
import { loginSchema } from "@chipin/contracts";
import { clientMeta, fail, parseBody, readJson, requirePasswordAuth, respond, setSessionCookie } from "../_lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    requirePasswordAuth();
    const body = parseBody(loginSchema, await readJson(request));
    const result = await login(body, clientMeta(request));
    return setSessionCookie(respond(json(200, result.session)), result.token);
  } catch (error) {
    return fail(error);
  }
}
