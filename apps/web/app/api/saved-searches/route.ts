import type { NextRequest } from "next/server";
import { z } from "zod";
import { createSavedSearchSchema } from "@chipin/contracts";
import { createSavedSearch, deleteSavedSearch, listSavedSearches } from "@chipin/core/search";
import { badRequest, json } from "@chipin/core";
import { handle, parseBody, requireActor } from "../expenses/_lib/route";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request);
    return json(200, { items: await listSavedSearches(actor), nextCursor: null });
  });
}

export async function POST(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const input = parseBody(createSavedSearchSchema, await request.json().catch(() => null));
    return json(201, await createSavedSearch(actor, input));
  });
}

export async function DELETE(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request, { mutation: true });
    const fromQuery = request.nextUrl.searchParams.get("id");
    const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
    const id = fromQuery ?? (typeof body?.id === "string" ? body.id : null);
    if (!id) throw badRequest("Pass the saved search id as ?id= or in the JSON body");
    parseBody(z.object({ id: z.string().uuid() }), { id });
    return json(200, await deleteSavedSearch(actor, id));
  });
}
