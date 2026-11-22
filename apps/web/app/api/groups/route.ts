import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { createGroupSchema } from "@chipin/contracts";
import { createGroup, listGroups } from "@chipin/core/groups";
import { loadUser } from "@chipin/core/identity";
import { fail, parseBody, readJson, requireActor, requireWrite, respond } from "../auth/_lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireActor(request);
    return respond(json(200, await listGroups(await loadUser(actor.userId))));
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireWrite(request);
    const body = parseBody(createGroupSchema, await readJson(request));
    return respond(json(201, await createGroup(await loadUser(actor.userId), body)));
  } catch (error) {
    return fail(error);
  }
}
