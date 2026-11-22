import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import {
  deleteCategory,
  updateCategory,
  updateCategorySchema,
} from "@chipin/core/categories";
import { loadUser } from "@chipin/core/identity";
import { fail, parseBody, readJson, requireWrite, respond } from "../../auth/_lib/http";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireWrite(request);
    const { id } = await params;
    const body = parseBody(updateCategorySchema, await readJson(request));
    return respond(json(200, await updateCategory(await loadUser(actor.userId), id, body)));
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireWrite(request);
    const { id } = await params;
    return respond(json(200, await deleteCategory(await loadUser(actor.userId), id)));
  } catch (error) {
    return fail(error);
  }
}
