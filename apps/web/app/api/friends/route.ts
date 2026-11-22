import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { addFriendSchema } from "@chipin/contracts";
import { listFriends, sendFriendRequest } from "@chipin/core/friends";
import { loadUser } from "@chipin/core/identity";
import { fail, parseBody, readJson, requireActor, requireWrite, respond } from "../auth/_lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireActor(request);
    return respond(json(200, await listFriends(await loadUser(actor.userId))));
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireWrite(request);
    const body = parseBody(addFriendSchema, await readJson(request));
    return respond(json(200, await sendFriendRequest(await loadUser(actor.userId), body)));
  } catch (error) {
    return fail(error);
  }
}
