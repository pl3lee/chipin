import { asc, eq, inArray } from "drizzle-orm";
import type { AttachmentDTO, ExpenseDTO } from "@chipin/contracts";
import {
  attachments,
  budgets,
  expenseComments,
  expenses,
  groupMembers,
  groups,
  recurringExpenses,
  savedSearches,
  settlements,
  users,
  type GroupMember,
} from "@chipin/db";
import { minorUnitsFor } from "@chipin/domain";
import type { RequestContext } from "../auth/types";
import { getDb } from "../db";
import { requirePro } from "../entitlements";
import { groupIdsForUser, loadMembers, toMemberRef } from "../expenses/access";
import { buildExpenseDTOs } from "../expenses/repo";
import { q, type Executor } from "../expenses/shared";
import { toUserSummary } from "../auth/index";

/** Render integer minor units as a decimal string, without floating point. */
export function minorToDecimal(amountMinor: number, currency: string): string {
  const units = minorUnitsFor(currency);
  const negative = amountMinor < 0;
  const absolute = Math.abs(Math.trunc(amountMinor));
  const factor = 10 ** units;
  const whole = Math.floor(absolute / factor);
  const fraction = absolute % factor;
  const sign = negative ? "-" : "";
  return units === 0 ? `${sign}${whole}` : `${sign}${whole}.${String(fraction).padStart(units, "0")}`;
}

/** RFC 4180 field escaping: quote when needed, double embedded quotes. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

const CSV_HEADER = [
  "Expense ID",
  "Date",
  "Description",
  "Group",
  "Category",
  "Paid by",
  "Amount",
  "Currency",
  "FX rate",
  "Base amount",
  "Base currency",
  "Split method",
  "Notes",
  "Reimbursable",
  "Created by",
  "Created at",
  "Deleted at",
] as const;

async function loadExpensePage(
  executor: Executor,
  groupIds: readonly string[],
  viewerUserId: string,
): Promise<ExpenseDTO[]> {
  if (groupIds.length === 0) return [];
  const db = q(executor);
  const rows = await db
    .select()
    .from(expenses)
    .where(inArray(expenses.groupId, Array.from(groupIds)))
    .orderBy(asc(expenses.spentAt), asc(expenses.id));
  const out: ExpenseDTO[] = [];
  for (let index = 0; index < rows.length; index += 200) {
    const chunk = rows.slice(index, index + 200);
    out.push(...(await buildExpenseDTOs(executor, chunk, { viewerUserId })));
  }
  return out;
}

/** GET /api/export/expenses.csv */
export async function exportExpensesCsv(actor: RequestContext): Promise<{ filename: string; csv: string }> {
  requirePro(actor.user, "canExport");
  const db = getDb();
  const groupIds = await groupIdsForUser(db, actor.userId);
  const dtos = await loadExpensePage(db, groupIds, actor.userId);
  const rows: (string | number | null | undefined)[][] = [[...CSV_HEADER]];
  for (const dto of dtos) {
    if (dto.deletedAt) continue;
    rows.push([
      dto.id,
      dto.spentAt,
      dto.description,
      dto.groupName ?? "",
      dto.category?.name ?? "",
      dto.payers.map((payer) => `${payer.member.name} (${minorToDecimal(payer.amountMinor, dto.currency)})`).join("; "),
      minorToDecimal(dto.amountMinor, dto.currency),
      dto.currency,
      dto.fxRate,
      minorToDecimal(dto.baseAmountMinor, dto.baseCurrency),
      dto.baseCurrency,
      dto.splitMethod,
      dto.notes ?? "",
      dto.reimbursable ? "yes" : "no",
      dto.createdBy?.name ?? "",
      dto.createdAt,
      dto.deletedAt ?? "",
    ]);
  }
  return {
    filename: `chipin-expenses-${new Date().toISOString().slice(0, 10)}.csv`,
    csv: toCsv(rows),
  };
}

