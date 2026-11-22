import type { GroupDetailDTO, GroupMemberDTO } from "@chipin/contracts";
import { simplifyDebts } from "@chipin/domain";

/**
 * Shapes shared by the ledger screens.
 *
 * @chipin/contracts does not (yet) publish a DTO for GET /api/balances, so we read it
 * defensively: the adapter below accepts the field names the ledger module is most likely to
 * return (plus a few synonyms) and never throws. Everything downstream uses these narrowed types,
 * so when the real DTO lands there is exactly one place to adjust.
 *
 * Canonical shape this UI is written against:
 *   {
 *     currency, youAreOwedMinor, youOweMinor, netMinor, netThisMonthMinor,
 *     members: [{ memberId, name, avatarColor, amountMinor, currency }],
 *     transfers: [{ fromMemberId, toMemberId, amountMinor, currency, groupId?, groupName? }]
 *   }
 */

export interface BalanceMemberView {
  memberId: string;
  name: string;
  avatarColor: string;
  amountMinor: number;
  currency: string;
}

export interface BalanceTransferView {
  fromMemberId: string;
  toMemberId: string;
  amountMinor: number;
  currency: string;
  groupId?: string;
  groupName?: string;
}

export interface BalancesView {
  currency: string;
  owedToYouMinor: number;
  youOweMinor: number;
  netMinor: number;
  netThisMonthMinor: number | null;
  members: BalanceMemberView[];
  transfers: BalanceTransferView[];
  /** True when at least one headline number was present in the payload. */
  usable: boolean;
}

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as UnknownRecord) : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function integer(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Math.round(Number(value));
  return null;
}

/** First present numeric value among the given keys. */
export function numberField(source: unknown, keys: readonly string[]): number | null {
  const row = record(source);
  if (!row) return null;
  for (const key of keys) {
    const value = integer(row[key]);
    if (value !== null) return value;
  }
  return null;
}

function stringField(source: unknown, keys: readonly string[]): string | null {
  const row = record(source);
  if (!row) return null;
  for (const key of keys) {
    const value = str(row[key]);
    if (value) return value;
  }
  return null;
}

function arrayField(source: unknown, keys: readonly string[]): unknown[] {
  const row = record(source);
  if (!row) return [];
  for (const key of keys) {
    if (Array.isArray(row[key])) return row[key] as unknown[];
  }
  return [];
}

const CURRENCY_KEYS = ["currency", "baseCurrency", "defaultCurrency"] as const;
const OWED_TO_YOU_KEYS = ["youAreOwedMinor", "owedToYouMinor", "receivableMinor", "owedMinor", "youAreOwed"] as const;
const YOU_OWE_KEYS = ["youOweMinor", "payableMinor", "owingMinor", "youOwe"] as const;
const NET_KEYS = ["netMinor", "totalNetMinor", "netBalanceMinor", "totalMinor", "net"] as const;
const NET_THIS_MONTH_KEYS = ["netThisMonthMinor", "thisMonthNetMinor", "monthNetMinor", "netThisMonth"] as const;
const MEMBER_KEYS = ["members", "balances", "memberBalances", "byMember"] as const;
const TRANSFER_KEYS = ["transfers", "suggestedSettlements", "suggestions", "debts", "pairwiseDebts", "pairwise"] as const;

function readMembers(raw: unknown, fallbackCurrency: string): BalanceMemberView[] {
  const rows = Array.isArray(raw) ? raw : arrayField(raw, MEMBER_KEYS);
  const out: BalanceMemberView[] = [];
  for (const row of rows) {
    const memberId = stringField(row, ["memberId", "id", "member_id"]);
    const amountMinor = numberField(row, ["amountMinor", "balanceMinor", "netMinor", "amount"]);
    if (!memberId || amountMinor === null) continue;
    out.push({
      memberId,
      name: stringField(row, ["name", "displayName", "memberName"]) ?? "Member",
      avatarColor: stringField(row, ["avatarColor", "color"]) ?? "#17624a",
      amountMinor,
      currency: stringField(row, CURRENCY_KEYS) ?? fallbackCurrency,
    });
  }
  return out;
}

