import type { User } from "@chipin/db";

export interface RequestContext {
  kind: "user" | "agent";
  userId: string;
  user: User;
  sessionId: string | null;
  scopes: string[];
  registrationId: string | null;
  agentTokenId?: string;
}

export interface AuthedContext extends RequestContext {
  kind: "user";
  sessionId: string;
}

export function isHuman(ctx: RequestContext): ctx is AuthedContext {
  return ctx.kind === "user";
}

export function requireHuman(ctx: RequestContext): AuthedContext {
  if (ctx.kind !== "user") {
    throw new Error("This action requires a signed-in human");
  }
  return ctx as AuthedContext;
}

export function hasScope(ctx: RequestContext, scope: string): boolean {
  return ctx.scopes.includes("*") || ctx.scopes.includes(scope);
}
