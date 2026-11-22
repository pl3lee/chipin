import { and, desc, eq, inArray, lte, or } from "drizzle-orm";
import type { CreateExpenseInput, RecurringDTO } from "@chipin/contracts";
import { createExpenseSchema } from "@chipin/contracts";
import {
  categories,
  expenses,
  groups,
  recurringExpenses,
  users,
  type Category,
  type Group,
  type GroupMember,
} from "@chipin/db";
import { convertMinor, minorUnitsFor, nextOccurrence, type Frequency } from "@chipin/domain";
import type { RequestContext } from "../auth/types";
import { getDb } from "../db";
import { requirePro } from "../entitlements";
import { conflict, forbidden, notFound, validationError } from "../errors";
import { recordActivity } from "../activity";
import { notifyGroupMembers } from "../notifications";
import {
  groupIdsForUser,
  isGroupAdmin,
  loadGroup,
  requireMembersInGroup,
  requireMembership,
} from "../expenses/access";
import { getExpense, insertNormalizedExpense } from "../expenses";
import { normalizeExpense } from "../expenses/validate";
import { q, type Executor } from "../expenses/shared";
import { toCategoryDTO } from "../expenses/repo";
import { getRate } from "../fx";
import {
  advanceNextRunAt,
  assertRecurrence,
  dueOccurrences,
  scheduleLabel,
  toRule,
} from "./schedule";
import { insertRecurringRow } from "./store";

export * from "./schedule";
export * from "./store";

export type RecurringRow = typeof recurringExpenses.$inferSelect;

export interface RecurringTemplate {
  description: string;
  amountMinor: number;
  currency: string;
  fxRate?: number;
  categoryId?: string | null;
  notes?: string | null;
  reimbursable?: boolean;
  splitMethod: CreateExpenseInput["splitMethod"];
  payers: CreateExpenseInput["payers"];
  shares: CreateExpenseInput["shares"];
  items?: CreateExpenseInput["items"];
}

/** Decode the jsonb template, refusing to run a schedule whose payload has gone bad. */
export function parseTemplate(row: RecurringRow): RecurringTemplate {
  const parsed = createExpenseSchema.safeParse({ ...(row.template ?? {}), groupId: row.groupId ?? undefined });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw validationError(
      `The recurring template is invalid: ${issue?.path.join(".") ?? "payload"} ${issue?.message ?? ""}`.trim(),
    );
  }
  return parsed.data as RecurringTemplate;
}

async function loadGroupRow(executor: Executor, groupId: string): Promise<Group> {
  return loadGroup(executor, groupId);
}

async function userName(executor: Executor, userId: string | null): Promise<string> {
  if (!userId) return "Someone";
  const [row] = await q(executor).select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1);
  return row?.name ?? "Someone";
}

export interface RecurringContext {
  row: RecurringRow;
  group: Group | null;
  template: RecurringTemplate;
  membership: GroupMember | null;
}

async function loadRecurringContext(
  executor: Executor,
  actor: RequestContext,
  recurringId: string,
): Promise<RecurringContext> {
  const [row] = await q(executor).select().from(recurringExpenses).where(eq(recurringExpenses.id, recurringId)).limit(1);
  if (!row) throw notFound("Recurring expense");
  if (row.groupId) {
    const membership = await requireMembership(executor, row.groupId, actor.userId);
    const group = await loadGroupRow(executor, row.groupId);
    return { row, group, template: parseTemplate(row), membership };
  }
  if (row.createdBy !== actor.userId) throw notFound("Recurring expense");
  return { row, group: null, template: parseTemplate(row), membership: null };
}

function assertCanEditRecurring(actor: RequestContext, context: RecurringContext): void {
  if (context.row.createdBy === actor.userId) return;
  if (isGroupAdmin(context.membership)) return;
  throw forbidden("Only the person who created this schedule, a group admin or the owner can change it");
}

