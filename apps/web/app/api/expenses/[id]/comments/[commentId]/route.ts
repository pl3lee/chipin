import type { NextRequest } from "next/server";
import { deleteComment } from "@chipin/core/expenses";
import { json } from "@chipin/core";
import { handle, requireActor } from "../../../_lib/route";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; commentId: string }> };

export async function DELETE(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const { id, commentId } = await context.params;
    return json(200, await deleteComment(actor, id, commentId));
  });
}
