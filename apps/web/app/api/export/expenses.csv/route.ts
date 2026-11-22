import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { exportExpensesCsv } from "@chipin/core/export";
import { errorResponse } from "@chipin/core";
import { requireActor } from "../../expenses/_lib/route";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireActor(request);
    const { filename, csv } = await exportExpensesCsv(actor);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    const response = errorResponse(error);
    return NextResponse.json(response.body, { status: response.status, headers: response.headers });
  }
}
