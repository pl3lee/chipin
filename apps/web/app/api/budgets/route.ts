import type { NextRequest } from "next/server";
import { createBudgetSchema } from "@chipin/contracts";
import { createBudget, listBudgets } from "@chipin/core/insights";
import { json } from "@chipin/core";
import { handle, parseBody, requireActor } from "../expenses/_lib/route";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request);
    return json(200, { items: await listBudgets(actor), nextCursor: null });
  });
}

export async function POST(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const input = parseBody(createBudgetSchema, await request.json().catch(() => null));
    return json(201, await createBudget(actor, input));
  });
}
