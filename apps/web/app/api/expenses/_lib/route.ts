import { NextResponse, type NextRequest } from "next/server";
import type { ZodType } from "zod";
import { errorResponse, json, unauthorized, validationError, type JsonResponse } from "@chipin/core";
import { resolveActor, type RequestContext } from "@chipin/core/auth";

export interface ActorOptions {
  /** Mutations require the agent chipin.write scope. */
  mutation?: boolean;
  /** Override the scope (defaults to chipin.read / chipin.write). */
  scope?: string | string[];
}

/** Resolve the session cookie / bearer token. Never trust a client-supplied user id. */
export async function requireActor(request: NextRequest, options: ActorOptions = {}): Promise<RequestContext> {
  const scope = options.scope ?? (options.mutation ? "chipin.write" : "chipin.read");
  const actor = await resolveActor(
    {
      cookie: request.headers.get("cookie"),
      authorization: request.headers.get("authorization"),
    },
    { scope },
  );
  if (!actor) throw unauthorized();
  return actor;
}

export function respond(result: JsonResponse | NextResponse): NextResponse {
  if (result instanceof NextResponse) return result;
  return NextResponse.json(result.body ?? null, { status: result.status, headers: result.headers });
}

/** Turn AppError into the shared error envelope returned by every handler. */
export async function handle(fn: () => Promise<JsonResponse | NextResponse>): Promise<NextResponse> {
  try {
    return respond(await fn());
  } catch (error) {
    return respond(errorResponse(error));
  }
}

function issuesToFields(issues: readonly { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map((part) => String(part)).join(".") || "body";
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}

export function parseBody<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = issuesToFields(result.error.issues);
    throw validationError(result.error.issues[0]?.message ?? "Invalid request body", fields);
  }
  return result.data;
}

export interface QueryOptions {
  /** Query-string keys whose "true"/"false" text should become booleans. */
  booleans?: string[];
}

export function parseQuery<T>(schema: ZodType<T>, params: URLSearchParams, options: QueryOptions = {}): T {
  const booleans = new Set(options.booleans ?? []);
  const object: Record<string, string | boolean> = {};
  for (const key of new Set(params.keys())) {
    const raw = params.get(key) ?? "";
    if (raw === "") continue;
    object[key] = booleans.has(key) ? raw === "true" : raw;
  }
  const result = schema.safeParse(object);
  if (!result.success) {
    throw validationError(result.error.issues[0]?.message ?? "Invalid query string", issuesToFields(result.error.issues));
  }
  return result.data;
}

export { json };
export type { JsonResponse, RequestContext };
