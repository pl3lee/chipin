import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { exportAccount } from "@chipin/core/identity";
import { fail, requireActor, respond } from "../../auth/_lib/http";

export const dynamic = "force-dynamic";

/** Full account export. Pro-only via requirePro(user, "canExport"). */
export async function GET(request: NextRequest) {
  try {
    const actor = await requireActor(request);
    const data = await exportAccount(actor.userId);
    return respond(
      json(200, data, {
        "content-disposition": 'attachment; filename="chipin-account.json"',
        "cache-control": "no-store",
      }),
    );
  } catch (error) {
    return fail(error);
  }
}
