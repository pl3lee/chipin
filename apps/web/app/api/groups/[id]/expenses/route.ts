import type { NextRequest } from "next/server";
import { expenseQuerySchema } from "@chipin/contracts";
import { listGroupExpenses } from "@chipin/core/expenses";
import { json } from "@chipin/core";
import { handle, parseQuery, requireActor } from "../../../expenses/_lib/route";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request);
    const { id } = await context.params;
    const query = parseQuery(expenseQuerySchema, request.nextUrl.searchParams, {
      booleans: ["includeDeleted"],
    });
    const { groupId: _groupId, scope: _scope, ...rest } = query;
    return json(200, await listGroupExpenses(actor, id, rest));
  });
}
