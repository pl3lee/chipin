import { and, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import type {
  AttachmentDTO,
  CreateExpenseInput,
  ExpenseCommentDTO,
  ExpenseDTO,
  ExpenseQuery,
  ExpenseSummaryDTO,
  Page,
  UpdateExpenseInput,
  UserSummary,
} from "@chipin/contracts";
import {
  attachments,
  expenseComments,
  expenseItems,
  expenseItemShares,
  expensePayers,
  expenseRevisions,
  expenseShares,
  expenses,
  type Expense,
  type GroupMember,
} from "@chipin/db";
import { convertMinor, formatMoney, minorUnitsFor } from "@chipin/domain";
import type { RequestContext } from "../auth/types";
import { getDb } from "../db";
import { requirePro } from "../entitlements";
import { badRequest, forbidden, notFound, proRequired, validationError } from "../errors";
import { recordActivity } from "../activity";
import { notifyGroupMembers } from "../notifications";
import { getRate } from "../fx";
import { isAllowedMime, readUpload, saveUpload } from "../storage";
import {
  activeMemberCounts,
  groupIdsForUser,
  isGroupAdmin,
  loadGroup,
  requireMembersInGroup,
  requireMembership,
} from "./access";
import {
  buildExpenseDTOs,
  expenseSnapshot,
  listExpenseRows,
  loadExpenseRow,
  requireExpenseRow,
  toExpenseSummary,
} from "./repo";
import { expenseLimitError, normalizeExpense, type ItemInput, type PayerInput, type ShareInput } from "./validate";
import { parseDate, q, type Executor } from "./shared";
import { insertRecurringRow } from "../recurring/store";

export * from "./access";
export * from "./repo";
export * from "./validate";

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export interface ExpenseContext {
  expense: Expense;
  membership: GroupMember | null;
}

/**
 * Load an expense with the caller's group membership. Non-members get a 404 so group ids never
 * leak; expenses without a group are only visible to their creator.
 */
export async function loadExpenseContext(
  executor: Executor,
  actor: RequestContext,
  expenseId: string,
  options: { includeDeleted?: boolean } = {},
): Promise<ExpenseContext> {
  const expense = await requireExpenseRow(executor, expenseId);
  if (expense.deletedAt && !options.includeDeleted) throw notFound("Expense");
  if (expense.groupId) {
    const membership = await requireMembership(executor, expense.groupId, actor.userId);
    return { expense, membership };
  }
  if (expense.createdBy !== actor.userId) throw notFound("Expense");
  return { expense, membership: null };
}

function assertCanEdit(actor: RequestContext, context: ExpenseContext): void {
  if (context.expense.createdBy === actor.userId) return;
  if (isGroupAdmin(context.membership)) return;
  throw forbidden("Only the person who added this expense, a group admin or the owner can change it");
}

function assertCanDeleteComment(actor: RequestContext, context: ExpenseContext, authorId: string | null): void {
  if (authorId === actor.userId) return;
  if (isGroupAdmin(context.membership)) return;
  throw forbidden("Only the comment author or a group admin can delete this comment");
}

async function countExpensesCreatedToday(executor: Executor, userId: string): Promise<number> {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const [row] = await q(executor)
    .select({ count: sql<number>`count(*)::int` })
    .from(expenses)
    .where(and(eq(expenses.createdBy, userId), gte(expenses.createdAt, start)));
  return row?.count ?? 0;
}

function money(amountMinor: number, currency: string): string {
  return formatMoney(amountMinor, currency, { minorUnits: minorUnitsFor(currency) });
}

export interface CurrencyResolution {
  currency: string;
  baseCurrency: string;
  fxRate: number;
  baseAmountMinor: number;
}

/**
 * Pick the expense currency and rate. The group currency is the base for roll-ups; a different
 * expense currency is a Pro feature and uses the client-provided rate when present, otherwise the
 * cached/refreshed FX table.
 */
export async function resolveExpenseCurrency(
  actor: RequestContext,
  groupCurrency: string,
  input: { amountMinor: number; currency: string; fxRate?: number },
): Promise<CurrencyResolution> {
  const currency = input.currency.trim().toUpperCase();
  const baseCurrency = groupCurrency.trim().toUpperCase();
  if (currency === baseCurrency) {
    return { currency, baseCurrency, fxRate: 1, baseAmountMinor: input.amountMinor };
  }
  requirePro(actor.user, "canUseMultiCurrency");
  const rate = input.fxRate ?? (await getRate(currency, baseCurrency));
  if (!Number.isFinite(rate) || rate <= 0) throw validationError("The exchange rate must be positive");
  const baseAmountMinor = convertMinor(input.amountMinor, rate, {
    fromMinorUnits: minorUnitsFor(currency),
    toMinorUnits: minorUnitsFor(baseCurrency),
  });
  return { currency, baseCurrency, fxRate: rate, baseAmountMinor };
}

async function linkAttachments(
  executor: Executor,
  ids: readonly string[],
  expenseId: string,
  ownerId: string,
): Promise<void> {
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) return;
  const rows = await q(executor)
    .update(attachments)
    .set({ expenseId })
    .where(
      and(
        inArray(attachments.id, unique),
        eq(attachments.ownerId, ownerId),
        or(isNull(attachments.expenseId), eq(attachments.expenseId, expenseId)),
      ),
    )
    .returning({ id: attachments.id });
  if (rows.length !== unique.length) {
    throw validationError("One or more attachments are not available for this expense");
  }
}

