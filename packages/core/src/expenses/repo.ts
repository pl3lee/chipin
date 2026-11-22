import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type {
  AttachmentDTO,
  CategoryDTO,
  ExpenseCommentDTO,
  ExpenseDTO,
  ExpenseItemDTO,
  ExpensePayerDTO,
  ExpenseShareDTO,
  ExpenseSummaryDTO,
  Page,
  UserSummary,
} from "@chipin/contracts";
import {
  attachments,
  categories,
  expenseComments,
  expenseItemShares,
  expenseItems,
  expensePayers,
  expenseShares,
  expenses,
  groups,
  users,
  type Category,
  type Expense,
} from "@chipin/db";
import { notFound } from "../errors";
import { loadMembers, toMemberRef, type MemberRecord } from "./access";
import { decodeCursor, encodeCursor, isoCursor, keysetBefore, q, type Executor } from "./shared";

export function toCategoryDTO(row: Category): CategoryDTO {
  return { id: row.id, name: row.name, icon: row.icon, color: row.color, isSystem: row.isSystem };
}

function toUserSummary(row: {
  id: string;
  name: string;
  email: string | null;
  avatarColor: string;
  avatarUrl: string | null;
}): UserSummary {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    avatarColor: row.avatarColor,
    avatarUrl: row.avatarUrl,
  };
}

export async function loadExpenseRow(executor: Executor, id: string): Promise<Expense | null> {
  const [row] = await q(executor).select().from(expenses).where(eq(expenses.id, id)).limit(1);
  return row ?? null;
}

export async function requireExpenseRow(executor: Executor, id: string): Promise<Expense> {
  const row = await loadExpenseRow(executor, id);
  if (!row) throw notFound("Expense");
  return row;
}

export interface ListExpenseFilters {
  /** Groups the query is restricted to; an empty list yields an empty page. */
  groupIds: readonly string[];
  categoryId?: string | null;
  /** Only expenses this group member paid for or shared in. */
  memberId?: string | null;
  from?: Date | null;
  to?: Date | null;
  minAmountMinor?: number | null;
  maxAmountMinor?: number | null;
  includeDeleted?: boolean;
  /** Free-text filter over description and notes. */
  q?: string | null;
  cursor?: string | null;
  limit?: number;
}



export async function listExpenseRows(
  executor: Executor,
  filters: ListExpenseFilters,
): Promise<Page<Expense>> {
  const groupIds = Array.from(new Set(filters.groupIds));
  if (groupIds.length === 0) return { items: [], nextCursor: null };
  const limit = Math.min(Math.max(filters.limit ?? 25, 1), 100);
  const cursor = decodeCursor(filters.cursor);
  const search = filters.q?.trim();

  const rows = await q(executor)
    .select({ row: expenses, cursorTs: isoCursor(expenses.spentAt) })
    .from(expenses)
    .where(
      and(
        inArray(expenses.groupId, groupIds),
        filters.categoryId ? eq(expenses.categoryId, filters.categoryId) : undefined,
        filters.memberId
          ? sql`(exists (select 1 from expense_payers ep where ep.expense_id = ${expenses.id} and ep.member_id = ${filters.memberId}) or exists (select 1 from expense_shares es where es.expense_id = ${expenses.id} and es.member_id = ${filters.memberId}))`
          : undefined,
        filters.from ? gte(expenses.spentAt, filters.from) : undefined,
        filters.to ? lte(expenses.spentAt, filters.to) : undefined,
        filters.minAmountMinor != null ? gte(expenses.amountMinor, filters.minAmountMinor) : undefined,
        filters.maxAmountMinor != null ? lte(expenses.amountMinor, filters.maxAmountMinor) : undefined,
        filters.includeDeleted ? undefined : isNull(expenses.deletedAt),
        search
          ? or(
              sql`${expenses.description} ilike ${"%" + search + "%"}`,
              sql`coalesce(${expenses.notes}, '') ilike ${"%" + search + "%"}`,
            )
          : undefined,
        keysetBefore(expenses.spentAt, expenses.id, cursor),
      ),
    )
    .orderBy(desc(expenses.spentAt), desc(expenses.id))
    .limit(limit + 1);

  const items = rows.slice(0, limit).map((row) => row.row);
  const last = rows[limit - 1];
  return {
    items,
    nextCursor: rows.length > limit && last ? encodeCursor(last.cursorTs, last.row.id) : null,
  };
}

export interface BuildExpenseOptions {
  viewerUserId: string;
  includeComments?: boolean;
}

/**
 * Hydrate expense rows into the contract DTO: payers, shares, items (with per-member amounts),
 * attachments, comments, category, group and the viewer's own share.
 */
