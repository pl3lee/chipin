import type { NextRequest } from "next/server";
import { z } from "zod";
import { markNotificationsRead } from "@chipin/core/notifications";
import { json } from "@chipin/core";
import { handle, parseBody, requireActor } from "../../expenses/_lib/route";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ ids: z.array(z.string().uuid()).max(100).optional() }).default({});

export async function POST(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const body = parseBody(bodySchema, (await request.json().catch(() => ({}))) ?? {});
    return json(200, await markNotificationsRead(actor, body.ids));
  });
}