export async function insertExpenseChildren(
  executor: Executor,
  expenseId: string,
  normalized: ReturnType<typeof normalizeExpense>,
): Promise<void> {
  const db = q(executor);
  await db.insert(expensePayers).values(
    normalized.payers.map((payer) => ({
      expenseId,
      memberId: payer.memberId,
      amountMinor: payer.amountMinor,
    })),
  );
  await db.insert(expenseShares).values(
    normalized.shares.map((share) => ({
      expenseId,
      memberId: share.memberId,
      amountMinor: share.amountMinor,
      weight: String(share.weight),
      checked: share.checked,
    })),
  );
  if (normalized.items.length > 0) {
    const itemRows = await db
      .insert(expenseItems)
      .values(
        normalized.items.map((item, index) => ({
          expenseId,
          name: item.name,
          amountMinor: item.amountMinor,
          quantity: String(item.quantity),
          sortOrder: index,
        })),
      )
      .returning({ id: expenseItems.id, sortOrder: expenseItems.sortOrder });
    const itemShares: { itemId: string; memberId: string; amountMinor: number }[] = [];
    itemRows.forEach((row) => {
      const item = normalized.items[row.sortOrder];
      if (!item) return;
      for (const [memberId, amountMinor] of Object.entries(item.perMemberMinor)) {
        itemShares.push({ itemId: row.id, memberId, amountMinor });
      }
    });
    if (itemShares.length > 0) await db.insert(expenseItemShares).values(itemShares);
  }
}

export interface NewExpenseHeader {
  groupId: string | null;
  createdBy: string | null;
  description: string;
  amountMinor: number;
  currency: string;
  fxRate: number;
  baseAmountMinor: number;
  baseCurrency: string;
  categoryId: string | null;
  spentAt: Date;
  notes: string | null;
  reimbursable: boolean;
  splitMethod: Expense["splitMethod"];
  recurringId?: string | null;
}

/** Insert a validated expense and its payers/shares/items. Callers own the transaction. */
export async function insertNormalizedExpense(
  executor: Executor,
  header: NewExpenseHeader,
  normalized: ReturnType<typeof normalizeExpense>,
): Promise<Expense> {
  const [expense] = await q(executor)
    .insert(expenses)
    .values({ ...header, fxRate: header.fxRate.toFixed(8) })
    .returning();
  if (!expense) throw new Error("Failed to insert expense");
  await insertExpenseChildren(executor, expense.id, normalized);
  return expense;
}

