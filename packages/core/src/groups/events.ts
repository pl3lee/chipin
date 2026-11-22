import { activityEvents, notifications } from "@chipin/db";
import { getDb } from "../db";

/**
 * Activity + notification writers for the social side of the product.
 *
 * activity_events stays append-only and every row carries a human `summary` in `data` that
 * the activity feed renders directly. Notifications are only written when a person is
 * actually affected (invited, added, friended) so the bell stays signal.
 */

export interface ActivityInput {
  groupId?: string | null;
  expenseId?: string | null;
  actorId: string | null;
  type: string;
  summary: string;
  data?: Record<string, unknown>;
}

export async function recordActivity(input: ActivityInput): Promise<void> {
  const db = getDb();
  await db.insert(activityEvents).values({
    groupId: input.groupId ?? null,
    expenseId: input.expenseId ?? null,
    actorId: input.actorId,
    type: input.type,
    data: { summary: input.summary, ...(input.data ?? {}) },
  });
}

export interface NotificationInput {
  userId: string;
  type: string;
  title: string;
  body?: string;
  data?: Record<string, unknown>;
}

export async function notifyUser(input: NotificationInput): Promise<void> {
  const db = getDb();
  await db.insert(notifications).values({
    userId: input.userId,
    type: input.type,
    title: input.title.slice(0, 200),
    body: input.body ?? "",
    data: input.data ?? {},
  });
}
