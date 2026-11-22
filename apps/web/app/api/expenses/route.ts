import type { NextRequest } from "next/server";
import { createExpenseSchema, expenseQuerySchema } from "@chipin/contracts";
import { createExpense, listExpenses } from "@chipin/core/expenses";
import { json } from "@chipin/core";
import { handle, parseBody, parseQuery, requireActor } from "./_lib/route";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request);
    const query = parseQuery(expenseQuerySchema, request.nextUrl.searchParams, { booleans: ["includeDeleted"] });
    return json(200, await listExpenses(actor, query));
  });
}

export async function POST(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const input = parseBody(createExpenseSchema, await request.json().catch(() => null));
    return json(201, await createExpense(actor, input));
  });
}
