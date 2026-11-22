import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { CreateSettlementInput, Page, SettlementDTO, TransferDTO } from "@chipin/contracts";
import {
  expensePayers,
  expenseShares,
  expenses,
  groupMembers,
  groups,
  notifications,
  settlements,
  users,
  type Group,
  type Settlement,
} from "@chipin/db";
import { computePairwiseDebts, formatMoney, minorUnitsFor, type LedgerExpense } from "@chipin/domain";
import type { RequestContext } from "../auth/types";
import { getDb } from "../db";
import { badRequest, forbidden, notFound, validationError } from "../errors";
import { recordActivity } from "../activity";
import { notifyUsers } from "../notifications";
import {
  isGroupAdmin,
  loadGroup,
  loadMembers,
  requireMembersInGroup,
  requireMembership,
  toMemberRef,
} from "../expenses/access";
import {
  decodeCursor,
  encodeCursor,
  isoCursor,
  keysetBefore,
  parseDate,
  q,
  type Executor,
} from "../expenses/shared";
import { toUserSummary } from "../auth/index";

function money(amountMinor: number, currency: string): string {
  return formatMoney(amountMinor, currency, { minorUnits: minorUnitsFor(currency) });
}

async function decorate(executor: Executor, rows: readonly Settlement[]): Promise<SettlementDTO[]> {
  if (rows.length === 0) return [];
  const db = q(executor);
  const memberIds = Array.from(new Set(rows.flatMap((row) => [row.fromMemberId, row.toMemberId])));
  const groupIds = Array.from(new Set(rows.map((row) => row.groupId).filter((id): id is string => Boolean(id))));
  const creatorIds = Array.from(
    new Set(rows.map((row) => row.createdBy).filter((id): id is string => Boolean(id))),
  );
  const [members, groupRows, creatorRows] = await Promise.all([
    loadMembers(executor, memberIds),
    groupIds.length > 0
      ? db.select({ id: groups.id, name: groups.name }).from(groups).where(inArray(groups.id, groupIds))
      : Promise.resolve([] as { id: string; name: string }[]),
    creatorIds.length > 0 ? db.select().from(users).where(inArray(users.id, creatorIds)) : Promise.resolve([]),
  ]);
  const groupNameById = new Map(groupRows.map((row) => [row.id, row.name]));
  const creatorById = new Map(creatorRows.map((row) => [row.id, row]));

  return rows.map((row) => {
    const from = members.get(row.fromMemberId);
    const to = members.get(row.toMemberId);
    const creator = row.createdBy ? creatorById.get(row.createdBy) : undefined;
    return {
      id: row.id,
      groupId: row.groupId,
      groupName: row.groupId ? (groupNameById.get(row.groupId) ?? null) : null,
      from: from ? toMemberRef(from) : {
        memberId: row.fromMemberId,
        userId: null,
        name: "Unknown member",
        avatarColor: "#94a3b8",
        avatarUrl: null,
        isGhost: true,
      },
      to: to ? toMemberRef(to) : {
        memberId: row.toMemberId,
        userId: null,
        name: "Unknown member",
        avatarColor: "#94a3b8",
        avatarUrl: null,
        isGhost: true,
      },
      amountMinor: Number(row.amountMinor),
      currency: row.currency,
      baseAmountMinor: Number(row.baseAmountMinor),
      baseCurrency: row.baseCurrency,
      settledAt: row.settledAt.toISOString(),
      method: row.method,
      note: row.note,
      createdBy: creator ? toUserSummary(creator) : null,
      createdAt: row.createdAt.toISOString(),
    } satisfies SettlementDTO;
  });
}

/**
 * POST /api/settlements
 *
 * Settlements are always recorded inside a group: payer and recipient are group member ids and
 * the amount is in the group currency. Friend-level (groupless) settlements are not representable
 * in this schema, so they are rejected with an actionable message.
 */
