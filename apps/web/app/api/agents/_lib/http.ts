import { NextResponse } from "next/server";
import { errorResponse, unauthorized, type RequestContext, resolveActor } from "@chipin/core";

export const dynamic = "force-dynamic";

/** Resolve a human session from the request; throws 401 when the caller is not signed in. */
export async function humanActor(req: Request): Promise<RequestContext> {
  const actor = await resolveActor(
    { cookie: req.headers.get("cookie"), authorization: req.headers.get("authorization") },
    { allow: ["user"] },
  );
  if (!actor) throw unauthorized();
  return actor;
}

/** Resolve an agent bearer token from the request; throws 401 when it is missing or invalid. */
export async function agentActor(req: Request, scope?: string): Promise<RequestContext> {
  const actor = await resolveActor(
    { cookie: req.headers.get("cookie"), authorization: req.headers.get("authorization") },
    { allow: ["agent"], scope },
  );
  if (!actor) throw unauthorized("This endpoint requires an agent bearer token");
  return actor;
}

export function errorJson(error: unknown): NextResponse {
  const { status, body } = errorResponse(error);
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export function dataJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export function zodFields(error: { issues: { path: PropertyKey[]; message: string }[] }): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) fields[issue.path.map(String).join(".") || "body"] = issue.message;
  return fields;
}
