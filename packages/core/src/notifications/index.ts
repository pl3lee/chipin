import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { NotificationDTO } from "@chipin/contracts";
import { groupMembers, notifications, users, type User } from "@chipin/db";
import type { RequestContext } from "../auth/types";
import { getDb } from "../db";
import { q, type Executor } from "../expenses/shared";

export type NotificationPrefKey =
  | "expenseAdded"
  | "expenseEdited"
  | "expenseDeleted"
  | "comments"
  | "settlement"
  | "groupInvite"
  | "weeklyDigest"
  | "reminders";

export interface NotifyInput {
  userIds: readonly string[];
  type: string;
  title: string;
  body?: string;
  data?: Record<string, unknown>;
  /** Preference that can mute this notification; omitted means always deliver. */
  pref?: NotificationPrefKey;
  /** When true the preference must be explicitly on (used by opt-in reminders). */
  requireOptIn?: boolean;
}

type Prefs = Record<string, boolean | undefined>;

function wants(prefs: Prefs, pref: NotificationPrefKey | undefined, requireOptIn: boolean): boolean {
  if (!pref) return true;
  if (requireOptIn) return prefs[pref] === true;
  return prefs[pref] !== false;
}

/**
 * Insert notification rows for the recipients who have not muted this category.
 * Returns the number of rows written. Duplicate ids are collapsed.
 */
export async function notifyUsers(executor: Executor, input: NotifyInput): Promise<number> {
  const userIds = Array.from(new Set(input.userIds)).filter(Boolean);
  if (userIds.length === 0) return 0;
  const db = q(executor);
  const recipients = await db
    .select({ id: users.id, prefs: users.notificationPrefs })
    .from(users)
    .where(inArray(users.id, userIds));
  const rows = recipients
    .filter((user) => wants((user.prefs ?? {}) as Prefs, input.pref, input.requireOptIn ?? false))
    .map((user) => ({
      userId: user.id,
      type: input.type,
      title: input.title,
      body: input.body ?? "",
      data: input.data ?? {},
    }));
  if (rows.length === 0) return 0;
  await db.insert(notifications).values(rows);
  return rows.length;
}

/** Every signed-in member of a group, minus the actor and any explicit exclusions. */
export async function groupRecipientIds(
  executor: Executor,
  groupId: string,
  options: { excludeUserIds?: readonly string[] } = {},
): Promise<string[]> {
  const rows = await q(executor)
    .select({ userId: groupMembers.userId })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), isNull(groupMembers.leftAt)));
  const excluded = new Set(options.excludeUserIds ?? []);
  return Array.from(
    new Set(rows.map((r) => r.userId).filter((id): id is string => Boolean(id) && !excluded.has(id as string))),
  );
}

export interface NotifyGroupInput {
  groupId: string;
  actorUserId: string;
  type: string;
  title: string;
  body?: string;
  data?: Record<string, unknown>;
  pref?: NotificationPrefKey;
  excludeUserIds?: readonly string[];
}

export async function notifyGroupMembers(executor: Executor, input: NotifyGroupInput): Promise<number> {
  const ids = await groupRecipientIds(executor, input.groupId, {
    excludeUserIds: [input.actorUserId, ...(input.excludeUserIds ?? [])],
  });
  return notifyUsers(executor, {
    userIds: ids,
    type: input.type,
    title: input.title,
    body: input.body,
    data: input.data,
    pref: input.pref,
  });
}

export interface NotificationsResponse {
  items: NotificationDTO[];
  unreadCount: number;
}

function toNotificationDTO(row: typeof notifications.$inferSelect): NotificationDTO {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    data: row.data ?? {},
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Newest 50 plus the unread badge count. */
export async function listNotifications(actor: RequestContext): Promise<NotificationsResponse> {
  const db = getDb();
  const [rows, counts] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, actor.userId))
      .orderBy(desc(notifications.createdAt))
      .limit(50),
    db
      .select({
        unread: sql<number>`count(*) filter (where ${notifications.readAt} is null)::int`,
        total: sql<number>`count(*)::int`,
      })
      .from(notifications)
      .where(eq(notifications.userId, actor.userId)),
  ]);
  return {
    items: rows.map(toNotificationDTO),
    unreadCount: counts[0]?.unread ?? 0,
  };
}

/** Mark specific notifications (or everything) as read. Always scoped to the actor. */
export async function markNotificationsRead(
  actor: RequestContext,
  ids?: readonly string[],
): Promise<{ updated: number; unreadCount: number }> {
  const db = getDb();
  const now = new Date();
  const updated = await db
    .update(notifications)
    .set({ readAt: now })
    .where(
      and(
        eq(notifications.userId, actor.userId),
        isNull(notifications.readAt),
        ids && ids.length > 0 ? inArray(notifications.id, Array.from(new Set(ids))) : undefined,
      ),
    )
    .returning({ id: notifications.id });
  const [count] = await db
    .select({ unread: sql<number>`count(*) filter (where ${notifications.readAt} is null)::int` })
    .from(notifications)
    .where(eq(notifications.userId, actor.userId));
  return { updated: updated.length, unreadCount: count?.unread ?? 0 };
}

export function notificationPrefsOf(user: User): Prefs {
  return (user.notificationPrefs ?? {}) as Prefs;
}
