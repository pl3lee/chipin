import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { updateMemberSchema } from "@chipin/contracts";
import { removeMember, updateMember } from "@chipin/core/groups";
import { loadUser } from "@chipin/core/identity";
import { fail, parseBody, readJson, requireWrite, respond } from "../../../../auth/_lib/http";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; memberId: string }> },
) {
  try {
    const actor = await requireWrite(request);
    const { id, memberId } = await params;
    const body = parseBody(updateMemberSchema, await readJson(request));
    return respond(
      json(200, await updateMember({ actor: await loadUser(actor.userId), groupId: id, memberId, ...body })),
    );
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; memberId: string }> },
) {
  try {
    const actor = await requireWrite(request);
    const { id, memberId } = await params;
    return respond(json(200, await removeMember({ actor: await loadUser(actor.userId), groupId: id, memberId })));
  } catch (error) {
    return fail(error);
  }
}
