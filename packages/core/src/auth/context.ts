import type { RequestContext } from "./types";
import { eq, and, isNull, gt } from "drizzle-orm";
import { agentTokens, agentRegistrations, sessions, users } from "@chipin/db";
import { getDb } from "../db";
import { sha256 } from "../crypto";
import { unauthorized } from "../errors";

export const SESSION_COOKIE = "chipin_session";
export const SESSION_TTL_DAYS = 30;

export function parseCookies(header: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const chunk of header.split(";")) {
    const index = chunk.indexOf("=");
    if (index === -1) continue;
    const key = chunk.slice(0, index).trim();
    const value = chunk.slice(index + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function bearerFrom(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

export interface ResolveOptions {
  /** Reject agent tokens that lack this scope. */
  scope?: string | string[];
  /** Restrict to a session (human) principal. */
  allow?: ("user" | "agent")[];
}

/**
 * Resolve an actor from a raw request: session cookie for humans, bearer token for agents.
 * Every route handler and MCP tool funnels through this so authorization stays in one place.
 */
export async function resolveActor(
  headers: { cookie?: string | null; authorization?: string | null },
  options: ResolveOptions = {},
): Promise<RequestContext | null> {
  const allow = options.allow ?? ["user", "agent"];
  const db = getDb();

  if (allow.includes("user")) {
    const token = parseCookies(headers.cookie)[SESSION_COOKIE];
    if (token) {
      const [row] = await db
        .select({ session: sessions, user: users })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date())))
        .limit(1);
      if (row) {
        return {
          kind: "user",
          userId: row.user.id,
          user: row.user,
          sessionId: row.session.id,
          scopes: ["*"],
          registrationId: null,
        };
      }
    }
  }

  if (allow.includes("agent")) {
    const token = bearerFrom(headers.authorization);
    if (token) {
      const [row] = await db
        .select({ token: agentTokens, registration: agentRegistrations, user: users })
        .from(agentTokens)
        .innerJoin(agentRegistrations, eq(agentRegistrations.id, agentTokens.registrationId))
        .leftJoin(users, eq(users.id, agentTokens.userId))
        .where(
          and(
            eq(agentTokens.tokenHash, sha256(token)),
            isNull(agentTokens.revokedAt),
            isNull(agentRegistrations.revokedAt),
            gt(agentTokens.expiresAt, new Date()),
          ),
        )
        .limit(1);
      if (row) {
        const required = options.scope ? (Array.isArray(options.scope) ? options.scope : [options.scope]) : [];
        const missing = required.filter((scope) => !row.token.scopes.includes(scope));
        if (missing.length > 0) {
          throw unauthorized(`Agent token is missing scope: ${missing.join(", ")}`);
        }
        if (!row.user) return null;
        return {
          kind: "agent",
          userId: row.user.id,
          user: row.user,
          sessionId: null,
          scopes: row.token.scopes,
          registrationId: row.registration.id,
          agentTokenId: row.token.id,
        };
      }
    }
  }

  return null;
}