/** POST /api/expenses */
export async function createExpense(actor: RequestContext, input: CreateExpenseInput): Promise<ExpenseDTO> {
  const db = getDb();
  if (!input.groupId) {
    throw badRequest(
      "Expenses need a shared group. Create a group with the people involved, then add the expense there.",
    );
  }
  const group = await loadGroup(db, input.groupId);
  await requireMembership(db, input.groupId, actor.userId);

  const limitError = expenseLimitError(actor.user.plan, await countExpensesCreatedToday(db, actor.userId));
  if (limitError) throw limitError;
  const attachmentIds = input.attachmentIds ?? [];
  if (attachmentIds.length > 0) requirePro(actor.user, "canUseAttachments");
  if (input.recurring) requirePro(actor.user, "canUseRecurring");

  const resolved = await resolveExpenseCurrency(actor, group.currency, input);
  const referencedMemberIds = [
    ...input.payers.map((payer) => payer.memberId),
    ...input.shares.map((share) => share.memberId),
    ...(input.items ?? []).flatMap((item) => item.sharedBy),
  ];
  const members = await requireMembersInGroup(db, group.id, referencedMemberIds);
  const normalized = normalizeExpense({
    amountMinor: input.amountMinor,
    splitMethod: input.splitMethod,
    payers: input.payers,
    shares: input.shares,
    items: input.items,
    memberIds: new Set(members.keys()),
  });

  const spentAt = input.spentAt ? parseDate(input.spentAt, new Date()) : new Date();
  const expenseId = await db.transaction(async (tx) => {
    // A schedule is created first so the initial expense can point at it (recurringId).
    const recurringId = input.recurring
      ? await insertRecurringRow(tx, {
          groupId: group.id,
          createdBy: actor.userId,
          frequency: input.recurring.frequency,
          interval: input.recurring.interval,
          endDate: input.recurring.endDate ? parseDate(input.recurring.endDate, new Date()) : null,
          template: {
            description: input.description.trim(),
            amountMinor: input.amountMinor,
            currency: resolved.currency,
            fxRate: resolved.fxRate,
            categoryId: input.categoryId ?? null,
            notes: input.notes ?? null,
            reimbursable: input.reimbursable ?? false,
            splitMethod: input.splitMethod,
            payers: normalized.payers,
            shares: normalized.shares.map((share) => ({
              memberId: share.memberId,
              weight: share.weight,
              amountMinor: share.amountMinor,
              checked: share.checked,
            })),
            items: normalized.items.map((item) => ({
              name: item.name,
              amountMinor: item.amountMinor,
              quantity: item.quantity,
              sharedBy: item.sharedBy,
            })),
          },
        })
      : null;
    const expense = await insertNormalizedExpense(
      tx,
      {
        groupId: group.id,
        createdBy: actor.userId,
        description: input.description.trim(),
        amountMinor: input.amountMinor,
        currency: resolved.currency,
        fxRate: resolved.fxRate,
        baseAmountMinor: resolved.baseAmountMinor,
        baseCurrency: resolved.baseCurrency,
        categoryId: input.categoryId ?? null,
        spentAt,
        notes: input.notes ?? null,
        reimbursable: input.reimbursable ?? false,
        splitMethod: input.splitMethod,
        recurringId,
      },
      normalized,
    );
    await linkAttachments(tx, attachmentIds, expense.id, actor.userId);
    await recordActivity(tx, {
      groupId: group.id,
      expenseId: expense.id,
      actorId: actor.userId,
      type: "expense.created",
      data: {
        expenseId: expense.id,
        groupId: group.id,
        description: expense.description,
        amountMinor: expense.amountMinor,
        currency: expense.currency,
        recurringId: expense.recurringId,
      },
      summary: `${actor.user.name} added "${expense.description}" in ${group.name}`,
    });
    await notifyGroupMembers(tx, {
      groupId: group.id,
      actorUserId: actor.userId,
      type: "expense",
      title: `${actor.user.name} added "${expense.description}"`,
      body: `${money(expense.amountMinor, expense.currency)} in ${group.name}`,
      data: { expenseId: expense.id, groupId: group.id },
      pref: "expenseAdded",
    });
    return expense.id;
  });

  return getExpense(actor, expenseId);
}

