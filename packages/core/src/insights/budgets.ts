import { and, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import type { BudgetDTO, CreateBudgetInput } from "@chipin/contracts";
import {
  budgets,
  categories,
  expenseShares,
  expenses,
  groupMembers,
  groups,
  type Category,
  type Group,
} from "@chipin/db";
import { convertMinor, formatMoney, minorUnitsFor } from "@chipin/domain";
import type { RequestContext } from "../auth/types";
import { getDb } from "../db";
import { requirePro } from "../entitlements";
import { badRequest, notFound, validationError } from "../errors";
import { recordActivity } from "../activity";
import { getRate } from "../fx";
import { requireMembership } from "../expenses/access";
import { q, type Executor } from "../expenses/shared";
import { toCategoryDTO } from "../expenses/repo";

export type BudgetRow = typeof budgets.$inferSelect;
export type BudgetPeriodName = "weekly" | "monthly" | "yearly";

export interface BudgetPeriod {
  /** Inclusive. */
  start: Date;
  /** Exclusive. */
  end: Date;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

export function parseStartsOn(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw badRequest("startsOn must be a YYYY-MM-DD date");
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (!Number.isFinite(date.getTime())) throw badRequest("startsOn is not a valid date");
  return date;
}

function addMonthsUtc(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const targetYear = year + Math.floor(month / 12);
  const targetMonth = ((month % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(date.getUTCDate(), lastDay)));
}

/**
 * The budget period containing the given instant, measured forward from startsOn.
 * Weekly = 7-day blocks, monthly = calendar months, yearly = 12-month blocks.
 */
export function budgetPeriodFor(startsOn: Date, period: BudgetPeriodName, now: Date): BudgetPeriod {
  if (now.getTime() < startsOn.getTime()) {
    return { start: startsOn, end: periodEnd(startsOn, period) };
  }
  let start = startsOn;
  let end = periodEnd(start, period);
  let guard = 0;
  while (now.getTime() >= end.getTime() && guard < 2_000) {
    start = end;
    end = periodEnd(start, period);
    guard += 1;
  }
  return { start, end };
}

function periodEnd(start: Date, period: BudgetPeriodName): Date {
  switch (period) {
    case "weekly":
      return new Date(start.getTime() + 7 * DAY_MS);
    case "monthly":
      return addMonthsUtc(start, 1);
    case "yearly":
      return addMonthsUtc(start, 12);
    default: {
      const never: never = period;
      throw new Error(`Unknown budget period ${String(never)}`);
    }
  }
}

export function pacePctFor(period: BudgetPeriod, now: Date): number {
  const length = period.end.getTime() - period.start.getTime();
  if (length <= 0) return 100;
  const elapsed = Math.min(Math.max(now.getTime() - period.start.getTime(), 0), length);
  return Math.round((elapsed / length) * 1000) / 10;
}

async function spentForBudget(
  executor: Executor,
  actorUserId: string,
  budget: BudgetRow,
  period: BudgetPeriod,
): Promise<number> {
  const db = q(executor);
  const currency = budget.currency.toUpperCase();
  const categoryFilter = budget.categoryId ? eq(expenses.categoryId, budget.categoryId) : undefined;

  if (budget.groupId) {
    const rows = await db
      .select({
        amountMinor: expenses.baseAmountMinor,
        baseCurrency: expenses.baseCurrency,
      })
      .from(expenses)
      .where(
        and(
          eq(expenses.groupId, budget.groupId),
          isNull(expenses.deletedAt),
          gte(expenses.spentAt, period.start),
          lt(expenses.spentAt, period.end),
          categoryFilter,
        ),
      );
    let total = 0;
    const rates = new Map<string, number>();
    for (const row of rows) {
      const base = row.baseCurrency.toUpperCase();
      if (base === currency) {
        total += Number(row.amountMinor);
        continue;
      }
      let rate = rates.get(base);
      if (rate === undefined) {
        rate = await getRate(base, currency);
        rates.set(base, rate);
      }
      total += convertMinor(Number(row.amountMinor), rate, {
        fromMinorUnits: minorUnitsFor(base),
        toMinorUnits: minorUnitsFor(currency),
      });
    }
    return total;
  }

  // Personal budget: count only this user's share of each expense.
  const rows = await db
    .select({
      shareAmountMinor: expenseShares.amountMinor,
      fxRate: expenses.fxRate,
      baseCurrency: expenses.baseCurrency,
      currency: expenses.currency,
    })
    .from(expenseShares)
    .innerJoin(expenses, eq(expenses.id, expenseShares.expenseId))
    .innerJoin(groupMembers, eq(groupMembers.id, expenseShares.memberId))
    .where(
      and(
        eq(groupMembers.userId, actorUserId),
        isNull(expenses.deletedAt),
        gte(expenses.spentAt, period.start),
        lt(expenses.spentAt, period.end),
        categoryFilter,
      ),
    );
  let total = 0;
  const rates = new Map<string, number>();
  for (const row of rows) {
    const base = row.baseCurrency.toUpperCase();
    const converted = convertMinor(Number(row.shareAmountMinor), Number(row.fxRate), {
      fromMinorUnits: minorUnitsFor(row.currency),
      toMinorUnits: minorUnitsFor(base),
    });
    if (base === currency) {
      total += converted;
      continue;
    }
    let rate = rates.get(base);
    if (rate === undefined) {
      rate = await getRate(base, currency);
      rates.set(base, rate);
    }
    total += convertMinor(converted, rate, {
      fromMinorUnits: minorUnitsFor(base),
      toMinorUnits: minorUnitsFor(currency),
    });
  }
  return total;
}

async function decorate(
  executor: Executor,
  actorUserId: string,
  rows: BudgetRow[],
  now = new Date(),
): Promise<BudgetDTO[]> {
  if (rows.length === 0) return [];
  const db = q(executor);
  const groupIds = Array.from(new Set(rows.map((row) => row.groupId).filter((id): id is string => Boolean(id))));
  const categoryIds = Array.from(
    new Set(rows.map((row) => row.categoryId).filter((id): id is string => Boolean(id))),
  );
  const [groupRows, categoryRows] = await Promise.all([
    groupIds.length > 0
      ? db.select({ id: groups.id, name: groups.name }).from(groups).where(inArray(groups.id, groupIds))
      : Promise.resolve([] as Pick<Group, "id" | "name">[]),
    categoryIds.length > 0
      ? db.select().from(categories).where(inArray(categories.id, categoryIds))
      : Promise.resolve([] as Category[]),
  ]);
  const groupById = new Map(groupRows.map((row) => [row.id, row]));
  const categoryById = new Map(categoryRows.map((row) => [row.id, row]));

  return Promise.all(
    rows.map(async (row) => {
      const startsOn = typeof row.startsOn === "string" ? row.startsOn : String(row.startsOn);
      const startDate = parseStartsOn(startsOn.slice(0, 10));
      const period = budgetPeriodFor(startDate, row.period, now);
      const spentMinor = await spentForBudget(executor, actorUserId, row, period);
      const amountMinor = Number(row.amountMinor);
      const category = row.categoryId ? categoryById.get(row.categoryId) : undefined;
      const group = row.groupId ? groupById.get(row.groupId) : undefined;
      return {
        id: row.id,
        name: row.name,
        groupId: row.groupId,
        groupName: group?.name ?? null,
        category: category ? toCategoryDTO(category) : null,
        amountMinor,
        currency: row.currency,
        period: row.period,
        spentMinor,
        remainingMinor: amountMinor - spentMinor,
        pctUsed: amountMinor === 0 ? 0 : Math.round((spentMinor / amountMinor) * 1000) / 10,
        pacePct: pacePctFor(period, now),
        startsOn,
      } satisfies BudgetDTO;
    }),
  );
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function normalizeCurrency(value: string): string {
  const currency = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw validationError("currency must be a 3-letter code");
  return currency;
}

/** GET /api/budgets */
export async function listBudgets(actor: RequestContext): Promise<BudgetDTO[]> {
  requirePro(actor.user, "canUseBudgets");
  const db = getDb();
  const rows = await db
    .select()
    .from(budgets)
    .where(eq(budgets.userId, actor.userId))
    .orderBy(budgets.createdAt);
  return decorate(db, actor.userId, rows);
}

/** POST /api/budgets */
export async function createBudget(actor: RequestContext, input: CreateBudgetInput): Promise<BudgetDTO> {
  requirePro(actor.user, "canUseBudgets");
  const db = getDb();
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw validationError("The budget amount must be greater than zero");
  }
  if (input.groupId) await requireMembership(db, input.groupId, actor.userId);
  if (input.categoryId) {
    const [category] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.id, input.categoryId))
      .limit(1);
    if (!category) throw validationError("Category not found", { categoryId: "unknown" });
  }
  const startsOn = input.startsOn ? input.startsOn.slice(0, 10) : todayIsoDate();
  parseStartsOn(startsOn);
  const currency = normalizeCurrency(input.currency);

  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(budgets)
      .values({
        userId: actor.userId,
        groupId: input.groupId ?? null,
        categoryId: input.categoryId ?? null,
        name: input.name?.trim() || "Budget",
        amountMinor: input.amountMinor,
        currency,
        period: input.period,
        startsOn,
      })
      .returning();
    if (!created) throw new Error("Failed to insert budget");
    await recordActivity(tx, {
      groupId: created.groupId,
      actorId: actor.userId,
      type: "budget.created",
      data: { budgetId: created.id, name: created.name, amountMinor: Number(created.amountMinor), currency },
      summary: `${actor.user.name} created the budget "${created.name}" (${formatMoney(input.amountMinor, currency, { minorUnits: minorUnitsFor(currency) })} / ${input.period})`,
    });
    return created;
  });
  const [dto] = await decorate(db, actor.userId, [row]);
  if (!dto) throw notFound("Budget");
  return dto;
}