/** GET /api/export/account.json */
export async function exportAccount(actor: RequestContext): Promise<Record<string, unknown>> {
  requirePro(actor.user, "canExport");
  const db = getDb();
  const groupIds = await groupIdsForUser(db, actor.userId);
  const groupRows = groupIds.length > 0 ? await db.select().from(groups).where(inArray(groups.id, groupIds)) : [];
  const memberRows = groupIds.length > 0 ? await db.select().from(groupMembers).where(inArray(groupMembers.groupId, groupIds)) : [];
  const memberMap = await loadMembers(db, memberRows.map((row) => row.id));
  const expenseRows = await loadExpensePage(db, groupIds, actor.userId);
  const expenseIds = expenseRows.map((row) => row.id);

  const [settlementRows, commentRows, attachmentRows, budgetRows, recurringRows, savedRows] = await Promise.all([
    groupIds.length > 0
      ? db.select().from(settlements).where(inArray(settlements.groupId, groupIds))
      : Promise.resolve([]),
    expenseIds.length > 0
      ? db.select().from(expenseComments).where(inArray(expenseComments.expenseId, expenseIds))
      : Promise.resolve([]),
    expenseIds.length > 0
      ? db.select().from(attachments).where(inArray(attachments.expenseId, expenseIds))
      : Promise.resolve([]),
    db.select().from(budgets).where(eq(budgets.userId, actor.userId)),
    db.select().from(recurringExpenses).where(eq(recurringExpenses.createdBy, actor.userId)),
    db.select().from(savedSearches).where(eq(savedSearches.userId, actor.userId)),
  ]);

  const settlementMemberships = memberMap;
  const commentUserIds = Array.from(
    new Set(commentRows.map((row) => row.userId).filter((id): id is string => Boolean(id))),
  );
  const commentUsers = commentUserIds.length > 0 ? await db.select().from(users).where(inArray(users.id, commentUserIds)) : [];
  const commentUserById = new Map(commentUsers.map((row) => [row.id, row]));
  const attachmentDtos: AttachmentDTO[] = attachmentRows.map((row) => ({
    id: row.id,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    url: `/api/attachments/${row.id}`,
  }));

  return {
    exportedAt: new Date().toISOString(),
    user: toUserSummary(actor.user),
    groups: groupRows.map((group) => ({
      ...group,
      createdAt: group.createdAt.toISOString(),
      updatedAt: group.updatedAt.toISOString(),
      archivedAt: group.archivedAt ? group.archivedAt.toISOString() : null,
      members: memberRows
        .filter((member) => member.groupId === group.id)
        .map((member: GroupMember) => {
          const record = settlementMemberships.get(member.id);
          return record ? toMemberRef(record) : null;
        })
        .filter(Boolean),
    })),
    expenses: expenseRows,
    settlements: settlementRows.map((row) => {
      const from = settlementMemberships.get(row.fromMemberId);
      const to = settlementMemberships.get(row.toMemberId);
      return {
        id: row.id,
        groupId: row.groupId,
        from: from ? toMemberRef(from) : null,
        to: to ? toMemberRef(to) : null,
        amountMinor: Number(row.amountMinor),
        currency: row.currency,
        baseAmountMinor: Number(row.baseAmountMinor),
        baseCurrency: row.baseCurrency,
        settledAt: row.settledAt.toISOString(),
        method: row.method,
        note: row.note,
        createdAt: row.createdAt.toISOString(),
        deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
      };
    }),
    comments: commentRows.map((row) => ({
      id: row.id,
      expenseId: row.expenseId,
      user: row.userId && commentUserById.has(row.userId) ? toUserSummary(commentUserById.get(row.userId) as typeof users.$inferSelect) : null,
      body: row.deletedAt ? null : row.body,
      createdAt: row.createdAt.toISOString(),
      deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    })),
    attachments: attachmentDtos,
    budgets: budgetRows.map((row) => ({
      ...row,
      amountMinor: Number(row.amountMinor),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
    recurring: recurringRows.map((row) => ({
      ...row,
      anchor: row.anchor.toISOString(),
      nextRunAt: row.nextRunAt.toISOString(),
      endDate: row.endDate ? row.endDate.toISOString() : null,
      lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
    savedSearches: savedRows.map((row) => ({
      id: row.id,
      name: row.name,
      query: row.query,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}
