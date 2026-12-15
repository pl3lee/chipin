import { type ConvertedAmount, toConvertedAmount } from "./conversion"
import type {
  FriendBalanceBody,
  FriendBalanceResponseBody,
  MoneyBody,
} from "./generated/model"
import { formatMoney } from "./money"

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

// Returns "owed" when they owe me in any currency, even if I owe them in another.
export const friendBalanceDirection = (
  balances: readonly MoneyBody[] | null | undefined
): FriendBalanceDirection => {
  const active = outstandingBalances(balances)
  if (active.some((balance) => balance.amount_minor > 0)) return "owed"
  if (active.some((balance) => balance.amount_minor < 0)) return "owe"
  return "settled"
}

export type FriendRemindAmount = {
  amountMinor: number
  currency: string
}

export const friendRemindAmounts = (
  balances: readonly MoneyBody[] | null | undefined
): FriendRemindAmount[] =>
  friendBalanceClaims(balances)
    .filter((claim) => claim.direction === "owed")
    .map((claim) => ({
      amountMinor: claim.amountMinor,
      currency: claim.currency,
    }))

export type FriendRemindLabelPart =
  | { kind: "text"; text: string }
  | { amountMinor: number; currency: string; kind: "money" }

export const friendRemindLabelParts = (
  name: string,
  balances: readonly MoneyBody[] | null | undefined
): FriendRemindLabelPart[] => {
  const amounts = friendRemindAmounts(balances)
  if (amounts.length === 0) {
    return []
  }
  const parts: FriendRemindLabelPart[] = [
    { kind: "text", text: `Remind ${name} about ` },
  ]
  amounts.forEach((amount, index) => {
    if (index > 0) {
      parts.push({
        kind: "text",
        text: index === amounts.length - 1 ? " and " : ", ",
      })
    }
    parts.push({
      amountMinor: amount.amountMinor,
      currency: amount.currency,
      kind: "money",
    })
  })
  return parts
}

export const friendRemindLabel = (
  name: string,
  balances: readonly MoneyBody[] | null | undefined
): string | null => {
  const parts = friendRemindLabelParts(name, balances)
  if (parts.length === 0) {
    return null
  }
  return parts
    .map((part) =>
      part.kind === "text"
        ? part.text
        : formatMoney(part.amountMinor, part.currency)
    )
    .join("")
}

export type FriendSectionRow<Friend> = {
  balanceLine: FriendBalanceBody | undefined
  friend: Friend
}

export type FriendSection<Friend> = {
  direction: FriendBalanceDirection
  rows: FriendSectionRow<Friend>[]
  title: string
}

// A friend without a balance line counts as settled.
export const friendSections = <Friend extends { id: string }>(
  friends: readonly Friend[],
  balances: readonly FriendBalanceBody[]
): FriendSection<Friend>[] => {
  const balancesByPerson = new Map(
    balances.map((line) => [line.person.id, line])
  )
  const sections: ReadonlyArray<{
    direction: FriendBalanceDirection
    title: string
  }> = [
    { direction: "owed", title: "Owes you" },
    { direction: "owe", title: "You owe" },
    { direction: "settled", title: "Settled" },
  ]
  return sections
    .map(({ direction, title }) => ({
      direction,
      rows: friends
        .filter(
          (friend) =>
            friendBalanceDirection(
              balancesByPerson.get(friend.id)?.balances
            ) === direction
        )
        .map((friend) => ({
          balanceLine: balancesByPerson.get(friend.id),
          friend,
        })),
      title,
    }))
    .filter((section) => section.rows.length > 0)
}

export const friendSeeAllExpensesLabel = "See all expenses"

export const friendHistoryHasMore = (
  history: { next_cursor?: string | null } | null | undefined
): boolean => Boolean(history?.next_cursor)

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