function toRecurringDTO(
  row: RecurringRow,
  group: Pick<Group, "id" | "name"> | null,
  category: Category | null,
  template: RecurringTemplate,
): RecurringDTO {
  return {
    id: row.id,
    groupId: row.groupId,
    groupName: group?.name ?? null,
    description: template.description,
    amountMinor: template.amountMinor,
    currency: template.currency,
    category: category ? toCategoryDTO(category) : null,
    frequency: row.frequency,
    interval: row.interval,
    scheduleLabel: scheduleLabel({
      frequency: row.frequency,
      interval: row.interval,
      anchor: row.anchor,
      endDate: row.endDate,
    }),
    nextRunAt: row.nextRunAt.toISOString(),
    endDate: row.endDate ? row.endDate.toISOString() : null,
    paused: row.paused,
    lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
  };
}

async function decorate(
  executor: Executor,
  rows: RecurringRow[],
): Promise<RecurringDTO[]> {
  if (rows.length === 0) return [];
  const db = q(executor);
  const groupIds = Array.from(new Set(rows.map((row) => row.groupId).filter((id): id is string => Boolean(id))));
  const categoryIds = Array.from(
    new Set(
      rows
        .map((row) => (typeof row.template?.categoryId === "string" ? row.template.categoryId : null))
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const [groupRows, categoryRows] = await Promise.all([
    groupIds.length > 0 ? db.select({ id: groups.id, name: groups.name }).from(groups).where(inArray(groups.id, groupIds)) : Promise.resolve([]),
    categoryIds.length > 0 ? db.select().from(categories).where(inArray(categories.id, categoryIds)) : Promise.resolve([] as Category[]),
  ]);
  const groupById = new Map(groupRows.map((row) => [row.id, row]));
  const categoryById = new Map(categoryRows.map((row) => [row.id, row]));
  return rows.map((row) => {
    const template = parseTemplate(row);
    return toRecurringDTO(
      row,
      row.groupId ? (groupById.get(row.groupId) ?? null) : null,
      template.categoryId ? (categoryById.get(template.categoryId) ?? null) : null,
      template,
    );
  });
}

/** GET /api/recurring */
export async function listRecurring(actor: RequestContext): Promise<RecurringDTO[]> {
  const db = getDb();
  const groupIds = await groupIdsForUser(db, actor.userId);
  const rows = await db
    .select()
    .from(recurringExpenses)
    .where(
      groupIds.length > 0
        ? or(eq(recurringExpenses.createdBy, actor.userId), inArray(recurringExpenses.groupId, groupIds))
        : eq(recurringExpenses.createdBy, actor.userId),
    )
    .orderBy(desc(recurringExpenses.createdAt));
  return decorate(db, rows);
}

/** GET /api/recurring/[id] */
export async function getRecurring(actor: RequestContext, recurringId: string): Promise<RecurringDTO> {
  const db = getDb();
  const context = await loadRecurringContext(db, actor, recurringId);
  const [dto] = await decorate(db, [context.row]);
  if (!dto) throw notFound("Recurring expense");
  return dto;
}

export interface CreateRecurringInput {
  template: CreateExpenseInput;
  frequency: Frequency;
  interval?: number;
  endDate?: string | null;
  paused?: boolean;
}

/** POST /api/recurring */
export async function createRecurring(actor: RequestContext, input: CreateRecurringInput): Promise<RecurringDTO> {
  const db = getDb();
  requirePro(actor.user, "canUseRecurring");
  const groupId = input.template.groupId;
  if (!groupId) throw validationError("Recurring expenses need a group", { groupId: "required" });
  const group = await loadGroup(db, groupId);
  await requireMembership(db, groupId, actor.userId);

  const frequency = input.frequency;
  const interval = input.interval ?? 1;
  const anchor = new Date();
  const endDate = input.endDate ? new Date(input.endDate) : null;
  assertRecurrence({ frequency, interval, anchor, endDate });

  const template = input.template;
  const currency = template.currency.trim().toUpperCase();
  const fxRate = currency === group.currency ? 1 : (template.fxRate ?? (await getRate(currency, group.currency)));
  const referenced = [
    ...template.payers.map((payer) => payer.memberId),
    ...template.shares.map((share) => share.memberId),
    ...(template.items ?? []).flatMap((item) => item.sharedBy),
  ];
  const members = await requireMembersInGroup(db, groupId, referenced);
  const normalized = normalizeExpense({
    amountMinor: template.amountMinor,
    splitMethod: template.splitMethod,
    payers: template.payers,
    shares: template.shares,
    items: template.items,
    memberIds: new Set(members.keys()),
  });

  const recurringId = await db.transaction(async (tx) => {
    const id = await insertRecurringRow(tx, {
      groupId,
      createdBy: actor.userId,
      frequency,
      interval,
      endDate,
      template: {
        ...template,
        currency,
        fxRate,
        payers: normalized.payers,
        shares: normalized.shares,
        items: normalized.items.map((item) => ({
          name: item.name,
          amountMinor: item.amountMinor,
          quantity: item.quantity,
          sharedBy: item.sharedBy,
        })),
      },
    });
    if (input.paused) {
      await tx.update(recurringExpenses).set({ paused: true }).where(eq(recurringExpenses.id, id));
    }
    return id;
  });
  return getRecurring(actor, recurringId);
}

export interface UpdateRecurringInput {
  template?: CreateExpenseInput;
  frequency?: Frequency;
  interval?: number;
  endDate?: string | null;
  paused?: boolean;
}

/** PATCH /api/recurring/[id] */
export async function updateRecurring(
  actor: RequestContext,
  recurringId: string,
  input: UpdateRecurringInput,
): Promise<RecurringDTO> {
  const db = getDb();
  const context = await loadRecurringContext(db, actor, recurringId);
  assertCanEditRecurring(actor, context);

  const frequency = input.frequency ?? context.row.frequency;
  const interval = input.interval ?? context.row.interval;
  const endDate =
    input.endDate === undefined ? context.row.endDate : input.endDate ? new Date(input.endDate) : null;
  const scheduleChanged =
    input.frequency !== undefined || input.interval !== undefined || input.endDate !== undefined;
  assertRecurrence({ frequency, interval, anchor: context.row.anchor, endDate });

  let template = context.template;
  if (input.template) {
    if (!context.group) throw validationError("Recurring expenses need a group", { groupId: "required" });
    const currency = input.template.currency.trim().toUpperCase();
    const fxRate =
      currency === context.group.currency
        ? 1
        : (input.template.fxRate ?? (await getRate(currency, context.group.currency)));
    const referenced = [
      ...input.template.payers.map((payer) => payer.memberId),
      ...input.template.shares.map((share) => share.memberId),
      ...(input.template.items ?? []).flatMap((item) => item.sharedBy),
    ];
    const members = await requireMembersInGroup(db, context.group.id, referenced);
    const normalized = normalizeExpense({
      amountMinor: input.template.amountMinor,
      splitMethod: input.template.splitMethod,
      payers: input.template.payers,
      shares: input.template.shares,
      items: input.template.items,
      memberIds: new Set(members.keys()),
    });
    template = {
      ...input.template,
      currency,
      fxRate,
      payers: normalized.payers,
      shares: normalized.shares,
      items: normalized.items.map((item) => ({
        name: item.name,
        amountMinor: item.amountMinor,
        quantity: item.quantity,
        sharedBy: item.sharedBy,
      })),
    };
  }

  const rule = toRule({ frequency, interval, anchor: context.row.anchor, endDate });
  const next = scheduleChanged ? nextOccurrence(rule, new Date()) : context.row.nextRunAt;
  if (scheduleChanged && !next) throw validationError("This schedule has already ended", { endDate: "invalid" });

  await db.transaction(async (tx) => {
    await tx
      .update(recurringExpenses)
      .set({
        template: input.template ? (template as unknown as Record<string, unknown>) : context.row.template,
        frequency,
        interval,
        endDate,
        paused: input.paused ?? context.row.paused,
        nextRunAt: next ?? context.row.nextRunAt,
        updatedAt: new Date(),
      })
      .where(eq(recurringExpenses.id, recurringId));
    await recordActivity(tx, {
      groupId: context.row.groupId,
      actorId: actor.userId,
      type: "recurring.updated",
      data: {
        recurringId,
        description: template.description,
        paused: input.paused ?? context.row.paused,
        frequency,
        interval,
      },
      summary: `${actor.user.name} updated the recurring schedule for "${template.description}"`,
    });
  });
  return getRecurring(actor, recurringId);
}

/** DELETE /api/recurring/[id] */
export async function deleteRecurring(actor: RequestContext, recurringId: string): Promise<{ ok: true }> {
  const db = getDb();
  const context = await loadRecurringContext(db, actor, recurringId);
  assertCanEditRecurring(actor, context);
  await db.transaction(async (tx) => {
    await tx.delete(recurringExpenses).where(eq(recurringExpenses.id, recurringId));
    await recordActivity(tx, {
      groupId: context.row.groupId,
      actorId: actor.userId,
      type: "recurring.deleted",
      data: { recurringId, description: context.template.description },
      summary: `${actor.user.name} stopped the recurring expense "${context.template.description}"`,
    });
  });
  return { ok: true };
}

interface MaterializeOptions {
  row: RecurringRow;
  template: RecurringTemplate;
  group: Group;
  spentAt: Date;
  actorId: string | null;
  actorName: string;
}

/**
 * Insert one occurrence for a schedule. When the same (recurringId, spentAt) already exists the
 * occurrence is skipped — this is what makes retried cron ticks idempotent.
 */
async function materializeOccurrence(
  executor: Executor,
  options: MaterializeOptions,
): Promise<{ expenseId: string | null }> {
  const { row, template, group, spentAt } = options;
  const [existing] = await q(executor)
    .select({ id: expenses.id })
    .from(expenses)
    .where(and(eq(expenses.recurringId, row.id), eq(expenses.spentAt, spentAt)))
    .limit(1);
  if (existing) return { expenseId: null };

  const referenced = [
    ...template.payers.map((payer) => payer.memberId),
    ...template.shares.map((share) => share.memberId),
    ...(template.items ?? []).flatMap((item) => item.sharedBy),
  ];
  const members = await requireMembersInGroup(executor, group.id, referenced);
  const normalized = normalizeExpense({
    amountMinor: template.amountMinor,
    splitMethod: template.splitMethod,
    payers: template.payers,
    shares: template.shares,
    items: template.items,
    memberIds: new Set(members.keys()),
  });

  const currency = template.currency.trim().toUpperCase();
  const fxRate =
    currency === group.currency
      ? 1
      : (template.fxRate ?? (await getRate(currency, group.currency)));
  const baseAmountMinor = convertMinor(template.amountMinor, fxRate, {
    fromMinorUnits: minorUnitsFor(currency),
    toMinorUnits: minorUnitsFor(group.currency),
  });

  const expense = await insertNormalizedExpense(
    executor,
    {
      groupId: group.id,
      createdBy: options.actorId,
      description: template.description,
      amountMinor: template.amountMinor,
      currency,
      fxRate,
      baseAmountMinor,
      baseCurrency: group.currency,
      categoryId: template.categoryId ?? null,
      spentAt,
      notes: template.notes ?? null,
      reimbursable: template.reimbursable ?? false,
      splitMethod: template.splitMethod,
      recurringId: row.id,
    },
    normalized,
  );

  await recordActivity(executor, {
    groupId: group.id,
    expenseId: expense.id,
    actorId: options.actorId,
    type: "expense.created",
    data: {
      expenseId: expense.id,
      groupId: group.id,
      description: expense.description,
      amountMinor: expense.amountMinor,
      currency: expense.currency,
      recurringId: row.id,
    },
    summary: `${options.actorName} added "${expense.description}" (recurring)`,
  });
  if (options.actorId) {
    await notifyGroupMembers(executor, {
      groupId: group.id,
      actorUserId: options.actorId,
      type: "expense",
      title: `${options.actorName} added "${expense.description}"`,
      body: "Recurring expense",
      data: { expenseId: expense.id, groupId: group.id, recurringId: row.id },
      pref: "expenseAdded",
    });
  }
  return { expenseId: expense.id };
}

/** POST /api/recurring/[id]/run-now */
export async function runRecurringNow(actor: RequestContext, recurringId: string) {
  const db = getDb();
  const context = await loadRecurringContext(db, actor, recurringId);
  if (!context.group) throw validationError("Recurring expenses need a group", { groupId: "required" });
  const group = context.group;
  const now = new Date();

  const expenseId = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(recurringExpenses)
      .where(eq(recurringExpenses.id, recurringId))
      .for("update");
    if (!row) throw notFound("Recurring expense");
    const result = await materializeOccurrence(tx, {
      row,
      template: context.template,
      group,
      spentAt: now,
      actorId: actor.userId,
      actorName: actor.user.name,
    });
    if (!result.expenseId) throw conflict("That occurrence already exists");
    const rule = toRule({
      frequency: row.frequency,
      interval: row.interval,
      anchor: row.anchor,
      endDate: row.endDate,
    });
    const advanced = row.nextRunAt.getTime() <= now.getTime() ? advanceNextRunAt(rule, now) : row.nextRunAt;
    await tx
      .update(recurringExpenses)
      .set({ lastRunAt: now, nextRunAt: advanced ?? row.nextRunAt, updatedAt: now })
      .where(eq(recurringExpenses.id, recurringId));
    return result.expenseId;
  });

  return getExpense(actor, expenseId);
}