/** GET /api/expenses */
export async function listExpenses(
  actor: RequestContext,
  query: ExpenseQuery,
): Promise<Page<ExpenseSummaryDTO>> {
  const db = getDb();
  const scope = query.scope ?? (query.groupId ? "group" : "all");
  if (query.includeDeleted) {
    if (actor.user.plan !== "pro") throw proRequired("Viewing deleted expenses");
  }

  let groupIds: string[];
  if (scope === "group" || query.groupId) {
    if (!query.groupId) throw badRequest("groupId is required when scope is group");
    await requireMembership(db, query.groupId, actor.userId);
    groupIds = [query.groupId];
  } else {
    const all = await groupIdsForUser(db, actor.userId);
    if (scope === "friends") {
      const counts = await activeMemberCounts(db, all);
      groupIds = all.filter((id) => (counts.get(id) ?? 0) === 2);
    } else {
      groupIds = all;
    }
  }

  const page = await listExpenseRows(db, {
    groupIds,
    categoryId: query.categoryId ?? null,
    memberId: query.memberId ?? null,
    from: query.from ? parseDate(query.from, new Date(0)) : null,
    to: query.to ? parseDate(query.to, new Date()) : null,
    minAmountMinor: query.minAmountMinor ?? null,
    maxAmountMinor: query.maxAmountMinor ?? null,
    includeDeleted: query.includeDeleted ?? false,
    q: query.q ?? null,
    cursor: query.cursor ?? null,
    limit: query.limit,
  });
  const dtos = await buildExpenseDTOs(db, page.items, { viewerUserId: actor.userId });
  return { items: dtos.map(toExpenseSummary), nextCursor: page.nextCursor };
}

/** GET /api/groups/[id]/expenses */
export async function listGroupExpenses(
  actor: RequestContext,
  groupId: string,
  query: Partial<Omit<ExpenseQuery, "groupId" | "scope">> = {},
): Promise<Page<ExpenseSummaryDTO>> {
  await requireMembership(getDb(), groupId, actor.userId);
  return listExpenses(actor, { ...query, limit: query.limit ?? 25, groupId, scope: "group" });
}

/** GET /api/expenses/[id] */
export async function getExpense(actor: RequestContext, expenseId: string): Promise<ExpenseDTO> {
  const db = getDb();
  const context = await loadExpenseContext(db, actor, expenseId, { includeDeleted: true });
  const [dto] = await buildExpenseDTOs(db, [context.expense], {
    viewerUserId: actor.userId,
    includeComments: true,
  });
  if (!dto) throw notFound("Expense");
  return dto;
}

interface ExistingChildren {
  payers: PayerInput[];
  shares: ShareInput[];
  items: ItemInput[];
}

async function loadExistingChildren(executor: Executor, expenseId: string): Promise<ExistingChildren> {
  const db = q(executor);
  const [payerRows, shareRows, itemRows] = await Promise.all([
    db.select().from(expensePayers).where(eq(expensePayers.expenseId, expenseId)),
    db.select().from(expenseShares).where(eq(expenseShares.expenseId, expenseId)),
    db.select().from(expenseItems).where(eq(expenseItems.expenseId, expenseId)),
  ]);
  const itemIds = itemRows.map((item) => item.id);
  const itemShareRows =
    itemIds.length > 0
      ? await db.select().from(expenseItemShares).where(inArray(expenseItemShares.itemId, itemIds))
      : [];
  return {
    payers: payerRows.map((row) => ({ memberId: row.memberId, amountMinor: Number(row.amountMinor) })),
    shares: shareRows.map((row) => ({
      memberId: row.memberId,
      weight: Number(row.weight),
      amountMinor: Number(row.amountMinor),
      checked: row.checked,
    })),
    items: itemRows.map((item) => ({
      name: item.name,
      amountMinor: Number(item.amountMinor),
      quantity: Number(item.quantity),
      sharedBy: itemShareRows.filter((share) => share.itemId === item.id).map((share) => share.memberId),
    })),
  };
}

