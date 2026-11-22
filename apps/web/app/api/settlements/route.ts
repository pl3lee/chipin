import type { NextRequest } from "next/server";
import { z } from "zod";
import { createSettlementSchema } from "@chipin/contracts";
import { createSettlement, listSettlements } from "@chipin/core/settlements";
import { json } from "@chipin/core";
import { handle, parseBody, parseQuery, requireActor } from "../expenses/_lib/route";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  groupId: z.string().uuid().optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export async function GET(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request);
    const query = parseQuery(querySchema, request.nextUrl.searchParams);
    return json(200, await listSettlements(actor, query));
  });
}

export async function POST(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const input = parseBody(createSettlementSchema, await request.json().catch(() => null));
    return json(201, await createSettlement(actor, input));
  });
}
