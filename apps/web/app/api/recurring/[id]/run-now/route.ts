import type { NextRequest } from "next/server";
import { runRecurringNow } from "@chipin/core/recurring";
import { json } from "@chipin/core";
import { handle, requireActor } from "../../../expenses/_lib/route";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const { id } = await context.params;
    return json(201, await runRecurringNow(actor, id));
  });
}
