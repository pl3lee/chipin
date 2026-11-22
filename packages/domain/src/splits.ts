import { allocate, assertMinor, assertPositiveMinor, MoneyError, roundMinor } from "./money";

export type SplitMethod = "equal" | "shares" | "percent" | "exact" | "adjustment" | "itemized";

export interface SplitInput {
  /** Stable identifier of the participant (group member id). */
  key: string;
  /** shares / percent / adjustment weight, depending on method. */
  weight?: number;
  /** exact amount in minor units (method "exact"), or item total (method "itemized"). */
  amount?: number;
}

export interface SplitResult {
  key: string;
  amount: number;
  weight: number;
}

const EPSILON = 1e-9;

/**
 * Resolve a split method into exact per-participant minor-unit amounts that sum to the total.
 *
 * - equal: weights ignored, split evenly
 * - shares: weight = number of shares (0 removes the participant from the split)
 * - percent: weight = percentage, must total 100 (tolerance 0.01)
 * - exact: amount = exact minor units, must total the expense total
 * - adjustment: amount = +/− adjustment in minor units, remainder split evenly across everyone
 * - itemized: amount = participant's item total in minor units; must total the expense total
 */
export function resolveSplits(input: {
  total: number;
  method: SplitMethod;
  participants: readonly SplitInput[];
}): SplitResult[] {
  const { total, method } = input;
  assertMinor(total, "total");
  const participants = input.participants.filter((p) => p.key.length > 0);
  if (participants.length === 0) throw new MoneyError("an expense needs at least one participant");
  if (new Set(participants.map((p) => p.key)).size !== participants.length) {
    throw new MoneyError("duplicate participant in split");
  }

  switch (method) {
    case "equal": {
      const amounts = allocate(total, participants.map(() => 1));
      return participants.map((p, i) => ({ key: p.key, amount: amounts[i] ?? 0, weight: 1 }));
    }
    case "shares": {
      const weights = participants.map((p) => {
        const w = p.weight ?? 0;
        if (w < 0 || !Number.isFinite(w)) throw new MoneyError(`invalid share count for ${p.key}`);
        return w;
      });
      if (weights.every((w) => w === 0)) throw new MoneyError("at least one participant needs a share");
      const amounts = allocate(total, weights);
      return participants.map((p, i) => ({ key: p.key, amount: amounts[i] ?? 0, weight: weights[i] ?? 0 }));
    }
    case "percent": {
      const weights = participants.map((p) => {
        const w = p.weight ?? 0;
        if (w < 0 || !Number.isFinite(w)) throw new MoneyError(`invalid percentage for ${p.key}`);
        return w;
      });
      const sum = weights.reduce((a, b) => a + b, 0);
      if (Math.abs(sum - 100) > 0.01) throw new MoneyError(`percentages must total 100, got ${sum}`);
      // Work in basis points so 33.33% stays exact; allocate() handles the remainder.
      const amounts = allocate(total, weights.map((w) => roundMinor(w * 100)));
      return participants.map((p, i) => ({ key: p.key, amount: amounts[i] ?? 0, weight: weights[i] ?? 0 }));
    }
    case "exact": {
      const amounts = participants.map((p) => {
        assertMinor(p.amount ?? 0, `exact amount for ${p.key}`);
        return p.amount ?? 0;
      });
      const sum = amounts.reduce((a, b) => a + b, 0);
      if (sum !== total) throw new MoneyError(`exact splits must total ${total}, got ${sum}`);
      return participants.map((p, i) => ({ key: p.key, amount: amounts[i] ?? 0, weight: amounts[i] ?? 0 }));
    }
    case "adjustment": {
      const adjustments = participants.map((p) => {
        assertMinor(p.amount ?? 0, `adjustment for ${p.key}`);
        return p.amount ?? 0;
      });
      const adjusted = adjustments.reduce((a, b) => a + b, 0);
      const remainder = total - adjusted;
      if (remainder < 0) throw new MoneyError("adjustments exceed the expense total");
      const even = allocate(remainder, participants.map(() => 1));
      return participants.map((p, i) => ({
        key: p.key,
        amount: (adjustments[i] ?? 0) + (even[i] ?? 0),
        weight: adjustments[i] ?? 0,
      }));
    }
    case "itemized": {
      const amounts = participants.map((p) => {
        assertMinor(p.amount ?? 0, `item total for ${p.key}`);
        return p.amount ?? 0;
      });
      const sum = amounts.reduce((a, b) => a + b, 0);
      if (sum !== total) throw new MoneyError(`itemized splits must total ${total}, got ${sum}`);
      return participants.map((p, i) => ({ key: p.key, amount: amounts[i] ?? 0, weight: amounts[i] ?? 0 }));
    }
    default: {
      const never: never = method;
      throw new MoneyError(`unknown split method ${String(never)}`);
    }
  }
}

/** Validate that a set of payer entries covers the total exactly. */
export function resolvePayers(input: {
  total: number;
  payers: readonly { key: string; amount: number }[];
}): { key: string; amount: number }[] {
  assertMinor(input.total, "total");
  const payers = input.payers.filter((p) => p.amount !== 0);
  if (payers.length === 0) throw new MoneyError("an expense needs at least one payer");
  if (new Set(payers.map((p) => p.key)).size !== payers.length) {
    throw new MoneyError("duplicate payer");
  }
  for (const p of payers) assertPositiveMinor(p.amount, `payer amount for ${p.key}`);
  const sum = payers.reduce((a, b) => a + b.amount, 0);
  if (sum !== input.total) throw new MoneyError(`payer amounts must total ${input.total}, got ${sum}`);
  return payers.map((p) => ({ key: p.key, amount: p.amount }));
}

export interface ItemizedItem {
  id: string;
  amount: number;
  /** Participant keys the item is shared between; empty means unassigned. */
  sharedBy: readonly string[];
}

/**
 * Turn line items into per-participant totals. Tax/tip is modelled as an extra item shared by
 * everyone, so this stays a pure sum.
 */
export function sumItemizedShares(items: readonly ItemizedItem[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const item of items) {
    const keys = Array.from(new Set(item.sharedBy));
    if (keys.length === 0) continue;
    const parts = allocate(item.amount, keys.map(() => 1));
    keys.forEach((key, i) => {
      totals[key] = (totals[key] ?? 0) + (parts[i] ?? 0);
    });
  }
  return totals;
}

/** Does the split cover everyone who paid? Used for warnings, not validation. */
export function isSelfConsistent(amounts: readonly number[], total: number): boolean {
  return amounts.reduce((a, b) => a + b, 0) === total && Number.isSafeInteger(total);
}

export { EPSILON };
