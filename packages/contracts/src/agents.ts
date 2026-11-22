import { z } from "zod";

export interface AgentConnectionDTO {
  id: string;
  type: "anonymous" | "service_auth" | "identity_assertion";
  status: "pending_claim" | "active" | "revoked" | "expired";
  clientName: string | null;
  userAgent: string | null;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  claimExpiresAt: string | null;
  totalCalls: number;
  recentActions: { id: string; action: string; tool: string | null; createdAt: string }[];
}

export interface AgentClaimViewDTO {
  registrationId: string;
  status: "pending" | "completed" | "expired" | "cancelled";
  clientName: string | null;
  requestedScopes: string[];
  emailHint: string | null;
  expiresAt: string;
  userCodeRequired: boolean;
  alreadyClaimedBy: { id: string; name: string } | null;
}

export const completeClaimSchema = z.object({
  attemptToken: z.string().min(10),
  userCode: z.string().regex(/^[0-9]{6}$/),
});
export type CompleteClaimInput = z.infer<typeof completeClaimSchema>;

export interface DeviceFlowInstructions {
  verificationUri: string;
  userCode: string;
  expiresIn: number;
  interval: number;
}
