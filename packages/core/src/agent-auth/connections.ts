import type { AgentClaimViewDTO, AgentConnectionDTO, AgentConnectionDTO as ConnectionDTO, UserSummary } from "@chipin/contracts";
import type { AgentRegistration } from "@chipin/db";
import { eq } from "drizzle-orm";
import { agentRegistrations, users } from "@chipin/db";
import { getDb } from "../db";
import { toUserSummary } from "../auth/index";
import {
  countAgentEventsByRegistration,
  listAgentEvents,
  listRegistrationsForUser,
  type Registration,
} from "./repo";
import { PRE_CLAIM_SCOPES } from "./config";

export type AgentRegistrationType = AgentRegistration["type"];
export type AgentRegistrationStatus = AgentRegistration["status"];

export interface AgentContextDTO {
  registrationId: string;
  registrationType: AgentRegistrationType;
  status: AgentRegistrationStatus;
  clientName: string | null;
  scopes: string[];
  claimed: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  user: UserSummary;
}

export function activeScopes(registration: Pick<Registration, "status" | "userId" | "scopePreClaim" | "scopePostClaim">): string[] {
  return registration.status === "active" && registration.userId ? registration.scopePostClaim : registration.scopePreClaim;
}

function statusFor(registration: Registration): AgentConnectionDTO["status"] {
  if (registration.revokedAt || registration.status === "revoked") return "revoked";
  if (registration.status === "pending_claim" && registration.claimExpiresAt && registration.claimExpiresAt < new Date()) {
    return "expired";
  }
  return registration.status;
}

/** Connections page data: one row per registration the signed-in human owns. */
export async function listAgentConnections(userId: string): Promise<ConnectionDTO[]> {
  const registrations = await listRegistrationsForUser(userId);
  const ids = registrations.map((row) => row.id);
  const [totals, actions] = await Promise.all([
    countAgentEventsByRegistration(ids),
    Promise.all(registrations.map((row) => listAgentEvents(row.id, 5))),
  ]);
  return registrations.map((row, index) => ({
    id: row.id,
    type: row.type,
    status: statusFor(row),
    clientName: row.clientName,
    userAgent: row.userAgent,
    scopes: row.status === "active" ? row.scopePostClaim : row.scopePreClaim,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    claimExpiresAt: row.claimExpiresAt?.toISOString() ?? null,
    totalCalls: totals.get(row.id) ?? 0,
    recentActions: (actions[index] ?? []).map((event) => ({
      id: event.id,
      action: event.action,
      tool: event.tool,
      createdAt: event.createdAt.toISOString(),
    })),
  }));
}

export async function agentContext(registrationId: string, userId: string): Promise<AgentContextDTO | null> {
  const [row] = await getDb()
    .select({ registration: agentRegistrations, user: users })
    .from(agentRegistrations)
    .innerJoin(users, eq(users.id, agentRegistrations.userId))
    .where(eq(agentRegistrations.id, registrationId))
    .limit(1);
  if (!row || row.user.id !== userId) return null;
  return {
    registrationId: row.registration.id,
    registrationType: row.registration.type,
    status: row.registration.status,
    clientName: row.registration.clientName,
    scopes: row.registration.status === "active" ? row.registration.scopePostClaim : row.registration.scopePreClaim,
    claimed: row.registration.status === "active" && Boolean(row.registration.userId),
    createdAt: row.registration.createdAt.toISOString(),
    lastUsedAt: row.registration.lastUsedAt?.toISOString() ?? null,
    user: toUserSummary(row.user),
  };
}

export function isPreClaimOnly(scopes: string[]): boolean {
  return scopes.length === PRE_CLAIM_SCOPES.length && scopes.every((scope, index) => scope === PRE_CLAIM_SCOPES[index]);
}

export type { AgentClaimViewDTO };
