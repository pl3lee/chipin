import type { NextRequest } from "next/server";
import { startGoogle } from "@chipin/core/identity";
import { fail, redirectTo, requirePasswordAuth } from "../../_lib/http";

export const dynamic = "force-dynamic";

/** Kicks off Google OAuth. 503 with a readable message when the client is not configured. */
export async function GET(request: NextRequest) {
  try {
    requirePasswordAuth();
    const params = request.nextUrl.searchParams;
    const { url } = await startGoogle({
      redirectTo: params.get("redirectTo") ?? params.get("next"),
      loginHint: params.get("login_hint"),
    });
    return redirectTo(url, request);
  } catch (error) {
    return fail(error);
  }
}