/** PATCH /api/expenses/[id] — full replace of the split when any split field is provided. */
export async function updateExpense(
  actor: RequestContext,
  expenseId: string,
  input: UpdateExpenseInput,
): Promise<ExpenseDTO> {
  const db = getDb();
  const context = await loadExpenseContext(db, actor, expenseId, { includeDeleted: true });
  assertCanEdit(actor, context);
  const expense = context.expense;

  if (input.restore) {
    if (!expense.deletedAt) return getExpense(actor, expenseId);
    await db.transaction(async (tx) => {
      await tx
        .update(expenses)
        .set({ deletedAt: null, deletedBy: null, updatedAt: new Date() })
        .where(eq(expenses.id, expense.id));
      await recordActivity(tx, {
        groupId: expense.groupId,
        expenseId: expense.id,
        actorId: actor.userId,
        type: "expense.restored",
        data: { expenseId: expense.id, description: expense.description },
        summary: `${actor.user.name} restored "${expense.description}"`,
      });
      if (expense.groupId) {
        await notifyGroupMembers(tx, {
          groupId: expense.groupId,
          actorUserId: actor.userId,
          type: "expense",
          title: `${actor.user.name} restored "${expense.description}"`,
          data: { expenseId: expense.id, groupId: expense.groupId },
          pref: "expenseEdited",
        });
      }
    });
    return getExpense(actor, expenseId);
  }
  if (expense.deletedAt) throw notFound("Expense");
  if (!expense.groupId) throw badRequest("Expenses without a group cannot be edited");

  const group = await loadGroup(db, expense.groupId);
  const existing = await loadExistingChildren(db, expense.id);
  const amountMinor = input.amountMinor ?? expense.amountMinor;
  const splitMethod = input.splitMethod ?? expense.splitMethod;
  const currency = (input.currency ?? expense.currency).trim().toUpperCase();

  let fxRate = Number(expense.fxRate);
  let baseAmountMinor = Number(expense.baseAmountMinor);
  const baseCurrency = expense.baseCurrency;
  const currencyChanged = currency !== expense.currency;
  const amountChanged = amountMinor !== Number(expense.amountMinor);
  if (currencyChanged || amountChanged || input.fxRate !== undefined) {
    if (currency === baseCurrency) {
      fxRate = 1;
      baseAmountMinor = convertMinor(amountMinor, 1, {
        fromMinorUnits: minorUnitsFor(currency),
        toMinorUnits: minorUnitsFor(baseCurrency),
      });
    } else {
      const resolved = await resolveExpenseCurrency(actor, baseCurrency, {
        amountMinor,
        currency,
        fxRate: input.fxRate,
      });
      fxRate = resolved.fxRate;
      baseAmountMinor = resolved.baseAmountMinor;
    }
  }

  const payers = input.payers ?? existing.payers;
  const shares = input.shares ?? existing.shares;
  const items = input.items ?? (existing.items.length > 0 ? existing.items : undefined);
  if (splitMethod === "itemized" && (!items || items.length === 0)) {
    throw validationError("Itemized expenses need at least one line item");
  }

  const referencedMemberIds = [
    ...payers.map((payer) => payer.memberId),
    ...shares.map((share) => share.memberId),
    ...(items ?? []).flatMap((item) => item.sharedBy),
  ];
  const members = await requireMembersInGroup(db, expense.groupId, referencedMemberIds);
  const normalized = normalizeExpense({
    amountMinor,
    splitMethod,
    payers,
    shares,
    items,
    memberIds: new Set(members.keys()),
  });

  const snapshot = await expenseSnapshot(db, expense);
  const spentAt = input.spentAt ? parseDate(input.spentAt, expense.spentAt) : expense.spentAt;
  const attachmentIds = input.attachmentIds ?? [];

  await db.transaction(async (tx) => {
    await tx.insert(expenseRevisions).values({
      expenseId: expense.id,
      editorId: actor.userId,
      action: "update",
      snapshot,
    });
    await tx
      .update(expenses)
      .set({
        description: input.description?.trim() ?? expense.description,
        amountMinor,
        currency,
        fxRate: String(fxRate),
        baseAmountMinor,
        baseCurrency,
        categoryId: input.categoryId === undefined ? expense.categoryId : input.categoryId,
        spentAt,
        notes: input.notes === undefined ? expense.notes : input.notes,
        reimbursable: input.reimbursable ?? expense.reimbursable,
        splitMethod,
        updatedAt: new Date(),
      })
      .where(eq(expenses.id, expense.id));
    await tx.delete(expensePayers).where(eq(expensePayers.expenseId, expense.id));
    await tx.delete(expenseShares).where(eq(expenseShares.expenseId, expense.id));
    await tx.delete(expenseItems).where(eq(expenseItems.expenseId, expense.id));
    await insertExpenseChildren(tx, expense.id, normalized);
    await linkAttachments(tx, attachmentIds, expense.id, actor.userId);
    await recordActivity(tx, {
      groupId: expense.groupId,
      expenseId: expense.id,
      actorId: actor.userId,
      type: "expense.updated",
      data: {
        expenseId: expense.id,
        groupId: expense.groupId,
        description: input.description?.trim() ?? expense.description,
        amountMinor,
        currency,
        changed: Object.keys(input).filter((key) => key !== "restore"),
      },
      summary: `${actor.user.name} edited "${input.description?.trim() ?? expense.description}"`,
    });
    await notifyGroupMembers(tx, {
      groupId: expense.groupId as string,
      actorUserId: actor.userId,
      type: "expense",
      title: `${actor.user.name} edited "${input.description?.trim() ?? expense.description}"`,
      body: `${money(amountMinor, currency)} in ${group.name}`,
      data: { expenseId: expense.id, groupId: expense.groupId },
      pref: "expenseEdited",
    });
  });

  return getExpense(actor, expenseId);
}