export interface DueRunResult {
  created: number;
  skipped: { recurringId: string; reason: string }[];
}

/**
 * Materialize every due schedule. Safe to call repeatedly: occurrences are keyed by
 * (recurringId, spentAt), and the row lock serializes concurrent cron invocations.
 */
export async function runDueRecurring(now: Date = new Date()): Promise<DueRunResult> {
  const db = getDb();
  const candidates = await db
    .select()
    .from(recurringExpenses)
    .where(and(eq(recurringExpenses.paused, false), lte(recurringExpenses.nextRunAt, now)));
  let created = 0;
  const skipped: { recurringId: string; reason: string }[] = [];

  for (const candidate of candidates) {
    if (candidate.endDate && candidate.endDate.getTime() < now.getTime()) continue;
    try {
      const count = await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(recurringExpenses)
          .where(eq(recurringExpenses.id, candidate.id))
          .for("update");
        if (!row || row.paused) return 0;
        if (row.nextRunAt.getTime() > now.getTime()) return 0;
        if (!row.groupId) return 0;
        if (row.endDate && row.endDate.getTime() < now.getTime()) return 0;
        const group = await loadGroupRow(tx, row.groupId);
        if (group.archivedAt) {
          skipped.push({ recurringId: row.id, reason: "The group is archived" });
          return 0;
        }
        const template = parseTemplate(row);
        const actorName = await userName(tx, row.createdBy);
        const rule = toRule({
          frequency: row.frequency,
          interval: row.interval,
          anchor: row.anchor,
          endDate: row.endDate,
        });
        const occurrences = dueOccurrences(rule, row.nextRunAt, now);
        let inserted = 0;
        for (const occurrence of occurrences) {
          const result = await materializeOccurrence(tx, {
            row,
            template,
            group,
            spentAt: occurrence,
            actorId: row.createdBy,
            actorName,
          });
          if (result.expenseId) inserted += 1;
        }
        const last = occurrences.at(-1) ?? null;
        const advanced = last ? advanceNextRunAt(rule, last) : null;
        await tx
          .update(recurringExpenses)
          .set({
            nextRunAt: advanced ?? last ?? row.nextRunAt,
            lastRunAt: last ?? row.lastRunAt,
            updatedAt: new Date(),
          })
          .where(eq(recurringExpenses.id, row.id));
        return inserted;
      });
      created += count;
    } catch (error) {
      skipped.push({
        recurringId: candidate.id,
        reason: error instanceof Error ? error.message : "Unknown recurring failure",
      });
    }
  }
  return { created, skipped };
}
