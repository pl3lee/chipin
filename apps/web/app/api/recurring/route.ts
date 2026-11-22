import type { NextRequest } from "next/server";
import { z } from "zod";
import { createExpenseSchema } from "@chipin/contracts";
import { createRecurring, listRecurring } from "@chipin/core/recurring";
import { json } from "@chipin/core";
import { handle, parseBody, requireActor } from "../expenses/_lib/route";

export const dynamic = "force-dynamic";

const createSchema = createExpenseSchema.extend({
  frequency: z.enum(["daily", "weekly", "monthly", "yearly"]),
  interval: z.number().int().min(1).max(365).default(1),
  endDate: z.string().datetime({ offset: true }).nullable().optional(),
  paused: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request);
    return json(200, { items: await listRecurring(actor), nextCursor: null });
  });
}

export async function POST(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const parsed = parseBody(createSchema, await request.json().catch(() => null));
    const { frequency, interval, endDate, paused, ...template } = parsed;
    return json(201, await createRecurring(actor, { template, frequency, interval, endDate, paused }));
  });
}
