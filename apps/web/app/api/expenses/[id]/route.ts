import type { NextRequest } from "next/server";
import { updateExpenseSchema } from "@chipin/contracts";
import { deleteExpense, getExpense, updateExpense } from "@chipin/core/expenses";
import { json } from "@chipin/core";
import { handle, parseBody, requireActor } from "../_lib/route";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request);
    const { id } = await context.params;
    return json(200, await getExpense(actor, id));
  });
}

export async function PATCH(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const { id } = await context.params;
    const input = parseBody(updateExpenseSchema, await request.json().catch(() => null));
    return json(200, await updateExpense(actor, id, input));
  });
}

export async function DELETE(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const { id } = await context.params;
    return json(200, await deleteExpense(actor, id));
  });
}
