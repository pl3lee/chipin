import type { SplitMethod } from "@chipin/contracts";
import { allocate, resolvePayers, resolveSplits, sumItemizedShares, type SplitInput } from "@chipin/domain";
import { inputToMinor, minorToInput, money } from "@/lib/format";

/** Form-local representation. Stored money is always integer minor units. */
export interface EditorParticipant {
  memberId: string;
  checked: boolean;
  shares: string;
  percent: string;
  exact: string;
  adjustment: string;
}

export interface EditorItem {
  id: string;
  name: string;
  amount: string;
  sharedBy: string[];
}

export interface PayerEntry {
  memberId: string;
  amount: string;
}

export interface SplitComputation {
  shares: { memberId: string; amountMinor: number; weight: number }[];
  error: string | null;
  hint: string | null;
  /** Minor units not yet assigned, when the method can leave a remainder. */
  unallocatedMinor: number | null;
}

export interface PayerComputation {
  payers: { memberId: string; amountMinor: number }[];
  error: string | null;
  unallocatedMinor: number | null;
}

function toNumber(value: string): number {
  const parsed = Number.parseFloat(value.replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function trimNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

/** Per-mode defaults when a person joins the split. */
export function seedParticipants(
  members: { memberId: string }[],
  currency: string,
  amountMinor: number,
): EditorParticipant[] {
  const count = members.length;
  const exact = amountMinor > 0 ? allocate(amountMinor, members.map(() => 1)).map((value) => minorToInput(value, currency)) : members.map(() => "");
  const percent = count > 0 ? allocate(10_000, members.map(() => 1)).map((value) => (value / 100).toFixed(2)) : [];
  return members.map((member, index) => ({
    memberId: member.memberId,
    checked: true,
    shares: "1",
    percent: percent[index] ?? "0",
    exact: exact[index] ?? "",
    adjustment: minorToInput(0, currency),
  }));
}

export function itemsTotalMinor(items: EditorItem[], currency: string): number {
  return items.reduce((sum, item) => sum + (inputToMinor(item.amount, currency) ?? 0), 0);
}

function friendlySplitError(error: unknown, method: SplitMethod): string {
  const message = error instanceof Error ? error.message : "This split does not balance.";
  if (message.includes("at least one participant")) return "Pick at least one person to share this.";
  if (message.includes("percentages must total")) return "Percentages must add up to 100%.";
  if (message.includes("exact splits must total")) return "Exact amounts must add up to the expense total.";
  if (message.includes("adjustments exceed")) return "The adjustments are larger than the expense total.";
  if (message.includes("itemized splits must total")) return "Assign every item to at least one person.";
  if (message.includes("at least one participant needs a share")) return "Give at least one person a share.";
  if (method === "shares" && message.includes("cannot allocate")) return "Give at least one person a share.";
  return message;
}

/**
 * Resolve the current split draft through the same pure math the server uses.
 * Any rule violation comes back as a human message instead of throwing.
 */
export function computeSplit(input: {
  method: SplitMethod;
  amountMinor: number;
  currency: string;
  participants: EditorParticipant[];
  items: EditorItem[];
}): SplitComputation {
  const { method, amountMinor, currency, items } = input;
  const checked = input.participants.filter((participant) => participant.checked);
  if (checked.length === 0) {
    return { shares: [], error: "Pick at least one person to share this.", hint: null, unallocatedMinor: null };
  }
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
    return { shares: [], error: "Enter the amount first.", hint: null, unallocatedMinor: null };
  }

  let splitParticipants: SplitInput[] = [];
  let hint: string | null = null;
  let unallocatedMinor: number | null = null;

  switch (method) {
    case "equal": {
      splitParticipants = checked.map((participant) => ({ key: participant.memberId }));
      hint = checked.length + " " + (checked.length === 1 ? "person shares" : "people share") + " evenly";
      break;
    }
    case "shares": {
      const weights = checked.map((participant) => toNumber(participant.shares));
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      hint = trimNumber(total) + (total === 1 ? " share" : " shares") + " total";
      if (total <= 0) {
        return { shares: [], error: "Give at least one person a share.", hint, unallocatedMinor: 0 };
      }
      splitParticipants = checked.map((participant, index) => ({ key: participant.memberId, weight: weights[index] ?? 0 }));
      break;
    }
    case "percent": {
      const weights = checked.map((participant) => toNumber(participant.percent));
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      hint = trimNumber(total) + "% of 100%";
      splitParticipants = checked.map((participant, index) => ({ key: participant.memberId, weight: weights[index] ?? 0 }));
      break;
    }
    case "exact": {
      const amounts = checked.map((participant) => inputToMinor(participant.exact, currency) ?? 0);
      const total = amounts.reduce((sum, amount) => sum + amount, 0);
      unallocatedMinor = amountMinor - total;
      hint =
        unallocatedMinor === 0
          ? "Exact amounts balance"
          : money(Math.abs(unallocatedMinor), currency) + (unallocatedMinor > 0 ? " left to assign" : " over the total");
      splitParticipants = checked.map((participant, index) => ({ key: participant.memberId, amount: amounts[index] ?? 0 }));
      break;
    }
    case "adjustment": {
      const adjustments = checked.map((participant) => inputToMinor(participant.adjustment, currency) ?? 0);
      const total = adjustments.reduce((sum, amount) => sum + amount, 0);
      const remainder = amountMinor - total;
      unallocatedMinor = remainder;
      hint =
        remainder < 0
          ? "Adjustments exceed the total"
          : money(remainder, currency) + " split evenly after adjustments";
      splitParticipants = checked.map((participant, index) => ({ key: participant.memberId, amount: adjustments[index] ?? 0 }));
      break;
    }
    case "itemized": {
      const memberIds = new Set(checked.map((participant) => participant.memberId));
      const parsed = items.map((item) => ({
        id: item.id,
        amount: inputToMinor(item.amount, currency) ?? 0,
        sharedBy: item.sharedBy.filter((memberId) => memberIds.has(memberId)),
      }));
      const totals = sumItemizedShares(parsed);
      const unassigned = parsed.reduce((sum, item) => sum + (item.sharedBy.length === 0 ? item.amount : 0), 0);
      unallocatedMinor = unassigned;
      hint =
        items.length + (items.length === 1 ? " item" : " items") +
        (unassigned > 0 ? " · " + money(unassigned, currency) + " unassigned" : " · every item assigned");
      if (unassigned > 0) {
        return { shares: [], error: money(unassigned, currency) + " of items is not assigned to anyone.", hint, unallocatedMinor };
      }
      splitParticipants = checked.map((participant) => ({ key: participant.memberId, amount: totals[participant.memberId] ?? 0 }));
      break;
    }
  }

  try {
    const shares = resolveSplits({ total: amountMinor, method, participants: splitParticipants });
    return {
      shares: shares.map((share) => ({ memberId: share.key, amountMinor: share.amount, weight: share.weight })),
      error: null,
      hint,
      unallocatedMinor,
    };
  } catch (error) {
    return { shares: [], error: friendlySplitError(error, method), hint, unallocatedMinor };
  }
}

/** Validate the payer draft and turn it into contract payers. */
export function computePayers(input: {
  amountMinor: number;
  currency: string;
  multiple: boolean;
  singleMemberId: string;
  entries: PayerEntry[];
}): PayerComputation {
  const { amountMinor, currency, multiple, singleMemberId, entries } = input;
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
    return { payers: [], error: "Enter the amount first.", unallocatedMinor: null };
  }
  if (!multiple) {
    if (!singleMemberId) return { payers: [], error: "Choose who paid.", unallocatedMinor: null };
    return { payers: [{ memberId: singleMemberId, amountMinor }], error: null, unallocatedMinor: 0 };
  }
  const paid = entries
    .map((entry) => ({ memberId: entry.memberId, amountMinor: inputToMinor(entry.amount, currency) ?? 0 }))
    .filter((entry) => entry.amountMinor > 0);
  const total = paid.reduce((sum, entry) => sum + entry.amountMinor, 0);
  const remainder = amountMinor - total;
  if (paid.length === 0) {
    return { payers: [], error: "Add at least one payer amount.", unallocatedMinor: remainder };
  }
  if (remainder !== 0) {
    return {
      payers: [],
      error:
        remainder > 0
          ? money(remainder, currency) + " of the total is not paid by anyone yet."
          : "Payer amounts are " + money(-remainder, currency) + " over the total.",
      unallocatedMinor: remainder,
    };
  }
  try {
    const resolved = resolvePayers({ total: amountMinor, payers: paid.map((entry) => ({ key: entry.memberId, amount: entry.amountMinor })) });
    return { payers: resolved.map((entry) => ({ memberId: entry.key, amountMinor: entry.amount })), error: null, unallocatedMinor: 0 };
  } catch (error) {
    return {
      payers: [],
      error: error instanceof Error ? error.message : "Payer amounts do not balance.",
      unallocatedMinor: remainder,
    };
  }
}
