import type { NextRequest } from "next/server";
import { z } from "zod";
import { createExpenseSchema } from "@chipin/contracts";
import { deleteRecurring, getRecurring, updateRecurring } from "@chipin/core/recurring";
import { json } from "@chipin/core";
import { handle, parseBody, requireActor } from "../../expenses/_lib/route";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  frequency: z.enum(["daily", "weekly", "monthly", "yearly"]).optional(),
  interval: z.number().int().min(1).max(365).optional(),
  endDate: z.string().datetime({ offset: true }).nullable().optional(),
  paused: z.boolean().optional(),
  template: createExpenseSchema.optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request);
    const { id } = await context.params;
    return json(200, await getRecurring(actor, id));
  });
}

export async function PATCH(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const { id } = await context.params;
    const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const input = parseBody(updateSchema, raw);
    // Also accept the template fields at the top level, minus the schedule keys.
    if (!input.template && raw && ("description" in raw || "amountMinor" in raw)) {
      input.template = parseBody(createExpenseSchema, raw);
    }
    return json(200, await updateRecurring(actor, id, input));
  });
}

export async function DELETE(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const { id } = await context.params;
    return json(200, await deleteRecurring(actor, id));
  });
}