export async function createSettlement(
  actor: RequestContext,
  input: CreateSettlementInput,
): Promise<SettlementDTO> {
  const db = getDb();
  if (!input.groupId) {
    throw badRequest(
      "Settling up needs a shared group. Create a group with this person first, then record the payment there.",
    );
  }
  if (input.fromMemberId === input.toMemberId) {
    throw validationError("A payment needs two different people", { toMemberId: "same as payer" });
  }
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw validationError("The payment amount must be greater than zero");
  }
  const group = await loadGroup(db, input.groupId);
  await requireMembership(db, group.id, actor.userId);
  const members = await requireMembersInGroup(db, group.id, [input.fromMemberId, input.toMemberId]);
  const currency = input.currency.trim().toUpperCase();
  if (currency !== group.currency) {
    throw validationError(
      `Settlements must be in the group currency (${group.currency}). Record a ${currency} payment after converting it.`,
      { currency: `must be ${group.currency}` },
    );
  }

  const settledAt = input.settledAt ? parseDate(input.settledAt, new Date()) : new Date();
  const settlementId = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(settlements)
      .values({
        groupId: group.id,
        createdBy: actor.userId,
        fromMemberId: input.fromMemberId,
        toMemberId: input.toMemberId,
        amountMinor: input.amountMinor,
        currency,
        fxRate: "1",
        baseAmountMinor: input.amountMinor,
        baseCurrency: group.currency,
        settledAt,
        method: input.method,
        note: input.note ?? null,
      })
      .returning();
    if (!row) throw new Error("Failed to insert settlement");

    const from = members.get(input.fromMemberId);
    const to = members.get(input.toMemberId);
    const label = `${from ? toMemberRef(from).name : "Someone"} paid ${to ? toMemberRef(to).name : "someone"}`;
    await recordActivity(tx, {
      groupId: group.id,
      actorId: actor.userId,
      type: "settlement.created",
      data: {
        settlementId: row.id,
        groupId: group.id,
        fromMemberId: row.fromMemberId,
        toMemberId: row.toMemberId,
        amountMinor: row.amountMinor,
        currency: row.currency,
      },
      summary: `${actor.user.name} recorded a payment: ${label} ${money(row.amountMinor, row.currency)}`,
    });

    const recipients = [from?.userId, to?.userId].filter(
      (id): id is string => Boolean(id) && id !== actor.userId,
    );
    await notifyUsers(tx, {
      userIds: recipients,
      type: "settlement",
      title: `${actor.user.name} recorded a payment in ${group.name}`,
      body: `${label} ${money(row.amountMinor, row.currency)}`,
      data: { settlementId: row.id, groupId: group.id },
      pref: "settlement",
    });
    return row.id;
  });

  const [dto] = await decorate(db, await db.select().from(settlements).where(eq(settlements.id, settlementId)));
  if (!dto) throw notFound("Settlement");
  return dto;
}

export interface SettlementQuery {
  groupId?: string | null;
  cursor?: string | null;
  limit?: number;
}

