import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { verifyEmail } from "@chipin/core/identity";
import { fail, parseBody, readJson, respond } from "../_lib/http";
import { verifyEmailSchema } from "../_lib/schemas";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { token } = parseBody(verifyEmailSchema, await readJson(request));
    return respond(json(200, await verifyEmail(token)));
  } catch (error) {
    return fail(error);
  }
}