export async function buildExpenseDTOs(
  executor: Executor,
  rows: readonly Expense[],
  options: BuildExpenseOptions,
): Promise<ExpenseDTO[]> {
  if (rows.length === 0) return [];
  const db = q(executor);
  const expenseIds = rows.map((row) => row.id);

  const [payerRows, shareRows, itemRows, attachmentRows, commentRows] = await Promise.all([
    db
      .select()
      .from(expensePayers)
      .where(inArray(expensePayers.expenseId, expenseIds))
      .orderBy(asc(expensePayers.id)),
    db
      .select()
      .from(expenseShares)
      .where(inArray(expenseShares.expenseId, expenseIds))
      .orderBy(asc(expenseShares.id)),
    db.select().from(expenseItems).where(inArray(expenseItems.expenseId, expenseIds)).orderBy(asc(expenseItems.sortOrder)),
    db.select().from(attachments).where(inArray(attachments.expenseId, expenseIds)),
    db.select().from(expenseComments).where(inArray(expenseComments.expenseId, expenseIds)).orderBy(asc(expenseComments.createdAt)),
  ]);

  const itemIds = itemRows.map((item) => item.id);
  const itemShareRows =
    itemIds.length > 0
      ? await db.select().from(expenseItemShares).where(inArray(expenseItemShares.itemId, itemIds))
      : [];

  const memberIds = new Set<string>();
  for (const row of payerRows) memberIds.add(row.memberId);
  for (const row of shareRows) memberIds.add(row.memberId);
  for (const row of itemShareRows) memberIds.add(row.memberId);
  const members = await loadMembers(executor, Array.from(memberIds));

  const categoryIds = Array.from(new Set(rows.map((row) => row.categoryId).filter((id): id is string => Boolean(id))));
  const groupIds = Array.from(new Set(rows.map((row) => row.groupId).filter((id): id is string => Boolean(id))));
  const creatorIds = Array.from(new Set(rows.map((row) => row.createdBy).filter((id): id is string => Boolean(id))));
  const commentUserIds = Array.from(
    new Set(commentRows.map((row) => row.userId).filter((id): id is string => Boolean(id))),
  );

  const [categoryRows, groupRows, creatorRows, commentUserRows] = await Promise.all([
    categoryIds.length > 0
      ? db.select().from(categories).where(inArray(categories.id, categoryIds))
      : Promise.resolve([] as Category[]),
    groupIds.length > 0
      ? db.select({ id: groups.id, name: groups.name }).from(groups).where(inArray(groups.id, groupIds))
      : Promise.resolve([] as { id: string; name: string }[]),
    creatorIds.length > 0 ? db.select().from(users).where(inArray(users.id, creatorIds)) : Promise.resolve([]),
    commentUserIds.length > 0
      ? db
          .select({ id: users.id, name: users.name, email: users.email, avatarColor: users.avatarColor, avatarUrl: users.avatarUrl })
          .from(users)
          .where(inArray(users.id, commentUserIds))
      : Promise.resolve([]),
  ]);

  const categoryById = new Map(categoryRows.map((row) => [row.id, row]));
  const groupNameById = new Map(groupRows.map((row) => [row.id, row.name]));
  const creatorById = new Map(creatorRows.map((row) => [row.id, row]));
  const commentUserById = new Map(commentUserRows.map((row) => [row.id, row]));

  const refOf = (memberId: string) => {
    const member = members.get(memberId);
    if (!member) return null;
    return toMemberRef(member);
  };

  const itemSharesByItem = new Map<string, { memberId: string; amountMinor: number }[]>();
  for (const row of itemShareRows) {
    const list = itemSharesByItem.get(row.itemId) ?? [];
    list.push({ memberId: row.memberId, amountMinor: Number(row.amountMinor) });
    itemSharesByItem.set(row.itemId, list);
  }

  return rows.map((row) => {
    const payers: ExpensePayerDTO[] = payerRows
      .filter((p) => p.expenseId === row.id)
      .map((p) => ({ member: refOf(p.memberId), amountMinor: Number(p.amountMinor) }))
      .filter((p): p is ExpensePayerDTO => p.member !== null);

    const shares: ExpenseShareDTO[] = shareRows
      .filter((s) => s.expenseId === row.id)
      .map((s) => ({
        member: refOf(s.memberId),
        amountMinor: Number(s.amountMinor),
        weight: Number(s.weight),
        checked: s.checked,
      }))
      .filter((s): s is ExpenseShareDTO => s.member !== null);

    const items: ExpenseItemDTO[] = itemRows
      .filter((item) => item.expenseId === row.id)
      .map((item) => {
        const perMember: Record<string, number> = {};
        const itemShares = itemSharesByItem.get(item.id) ?? [];
        for (const share of itemShares) perMember[share.memberId] = share.amountMinor;
        const sharedBy = Array.from(new Set(itemShares.map((share) => share.memberId)))
          .map(refOf)
          .filter((ref): ref is NonNullable<typeof ref> => ref !== null);
        return {
          id: item.id,
          name: item.name,
          amountMinor: Number(item.amountMinor),
          quantity: Number(item.quantity),
          sharedBy,
          perMemberMinor: perMember,
        };
      });

    const attachmentsForExpense: AttachmentDTO[] = attachmentRows
      .filter((attachment) => attachment.expenseId === row.id)
      .map((attachment) => ({
        id: attachment.id,
        filename: attachment.filename,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        url: `/api/attachments/${attachment.id}`,
      }));

    const commentsForExpense = commentRows.filter((comment) => comment.expenseId === row.id);
    const visibleComments = commentsForExpense.filter((comment) => comment.deletedAt === null);
    const commentDTOs: ExpenseCommentDTO[] = commentsForExpense.map((comment) => {
      const author = comment.userId ? commentUserById.get(comment.userId) : undefined;
      return {
        id: comment.id,
        user: author ? toUserSummary(author) : null,
        body: comment.deletedAt ? "" : comment.body,
        createdAt: comment.createdAt.toISOString(),
        deleted: comment.deletedAt !== null,
      };
    });

    const categoryRow = row.categoryId ? categoryById.get(row.categoryId) : undefined;
    const creator = row.createdBy ? creatorById.get(row.createdBy) : undefined;

    let myShareMinor = 0;
    let hasMyShare = false;
    for (const share of shares) {
      if (share.member.userId === options.viewerUserId) {
        myShareMinor += share.amountMinor;
        hasMyShare = true;
      }
    }

    return {
      id: row.id,
      groupId: row.groupId,
      groupName: row.groupId ? (groupNameById.get(row.groupId) ?? null) : null,
      description: row.description,
      amountMinor: Number(row.amountMinor),
      currency: row.currency,
      fxRate: row.fxRate,
      baseAmountMinor: Number(row.baseAmountMinor),
      baseCurrency: row.baseCurrency,
      category: categoryRow ? toCategoryDTO(categoryRow) : null,
      spentAt: row.spentAt.toISOString(),
      notes: row.notes,
      reimbursable: row.reimbursable,
      splitMethod: row.splitMethod,
      createdBy: creator ? toUserSummary(creator) : null,
      payers,
      shares,
      items,
      attachments: attachmentsForExpense,
      commentCount: visibleComments.length,
      ...(options.includeComments ? { comments: commentDTOs } : {}),
      recurringId: row.recurringId,
      deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      myShareMinor: hasMyShare ? myShareMinor : 0,
    } satisfies ExpenseDTO;
  });
}

