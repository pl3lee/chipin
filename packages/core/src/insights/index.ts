import { and, gte, inArray, isNull, lte } from "drizzle-orm";
import type { CategoryDTO, InsightsDTO, InsightsQuery } from "@chipin/contracts";
import { categories, expensePayers, expenses, groups, type Category } from "@chipin/db";
import { convertMinor, minorUnitsFor } from "@chipin/domain";
import type { RequestContext } from "../auth/types";
import { getDb } from "../db";
import { requirePro } from "../entitlements";
import { badRequest } from "../errors";
import { getRate } from "../fx";
import { groupIdsForUser, loadMembers, requireMembership, toMemberRef } from "../expenses/access";
import { q, parseDate, type Executor } from "../expenses/shared";
import { buildExpenseDTOs, toCategoryDTO, toExpenseSummary } from "../expenses/repo";

export interface InsightPayer {
  memberId: string;
  amountMinor: number;
}

export interface InsightRow {
  id: string;
  spentAt: Date;
  amountMinor: number;
  /** Expense amount converted into the insight currency. */
  baseAmountMinor: number;
  category: CategoryDTO | null;
  groupId: string | null;
  groupName: string | null;
  groupEmoji: string | null;
  payers: InsightPayer[];
}

export interface InsightAggregates {
  totalMinor: number;
  previousTotalMinor: number;
  deltaPct: number | null;
  averagePerDayMinor: number;
  count: number;
  byCategory: InsightsDTO["byCategory"];
  byMonth: InsightsDTO["byMonth"];
  byGroup: InsightsDTO["byGroup"];
  byMember: InsightsDTO["byMember"];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function daysBetween(from: Date, to: Date): number {
  return Math.max(1, Math.ceil((to.getTime() - from.getTime()) / DAY_MS));
}

/**
 * Pure aggregation used by GET /api/insights. All inputs are already converted into the target
 * currency; the previous window's total is passed in so the delta stays a single subtraction.
 */
export function aggregateInsights(
  rows: readonly InsightRow[],
  options: { from: Date; to: Date; currency: string; previousTotalMinor: number },
): InsightAggregates {
  const totalMinor = rows.reduce((sum, row) => sum + row.baseAmountMinor, 0);
  const byCategoryMap = new Map<string, { category: CategoryDTO | null; amountMinor: number }>();
  const byMonthMap = new Map<string, number>();
  const byGroupMap = new Map<string, { groupId: string; name: string; emoji: string; amountMinor: number }>();
  const byMemberMap = new Map<string, { memberId: string; name: string; avatarColor: string; amountMinor: number }>();

  for (const row of rows) {
    const categoryKey = row.category?.id ?? "none";
    const categoryEntry = byCategoryMap.get(categoryKey);
    if (categoryEntry) categoryEntry.amountMinor += row.baseAmountMinor;
    else byCategoryMap.set(categoryKey, { category: row.category, amountMinor: row.baseAmountMinor });

    const month = monthKey(row.spentAt);
    byMonthMap.set(month, (byMonthMap.get(month) ?? 0) + row.baseAmountMinor);

    if (row.groupId) {
      const groupEntry = byGroupMap.get(row.groupId);
      if (groupEntry) groupEntry.amountMinor += row.baseAmountMinor;
      else
        byGroupMap.set(row.groupId, {
          groupId: row.groupId,
          name: row.groupName ?? "Group",
          emoji: row.groupEmoji ?? "🧾",
          amountMinor: row.baseAmountMinor,
        });
    }

    for (const payer of row.payers) {
      const memberEntry = byMemberMap.get(payer.memberId);
      if (memberEntry) memberEntry.amountMinor += payer.amountMinor;
      else
        byMemberMap.set(payer.memberId, {
          memberId: payer.memberId,
          name: payer.memberId,
          avatarColor: "#94a3b8",
          amountMinor: payer.amountMinor,
        });
    }
  }

  const previousTotalMinor = options.previousTotalMinor;
  const deltaPct =
    previousTotalMinor === 0
      ? null
      : Math.round(((totalMinor - previousTotalMinor) / previousTotalMinor) * 1000) / 10;

  return {
    totalMinor,
    previousTotalMinor,
    deltaPct,
    averagePerDayMinor: Math.round(totalMinor / daysBetween(options.from, options.to)),
    count: rows.length,
    byCategory: Array.from(byCategoryMap.values())
      .map((entry) => ({
        category: entry.category,
        amountMinor: entry.amountMinor,
        share: totalMinor === 0 ? 0 : Math.round((entry.amountMinor / totalMinor) * 1000) / 1000,
      }))
      .sort((a, b) => b.amountMinor - a.amountMinor),
    byMonth: Array.from(byMonthMap.entries())
      .map(([month, amountMinor]) => ({ month, amountMinor }))
      .sort((a, b) => a.month.localeCompare(b.month)),
    byGroup: Array.from(byGroupMap.values()).sort((a, b) => b.amountMinor - a.amountMinor),
    byMember: Array.from(byMemberMap.values()).sort((a, b) => b.amountMinor - a.amountMinor),
  };
}

function startOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

interface RawExpense {
  id: string;
  spentAt: Date;
  amountMinor: number;
  currency: string;
  fxRate: string;
  baseAmountMinor: number;
  baseCurrency: string;
  categoryId: string | null;
  groupId: string | null;
}

async function loadRawExpenses(
  executor: Executor,
  filters: { groupIds: readonly string[]; from: Date; to: Date },
): Promise<RawExpense[]> {
  if (filters.groupIds.length === 0) return [];
  const rows = await q(executor)
    .select({
      id: expenses.id,
      spentAt: expenses.spentAt,
      amountMinor: expenses.amountMinor,
      currency: expenses.currency,
      fxRate: expenses.fxRate,
      baseAmountMinor: expenses.baseAmountMinor,
      baseCurrency: expenses.baseCurrency,
      categoryId: expenses.categoryId,
      groupId: expenses.groupId,
    })
    .from(expenses)
    .where(
      and(
        inArray(expenses.groupId, filters.groupIds),
        isNull(expenses.deletedAt),
        gte(expenses.spentAt, filters.from),
        lte(expenses.spentAt, filters.to),
      ),
    );
  return rows.map((row) => ({
    id: row.id,
    spentAt: row.spentAt,
    amountMinor: Number(row.amountMinor),
    currency: row.currency,
    fxRate: row.fxRate,
    baseAmountMinor: Number(row.baseAmountMinor),
    baseCurrency: row.baseCurrency,
    categoryId: row.categoryId,
    groupId: row.groupId,
  }));
}

/** GET /api/insights */
export async function getInsights(actor: RequestContext, query: InsightsQuery = {}): Promise<InsightsDTO> {
  const db = getDb();
  requirePro(actor.user, "canUseCharts");

  if (query.groupId) await requireMembership(db, query.groupId, actor.userId);
  const groupIds = query.groupId ? [query.groupId] : await groupIdsForUser(db, actor.userId);
  const targetCurrency = (query.currency ?? actor.user.defaultCurrency).toUpperCase();

  const now = new Date();
  const to = query.to ? parseDate(query.to, now) : now;
  const from = query.from ? parseDate(query.from, startOfMonth(now)) : startOfMonth(now);
  if (from.getTime() >= to.getTime()) throw badRequest("The 'from' date must be before 'to'");

  const span = to.getTime() - from.getTime();
  const previousFrom = new Date(from.getTime() - span);
  const previousTo = new Date(from.getTime() - 1);

  const [rows, previousRows] = await Promise.all([
    loadRawExpenses(db, { groupIds, from: startOfDay(from), to }),
    loadRawExpenses(db, { groupIds, from: previousFrom, to: previousTo }),
  ]);

  // One rate per distinct base currency keeps the conversion work bounded.
  const baseCurrencies = Array.from(new Set([...rows, ...previousRows].map((row) => row.baseCurrency.toUpperCase())));
  const rateEntries = await Promise.all(
    baseCurrencies.map(async (code) => [code, code === targetCurrency ? 1 : await getRate(code, targetCurrency)] as const),
  );
  const rates = new Map<string, number>(rateEntries);

  const categoryIds = Array.from(
    new Set(rows.map((row) => row.categoryId).filter((id): id is string => Boolean(id))),
  );
  const groupIdsInRows = Array.from(
    new Set(rows.map((row) => row.groupId).filter((id): id is string => Boolean(id))),
  );
  const [categoryRows, groupRows, payerRows] = await Promise.all([
    categoryIds.length > 0
      ? db.select().from(categories).where(inArray(categories.id, categoryIds))
      : Promise.resolve([] as Category[]),
    groupIdsInRows.length > 0
      ? db
          .select({ id: groups.id, name: groups.name, emoji: groups.emoji })
          .from(groups)
          .where(inArray(groups.id, groupIdsInRows))
      : Promise.resolve([] as { id: string; name: string; emoji: string }[]),
    rows.length > 0
      ? db.select().from(expensePayers).where(inArray(expensePayers.expenseId, rows.map((row) => row.id)))
      : Promise.resolve([]),
  ]);

  const categoryById = new Map(categoryRows.map((row) => [row.id, row]));
  const groupById = new Map(groupRows.map((row) => [row.id, row]));
  const rateOf = (currency: string) => rates.get(currency.toUpperCase()) ?? 1;

  const toInsightRow = (row: RawExpense): InsightRow => {
    const rate = rateOf(row.baseCurrency);
    const category = row.categoryId ? categoryById.get(row.categoryId) : undefined;
    const group = row.groupId ? groupById.get(row.groupId) : undefined;
    return {
      id: row.id,
      spentAt: row.spentAt,
      amountMinor: row.amountMinor,
      baseAmountMinor: convertMinor(row.baseAmountMinor, rate, {
        fromMinorUnits: minorUnitsFor(row.baseCurrency),
        toMinorUnits: minorUnitsFor(targetCurrency),
      }),
      category: category ? toCategoryDTO(category) : null,
      groupId: row.groupId,
      groupName: group?.name ?? null,
      groupEmoji: group?.emoji ?? null,
      payers: [],
    };
  };

  const normalizedRows = rows.map(toInsightRow);
  const normalizedPrevious = previousRows.map(toInsightRow);
  const byId = new Map(normalizedRows.map((row) => [row.id, row]));
  const rawById = new Map(rows.map((row) => [row.id, row]));
  for (const payer of payerRows) {
    const expenseRow = rawById.get(payer.expenseId);
    const insightRow = byId.get(payer.expenseId);
    if (!expenseRow || !insightRow) continue;
    const converted = convertMinor(Number(payer.amountMinor), Number(expenseRow.fxRate), {
      fromMinorUnits: minorUnitsFor(expenseRow.currency),
      toMinorUnits: minorUnitsFor(expenseRow.baseCurrency),
    });
    insightRow.payers.push({
      memberId: payer.memberId,
      amountMinor: convertMinor(converted, rateOf(expenseRow.baseCurrency), {
        fromMinorUnits: minorUnitsFor(expenseRow.baseCurrency),
        toMinorUnits: minorUnitsFor(targetCurrency),
      }),
    });
  }

  const previousTotalMinor = normalizedPrevious.reduce((sum, row) => sum + row.baseAmountMinor, 0);
  const aggregates = aggregateInsights(normalizedRows, { from, to, currency: targetCurrency, previousTotalMinor });

  // Resolve member names/avatars for the by-member series, then fold group memberships back into
  // people: one payer has a different memberId in every group, but the chart is about the human.
  const memberIds = aggregates.byMember.map((entry) => entry.memberId);
  const members = await loadMembers(db, memberIds);
  const byPersonId = new Map<string, { memberId: string; name: string; avatarColor: string; amountMinor: number }>();
  for (const entry of aggregates.byMember) {
    const member = members.get(entry.memberId);
    const ref = member ? toMemberRef(member) : null;
    const personId = ref?.userId ?? entry.memberId;
    const existing = byPersonId.get(personId);
    if (existing) {
      existing.amountMinor += entry.amountMinor;
      continue;
    }
    byPersonId.set(personId, {
      memberId: entry.memberId,
      name: ref?.name ?? entry.name,
      avatarColor: ref?.avatarColor ?? entry.avatarColor,
      amountMinor: entry.amountMinor,
    });
  }
  const byMember = Array.from(byPersonId.values()).sort((a, b) => b.amountMinor - a.amountMinor);

  const topRows = normalizedRows
    .slice()
    .sort((a, b) => b.baseAmountMinor - a.baseAmountMinor)
    .slice(0, 8);
  const topIds = topRows.map((row) => row.id);
  const topExpenseRows = topIds.length > 0 ? await db.select().from(expenses).where(inArray(expenses.id, topIds)) : [];
  const topDtos = await buildExpenseDTOs(db, topExpenseRows, { viewerUserId: actor.userId });
  const topExpenses = topDtos
    .map(toExpenseSummary)
    .sort((a, b) => topIds.indexOf(a.id) - topIds.indexOf(b.id));

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    currency: targetCurrency,
    ...aggregates,
    byMember,
    topExpenses,
  };
}

export * from "./budgets";
