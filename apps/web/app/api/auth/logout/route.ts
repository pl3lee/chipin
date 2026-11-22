import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { logout } from "@chipin/core/identity";
import { clearSessionCookie, fail, optionalActor, respond } from "../_lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const actor = await optionalActor(request);
    await logout(actor?.sessionId ?? null);
    return clearSessionCookie(respond(json(200, { ok: true })));
  } catch (error) {
    return fail(error);
  }
}
