import type { NextRequest } from "next/server";
import { badRequest } from "@chipin/core";
import { addComment } from "@chipin/core/expenses";
import { json } from "@chipin/core";
import { handle, requireActor } from "../../_lib/route";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const { id } = await context.params;
    const body = (await request.json().catch(() => null)) as { body?: unknown } | null;
    if (!body || typeof body.body !== "string") throw badRequest("Send a JSON object with a body string");
    return json(201, await addComment(actor, id, body.body));
  });
}
