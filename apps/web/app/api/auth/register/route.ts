import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { register } from "@chipin/core/identity";
import { registerSchema } from "@chipin/contracts";
import { clientMeta, fail, parseBody, readJson, requirePasswordAuth, respond, setSessionCookie } from "../_lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    requirePasswordAuth();
    const body = parseBody(registerSchema, await readJson(request));
    const result = await register(body, clientMeta(request));
    return setSessionCookie(respond(json(201, result.session)), result.token);
  } catch (error) {
    return fail(error);
  }
}
