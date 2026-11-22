import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { agentClaimAttempts, agentRegistrations, agentTokens, agentEvents, users } from "@chipin/db";
import { getDb } from "../src/db";
import { migrateDatabase } from "@chipin/db";
import { resolveActor } from "../src/auth/context";
import { SignJWT } from "jose";
import {
  completeClaim,
  getClaimView,
  jwtBearerGrant,
  listAgentConnections,
  pollClaim,
  registerIdentity,
  revokeAccessToken,
  revokeAgentRegistration,
  startClaim,
  type RegisterResult,
} from "../src/agent-auth/index";

process.env.DATABASE_URL ??= "postgres://chipin:chipin@localhost:55432/chipin";
process.env.PUBLIC_BASE_URL = "http://localhost:8788";
process.env.SESSION_SECRET = "test-session-secret-please-change-32-chars";
process.env.AGENT_ID_JAG_HS256_SECRET = "test-id-jag-secret-please-change-32-chars";

const db = getDb();
const createdRegistrations: string[] = [];
let userId = "";
const userEmail = `agent-auth-test-${Date.now()}@example.com`;

function track(result: RegisterResult): RegisterResult {
  if (result.kind !== "login_required") createdRegistrations.push(result.body.registration_id);
  return result;
}

function attemptTokenOf(result: RegisterResult): string {
  if (result.kind === "login_required") throw new Error("expected a registration");
  const uri = result.body.claim?.verification_uri;
  if (!uri) throw new Error("expected a claim block");
  const token = new URL(uri).searchParams.get("claim_attempt_token");
  if (!token) throw new Error("verification_uri has no claim_attempt_token");
  return token;
}

async function mintIdJag(overrides: Record<string, unknown> = {}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    email: userEmail,
    email_verified: true,
    auth_time: now,
    ...overrides,
  };
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer("https://provider.example.com")
    .setAudience("http://localhost:8788/")
    .setSubject("provider-subject-1")
    .setJti(`jag-${Math.random()}`)
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(new TextEncoder().encode(process.env.AGENT_ID_JAG_HS256_SECRET));
}

beforeAll(async () => {
  const folder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "drizzle");
  await migrateDatabase(db, folder);
  const [user] = await db
    .insert(users)
    .values({ name: "Agent Tester", email: userEmail })
    .returning();
  if (!user) throw new Error("failed to create test user");
  userId = user.id;
});

afterEach(async () => {
  const ids = createdRegistrations.splice(0);
  if (ids.length > 0) {
    await db.delete(agentEvents).where(inArray(agentEvents.registrationId, ids));
    await db.delete(agentTokens).where(inArray(agentTokens.registrationId, ids));
    await db.delete(agentClaimAttempts).where(inArray(agentClaimAttempts.registrationId, ids));
    await db.delete(agentRegistrations).where(inArray(agentRegistrations.id, ids));
  }
});

afterAll(async () => {
  if (userId) await db.delete(users).where(inArray(users.id, [userId]));
  await db.$client.end({ timeout: 5 });
});

