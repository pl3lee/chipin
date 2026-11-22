import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { downloadAttachment } from "@chipin/core/expenses";
import { errorResponse } from "@chipin/core";
import { requireActor } from "../../expenses/_lib/route";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

function contentDisposition(filename: string): string {
  const safe = filename.replace(/[\r\n"]/g, "_").slice(0, 180) || "attachment";
  const encoded = encodeURIComponent(filename.slice(0, 180));
  return `inline; filename="${safe}"; filename*=UTF-8''${encoded}`;
}

export async function GET(request: NextRequest, context: Params) {
  try {
    const actor = await requireActor(request);
    const { id } = await context.params;
    const file = await downloadAttachment(actor, id);
    return new NextResponse(new Uint8Array(file.data), {
      status: 200,
      headers: {
        "content-type": file.mimeType,
        "content-length": String(file.data.byteLength),
        "content-disposition": contentDisposition(file.filename),
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    const response = errorResponse(error);
    return NextResponse.json(response.body, { status: response.status, headers: response.headers });
  }
}
