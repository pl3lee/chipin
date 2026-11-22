import {
  resolvePayers,
  resolveSplits,
  sumItemizedShares,
  type SplitMethod,
} from "@chipin/domain";
import type { CreateExpenseInput } from "@chipin/contracts";
import { limitsFor, type Plan } from "../entitlements";
import { AppError, validationError } from "../errors";
import { asValidation } from "./shared";

export interface NormalizedPayer {
  memberId: string;
  amountMinor: number;
}

export interface NormalizedShare {
  memberId: string;
  amountMinor: number;
  weight: number;
  checked: boolean;
}

export interface NormalizedItem {
  name: string;
  amountMinor: number;
  quantity: number;
  sharedBy: string[];
  /** How the item amount was divided between sharedBy — always sums to amountMinor. */
  perMemberMinor: Record<string, number>;
}

export interface NormalizedExpense {
  amountMinor: number;
  splitMethod: SplitMethod;
  payers: NormalizedPayer[];
  shares: NormalizedShare[];
  items: NormalizedItem[];
}

export type PayerInput = CreateExpenseInput["payers"][number];
export type ShareInput = CreateExpenseInput["shares"][number];
export type ItemInput = NonNullable<CreateExpenseInput["items"]>[number];

function assertSafeMinor(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) throw validationError(`${label} must be a whole number of minor units`);
}

/**
 * Pure validation/normalization for an expense payload.
 *
 * Guarantees on success: Σpayers === Σshares === amountMinor, every referenced member is in the
 * group, item amounts are consistent for itemized splits, and item shares are pre-computed.
 */
export function normalizeExpense(input: {
  amountMinor: number;
  splitMethod: SplitMethod;
  payers: readonly PayerInput[];
  shares: readonly ShareInput[];
  items?: readonly ItemInput[];
  /** Active member ids of the group the expense belongs to. */
  memberIds: ReadonlySet<string>;
}): NormalizedExpense {
  const { amountMinor, splitMethod, memberIds } = input;
  assertSafeMinor(amountMinor, "The expense amount");
  if (amountMinor <= 0) throw validationError("The expense amount must be greater than zero");

  const assertMember = (memberId: string, role: string) => {
    if (!memberIds.has(memberId)) {
      throw validationError(`${role} must be an active member of this group`, { memberId });
    }
  };

  if (input.payers.length === 0) throw validationError("An expense needs at least one payer");
  if (input.shares.length === 0 && splitMethod !== "itemized") {
    throw validationError("An expense needs at least one participant");
  }
  for (const payer of input.payers) assertMember(payer.memberId, "Each payer");
  for (const share of input.shares) assertMember(share.memberId, "Each participant");

  const payers = asValidation(() =>
    resolvePayers({
      total: amountMinor,
      payers: input.payers.map((payer) => ({ key: payer.memberId, amount: payer.amountMinor })),
    }),
  ).map((payer) => ({ memberId: payer.key, amountMinor: payer.amount }));

  const rawItems = input.items ?? [];
  const items: NormalizedItem[] = rawItems.map((item) => {
    assertSafeMinor(item.amountMinor, `Item "${item.name}"`);
    if (item.amountMinor < 0) throw validationError(`Item "${item.name}" cannot be negative`);
    const sharedBy = Array.from(new Set(item.sharedBy ?? []));
    if (sharedBy.length === 0) {
      throw validationError(`Assign at least one person to "${item.name}"`, { item: item.name });
    }
    for (const memberId of sharedBy) assertMember(memberId, `Everyone sharing "${item.name}"`);
    const perMemberMinor: Record<string, number> = {};
    // allocate() is deterministic and preserves the item total exactly.
    const parts = sumItemizedShares([{ id: item.name, amount: item.amountMinor, sharedBy }]);
    for (const memberId of sharedBy) perMemberMinor[memberId] = parts[memberId] ?? 0;
    return {
      name: item.name,
      amountMinor: item.amountMinor,
      quantity: item.quantity ?? 1,
      sharedBy,
      perMemberMinor,
    };
  });

  if (splitMethod === "itemized") {
    if (items.length === 0) throw validationError("Itemized expenses need at least one line item");
    const itemTotal = items.reduce((sum, item) => sum + item.amountMinor, 0);
    if (itemTotal !== amountMinor) {
      throw validationError(`Line items must add up to ${amountMinor} minor units, got ${itemTotal}`);
    }
    const totals = sumItemizedShares(
      items.map((item) => ({ id: item.name, amount: item.amountMinor, sharedBy: item.sharedBy })),
    );
    const participants = Object.entries(totals).map(([key, amount]) => ({ key, amount }));
    const resolved = asValidation(() =>
      resolveSplits({ total: amountMinor, method: "itemized", participants }),
    );
    return {
      amountMinor,
      splitMethod,
      payers,
      shares: resolved.map((share) => ({
        memberId: share.key,
        amountMinor: share.amount,
        weight: share.weight,
        checked: true,
      })),
      items,
    };
  }

  const participants =
    splitMethod === "equal"
      ? input.shares.filter((share) => share.checked !== false)
      : input.shares.slice();
  if (participants.length === 0) throw validationError("Select at least one person to split with");

  const resolved = asValidation(() =>
    resolveSplits({
      total: amountMinor,
      method: splitMethod,
      participants: participants.map((share) => ({
        key: share.memberId,
        weight:
          splitMethod === "shares" ? (share.weight ?? 1) : splitMethod === "percent" ? (share.weight ?? 0) : undefined,
        amount:
          splitMethod === "exact" || splitMethod === "adjustment" ? (share.amountMinor ?? 0) : undefined,
      })),
    }),
  );

  return {
    amountMinor,
    splitMethod,
    payers,
    shares: resolved.map((share) => ({
      memberId: share.key,
      amountMinor: share.amount,
      weight: share.weight,
      checked: true,
    })),
    items,
  };
}

/** Per-participant totals for an itemized payload, used by tests and previews. */
export function itemizedTotals(items: readonly ItemInput[]): Record<string, number> {
  return sumItemizedShares(
    items.map((item) => ({ id: item.name, amount: item.amountMinor, sharedBy: item.sharedBy ?? [] })),
  );
}

/** The free plan's daily cap, expressed as an AppError when the actor is over it. */
export function expenseLimitError(plan: Plan, countToday: number): AppError | null {
  const limit = limitsFor(plan).dailyExpenseLimit;
  if (countToday < limit) return null;
  return new AppError(
    "pro_required",
    `Free accounts can add ${limit} expenses per day. Upgrade to Pro for unlimited expenses.`,
    402,
    { feature: "dailyExpenseLimit", limit },
  );
}

export { asValidation };
