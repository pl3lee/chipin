import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { declineFriendRequest } from "@chipin/core/friends";
import { loadUser } from "@chipin/core/identity";
import { fail, requireWrite, respond } from "../../../../auth/_lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireWrite(request);
    const { id } = await params;
    return respond(json(200, await declineFriendRequest(await loadUser(actor.userId), id)));
  } catch (error) {
    return fail(error);
  }
}
