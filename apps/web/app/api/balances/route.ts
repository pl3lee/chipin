import type { NextRequest } from "next/server";
import { z } from "zod";
import { getBalances } from "@chipin/core/balances";
import { json } from "@chipin/core";
import { handle, parseQuery, requireActor } from "../expenses/_lib/route";

export const dynamic = "force-dynamic";

const querySchema = z.object({ groupId: z.string().uuid().optional() });

export async function GET(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request);
    const query = parseQuery(querySchema, request.nextUrl.searchParams);
    return json(200, await getBalances(actor, { groupId: query.groupId ?? null }));
  });
}
