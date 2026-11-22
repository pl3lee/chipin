import type { NextRequest } from "next/server";
import { json } from "@chipin/core";
import { addMemberSchema } from "@chipin/contracts";
import { addMember } from "@chipin/core/groups";
import { loadUser } from "@chipin/core/identity";
import { fail, parseBody, readJson, requireWrite, respond } from "../../../auth/_lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireWrite(request);
    const { id } = await params;
    const body = parseBody(addMemberSchema, await readJson(request));
    return respond(json(201, await addMember(await loadUser(actor.userId), id, body)));
  } catch (error) {
    return fail(error);
  }
}
