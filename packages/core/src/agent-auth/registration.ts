import { z } from "zod";
import {
  CLAIM_TTL_MS,
  ID_JAG_ASSERTION_TYPE,
  POST_CLAIM_SCOPES,
  PRE_CLAIM_SCOPES,
  claimUrl,
} from "./config";
import { invalidToken } from "./errors";
import { startClaimAttempt } from "./ceremony";
import {
  createRegistration,
  findRegistrationById,
  findRegistrationByProvider,
  insertAgentEvent,
  markRegistrationExpired,
  setClaimToken,
} from "./repo";
import { randomToken, sha256 } from "../crypto";
import { verifyIdJag } from "./id-jag";
import { mintIdentityAssertion } from "./tokens";
import type { ClaimCeremony, RegisterResult, RegistrationResponse } from "./types";
import type { Registration } from "./repo";

const clientFields = {
  client_name: z.string().trim().max(120).optional(),
  client_version: z.string().trim().max(40).optional(),
};

export const registerIdentitySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("anonymous"), ...clientFields }),
  z.object({ type: z.literal("service_auth"), login_hint: z.string().trim().toLowerCase().email(), ...clientFields }),
  z.object({
    type: z.literal("identity_assertion"),
    assertion_type: z.literal(ID_JAG_ASSERTION_TYPE).optional(),
    assertion: z.string().min(20).max(8000),
    ...clientFields,
  }),
]);
export type RegisterIdentityInput = z.infer<typeof registerIdentitySchema>;

export interface RegisterContext {
  userAgent?: string | null;
  ip?: string | null;
  clientName?: string | null;
  clientVersion?: string | null;
}

interface ClaimBlock {
  claimToken: string;
  claimExpiresAt: Date;
  ceremony: ClaimCeremony;
}

async function issueClaim(registration: Registration, email?: string | null): Promise<ClaimBlock> {
  const claimToken = randomToken(32);
  const claimExpiresAt = new Date(Date.now() + CLAIM_TTL_MS);
  await setClaimToken(registration.id, sha256(claimToken), claimExpiresAt);
  const { ceremony } = await startClaimAttempt(registration, email);
  return { claimToken, claimExpiresAt, ceremony };
}

function claimFields(block: ClaimBlock) {
  return {
    claim_url: claimUrl(),
    claim_token: block.claimToken,
    claim_token_expires: block.claimExpiresAt.toISOString(),
    claim: block.ceremony,
  };
}

function isOpen(registration: Registration): boolean {
  return !registration.revokedAt && registration.status !== "revoked";
}

/**
 * auth.md registration. `anonymous` and `service_auth` open a claim ceremony; `identity_assertion`
 * trusts an upstream ID-JAG and only asks the human to confirm when the delegation is new.
 */
export async function registerIdentity(input: RegisterIdentityInput, ctx: RegisterContext = {}): Promise<RegisterResult> {
  const clientName = input.client_name ?? ctx.clientName ?? null;
  const clientVersion = input.client_version ?? ctx.clientVersion ?? null;

  if (input.type === "anonymous") {
    const registration = await createRegistration({
      type: "anonymous",
      userAgent: ctx.userAgent ?? null,
      clientName,
      clientVersion,
      claimExpiresAt: new Date(Date.now() + CLAIM_TTL_MS),
      metadata: { ip: ctx.ip ?? null },
    });
    const block = await issueClaim(registration);
    const assertion = await mintIdentityAssertion(registration, { scopes: PRE_CLAIM_SCOPES });
    await insertAgentEvent({
      registrationId: registration.id,
      action: "registration.created",
      payload: { type: "anonymous", clientName },
    });
    return {
      kind: "registered",
      body: {
        registration_id: registration.id,
        registration_type: "anonymous",
        identity_assertion: assertion.assertion,
        assertion_expires: assertion.expiresAt.toISOString(),
        pre_claim_scopes: PRE_CLAIM_SCOPES,
        post_claim_scopes: POST_CLAIM_SCOPES,
        ...claimFields(block),
      } satisfies RegistrationResponse,
    };
  }

  if (input.type === "service_auth") {
    const registration = await createRegistration({
      type: "service_auth",
      email: input.login_hint,
      userAgent: ctx.userAgent ?? null,
      clientName,
      clientVersion,
      claimExpiresAt: new Date(Date.now() + CLAIM_TTL_MS),
      metadata: { ip: ctx.ip ?? null },
    });
    const block = await issueClaim(registration, input.login_hint);
    await insertAgentEvent({
      registrationId: registration.id,
      action: "registration.created",
      payload: { type: "service_auth", loginHint: input.login_hint, clientName },
    });
    return {
      kind: "registered",
      body: {
        registration_id: registration.id,
        registration_type: "service_auth",
        post_claim_scopes: POST_CLAIM_SCOPES,
        ...claimFields(block),
      },
    };
  }

  const verification = await verifyIdJag(input.assertion, ctx.ip ?? null);
  if (verification.kind === "login_required") {
    return {
      kind: "login_required",
      body: {
        error: "login_required",
        error_description: verification.message,
        max_age: verification.maxAge,
      },
    };
  }
  const jag = verification.claims;
  const existing = await findRegistrationByProvider(jag.iss, jag.sub);

  if (existing?.status === "active" && existing.userId) {
    const registration = existing;
    const assertion = await mintIdentityAssertion(registration, {
      scopes: POST_CLAIM_SCOPES,
      emailVerified: jag.email_verified === true,
      authTime: jag.auth_time,
    });
    await insertAgentEvent({
      registrationId: registration.id,
      action: "registration.assertion_issued",
      payload: { type: "identity_assertion", provider: jag.iss },
    });
    return {
      kind: "registered",
      body: {
        registration_id: registration.id,
        registration_type: "identity_assertion",
        identity_assertion: assertion.assertion,
        assertion_expires: assertion.expiresAt.toISOString(),
        scopes: POST_CLAIM_SCOPES,
      },
    };
  }

  if (existing && !isOpen(existing)) {
    throw invalidToken("This agent registration was revoked. Register again.");
  }

  // New delegation (or a previous claim that never completed): the human has to confirm the link.
  let registration = existing;
  if (registration) {
    if (registration.claimExpiresAt && registration.claimExpiresAt < new Date()) {
      await markRegistrationExpired(registration.id);
      registration = (await findRegistrationById(registration.id)) ?? registration;
    }
  }
  if (!registration) {
    registration = await createRegistration({
      type: "identity_assertion",
      email: jag.email ?? null,
      userAgent: ctx.userAgent ?? null,
      clientName,
      clientVersion,
      claimExpiresAt: new Date(Date.now() + CLAIM_TTL_MS),
      metadata: { provider: jag.iss, subject: jag.sub, ip: ctx.ip ?? null },
    });
  }
  if (registration.status === "expired") {
    await markRegistrationExpired(registration.id);
  }
  const block = await issueClaim(registration, jag.email ?? null);
  await insertAgentEvent({
    registrationId: registration.id,
    action: "registration.interaction_required",
    payload: { type: "identity_assertion", provider: jag.iss },
  });
  return {
    kind: "interaction_required",
    body: {
      error: "interaction_required",
      error_description:
        "This identity is not linked to a ChipIn account yet. Ask the user to sign in and confirm the code.",
      registration_id: registration.id,
      registration_type: "identity_assertion",
      post_claim_scopes: POST_CLAIM_SCOPES,
      ...claimFields(block),
    },
  };
}
