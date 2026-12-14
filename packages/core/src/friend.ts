import { type ConvertedAmount, toConvertedAmount } from "./conversion"
import type { FriendBalanceResponseBody, MoneyBody } from "./generated/model"

export type FriendBalanceLine = {
  balances: MoneyBody[]
  converted: ConvertedAmount | null
  groupId: string | null
  groupName: string | null
}

export type FriendBalanceClaim = {
  amountMinor: number
  currency: string
  direction: "owe" | "owed"
}

// friendShortName is the name a balance sentence uses: the first word of the
// name, except for a deleted person, whose whole label reads as one name.
export const friendShortName = (person: {
  is_deleted: boolean
  name: string
}): string => {
  const name = person.name.trim()
  if (person.is_deleted) {
    return name
  }
  return name.split(/\s+/)[0] || name
}

export const outstandingBalances = (
  balances: readonly MoneyBody[] | null | undefined
): MoneyBody[] =>
  (balances ?? []).filter((balance) => balance.amount_minor !== 0)

export const friendBalanceClaims = (
  balances: readonly MoneyBody[] | null | undefined
): FriendBalanceClaim[] =>
  outstandingBalances(balances)
    .map(
      (balance): FriendBalanceClaim => ({
        amountMinor: balance.amount_minor,
        currency: balance.currency,
        direction: balance.amount_minor > 0 ? "owed" : "owe",
      })
    )
    .sort((left, right) =>
      left.direction === right.direction
        ? 0
        : left.direction === "owed"
          ? -1
          : 1
    )

export type FriendBalanceDirection = "owed" | "owe" | "settled"

// A friend can have balances in both directions across currencies. Keep those
// amounts separate, and use the owed direction when deciding whether a
// reminder is useful.
export const friendBalanceDirection = (
  balances: readonly MoneyBody[] | null | undefined
): FriendBalanceDirection => {
  const active = outstandingBalances(balances)
  if (active.some((balance) => balance.amount_minor > 0)) return "owed"
  if (active.some((balance) => balance.amount_minor < 0)) return "owe"
  return "settled"
}

export const friendOwesMe = (
  balances: readonly MoneyBody[] | null | undefined
): boolean => friendBalanceDirection(balances) === "owed"

export const friendBalanceLines = (
  body: FriendBalanceResponseBody
): FriendBalanceLine[] => {
  const lines = (body.groups ?? []).map((group) => ({
    balances: outstandingBalances(group.balances),
    converted: toConvertedAmount(group.converted),
    groupId: group.group_id,
    groupName: group.group_name,
  }))
  const direct = outstandingBalances(body.direct)

  return [
    ...lines.filter((line) => line.balances.length > 0),
    { balances: direct, converted: null, groupId: null, groupName: null },
  ].filter((line) => line.balances.length > 0)
}
