import { createDb, agentRegistrations, agentTokens } from "@chipin/db";
import { randomBytes, createHash } from "node:crypto";
import { eq } from "drizzle-orm";

/**
 * Demo fixture: mint a read-only access token for an existing registration so the E2E transcript can
 * show that a write tool fails closed. Not used by production code.
 *
 *   DATABASE_URL=... tsx test/fixtures/mint-readonly-token.ts <registrationId>
 */
const registrationId = process.argv[2];
if (!registrationId) throw new Error("usage: mint-readonly-token.ts <registrationId>");
const db = createDb(process.env.DATABASE_URL ?? "postgres://chipin:chipin@localhost:55432/chipin", { max: 1 });
const [registration] = await db.select().from(agentRegistrations).where(eq(agentRegistrations.id, registrationId)).limit(1);
if (!registration?.userId) throw new Error("registration is not claimed");
const token = randomBytes(32).toString("base64url");
await db.insert(agentTokens).values({
  registrationId,
  userId: registration.userId,
  tokenHash: createHash("sha256").update(token).digest("hex"),
  scopes: ["chipin.read"],
  expiresAt: new Date(Date.now() + 15 * 60 * 1000),
});
console.log(JSON.stringify({ token }));
await db.$client.end();
