import { createDb, agentRegistrations, sessions, users } from "@chipin/db";
import { randomBytes, createHash } from "node:crypto";
import { sql } from "drizzle-orm";

/**
 * End-to-end fixture: creates (or resets) a human account and a signed-in session so the agent
 * claim ceremony can be exercised with curl. Prints the `chipin_session` cookie value.
 *
 *   DATABASE_URL=... tsx test/fixtures/seed-session.ts
 *   DATABASE_URL=... tsx test/fixtures/seed-session.ts --clean
 */
const email = process.env.SEED_EMAIL ?? "agent-e2e@example.com";
const db = createDb(process.env.DATABASE_URL ?? "postgres://chipin:chipin@localhost:55432/chipin", { max: 2 });

if (process.argv.includes("--clean")) {
  await db.delete(agentRegistrations).where(sql`${agentRegistrations.userId} in (select id from users where lower(email) = ${email})`);
  await db.delete(users).where(sql`lower(${users.email}) = ${email}`);
  console.log("cleaned", email);
  await db.$client.end();
  process.exit(0);
}

await db.delete(users).where(sql`lower(${users.email}) = ${email}`);
const [user] = await db
  .insert(users)
  .values({ name: "Agent E2E", email, passwordHash: "not-used-for-cookie-auth", emailVerifiedAt: new Date(), plan: "pro" })
  .returning();
if (!user) throw new Error("failed to create fixture user");
const token = randomBytes(32).toString("base64url");
await db.insert(sessions).values({
  userId: user.id,
  tokenHash: createHash("sha256").update(token).digest("hex"),
  expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  userAgent: "seed-session",
});
console.log(JSON.stringify({ userId: user.id, email, sessionToken: token }));
await db.$client.end();
