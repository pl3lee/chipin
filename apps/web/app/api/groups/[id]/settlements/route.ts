import type { NextRequest } from "next/server";
import { z } from "zod";
import { listGroupSettlements } from "@chipin/core/settlements";
import { json } from "@chipin/core";
import { handle, parseQuery, requireActor } from "../../../expenses/_lib/route";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request);
    const { id } = await context.params;
    const query = parseQuery(querySchema, request.nextUrl.searchParams);
    return json(200, await listGroupSettlements(actor, id, query));
  });
}
