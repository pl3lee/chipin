import type { NextRequest } from "next/server";
import { listNotifications } from "@chipin/core/notifications";
import { json } from "@chipin/core";
import { handle, requireActor } from "../expenses/_lib/route";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request);
    return json(200, await listNotifications(actor));
  });
}
