import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { ExpenseSummaryDTO, Page, SavedSearchDTO } from "@chipin/contracts";
import { expenses, savedSearches } from "@chipin/db";
import { recordActivity } from "../activity";
import type { RequestContext } from "../auth/types";
import { getDb } from "../db";
import { requirePro } from "../entitlements";
import { badRequest, notFound, validationError } from "../errors";
import { groupIdsForUser, requireMembership } from "../expenses/access";
import { decodeCursor, encodeCursor, isoCursor, keysetBefore, parseDate } from "../expenses/shared";
import { buildExpenseDTOs, toExpenseSummary } from "../expenses/repo";

export const MAX_SAVED_SEARCHES = 20;

export interface SearchQuery {
  q?: string | null;
  groupId?: string | null;
  categoryId?: string | null;
  /** Only expenses this group member paid for or shared in. */
  memberId?: string | null;
  /** Include soft-deleted expenses (Pro only). */
  includeDeleted?: boolean;
  from?: string | null;
  to?: string | null;
  minAmountMinor?: number | null;
  maxAmountMinor?: number | null;
  cursor?: string | null;
  limit?: number;
}

/**
 * GET /api/search — full-text over description + notes (the generated tsvector index), combined
 * with the same structured filters as the expense list. Results are ordered by date so the cursor
 * stays stable; the tsquery is the matcher, not the sort key.
 */
export async function searchExpenses(
  actor: RequestContext,
  query: SearchQuery,
): Promise<Page<ExpenseSummaryDTO>> {
  const db = getDb();
  if (query.includeDeleted) requirePro(actor.user, "canUseSavedSearches");
  let groupIds: string[];
  if (query.groupId) {
    await requireMembership(db, query.groupId, actor.userId);
    groupIds = [query.groupId];
  } else {
    groupIds = await groupIdsForUser(db, actor.userId);
  }
  if (groupIds.length === 0) return { items: [], nextCursor: null };

  const term = query.q?.trim() ?? "";
  const limit = Math.min(Math.max(query.limit ?? 25, 1), 100);
  const cursor = decodeCursor(query.cursor);
  const vector = sql`to_tsvector('simple', ${expenses.description} || ' ' || coalesce(${expenses.notes}, ''))`;

  const rows = await db
    .select({ expense: expenses, cursorTs: isoCursor(expenses.spentAt) })
    .from(expenses)
    .where(
      and(
        inArray(expenses.groupId, groupIds),
        query.includeDeleted ? undefined : isNull(expenses.deletedAt),
        query.categoryId ? eq(expenses.categoryId, query.categoryId) : undefined,
        query.memberId
          ? sql`(exists (select 1 from expense_payers ep where ep.expense_id = ${expenses.id} and ep.member_id = ${query.memberId}) or exists (select 1 from expense_shares es where es.expense_id = ${expenses.id} and es.member_id = ${query.memberId}))`
          : undefined,
        query.from ? gte(expenses.spentAt, parseDate(query.from, new Date(0))) : undefined,
        query.to ? lte(expenses.spentAt, parseDate(query.to, new Date())) : undefined,
        query.minAmountMinor != null ? gte(expenses.amountMinor, query.minAmountMinor) : undefined,
        query.maxAmountMinor != null ? lte(expenses.amountMinor, query.maxAmountMinor) : undefined,
        term ? sql`${vector} @@ plainto_tsquery('simple', ${term})` : undefined,
        keysetBefore(expenses.spentAt, expenses.id, cursor),
      ),
    )
    .orderBy(desc(expenses.spentAt), desc(expenses.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit).map((row) => row.expense);
  const dtos = await buildExpenseDTOs(db, page, { viewerUserId: actor.userId });
  const last = rows[limit - 1];
  return {
    items: dtos.map(toExpenseSummary),
    nextCursor: rows.length > limit && last ? encodeCursor(last.cursorTs, last.expense.id) : null,
  };
}

function toSavedSearchDTO(row: typeof savedSearches.$inferSelect): SavedSearchDTO {
  return {
    id: row.id,
    name: row.name,
    query: row.query ?? {},
    createdAt: row.createdAt.toISOString(),
  };
}

/** GET /api/saved-searches */
export async function listSavedSearches(actor: RequestContext): Promise<SavedSearchDTO[]> {
  requirePro(actor.user, "canUseSavedSearches");
  const db = getDb();
  const rows = await db
    .select()
    .from(savedSearches)
    .where(eq(savedSearches.userId, actor.userId))
    .orderBy(desc(savedSearches.createdAt));
  return rows.map(toSavedSearchDTO);
}

/** POST /api/saved-searches */
export async function createSavedSearch(
  actor: RequestContext,
  input: { name: string; query: Record<string, unknown> },
): Promise<SavedSearchDTO> {
  requirePro(actor.user, "canUseSavedSearches");
  const db = getDb();
  const name = input.name?.trim();
  if (!name) throw validationError("Give the saved search a name", { name: "required" });
  const [count] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(savedSearches)
    .where(eq(savedSearches.userId, actor.userId));
  if ((count?.total ?? 0) >= MAX_SAVED_SEARCHES) {
    throw badRequest(`You can keep up to ${MAX_SAVED_SEARCHES} saved searches. Delete one first.`);
  }
  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(savedSearches)
      .values({ userId: actor.userId, name, query: input.query ?? {} })
      .returning();
    if (!created) throw new Error("Failed to insert saved search");
    await recordActivity(tx, {
      actorId: actor.userId,
      type: "search.saved",
      data: { savedSearchId: created.id, name: created.name },
      summary: `${actor.user.name} saved the search "${created.name}"`,
    });
    return created;
  });
  return toSavedSearchDTO(row);
}

/** DELETE /api/saved-searches/[id] */
export async function deleteSavedSearch(actor: RequestContext, id: string): Promise<{ ok: true }> {
  requirePro(actor.user, "canUseSavedSearches");
  const db = getDb();
  await db.transaction(async (tx) => {
    const rows = await tx
      .delete(savedSearches)
      .where(and(eq(savedSearches.id, id), eq(savedSearches.userId, actor.userId)))
      .returning({ id: savedSearches.id, name: savedSearches.name });
    if (rows.length === 0) throw notFound("Saved search");
    await recordActivity(tx, {
      actorId: actor.userId,
      type: "search.deleted",
      data: { savedSearchId: id, name: rows[0]?.name ?? null },
      summary: `${actor.user.name} deleted the saved search "${rows[0]?.name ?? ""}"`,
    });
    return rows;
  });
  return { ok: true };
}