/** DELETE /api/expenses/[id] — soft delete. */
export async function deleteExpense(actor: RequestContext, expenseId: string): Promise<{ ok: true }> {
  const db = getDb();
  const context = await loadExpenseContext(db, actor, expenseId);
  assertCanEdit(actor, context);
  const expense = context.expense;
  await db.transaction(async (tx) => {
    await tx
      .update(expenses)
      .set({ deletedAt: new Date(), deletedBy: actor.userId, updatedAt: new Date() })
      .where(eq(expenses.id, expense.id));
    await recordActivity(tx, {
      groupId: expense.groupId,
      expenseId: expense.id,
      actorId: actor.userId,
      type: "expense.deleted",
      data: { expenseId: expense.id, groupId: expense.groupId, description: expense.description },
      summary: `${actor.user.name} deleted "${expense.description}"`,
    });
    if (expense.groupId) {
      await notifyGroupMembers(tx, {
        groupId: expense.groupId,
        actorUserId: actor.userId,
        type: "expense",
        title: `${actor.user.name} deleted "${expense.description}"`,
        data: { expenseId: expense.id, groupId: expense.groupId },
        pref: "expenseDeleted",
      });
    }
  });
  return { ok: true };
}

/** POST /api/expenses/[id]/comments */
export async function addComment(
  actor: RequestContext,
  expenseId: string,
  body: string,
): Promise<ExpenseCommentDTO> {
  const db = getDb();
  const context = await loadExpenseContext(db, actor, expenseId);
  const text = String(body ?? "").trim();
  if (!text) throw validationError("Write a comment first", { body: "required" });
  if (text.length > 2_000) throw validationError("Comments are limited to 2000 characters", { body: "too long" });

  const comment = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(expenseComments)
      .values({ expenseId, userId: actor.userId, body: text })
      .returning();
    if (!row) throw new Error("Failed to insert comment");
    await recordActivity(tx, {
      groupId: context.expense.groupId,
      expenseId,
      actorId: actor.userId,
      type: "expense.comment",
      data: { expenseId, commentId: row.id, description: context.expense.description },
      summary: `${actor.user.name} commented on "${context.expense.description}"`,
    });
    if (context.expense.groupId) {
      await notifyGroupMembers(tx, {
        groupId: context.expense.groupId,
        actorUserId: actor.userId,
        type: "comment",
        title: `${actor.user.name} commented on "${context.expense.description}"`,
        body: text.length > 200 ? `${text.slice(0, 197)}...` : text,
        data: { expenseId, commentId: row.id, groupId: context.expense.groupId },
        pref: "comments",
      });
    }
    return row;
  });

  const user: UserSummary = {
    id: actor.user.id,
    name: actor.user.name,
    email: actor.user.email,
    avatarColor: actor.user.avatarColor,
    avatarUrl: actor.user.avatarUrl,
  };
  return {
    id: comment.id,
    user,
    body: comment.body,
    createdAt: comment.createdAt.toISOString(),
    deleted: false,
  };
}

