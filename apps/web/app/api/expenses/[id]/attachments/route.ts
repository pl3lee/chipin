import type { NextRequest } from "next/server";
import { badRequest, validationError } from "@chipin/core";
import { createAttachment, MAX_ATTACHMENT_BYTES } from "@chipin/core/expenses";
import { json } from "@chipin/core";
import { handle, requireActor } from "../../_lib/route";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** multipart/form-data with a single "file" part: image/* or application/pdf, max 10 MB. */
export async function POST(request: NextRequest, context: Params) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const { id } = await context.params;
    const form = await request.formData().catch(() => null);
    if (!form) throw badRequest("Send multipart/form-data with a file field");
    const entry = form.get("file") ?? form.get("attachment");
    if (!entry || typeof entry === "string") throw validationError("Attach a file", { file: "required" });
    if (typeof entry.size === "number" && entry.size > MAX_ATTACHMENT_BYTES) {
      throw validationError("Attachments are limited to 10 MB", { file: "too large" });
    }
    const data = new Uint8Array(await entry.arrayBuffer());
    const attachment = await createAttachment(actor, id, {
      data,
      mimeType: entry.type || "application/octet-stream",
      filename: entry.name || "receipt",
      sizeBytes: data.byteLength,
    });
    return json(201, attachment);
  });
}
