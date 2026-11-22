import { activityEvents, notifications } from "@chipin/db";
import { getDb } from "../db";

export interface AgentActivityInput {
  userId: string;
  registrationId: string | null;
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

/**
 * Append a human-facing audit row (`activity_events`) plus a notification when someone would care.
 * Both tables are the shared append-only log used by every module.
 */
export async function recordAgentActivity(input: AgentActivityInput): Promise<void> {
  const db = getDb();
  await db.insert(activityEvents).values({
    actorId: input.userId,
    type: input.type,
    data: {
      registrationId: input.registrationId,
      ...input.data,
    },
  });
  await db.insert(notifications).values({
    userId: input.userId,
    type: "agent",
    title: input.title,
    body: input.body,
    data: { registrationId: input.registrationId, ...input.data },
  });
}