/** GET /api/settlements — one group, or everything the actor can see. */
export async function listSettlements(
  actor: RequestContext,
  query: SettlementQuery = {},
): Promise<Page<SettlementDTO>> {
  const db = getDb();
  let groupIds: string[];
  if (query.groupId) {
    await requireMembership(db, query.groupId, actor.userId);
    groupIds = [query.groupId];
  } else {
    const rows = await db
      .select({ groupId: groupMembers.groupId })
      .from(groupMembers)
      .where(and(eq(groupMembers.userId, actor.userId), isNull(groupMembers.leftAt)));
    groupIds = Array.from(new Set(rows.map((row) => row.groupId)));
  }
  if (groupIds.length === 0) return { items: [], nextCursor: null };

  const limit = Math.min(Math.max(query.limit ?? 25, 1), 100);
  const rows = await db
    .select({ row: settlements, cursorTs: isoCursor(settlements.settledAt) })
    .from(settlements)
    .where(
      and(
        inArray(settlements.groupId, groupIds),
        isNull(settlements.deletedAt),
        keysetBefore(settlements.settledAt, settlements.id, decodeCursor(query.cursor)),
      ),
    )
    .orderBy(desc(settlements.settledAt), desc(settlements.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit).map((entry) => entry.row);
  const last = rows[limit - 1];
  return {
    items: await decorate(db, page),
    nextCursor: rows.length > limit && last ? encodeCursor(last.cursorTs, last.row.id) : null,
  };
}

/** GET /api/groups/[id]/settlements */
export async function listGroupSettlements(
  actor: RequestContext,
  groupId: string,
  query: Omit<SettlementQuery, "groupId"> = {},
): Promise<Page<SettlementDTO>> {
  return listSettlements(actor, { ...query, groupId });
}

async function loadSettlementContext(actor: RequestContext, settlementId: string) {
  const db = getDb();
  const [row] = await db.select().from(settlements).where(eq(settlements.id, settlementId)).limit(1);
  if (!row || row.deletedAt) throw notFound("Settlement");
  if (!row.groupId) throw notFound("Settlement");
  const membership = await requireMembership(db, row.groupId, actor.userId);
  const group = await loadGroup(db, row.groupId);
  return { row, membership, group };
}

/** DELETE /api/settlements/[id] — soft delete, creator or a group admin. */
export async function deleteSettlement(actor: RequestContext, settlementId: string): Promise<{ ok: true }> {
  const db = getDb();
  const { row, membership, group } = await loadSettlementContext(actor, settlementId);
  if (row.createdBy !== actor.userId && !isGroupAdmin(membership)) {
    throw forbidden("Only the person who recorded this payment or a group admin can delete it");
  }
  await db.transaction(async (tx) => {
    await tx.update(settlements).set({ deletedAt: new Date() }).where(eq(settlements.id, row.id));
    await recordActivity(tx, {
      groupId: row.groupId,
      actorId: actor.userId,
      type: "settlement.deleted",
      data: {
        settlementId: row.id,
        groupId: row.groupId,
        amountMinor: Number(row.amountMinor),
        currency: row.currency,
      },
      summary: `${actor.user.name} deleted a ${money(Number(row.amountMinor), row.currency)} payment in ${group.name}`,
    });
  });
  return { ok: true };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Cron nudge: for each active group, find members who still owe money on expenses older than seven
 * days and notify them once a week. Opt-in only (prefs.reminders === true).
 */
export async function emitSettlementReminders(now: Date = new Date()): Promise<{ created: number }> {
  const db = getDb();
  const cutoff = new Date(now.getTime() - 7 * DAY_MS);
  const groupRows = await db.select().from(groups).where(isNull(groups.archivedAt));
  let created = 0;

  for (const group of groupRows) {
    const expenseRows = await db
      .select()
      .from(expenses)
      .where(and(eq(expenses.groupId, group.id), isNull(expenses.deletedAt), lte(expenses.spentAt, cutoff)));
    if (expenseRows.length === 0) continue;
    const expenseIds = expenseRows.map((row) => row.id);
    const [payerRows, shareRows, settlementRows, memberRows] = await Promise.all([
      db.select().from(expensePayers).where(inArray(expensePayers.expenseId, expenseIds)),
      db.select().from(expenseShares).where(inArray(expenseShares.expenseId, expenseIds)),
      db.select().from(settlements).where(and(eq(settlements.groupId, group.id), isNull(settlements.deletedAt))),
      db.select().from(groupMembers).where(and(eq(groupMembers.groupId, group.id), isNull(groupMembers.leftAt))),
    ]);

    const ledger: LedgerExpense[] = expenseRows.map((expense) => ({
      id: expense.id,
      payers: payerRows
        .filter((payer) => payer.expenseId === expense.id)
        .map((payer) => ({ memberId: payer.memberId, amount: Number(payer.amountMinor) })),
      shares: shareRows
        .filter((share) => share.expenseId === expense.id)
        .map((share) => ({ memberId: share.memberId, amount: Number(share.amountMinor) })),
    }));
    const debts = computePairwiseDebts(
      ledger,
      settlementRows.map((row) => ({
        id: row.id,
        fromMemberId: row.fromMemberId,
        toMemberId: row.toMemberId,
        amount: Number(row.amountMinor),
      })),
    );
    if (debts.length === 0) continue;

    const members = await loadMembers(
      db,
      memberRows.map((row) => row.id),
    );
    for (const debt of debts) {
      const debtor = members.get(debt.from);
      const creditor = members.get(debt.to);
      if (!debtor?.userId || !creditor) continue;
      const key = `${group.id}:${debt.from}:${debt.to}`;
      const recent = await db
        .select({ id: notifications.id, data: notifications.data })
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, debtor.userId),
            eq(notifications.type, "settlement.reminder"),
            lte(notifications.createdAt, now),
            gte(notifications.createdAt, new Date(now.getTime() - 7 * DAY_MS)),
          ),
        );
      if (recent.some((row) => (row.data as { key?: string }).key === key)) continue;
      const written = await notifyUsers(db, {
        userIds: [debtor.userId],
        type: "settlement.reminder",
        title: `You owe ${toMemberRef(creditor).name} in ${group.name}`,
        body: `${money(debt.amount, group.currency)} has been outstanding for more than a week. Settle up when you can.`,
        data: {
          key,
          groupId: group.id,
          fromMemberId: debt.from,
          toMemberId: debt.to,
          amountMinor: debt.amount,
          currency: group.currency,
        },
        pref: "reminders",
        requireOptIn: true,
      });
      created += written;
    }
  }
  return { created };
}

/** Suggested transfers for one group, honouring its simplify setting. */
export function transfersForDebts(
  debts: readonly { from: string; to: string; amount: number }[],
  currency: string,
): TransferDTO[] {
  return debts.map((debt) => ({
    fromMemberId: debt.from,
    toMemberId: debt.to,
    amountMinor: debt.amount,
    currency,
  }));
}

export type { Group, Settlement };
