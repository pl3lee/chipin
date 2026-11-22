import type { NextRequest } from "next/server";
import { insightsQuerySchema } from "@chipin/contracts";
import { getInsights } from "@chipin/core/insights";
import { json } from "@chipin/core";
import { handle, parseQuery, requireActor } from "../expenses/_lib/route";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request);
    const query = parseQuery(insightsQuerySchema, request.nextUrl.searchParams);
    return json(200, await getInsights(actor, query));
  });
}
