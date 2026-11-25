import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  badRequest,
  errorResponse,
  resolveActor,
  unauthorized,
  validationError,
  type JsonResponse,
  type RequestContext,
} from "@chipin/core";
import {
  SESSION_COOKIE,
  assertPasswordAuthEnabled,
  assertSimpleAuthEnabled,
  sessionCookieOptions,
} from "@chipin/core/identity";
import type { z } from "zod";

/**
 * Route-handler plumbing shared by the identity-owned endpoints: actor resolution, JSON
 * parsing, error mapping and session cookies. Kept in a private _lib folder so Next never
 * treats it as a route.
 */

/**
 * AUTH_MODE gates. Password endpoints exist only in password mode; /auth/simple only in
 * simple mode. Called before parsing a body so the mode error wins over a validation error.
 */
export function requirePasswordAuth(): void {
  assertPasswordAuthEnabled();
}

export function requireSimpleAuth(): void {
  assertSimpleAuthEnabled();
}

export function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export function clientMeta(request: NextRequest): { ip: string; userAgent: string | null } {
  return { ip: clientIp(request), userAgent: request.headers.get("user-agent") };
}

export interface ResolveOptions {
  scope?: string;
  allow?: ("user" | "agent")[];
}

/** Throws unauthorized() when there is no usable principal. */
export async function requireActor(request: NextRequest, options: ResolveOptions = {}): Promise<RequestContext> {
  const actor = await resolveActor(
    { cookie: request.headers.get("cookie"), authorization: request.headers.get("authorization") },
    options.scope ? { scope: options.scope, allow: options.allow } : { allow: options.allow },
  );
  if (!actor) throw unauthorized();
  return actor;
}

/** Mutations from agents must carry chipin.write; humans always pass. */
export function requireWrite(request: NextRequest): Promise<RequestContext> {
  return requireActor(request, { scope: "chipin.write" });
}

export async function optionalActor(request: NextRequest): Promise<RequestContext | null> {
  try {
    return await resolveActor({
      cookie: request.headers.get("cookie"),
      authorization: request.headers.get("authorization"),
    });
  } catch {
    return null;
  }
}

export function respond(result: JsonResponse): NextResponse {
  return NextResponse.json(result.body as Record<string, unknown> | unknown[], {
    status: result.status,
    headers: result.headers,
  });
}

export function fail(error: unknown): NextResponse {
  const result = errorResponse(error);
  return NextResponse.json(result.body as Record<string, unknown>, { status: result.status });
}

export async function readJson(request: NextRequest): Promise<unknown> {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    throw badRequest("Send a JSON body with content-type: application/json.");
  }
  try {
    return await request.json();
  } catch {
    throw badRequest("That request body is not valid JSON.");
  }
}

export function parseBody<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
      if (!fields[key]) fields[key] = issue.message;
    }
    throw validationError("Check the highlighted fields and try again.", fields);
  }
  return result.data;
}

export function setSessionCookie(response: NextResponse, token: string): NextResponse {
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return response;
}

export function clearSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
  return response;
}

/**
 * Absolute redirect on the public origin.
 *
 * Behind the proxy the Next server sees itself as http://0.0.0.0:3000, so any redirect built from
 * request.nextUrl.origin sends the browser to the container's bind address. PUBLIC_BASE_URL is the
 * only host that is true for both the user's browser and the container.
 */
export function redirectTo(path: string, request: NextRequest): NextResponse {
  const origin = process.env.PUBLIC_BASE_URL?.trim() || request.nextUrl.origin;
  return NextResponse.redirect(new URL(path, origin), { status: 302 });
}
