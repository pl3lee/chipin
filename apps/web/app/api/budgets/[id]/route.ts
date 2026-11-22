import type { NextRequest } from "next/server";
import { z } from "zod";
import { createBudgetSchema } from "@chipin/contracts";
import { deleteBudget, updateBudget } from "@chipin/core/insights";
import { json } from "@chipin/core";
import { handle, parseBody, requireActor } from "../../expenses/_lib/route";

export const dynamic = "force-dynamic";

// Not createBudgetSchema.partial(): zod keeps .default() values in partial schemas, which would
// silently reset name/period on every PATCH.
const updateSchema = createBudgetSchema.extend({
  name: z.string().trim().min(1).max(80).optional(),
  groupId: z.string().uuid().nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  amountMinor: z.number().int().positive().optional(),
  currency: z.string().length(3).optional(),
  period: z.enum(["weekly", "monthly", "yearly"]).optional(),
  startsOn: z.string().optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const { id } = await context.params;
    const input = parseBody(updateSchema, await request.json().catch(() => null));
    return json(200, await updateBudget(actor, id, input));
  });
}

export async function DELETE(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const { id } = await context.params;
    return json(200, await deleteBudget(actor, id));
  });
}