/** DELETE /api/expenses/[id]/comments/[commentId] */
export async function deleteComment(
  actor: RequestContext,
  expenseId: string,
  commentId: string,
): Promise<{ ok: true }> {
  const db = getDb();
  const context = await loadExpenseContext(db, actor, expenseId);
  const [comment] = await db
    .select()
    .from(expenseComments)
    .where(and(eq(expenseComments.id, commentId), eq(expenseComments.expenseId, expenseId)))
    .limit(1);
  if (!comment || comment.deletedAt) throw notFound("Comment");
  assertCanDeleteComment(actor, context, comment.userId);

  await db.transaction(async (tx) => {
    await tx.update(expenseComments).set({ deletedAt: new Date() }).where(eq(expenseComments.id, commentId));
    await recordActivity(tx, {
      groupId: context.expense.groupId,
      expenseId,
      actorId: actor.userId,
      type: "expense.comment.deleted",
      data: { expenseId, commentId, description: context.expense.description },
      summary: `${actor.user.name} deleted a comment on "${context.expense.description}"`,
    });
  });
  return { ok: true };
}

/** POST /api/expenses/[id]/attachments */
export async function createAttachment(
  actor: RequestContext,
  expenseId: string,
  file: { data: Uint8Array; mimeType: string; filename: string; sizeBytes?: number },
): Promise<AttachmentDTO> {
  const db = getDb();
  const context = await loadExpenseContext(db, actor, expenseId);
  requirePro(actor.user, "canUseAttachments");

  const mimeType = (file.mimeType || "application/octet-stream").toLowerCase();
  const allowed = mimeType === "application/pdf" || mimeType.startsWith("image/");
  if (!allowed || !isAllowedMime(mimeType)) {
    throw validationError("Attachments must be an image (PNG, JPEG, WebP, HEIC) or a PDF");
  }
  const sizeBytes = file.sizeBytes ?? file.data.byteLength;
  if (sizeBytes <= 0) throw validationError("The file is empty");
  if (sizeBytes > MAX_ATTACHMENT_BYTES) throw validationError("Attachments are limited to 10 MB");

  const stored = await saveUpload({ data: file.data, mimeType, filename: file.filename });
  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(attachments)
      .values({
        ownerId: actor.userId,
        expenseId,
        filename: file.filename.slice(0, 255) || "receipt",
        mimeType,
        sizeBytes: stored.sizeBytes,
        storageKey: stored.storageKey,
      })
      .returning();
    if (!created) throw new Error("Failed to insert attachment");
    if (!context.expense.receiptAttachmentId) {
      await tx
        .update(expenses)
        .set({ receiptAttachmentId: created.id, updatedAt: new Date() })
        .where(eq(expenses.id, expenseId));
    }
    await recordActivity(tx, {
      groupId: context.expense.groupId,
      expenseId,
      actorId: actor.userId,
      type: "expense.attachment",
      data: { expenseId, attachmentId: created.id, description: context.expense.description },
      summary: `${actor.user.name} attached a file to "${context.expense.description}"`,
    });
    return created;
  });

  return {
    id: row.id,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    url: `/api/attachments/${row.id}`,
  };
}

export interface AttachmentDownload {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  data: Buffer;
}

/**
 * GET /api/attachments/[id] — owner or a member of the expense's group may read the bytes.
 */
export async function downloadAttachment(
  actor: RequestContext,
  attachmentId: string,
): Promise<AttachmentDownload> {
  const db = getDb();
  const [row] = await db.select().from(attachments).where(eq(attachments.id, attachmentId)).limit(1);
  if (!row) throw notFound("Attachment");

  if (row.expenseId) {
    const expense = await loadExpenseRow(db, row.expenseId);
    if (!expense) throw notFound("Attachment");
    if (expense.groupId) {
      await requireMembership(db, expense.groupId, actor.userId);
    } else if (expense.createdBy !== actor.userId && row.ownerId !== actor.userId) {
      throw forbidden("You do not have access to this file");
    }
  } else if (row.ownerId !== actor.userId) {
    throw forbidden("You do not have access to this file");
  }

  const data = await readUpload(row.storageKey);
  return {
    id: row.id,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    data,
  };
}

/** Used by export/insights: all expense ids in a group, oldest first. */
export async function groupExpenseIds(executor: Executor, groupId: string): Promise<string[]> {
  const rows = await q(executor)
    .select({ id: expenses.id })
    .from(expenses)
    .where(and(eq(expenses.groupId, groupId), isNull(expenses.deletedAt)))
    .orderBy(expenses.spentAt);
  return rows.map((row) => row.id);
}
