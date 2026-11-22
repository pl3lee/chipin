import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import {
  createCategory,
  createCategorySchema,
  listCategories,
} from "@chipin/core/categories";
import { loadUser } from "@chipin/core/identity";
import { fail, parseBody, readJson, requireActor, requireWrite, respond } from "../auth/_lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireActor(request);
    return respond(json(200, await listCategories(await loadUser(actor.userId))));
  } catch (error) {
    return fail(error);
  }
}

/** Custom categories are Pro-only (requirePro "canUseCustomCategories"). */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireWrite(request);
    const body = parseBody(createCategorySchema, await readJson(request));
    return respond(json(201, await createCategory(await loadUser(actor.userId), body)));
  } catch (error) {
    return fail(error);
  }
}
