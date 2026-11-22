import type { NextRequest } from "next/server";
import { badRequest } from "@chipin/core";
import { finishGoogle } from "@chipin/core/identity";
import { clientMeta, fail, redirectTo, setSessionCookie, requirePasswordAuth } from "../../_lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    requirePasswordAuth();
    const params = request.nextUrl.searchParams;
    const googleError = params.get("error");
    if (googleError) {
      throw badRequest(
        googleError === "access_denied"
          ? "Google sign-in was cancelled."
          : `Google sign-in failed: ${params.get("error_description") ?? googleError}`,
      );
    }
    const result = await finishGoogle(
      { code: params.get("code"), state: params.get("state") },
      clientMeta(request),
    );
    return setSessionCookie(redirectTo(result.redirectTo, request), result.token);
  } catch (error) {
    return fail(error);
  }
}