describe("agent auth: register → claim → token → revoke", () => {
  it("walks the whole happy path and binds the agent to the human", async () => {
    const registration = track(await registerIdentity({ type: "anonymous" }, { userAgent: "vitest" }));
    expect(registration.kind).toBe("registered");
    if (registration.kind !== "registered") return;

    expect(registration.body.registration_id).toMatch(/[0-9a-f-]{36}/);
    expect(registration.body.pre_claim_scopes).toEqual(["chipin.read"]);
    expect(registration.body.post_claim_scopes).toContain("chipin.write");
    expect(registration.body.claim?.user_code).toMatch(/^[0-9]{6}$/);
    expect(registration.body.claim?.interval).toBe(5);
    expect(registration.body.claim?.expires_in).toBe(600);
    expect(registration.body.claim_token).toBeTruthy();
    expect(registration.body.identity_assertion).toBeTruthy();

    const attemptToken = attemptTokenOf(registration);
    const view = await getClaimView(attemptToken);
    expect(view?.status).toBe("pending");
    expect(view?.userCodeRequired).toBe(true);
    expect(view?.requestedScopes).toContain("chipin.write");
    // The view must never carry the code or a token.
    expect(JSON.stringify(view)).not.toContain(registration.body.claim?.user_code ?? "never");

    const claimed = await completeClaim({ attemptToken, userCode: registration.body.claim!.user_code, userId });
    expect(claimed.registrationId).toBe(registration.body.registration_id);

    // Replaying the same attempt is a conflict, not a second claim.
    await expect(
      completeClaim({ attemptToken, userCode: registration.body.claim!.user_code, userId }),
    ).rejects.toMatchObject({ code: "conflict" });

    const granted = await pollClaim(registration.body.claim_token!);
    expect(granted.kind).toBe("token");
    if (granted.kind !== "token") return;
    expect(granted.body.token_type).toBe("Bearer");
    expect(granted.body.expires_in).toBe(3600);
    expect(granted.body.scope).toBe("chipin.read chipin.write chipin.profile");
    expect(granted.body.identity_assertion).toBeTruthy();

    const actor = await resolveActor({ authorization: `Bearer ${granted.body.access_token}` });
    expect(actor?.kind).toBe("agent");
    expect(actor?.userId).toBe(userId);
    expect(actor?.registrationId).toBe(registration.body.registration_id);

    const connections = await listAgentConnections(userId);
    const row = connections.find((connection) => connection.id === registration.body.registration_id);
    expect(row?.status).toBe("active");
    expect(row?.scopes).toEqual(["chipin.read", "chipin.write", "chipin.profile"]);
    expect(row?.totalCalls).toBeGreaterThan(0);
    expect(row?.recentActions.length).toBeGreaterThan(0);

    expect(await revokeAccessToken(granted.body.access_token)).toBe(true);
    expect(await resolveActor({ authorization: `Bearer ${granted.body.access_token}` })).toBeNull();
    // Unknown tokens do not leak existence.
    expect(await revokeAccessToken("not-a-real-token")).toBe(false);
  });

  it("rejects a wrong user code without burning the attempt", async () => {
    const registration = track(await registerIdentity({ type: "anonymous" }));
    if (registration.kind !== "registered") return;
    const attemptToken = attemptTokenOf(registration);
    await expect(completeClaim({ attemptToken, userCode: "000000", userId })).rejects.toMatchObject({
      code: "invalid_grant",
    });
    const view = await getClaimView(attemptToken);
    expect(view?.status).toBe("pending");
    const ok = await completeClaim({
      attemptToken,
      userCode: registration.body.claim!.user_code,
      userId,
    });
    expect(ok.registrationId).toBe(registration.body.registration_id);
  });

  it("expires a user code, then mints a fresh one for the same claim window", async () => {
    const registration = track(await registerIdentity({ type: "anonymous" }));
    if (registration.kind !== "registered") return;
    const attemptToken = attemptTokenOf(registration);
    const [attempt] = await db
      .select()
      .from(agentClaimAttempts)
      .where(inArray(agentClaimAttempts.registrationId, [registration.body.registration_id]));
    await db
      .update(agentClaimAttempts)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(inArray(agentClaimAttempts.id, [attempt!.id]));

    const polled = await pollClaim(registration.body.claim_token!);
    expect(polled.kind).toBe("expired_token");

    const refreshed = await startClaim({ claim_token: registration.body.claim_token! });
    expect(refreshed.status).toBe("initiated");
    expect(refreshed.claim_attempt.user_code).toMatch(/^[0-9]{6}$/);
    expect(refreshed.claim_attempt.verification_uri).not.toBe(registration.body.claim!.verification_uri);

    const freshToken = new URL(refreshed.claim_attempt.verification_uri).searchParams.get("claim_attempt_token")!;
    const done = await completeClaim({ attemptToken: freshToken, userCode: refreshed.claim_attempt.user_code, userId });
    expect(done.registrationId).toBe(registration.body.registration_id);
  });

  it("returns 410 claim_expired once the 24h registration window closes", async () => {
    const registration = track(await registerIdentity({ type: "anonymous" }));
    if (registration.kind !== "registered") return;
    await db
      .update(agentRegistrations)
      .set({ claimExpiresAt: new Date(Date.now() - 1000) })
      .where(inArray(agentRegistrations.id, [registration.body.registration_id]));

    await expect(startClaim({ claim_token: registration.body.claim_token! })).rejects.toMatchObject({
      code: "claim_expired",
      status: 410,
    });
    const polled = await pollClaim(registration.body.claim_token!);
    expect(polled.kind).toBe("expired_token");
  });

  it("backs off with slow_down when the agent polls too fast", async () => {
    const registration = track(await registerIdentity({ type: "anonymous" }));
    if (registration.kind !== "registered") return;
    const first = await pollClaim(registration.body.claim_token!);
    expect(first.kind).toBe("authorization_pending");
    const second = await pollClaim(registration.body.claim_token!);
    expect(second.kind).toBe("slow_down");
    if (second.kind === "slow_down") expect(second.interval).toBe(5);
  });

  it("revokes a registration, its tokens and its pending claim", async () => {
    const registration = track(await registerIdentity({ type: "anonymous" }));
    if (registration.kind !== "registered") return;
    const attemptToken = attemptTokenOf(registration);
    await completeClaim({ attemptToken, userCode: registration.body.claim!.user_code, userId });
    const granted = await pollClaim(registration.body.claim_token!);
    if (granted.kind !== "token") throw new Error("expected a token");

    await revokeAgentRegistration(registration.body.registration_id, userId);

    expect(await resolveActor({ authorization: `Bearer ${granted.body.access_token}` })).toBeNull();
    await expect(jwtBearerGrant(granted.body.identity_assertion!)).rejects.toMatchObject({ code: "invalid_grant" });
    const view = await getClaimView(attemptToken);
    expect(view?.status).toBe("cancelled");
    // The claim token is dead too; the token endpoint answers invalid_grant, not "unknown".
    await expect(pollClaim(registration.body.claim_token!)).rejects.toMatchObject({ code: "invalid_grant" });
    // Another user gets a 404: ownership of someone else's connection is not disclosed.
    await expect(
      revokeAgentRegistration(registration.body.registration_id, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("agent auth: jwt-bearer grant", () => {
  it("exchanges the identity assertion and supersedes the pre-claim one after claiming", async () => {
    const registration = track(await registerIdentity({ type: "anonymous" }));
    if (registration.kind !== "registered") return;
    const preClaim = registration.body.identity_assertion!;

    const preClaimToken = await jwtBearerGrant(preClaim);
    expect(preClaimToken.body.scope).toBe("chipin.read");
    // Pre-claim tokens are not bound to a human, so they cannot act on anyone's data yet.
    expect(await resolveActor({ authorization: `Bearer ${preClaimToken.body.access_token}` })).toBeNull();

    const attemptToken = attemptTokenOf(registration);
    await completeClaim({ attemptToken, userCode: registration.body.claim!.user_code, userId });

    // The v1 assertion is superseded by the claim; only the newest assertion is accepted.
    await expect(jwtBearerGrant(preClaim)).rejects.toMatchObject({ code: "invalid_grant" });

    const granted = await pollClaim(registration.body.claim_token!);
    if (granted.kind !== "token") throw new Error("expected a token");
    const refreshed = await jwtBearerGrant(granted.body.identity_assertion!);
    expect(refreshed.body.scope).toBe("chipin.read chipin.write chipin.profile");
    const actor = await resolveActor({ authorization: `Bearer ${refreshed.body.access_token}` });
    expect(actor?.kind).toBe("agent");
    expect(actor?.scopes).toContain("chipin.write");

    // Garbage assertions never mint tokens.
    await expect(jwtBearerGrant("not.a.jwt")).rejects.toMatchObject({ code: "invalid_grant" });
  });
});

describe("agent auth: identity_assertion registration", () => {
  it("asks for interaction when the provider identity is not linked yet", async () => {
    const jag = await mintIdJag();
    const result = track(
      await registerIdentity({ type: "identity_assertion", assertion: jag, assertion_type: "urn:ietf:params:oauth:token-type:id-jag" }),
    );
    expect(result.kind).toBe("interaction_required");
    if (result.kind !== "interaction_required") return;
    expect(result.body.error).toBe("interaction_required");
    expect(result.body.claim.user_code).toMatch(/^[0-9]{6}$/);
    expect(result.body.post_claim_scopes).toContain("chipin.write");

    const attemptToken = attemptTokenOf(result);
    await completeClaim({ attemptToken, userCode: result.body.claim.user_code, userId });

    // Once the human confirmed, the same ID-JAG is accepted directly.
    const second = await registerIdentity({ type: "identity_assertion", assertion: await mintIdJag() });
    expect(second.kind).toBe("registered");
    if (second.kind !== "registered") return;
    expect(second.body.registration_id).toBe(result.body.registration_id);
    expect(second.body.scopes).toContain("chipin.write");
    const token = await jwtBearerGrant(second.body.identity_assertion!);
    const actor = await resolveActor({ authorization: `Bearer ${token.body.access_token}` });
    expect(actor?.userId).toBe(userId);
  });

  it("returns login_required when auth_time is stale", async () => {
    const stale = Math.floor(Date.now() / 1000) - 7200;
    const result = await registerIdentity({ type: "identity_assertion", assertion: await mintIdJag({ auth_time: stale }) });
    expect(result.kind).toBe("login_required");
    if (result.kind !== "login_required") return;
    expect(result.body.max_age).toBe(3600);
  });

  it("rejects an assertion with the wrong audience", async () => {
    const now = Math.floor(Date.now() / 1000);
    const jag = await new SignJWT({ email: userEmail, email_verified: true, auth_time: now })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer("https://provider.example.com")
      .setAudience("https://someone-else.example.com/")
      .setSubject("provider-subject-2")
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .sign(new TextEncoder().encode(process.env.AGENT_ID_JAG_HS256_SECRET));
    await expect(registerIdentity({ type: "identity_assertion", assertion: jag })).rejects.toMatchObject({
      code: "invalid_token",
      status: 401,
    });
  });
});
