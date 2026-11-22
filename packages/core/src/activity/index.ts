import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { ActivityEventDTO, Page } from "@chipin/contracts";
import { activityEvents, groups, users } from "@chipin/db";
import type { RequestContext } from "../auth/types";
import { getDb } from "../db";
import { decodeCursor, encodeCursor, isoCursor, keysetBefore, q, type Executor } from "../expenses/shared";
import { requireMembership } from "../expenses/access";

export interface RecordActivityInput {
  groupId?: string | null;
  expenseId?: string | null;
  actorId?: string | null;
  type: string;
  data?: Record<string, unknown>;
  /** Human sentence stored in data.summary so readers never have to reconstruct it. */
  summary?: string;
}

/** Append one activity row. Every mutation in the ledger funnels through here. */
export async function recordActivity(executor: Executor, input: RecordActivityInput): Promise<void> {
  const data: Record<string, unknown> = { ...(input.data ?? {}) };
  if (input.summary) data.summary = input.summary;
  await q(executor)
    .insert(activityEvents)
    .values({
      groupId: input.groupId ?? null,
      expenseId: input.expenseId ?? null,
      actorId: input.actorId ?? null,
      type: input.type,
      data,
    });
}

const FALLBACK_SUMMARY: Record<string, string> = {
  "expense.comment.deleted": "deleted a comment",
  "settlement.deleted": "deleted a payment",
  "group.created": "created the group",
  "group.updated": "updated the group",
  "group.member.added": "added a member",
  "group.member.removed": "removed a member",
};

/**
 * Build the sentence rendered by the activity feed: data.summary when a writer supplied one,
 * otherwise a deterministic phrase from the event type plus the actor's name.
 */
export function activitySummary(
  type: string,
  data: Record<string, unknown>,
  actorName: string | null,
): string {
  const stored = data.summary;
  if (typeof stored === "string" && stored.trim()) return stored;
  const who = actorName ?? "Someone";
  const description = typeof data.description === "string" ? data.description : null;
  switch (type) {
    case "expense.created":
      return description ? `${who} added "${description}"` : `${who} added an expense`;
    case "expense.updated":
      return description ? `${who} edited "${description}"` : `${who} edited an expense`;
    case "expense.deleted":
      return description ? `${who} deleted "${description}"` : `${who} deleted an expense`;
    case "expense.restored":
      return description ? `${who} restored "${description}"` : `${who} restored an expense`;
    case "expense.comment":
      return description ? `${who} commented on "${description}"` : `${who} commented on an expense`;
    case "expense.attachment":
      return description ? `${who} attached a file to "${description}"` : `${who} attached a file`;
    case "settlement.created":
      return `${who} recorded a payment`;
    default:
      break;
  }
  const fallback = FALLBACK_SUMMARY[type];
  return fallback ? `${who} ${fallback}` : `${who} ${type.replace(/[._]/g, " ")}`;
}

function toActivityDTO(
  row: typeof activityEvents.$inferSelect,
  actor: { id: string; name: string; avatarColor: string } | null,
  groupName: string | null,
): ActivityEventDTO {
  return {
    id: row.id,
    type: row.type,
    actor,
    groupId: row.groupId,
    groupName,
    expenseId: row.expenseId,
    data: row.data ?? {},
    summary: activitySummary(row.type, row.data ?? {}, actor?.name ?? null),
    createdAt: row.createdAt.toISOString(),
  };
}

export interface ActivityQuery {
  cursor?: string | null;
  limit?: number;
}

async function listWithFilter(
  actor: RequestContext,
  filter: ReturnType<typeof and>,
  query: ActivityQuery,
): Promise<Page<ActivityEventDTO>> {
  const db = getDb();
  const limit = Math.min(Math.max(query.limit ?? 25, 1), 100);
  const cursor = decodeCursor(query.cursor);
  const rows = await db
    .select({ event: activityEvents, actor: users, cursorTs: isoCursor(activityEvents.createdAt) })
    .from(activityEvents)
    .leftJoin(users, eq(users.id, activityEvents.actorId))
    .where(and(filter, keysetBefore(activityEvents.createdAt, activityEvents.id, cursor)))
    .orderBy(desc(activityEvents.createdAt), desc(activityEvents.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const groupIds = Array.from(new Set(page.map((r) => r.event.groupId).filter((v): v is string => Boolean(v))));
  const groupNames = new Map<string, string>();
  if (groupIds.length > 0) {
    const groupRows = await db
      .select({ id: groups.id, name: groups.name })
      .from(groups)
      .where(inArray(groups.id, groupIds));
    for (const row of groupRows) groupNames.set(row.id, row.name);
  }

  const items = page.map((r) =>
    toActivityDTO(
      r.event,
      r.actor ? { id: r.actor.id, name: r.actor.name, avatarColor: r.actor.avatarColor } : null,
      r.event.groupId ? (groupNames.get(r.event.groupId) ?? null) : null,
    ),
  );
  const last = rows[limit - 1];
  return {
    items,
    nextCursor: rows.length > limit && last ? encodeCursor(last.cursorTs, last.event.id) : null,
  };
}

/** Global feed: events in every group the actor belongs to, plus their own personal events. */
export async function listActivity(actor: RequestContext, query: ActivityQuery = {}): Promise<Page<ActivityEventDTO>> {
  return listWithFilter(
    actor,
    and(
      or(
        sql`${activityEvents.groupId} in (select gm.group_id from group_members gm where gm.user_id = ${actor.userId} and gm.left_at is null)`,
        and(isNull(activityEvents.groupId), eq(activityEvents.actorId, actor.userId)),
      ),
    ),
    query,
  );
}

export async function listGroupActivity(
  actor: RequestContext,
  groupId: string,
  query: ActivityQuery = {},
): Promise<Page<ActivityEventDTO>> {
  await requireMembership(getDb(), groupId, actor.userId);
  return listWithFilter(actor, and(eq(activityEvents.groupId, groupId)), query);
}

/** Read one group's feed for embedding in another module's response (no membership check). */
export async function recentGroupActivity(groupId: string, limit = 20): Promise<ActivityEventDTO[]> {
  const db = getDb();
  const rows = await db
    .select({ event: activityEvents, actor: users })
    .from(activityEvents)
    .leftJoin(users, eq(users.id, activityEvents.actorId))
    .where(and(eq(activityEvents.groupId, groupId), isNull(activityEvents.expenseId)))
    .orderBy(desc(activityEvents.createdAt))
    .limit(limit);
  return rows.map((r) =>
    toActivityDTO(
      r.event,
      r.actor ? { id: r.actor.id, name: r.actor.name, avatarColor: r.actor.avatarColor } : null,
      null,
    ),
  );
}