export interface UpdateBudgetInput {
  name?: string;
  groupId?: string | null;
  categoryId?: string | null;
  amountMinor?: number;
  currency?: string;
  period?: BudgetPeriodName;
  startsOn?: string;
}

async function loadOwnedBudget(actor: RequestContext, budgetId: string): Promise<BudgetRow> {
  const db = getDb();
  const [row] = await db.select().from(budgets).where(eq(budgets.id, budgetId)).limit(1);
  if (!row) throw notFound("Budget");
  if (row.userId !== actor.userId) throw notFound("Budget");
  return row;
}

/** PATCH /api/budgets/[id] */
export async function updateBudget(
  actor: RequestContext,
  budgetId: string,
  input: UpdateBudgetInput,
): Promise<BudgetDTO> {
  requirePro(actor.user, "canUseBudgets");
  const db = getDb();
  const existing = await loadOwnedBudget(actor, budgetId);
  if (input.groupId) await requireMembership(db, input.groupId, actor.userId);
  if (input.categoryId) {
    const [category] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.id, input.categoryId))
      .limit(1);
    if (!category) throw validationError("Category not found", { categoryId: "unknown" });
  }
  if (input.amountMinor !== undefined && (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0)) {
    throw validationError("The budget amount must be greater than zero");
  }
  const startsOn = input.startsOn ? input.startsOn.slice(0, 10) : existing.startsOn;
  parseStartsOn(typeof startsOn === "string" ? startsOn : String(startsOn));
  const currency = input.currency ? normalizeCurrency(input.currency) : existing.currency;

  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(budgets)
      .set({
        name: input.name?.trim() || existing.name,
        groupId: input.groupId === undefined ? existing.groupId : input.groupId,
        categoryId: input.categoryId === undefined ? existing.categoryId : input.categoryId,
        amountMinor: input.amountMinor ?? Number(existing.amountMinor),
        currency,
        period: input.period ?? existing.period,
        startsOn,
        updatedAt: new Date(),
      })
      .where(eq(budgets.id, existing.id))
      .returning();
    if (!updated) throw notFound("Budget");
    await recordActivity(tx, {
      groupId: updated.groupId,
      actorId: actor.userId,
      type: "budget.updated",
      data: { budgetId: updated.id, name: updated.name },
      summary: `${actor.user.name} updated the budget "${updated.name}"`,
    });
    return updated;
  });
  const [dto] = await decorate(db, actor.userId, [row]);
  if (!dto) throw notFound("Budget");
  return dto;
}

/** DELETE /api/budgets/[id] */
export async function deleteBudget(actor: RequestContext, budgetId: string): Promise<{ ok: true }> {
  requirePro(actor.user, "canUseBudgets");
  const db = getDb();
  const existing = await loadOwnedBudget(actor, budgetId);
  await db.transaction(async (tx) => {
    await tx.delete(budgets).where(eq(budgets.id, existing.id));
    await recordActivity(tx, {
      groupId: existing.groupId,
      actorId: actor.userId,
      type: "budget.deleted",
      data: { budgetId: existing.id, name: existing.name },
      summary: `${actor.user.name} deleted the budget "${existing.name}"`,
    });
  });
  return { ok: true };
}
