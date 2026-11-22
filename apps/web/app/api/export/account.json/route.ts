import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { exportAccount } from "@chipin/core/export";
import { errorResponse } from "@chipin/core";
import { requireActor } from "../../expenses/_lib/route";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireActor(request);
    const payload = await exportAccount(actor);
    const filename = `chipin-account-${new Date().toISOString().slice(0, 10)}.json`;
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    const response = errorResponse(error);
    return NextResponse.json(response.body, { status: response.status, headers: response.headers });
  }
}
