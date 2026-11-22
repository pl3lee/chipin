import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { resetPassword } from "@chipin/core/identity";
import { resetPasswordSchema } from "@chipin/contracts";
import { fail, parseBody, readJson, respond } from "../_lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = parseBody(resetPasswordSchema, await readJson(request));
    return respond(json(200, await resetPassword(body)));
  } catch (error) {
    return fail(error);
  }
}
