import type {
  ConvertedBalancesBody,
  FriendBalanceResponseBody,
  MoneyBody,
} from "@/generated/api/model"

export type FriendBalanceClaim = {
  amountMinor: number
  currency: string
  direction: "owe" | "owed"
}

export type FriendBalanceLine = {
  balances: MoneyBody[]
  converted: ConvertedBalancesBody | null
  groupId: string | null
  groupName: string | null
}

export const outstandingMoney = (
  balances: readonly MoneyBody[] | null | undefined
): MoneyBody[] =>
  (balances ?? []).filter((balance) => balance.amount_minor !== 0)

export const friendBalanceClaims = (
  balances: readonly MoneyBody[] | null | undefined
): FriendBalanceClaim[] =>
  outstandingMoney(balances)
    .map(
      (balance): FriendBalanceClaim => ({
        amountMinor: balance.amount_minor,
        currency: balance.currency,
        direction: balance.amount_minor > 0 ? "owed" : "owe",
      })
    )
    .sort((left, right) => {
      if (left.direction === right.direction) {
        return 0
      }
      return left.direction === "owed" ? -1 : 1
    })

export const friendBalanceLines = (
  body: FriendBalanceResponseBody
): FriendBalanceLine[] => {
  const groupLines = (body.groups ?? []).map((group) => ({
    balances: outstandingMoney(group.balances),
    converted: group.converted ?? null,
    groupId: group.group_id,
    groupName: group.group_name,
  }))
  const direct = outstandingMoney(body.direct)

  return [
    ...groupLines.filter((line) => line.balances.length > 0),
    { balances: direct, converted: null, groupId: null, groupName: null },
  ].filter((line) => line.balances.length > 0)
}