function readTransfers(raw: unknown, fallbackCurrency: string): BalanceTransferView[] {
  const rows = Array.isArray(raw) ? raw : arrayField(raw, TRANSFER_KEYS);
  const out: BalanceTransferView[] = [];
  for (const row of rows) {
    const fromMemberId = stringField(row, ["fromMemberId", "from", "fromId", "debtorMemberId"]);
    const toMemberId = stringField(row, ["toMemberId", "to", "toId", "creditorMemberId"]);
    const amountMinor = numberField(row, ["amountMinor", "amount"]);
    if (!fromMemberId || !toMemberId || !amountMinor) continue;
    const groupId = stringField(row, ["groupId", "group_id"]);
    const groupName = stringField(row, ["groupName", "group_name"]);
    out.push({
      fromMemberId,
      toMemberId,
      amountMinor,
      currency: stringField(row, CURRENCY_KEYS) ?? fallbackCurrency,
      ...(groupId ? { groupId } : {}),
      ...(groupName ? { groupName } : {}),
    });
  }
  return out;
}

export function readBalances(raw: unknown, fallbackCurrency: string): BalancesView {
  const owedToYouMinor = numberField(raw, OWED_TO_YOU_KEYS) ?? 0;
  const youOweMinor = numberField(raw, YOU_OWE_KEYS) ?? 0;
  const netMinor = numberField(raw, NET_KEYS) ?? owedToYouMinor - youOweMinor;
  const netThisMonthMinor = numberField(raw, NET_THIS_MONTH_KEYS);
  const members = readMembers(raw, fallbackCurrency);
  const transfers = readTransfers(raw, fallbackCurrency);
  const usable =
    numberField(raw, OWED_TO_YOU_KEYS) !== null ||
    numberField(raw, YOU_OWE_KEYS) !== null ||
    numberField(raw, NET_KEYS) !== null ||
    members.length > 0 ||
    transfers.length > 0;
  return {
    currency: stringField(raw, CURRENCY_KEYS) ?? fallbackCurrency,
    owedToYouMinor,
    youOweMinor,
    netMinor,
    netThisMonthMinor,
    members,
    transfers,
    usable,
  };
}

/** Accept a bare array or a wrapper such as { items }, { groups } or { categories }. */
export function asItems<T>(payload: unknown, ...keys: string[]): T[] {
  if (Array.isArray(payload)) return payload as T[];
  const row = record(payload);
  if (!row) return [];
  for (const key of [...keys, "items", "data", "results"]) {
    const value = row[key];
    if (Array.isArray(value)) return value as T[];
  }
  return [];
}

export function asPage<T>(payload: unknown): { items: T[]; nextCursor: string | null } {
  if (Array.isArray(payload)) return { items: payload as T[], nextCursor: null };
  const row = record(payload);
  if (!row) return { items: [], nextCursor: null };
  return { items: asItems<T>(payload), nextCursor: stringField(row, ["nextCursor", "next_cursor"]) };
}

/** Per-member net positions for a group, preferring live balances over the embed in GroupDetail. */
export function groupBalanceRows(group: GroupDetailDTO, live: BalancesView | null): { member: GroupMemberDTO; amountMinor: number }[] {
  const liveAmounts = new Map((live?.members ?? []).map((entry) => [entry.memberId, entry.amountMinor]));
  const embedded = new Map((group.balances ?? []).map((entry) => [entry.memberId, entry.amountMinor]));
  return group.members.map((member) => ({
    member,
    amountMinor: liveAmounts.get(member.memberId) ?? embedded.get(member.memberId) ?? member.balanceMinor ?? 0,
  }));
}

/**
 * Transfer plan for a group. Prefers the balances endpoint, then the DTO embed, and finally derives
 * the minimum-cash-flow plan from the DTO balances so the strip still works if the API omits
 * suggestedSettlements. Only derives when the group asks for simplified debts.
 */
export function groupTransfers(group: GroupDetailDTO, live: BalancesView | null): BalanceTransferView[] {
  const scoped = (live?.transfers ?? []).filter((transfer) => !transfer.groupId || transfer.groupId === group.id);
  if (scoped.length > 0) return scoped;
  if ((group.suggestedSettlements ?? []).length > 0) {
    return group.suggestedSettlements.map((transfer) => ({
      fromMemberId: transfer.fromMemberId,
      toMemberId: transfer.toMemberId,
      amountMinor: transfer.amountMinor,
      currency: transfer.currency || group.currency,
      groupId: group.id,
      groupName: group.name,
    }));
  }
  if (!group.simplifyDebts || (group.balances ?? []).length === 0) return [];
  const net = new Map(group.balances.map((balance) => [balance.memberId, balance.amountMinor]));
  return simplifyDebts(net).map((transfer) => ({
    fromMemberId: transfer.from,
    toMemberId: transfer.to,
    amountMinor: transfer.amount,
    currency: group.currency,
    groupId: group.id,
    groupName: group.name,
  }));
}
