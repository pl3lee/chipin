import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { updateGroupSchema } from "@chipin/contracts";
import { archiveGroup, getGroup, updateGroup } from "@chipin/core/groups";
import { loadUser } from "@chipin/core/identity";
import { fail, parseBody, readJson, requireActor, requireWrite, respond } from "../../auth/_lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireActor(request);
    const { id } = await params;
    return respond(json(200, await getGroup(actor.userId, id)));
  } catch (error) {
    return fail(error);
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireWrite(request);
    const { id } = await params;
    const body = parseBody(updateGroupSchema, await readJson(request));
    return respond(json(200, await updateGroup(await loadUser(actor.userId), id, body)));
  } catch (error) {
    return fail(error);
  }
}

/** DELETE archives: nothing is destroyed, the group just stops showing up in daily use. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireWrite(request);
    const { id } = await params;
    return respond(json(200, await archiveGroup(await loadUser(actor.userId), id)));
  } catch (error) {
    return fail(error);
  }
}
