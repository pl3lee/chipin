import type { NextRequest } from "next/server";
import { z } from "zod";
import { listActivity } from "@chipin/core/activity";
import { json } from "@chipin/core";
import { handle, parseQuery, requireActor } from "../expenses/_lib/route";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export async function GET(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request);
    const query = parseQuery(querySchema, request.nextUrl.searchParams);
    return json(200, await listActivity(actor, query));
  });
}
