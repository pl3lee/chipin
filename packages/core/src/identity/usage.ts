import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { expenses, groupMembers, groups } from "@chipin/db";
import { getDb } from "../db";

/** Entitlement counters. Reads group/expense tables without writing to them. */

export async function countActiveGroups(userId: string): Promise<number> {
  const db = getDb();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groupMembers.userId, userId), isNull(groupMembers.leftAt), isNull(groups.archivedAt)));
  return row?.n ?? 0;
}

export async function countExpensesCreatedSince(userId: string, since: Date): Promise<number> {
  const db = getDb();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(expenses)
    .where(and(eq(expenses.createdBy, userId), gte(expenses.createdAt, since), isNull(expenses.deletedAt)));
  return row?.n ?? 0;
}
