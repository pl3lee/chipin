import { createDb, agentRegistrations, users } from "@chipin/db";
import { sql } from "drizzle-orm";

/**
 * Removes rows created by test/e2e-agent-auth.sh (client_name = "e2e-agent") and, with --user, the
 * seeded human account. Cascades claim attempts, tokens and agent events.
 *
 *   DATABASE_URL=... tsx test/fixtures/cleanup-e2e.ts [--user]
 */
const db = createDb(process.env.DATABASE_URL ?? "postgres://chipin:chipin@localhost:55432/chipin", { max: 1 });
const removed = await db
  .delete(agentRegistrations)
  .where(sql`${agentRegistrations.clientName} = 'e2e-agent'`)
  .returning({ id: agentRegistrations.id });
if (process.argv.includes("--user")) {
  await db.delete(users).where(sql`lower(${users.email}) = 'agent-e2e@example.com'`);
}
console.log(JSON.stringify({ removedRegistrations: removed.length }));
await db.$client.end();
