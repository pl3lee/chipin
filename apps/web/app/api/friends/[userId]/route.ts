import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { removeFriend } from "@chipin/core/friends";
import { loadUser } from "@chipin/core/identity";
import { fail, requireWrite, respond } from "../../auth/_lib/http";

export const dynamic = "force-dynamic";

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
  try {
    const actor = await requireWrite(request);
    const { userId } = await params;
    return respond(json(200, await removeFriend(await loadUser(actor.userId), userId)));
  } catch (error) {
    return fail(error);
  }
}