export function toExpenseSummary(dto: ExpenseDTO): ExpenseSummaryDTO {
  const paidBy = dto.payers.map((payer) => payer.member);
  return {
    id: dto.id,
    groupId: dto.groupId,
    groupName: dto.groupName,
    description: dto.description,
    amountMinor: dto.amountMinor,
    currency: dto.currency,
    category: dto.category,
    spentAt: dto.spentAt,
    paidBy,
    myShareMinor: dto.myShareMinor ?? 0,
    commentCount: dto.commentCount,
    attachmentCount: dto.attachments.length,
    deletedAt: dto.deletedAt,
  };
}

/** JSON-safe snapshot of an expense and its children, stored in expense_revisions. */
export async function expenseSnapshot(executor: Executor, expense: Expense): Promise<Record<string, unknown>> {
  const db = q(executor);
  const [payerRows, shareRows, itemRows] = await Promise.all([
    db.select().from(expensePayers).where(eq(expensePayers.expenseId, expense.id)),
    db.select().from(expenseShares).where(eq(expenseShares.expenseId, expense.id)),
    db.select().from(expenseItems).where(eq(expenseItems.expenseId, expense.id)),
  ]);
  const itemIds = itemRows.map((item) => item.id);
  const itemShareRows =
    itemIds.length > 0
      ? await db.select().from(expenseItemShares).where(inArray(expenseItemShares.itemId, itemIds))
      : [];
  return {
    expense: {
      ...expense,
      spentAt: expense.spentAt.toISOString(),
      deletedAt: expense.deletedAt ? expense.deletedAt.toISOString() : null,
      createdAt: expense.createdAt.toISOString(),
      updatedAt: expense.updatedAt.toISOString(),
    },
    payers: payerRows.map((row) => ({ memberId: row.memberId, amountMinor: Number(row.amountMinor) })),
    shares: shareRows.map((row) => ({
      memberId: row.memberId,
      amountMinor: Number(row.amountMinor),
      weight: Number(row.weight),
      checked: row.checked,
    })),
    items: itemRows.map((item) => ({
      name: item.name,
      amountMinor: Number(item.amountMinor),
      quantity: Number(item.quantity),
      sortOrder: item.sortOrder,
    })),
    itemShares: itemShareRows.map((share) => ({ itemId: share.itemId, memberId: share.memberId, amountMinor: Number(share.amountMinor) })),
  };
}
